import { DroidHub, DroidHubError } from "@droidhub/sdk-node";
import { BOT_IDENTITY, readIdentity } from "../src/lib/shared";
import { transcriptText, writeRecap } from "../src/lib/server/prompts";
import {
  abandonedRooms,
  attendees,
  getMeeting,
  liveMeetings,
  markEnded,
  reopen,
  saveRecap,
  segmentsOf,
  setRoom,
  shouldListen,
  unwrittenRecaps,
  type MeetingRow,
} from "../src/lib/server/store";
import { Notetaker } from "./notetaker";

/**
 * The notetaker process. It watches the database for live calls, sends
 * Concierge into each one that wants it, ends calls everybody has left, and
 * writes the recap afterwards. Restart it any time: it picks up where it was.
 */

const EMPTY_MS = 60_000;

const key = process.env.DROIDHUB_API_KEY;
if (!key) {
  console.error("DROIDHUB_API_KEY isn't set. Add it to .env.local.");
  process.exit(1);
}
if (!process.env.OPENROUTER_API_KEY) {
  console.warn("OPENROUTER_API_KEY isn't set: calls work, but nothing is transcribed or written up.");
}
const dh = new DroidHub({ key });

const inCalls = new Map<string, Notetaker>();
/** Calls being joined or left, so that each second's look doesn't start twice. */
const changing = new Set<string>();
const retryAt = new Map<string, number>();
const emptySince = new Map<string, number>();
const recapping = new Set<string>();

async function join(m: MeetingRow): Promise<void> {
  changing.add(m.id);
  const notetaker = new Notetaker(m, dh, () => {
    void leave(m.id, notetaker);
  });
  try {
    await notetaker.join();
    inCalls.set(m.id, notetaker);
    retryAt.delete(m.id);
  } catch (err) {
    retryAt.set(m.id, Date.now() + 10_000);
    console.error(`[${m.id}] couldn't join:`, err instanceof DroidHubError ? `${err.code} ${err.message}` : err);
  } finally {
    changing.delete(m.id);
  }
}

async function leave(id: string, notetaker: Notetaker): Promise<void> {
  changing.add(id);
  inCalls.delete(id);
  try {
    await notetaker.leave();
  } finally {
    changing.delete(id);
  }
}

/** Ends calls that everyone has left, a minute after the last person went. */
async function endIfEmpty(m: MeetingRow): Promise<void> {
  const listening = inCalls.get(m.id);
  const people =
    listening?.people() ??
    (await dh.room(m.room_id!).participants.list()).filter(
      (p) => p.identity !== BOT_IDENTITY && readIdentity(p.identity).side === null
    ).length;
  if (people > 0) return void emptySince.delete(m.id);
  const since = emptySince.get(m.id) ?? Date.now();
  emptySince.set(m.id, since);
  if (Date.now() - since < EMPTY_MS) return;
  emptySince.delete(m.id);
  // Someone trying the link before the day shouldn't use the call up.
  const early = m.scheduled_at !== null && Date.now() < m.scheduled_at && !segmentsOf(m.id).length;
  if (early) reopen(m.id);
  else if (!markEnded(m.id)) return;
  console.log(`[${m.id}] everyone left${early ? ", before it was due" : ""}`);
  if (listening) await leave(m.id, listening);
  await dh.room(m.room_id!).delete();
}

/** Closes rooms that were opened for someone who never came in. */
async function tidy(): Promise<void> {
  for (const m of abandonedRooms()) {
    setRoom(m.id, null);
    await dh.room(m.room_id!).delete();
  }
}

async function recap(m: MeetingRow): Promise<void> {
  recapping.add(m.id);
  try {
    const said = segmentsOf(m.id);
    if (!said.length) return saveRecap(m.id, "none");
    const { followup, ...notes } = await writeRecap(m.title, attendees(m.id), transcriptText(said, m.started_at!));
    saveRecap(m.id, "ready", notes, followup);
    console.log(`[${m.id}] recap written`);
  } catch (err) {
    console.error(`[${m.id}] couldn't write the recap:`, err);
    saveRecap(m.id, "failed");
  } finally {
    recapping.delete(m.id);
  }
}

let beat = 0;
async function look(): Promise<void> {
  const live = liveMeetings().filter((m) => m.room_id);
  for (const m of live) {
    if (changing.has(m.id)) continue;
    const notetaker = inCalls.get(m.id);
    if (shouldListen(m) && !notetaker && (retryAt.get(m.id) ?? 0) < Date.now()) void join(m);
    else if (!shouldListen(m) && notetaker) void leave(m.id, notetaker);
    if (beat % 10 === 0) await endIfEmpty(m).catch((err) => console.error(`[${m.id}]`, err));
  }
  for (const [id, notetaker] of inCalls) {
    if (getMeeting(id)?.status !== "live" && !changing.has(id)) void leave(id, notetaker);
  }
  for (const m of unwrittenRecaps()) {
    if (!recapping.has(m.id) && !changing.has(m.id) && !inCalls.has(m.id)) void recap(m);
  }
  if (beat % 600 === 0) await tidy().catch((err) => console.error("Couldn't close an unused room:", err));
  beat++;
}

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await Promise.allSettled([...inCalls.values()].map((n) => n.leave()));
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

console.log("Notetaker ready.");
while (!stopping) {
  await look().catch((err) => console.error(err));
  await new Promise((r) => setTimeout(r, 1000));
}
