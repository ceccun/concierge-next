import { DroidHub, DroidHubError, type Capability } from "@droidhub/sdk";
import { nanoid } from "nanoid";
import { after } from "next/server";
import { MAX_VIDEO_STREAMS, sideIdentity, type ConnectInfo, type SideInfo, type SideKind } from "../shared";
import { HttpError } from "./http";
import {
  getMeeting,
  getPerson,
  markLive,
  roster,
  setConnectionId,
  setKey,
  setRoom,
  setSideKey,
  type MeetingRow,
  type PersonRow,
} from "./store";

/** Everything the web server asks of DroidHub: rooms, keys and live messages. */

const shared = globalThis as unknown as {
  conciergeRooms?: Map<string, Promise<string>>;
  conciergeSpots?: Map<string, Map<string, number>>;
};
const opening = (shared.conciergeRooms ??= new Map());
/** Camera spots handed out whose owners haven't appeared in the room yet, by room. */
const reserved = (shared.conciergeSpots ??= new Map());
const RESERVE_MS = 20_000;

let client: DroidHub | null = null;
export function droidhub(): DroidHub {
  const key = process.env.DROIDHUB_API_KEY;
  if (!key) throw new HttpError(503, "not_configured", "This server has no DroidHub key yet.");
  return (client ??= new DroidHub({ key }));
}

/** The meeting's DroidHub room, made the first time it's needed. */
export async function roomFor(meeting: MeetingRow): Promise<string> {
  const known = getMeeting(meeting.id)?.room_id;
  if (known) return known;
  let pending = opening.get(meeting.id);
  if (!pending) {
    pending = droidhub()
      .room.create({ name: `Concierge ${meeting.id}`, hls: "off" })
      .then((room) => {
        setRoom(meeting.id, room.id);
        return room.id;
      })
      .finally(() => opening.delete(meeting.id));
    opening.set(meeting.id, pending);
  }
  return pending;
}

/**
 * Takes a video spot, or says there isn't one. DroidHub can let a ninth video
 * stream join and drop it seconds later, so the count is kept here instead.
 */
async function takeVideoSpot(meetingId: string, roomId: string, identity: string): Promise<boolean> {
  // A camera and a screen each: too few people to run out, so don't ask.
  if (roster(meetingId).length * 2 <= MAX_VIDEO_STREAMS) return true;
  const connected = await droidhub().room(roomId).participants.list();
  const now = Date.now();
  const held = reserved.get(roomId) ?? new Map<string, number>();
  reserved.set(roomId, held);
  const using = new Set(connected.filter((p) => p.video !== null).map((p) => p.identity));
  for (const [who, until] of held) {
    if (until < now || using.has(who)) held.delete(who);
    else using.add(who);
  }
  using.delete(identity);
  if (using.size >= MAX_VIDEO_STREAMS) return false;
  held.set(identity, now + RESERVE_MS);
  return true;
}

/** Letters DroidHub accepts in a video name. */
const videoName = (prefix: string, id: string) => `${prefix}-${Buffer.from(id).toString("hex").slice(0, 24)}`;

/** Lets one admitted person into the room, and disconnects any other device they were on. */
export async function connectPerson(meeting: MeetingRow, person: PersonRow, wantsCamera: boolean): Promise<ConnectInfo> {
  const roomId = await roomFor(meeting);
  // Release the old connections first: two with one identity take DroidHub
  // far longer to settle than a clean leave and join.
  const current = getPerson(person.id);
  const connectionId = nanoid(10);
  setConnectionId(person.id, connectionId);
  const [camera] = await Promise.all([
    wantsCamera ? takeVideoSpot(meeting.id, roomId, person.id) : false,
    current ? disconnectPerson(current) : null,
  ]);
  const can: Capability[] = ["video.receive", "audio.publish", "audio.receive", "data.publish"];
  if (camera) can.push("video.publish");
  const { key, streamKey } = await droidhub()
    .room(roomId)
    .keys.create({ identity: person.id, can, label: `Concierge ${meeting.id}`, expiresIn: "24h" });
  setKey(person.id, key.id);
  markLive(meeting.id);
  return {
    roomId,
    streamKey,
    identity: person.id,
    connectionId,
    video: camera ? videoName("cam", person.id) : null,
    startedAt: getMeeting(meeting.id)!.started_at!,
  };
}

/** A key for a person's screen, or for a camera they turned on after joining. */
export async function connectSide(meeting: MeetingRow, person: PersonRow, kind: SideKind): Promise<SideInfo> {
  if (!meeting.room_id) throw new HttpError(409, "not_live", "The call hasn't started.");
  const identity = sideIdentity(person.id, kind);
  const previous = kind === "cam" ? person.cam_key_id : person.screen_key_id;
  if (previous) await revoke(previous);
  if (!(await takeVideoSpot(meeting.id, meeting.room_id, identity))) {
    throw new HttpError(
      409,
      "video_full",
      `All ${MAX_VIDEO_STREAMS} camera and screen spots in this call are in use. Try again when someone leaves or stops sharing.`
    );
  }
  const { key, streamKey } = await droidhub()
    .room(meeting.room_id)
    .keys.create({
      identity,
      can: kind === "screen" ? ["video.publish", "audio.publish"] : ["video.publish"],
      label: `Concierge ${meeting.id}`,
      expiresIn: "12h",
    });
  setSideKey(person.id, kind, key.id);
  return { roomId: meeting.room_id, streamKey, video: videoName(kind, person.id) };
}

/** Revoking a key disconnects whoever holds it. One that's already gone is fine. */
export async function revoke(keyId: string): Promise<void> {
  try {
    await droidhub().keys.revoke(keyId);
  } catch (err) {
    if (!(err instanceof DroidHubError && err.code === "not_found")) throw err;
  }
}

export async function disconnectPerson(person: PersonRow): Promise<void> {
  await Promise.all([person.key_id, person.screen_key_id, person.cam_key_id].map((k) => (k ? revoke(k) : null)));
  setSideKey(person.id, "cam", null);
  setSideKey(person.id, "screen", null);
}

/** Deletes the room, which disconnects everyone in it and cancels its keys. */
export async function closeRoom(roomId: string): Promise<void> {
  try {
    await droidhub().room(roomId).delete();
  } catch (err) {
    if (!(err instanceof DroidHubError && err.code === "not_found")) throw err;
  }
}

/** Tells people something once the request is answered: DroidHub can take seconds over it. */
export function announceSoon(...what: Parameters<typeof announce>): void {
  after(() => announce(...what));
}

/**
 * Tells people in the call something. Messages from here arrive with no
 * sender, which nobody in the room can fake. Losing one is survivable: pages
 * also reload the lists these announce.
 */
export async function announce(meeting: MeetingRow, topic: string, body: unknown, to?: string[]): Promise<void> {
  if (!meeting.room_id) return;
  try {
    await droidhub().room(meeting.room_id).data.send(topic, JSON.stringify(body), to ? { to } : undefined);
  } catch (err) {
    console.error(`Couldn't announce ${topic}:`, err instanceof DroidHubError ? err.code : err);
  }
}
