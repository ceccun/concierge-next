import { createHash, randomBytes } from "node:crypto";
import { customAlphabet, nanoid } from "nanoid";
import {
  ALL_APPS,
  LISTENING_APPS,
  type Access,
  type AppId,
  type Card,
  type ChatMessage,
  type Me,
  type MeetingInfo,
  type MeetingStatus,
  type Notes,
  type PersonStatus,
  type RecapStatus,
  type RosterEntry,
  type Segment,
  type SideKind,
} from "../shared";
import { many, one, run } from "./db";

/** Every read and write of a meeting's records. */

export interface MeetingRow {
  id: string;
  title: string;
  host_id: string;
  access: Access;
  apps: string;
  language: string | null;
  status: MeetingStatus;
  room_id: string | null;
  scheduled_at: number | null;
  created_at: number;
  started_at: number | null;
  ended_at: number | null;
  listening: number;
  recap: RecapStatus;
  notes: string | null;
  followup: string | null;
}

export interface PersonRow {
  id: string;
  meeting_id: string;
  name: string;
  role: "host" | "guest";
  status: PersonStatus;
  key_id: string | null;
  screen_key_id: string | null;
  cam_key_id: string | null;
  connection_id: string | null;
  created_at: number;
  joined_at: number | null;
}

// No vowels, so codes never spell anything; no l, which reads as 1.
const letters = customAlphabet("bcdfghjkmnpqrstvwxyz");
const newMeetingId = () => `${letters(3)}-${letters(4)}-${letters(3)}`;
export const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

export const aiAvailable = () => Boolean(process.env.OPENROUTER_API_KEY);

export const appsOf = (m: MeetingRow) => JSON.parse(m.apps) as AppId[];

/** Whether the notetaker should be in this call right now. */
export function shouldListen(m: MeetingRow): boolean {
  return aiAvailable() && m.listening === 1 && appsOf(m).some((a) => LISTENING_APPS.includes(a));
}

/* ------------------------------------------------------------- meetings */

export function createMeeting(input: {
  name: string;
  title?: string;
  access: Access;
  apps?: AppId[];
  language?: string;
  scheduledAt?: number;
}): { meeting: MeetingRow; host: PersonRow } {
  const now = Date.now();
  const id = newMeetingId();
  const hostId = nanoid(12);
  const first = input.name.split(/\s+/)[0];
  run(
    `INSERT INTO meetings (id, title, host_id, access, apps, language, status, scheduled_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
    id,
    input.title?.trim() || `${first}'s call`,
    hostId,
    input.access,
    JSON.stringify(input.apps ?? ALL_APPS),
    input.language ?? null,
    input.scheduledAt ?? null,
    now
  );
  run(
    `INSERT INTO people (id, meeting_id, name, role, status, created_at) VALUES (?, ?, ?, 'host', 'in', ?)`,
    hostId,
    id,
    input.name,
    now
  );
  return { meeting: getMeeting(id)!, host: getPerson(hostId)! };
}

export const getMeeting = (id: string) => one<MeetingRow>("SELECT * FROM meetings WHERE id = ?", id);

export const liveMeetings = () => many<MeetingRow>("SELECT * FROM meetings WHERE status = 'live'");

export const unwrittenRecaps = () =>
  many<MeetingRow>("SELECT * FROM meetings WHERE status = 'ended' AND recap = 'writing'");

/** Calls whose room was opened early, and that nobody then joined. */
export const abandonedRooms = () =>
  many<MeetingRow>(
    "SELECT * FROM meetings WHERE status = 'scheduled' AND room_id IS NOT NULL AND created_at < ?",
    Date.now() - 3_600_000
  );

export function setRoom(id: string, roomId: string | null): void {
  run("UPDATE meetings SET room_id = ? WHERE id = ?", roomId, id);
}

export function markLive(id: string): void {
  run(
    "UPDATE meetings SET status = 'live', started_at = COALESCE(started_at, ?) WHERE id = ? AND status = 'scheduled'",
    Date.now(),
    id
  );
}

/** Puts a call back to how it was before anyone joined. */
export const reopen = (id: string) =>
  run("UPDATE meetings SET status = 'scheduled', started_at = NULL, room_id = NULL WHERE id = ? AND status = 'live'", id);

/** Ends a call once. Returns false if it had already ended. */
export function markEnded(id: string): boolean {
  const m = getMeeting(id);
  if (!m || m.status === "ended") return false;
  const said = one<{ n: number }>("SELECT COUNT(*) AS n FROM segments WHERE meeting_id = ?", id)!.n > 0;
  // The notetaker may still be finishing the last sentence, so it decides
  // whether there's anything to write up whenever it was in the call.
  const recap = aiAvailable() && (said || shouldListen(m)) ? "writing" : "none";
  run("UPDATE meetings SET status = 'ended', ended_at = ?, recap = ? WHERE id = ?", Date.now(), recap, id);
  return true;
}

export const setListening = (id: string, on: boolean) =>
  run("UPDATE meetings SET listening = ? WHERE id = ?", on ? 1 : 0, id);

export const saveNotes = (id: string, notes: Notes) =>
  run("UPDATE meetings SET notes = ? WHERE id = ?", JSON.stringify(notes), id);

export function saveRecap(id: string, status: RecapStatus, notes?: Notes, followup?: string): void {
  if (notes) {
    run(
      "UPDATE meetings SET recap = ?, notes = ?, followup = ? WHERE id = ?",
      status,
      JSON.stringify(notes),
      followup ?? null,
      id
    );
  } else run("UPDATE meetings SET recap = ? WHERE id = ?", status, id);
}

export const notesOf = (m: MeetingRow) => (m.notes ? (JSON.parse(m.notes) as Notes) : null);

export function meetingInfo(m: MeetingRow): MeetingInfo {
  return {
    id: m.id,
    title: m.title,
    status: m.status,
    access: m.access,
    apps: appsOf(m),
    hostName: getPerson(m.host_id)?.name ?? "The host",
    scheduledAt: m.scheduled_at,
    startedAt: m.started_at,
    endedAt: m.ended_at,
    recap: m.recap,
    listening: shouldListen(m),
    aiAvailable: aiAvailable(),
  };
}

/* --------------------------------------------------------------- people */

export const getPerson = (id: string) => one<PersonRow>("SELECT * FROM people WHERE id = ?", id);

export function addGuest(meetingId: string, name: string, status: PersonStatus): PersonRow {
  const id = nanoid(12);
  run(
    "INSERT INTO people (id, meeting_id, name, role, status, created_at) VALUES (?, ?, ?, 'guest', ?, ?)",
    id,
    meetingId,
    name,
    status,
    Date.now()
  );
  return getPerson(id)!;
}

export const renamePerson = (id: string, name: string) => run("UPDATE people SET name = ? WHERE id = ?", name, id);

export const setPersonStatus = (id: string, status: PersonStatus) =>
  run("UPDATE people SET status = ? WHERE id = ?", status, id);

/** Names the connection that counts from now on. Any older one learns it has been replaced. */
export const setConnectionId = (id: string, connectionId: string) =>
  run("UPDATE people SET connection_id = ? WHERE id = ?", connectionId, id);

export const setKey = (id: string, keyId: string) =>
  run("UPDATE people SET key_id = ?, joined_at = COALESCE(joined_at, ?) WHERE id = ?", keyId, Date.now(), id);

export const setSideKey = (id: string, kind: SideKind, keyId: string | null) =>
  run(`UPDATE people SET ${kind === "cam" ? "cam_key_id" : "screen_key_id"} = ? WHERE id = ?`, keyId, id);

/** Everyone who has been let in, whether or not they're connected now. */
export function roster(meetingId: string): RosterEntry[] {
  return many<PersonRow>("SELECT * FROM people WHERE meeting_id = ? AND status = 'in'", meetingId).map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
  }));
}

/** The people who were actually in the call. */
export const attendees = (meetingId: string) =>
  many<{ name: string }>(
    "SELECT name FROM people WHERE meeting_id = ? AND joined_at IS NOT NULL ORDER BY joined_at",
    meetingId
  ).map((p) => p.name);

export const lobby = (meetingId: string) =>
  many<{ id: string; name: string }>(
    "SELECT id, name FROM people WHERE meeting_id = ? AND status = 'waiting' ORDER BY created_at",
    meetingId
  );

export const toMe = (p: PersonRow): Me => ({
  id: p.id,
  name: p.name,
  role: p.role,
  status: p.status,
  connectionId: p.connection_id,
});

/** A new sign-in for a person: the secret goes in their cookie, its hash here. */
export function newSession(personId: string): string {
  const secret = randomBytes(24).toString("base64url");
  run("INSERT INTO sessions (hash, person_id, created_at) VALUES (?, ?, ?)", hash(secret), personId, Date.now());
  return secret;
}

export const personBySecret = (secret: string) =>
  one<PersonRow>("SELECT p.* FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.hash = ?", hash(secret));

/* ------------------------------------------------- what was said and made */

interface SegmentRow {
  id: number;
  person_id: string;
  name: string;
  text: string;
  at: number;
  end_at: number;
}
const toSegment = (r: SegmentRow): Segment => ({
  id: r.id,
  personId: r.person_id,
  name: r.name,
  text: r.text,
  at: r.at,
  endAt: r.end_at,
});

export function addSegment(meetingId: string, s: Omit<Segment, "id">): Segment {
  const { lastInsertRowid } = run(
    "INSERT INTO segments (meeting_id, person_id, name, text, at, end_at) VALUES (?, ?, ?, ?, ?, ?)",
    meetingId,
    s.personId,
    s.name,
    s.text,
    s.at,
    s.endAt
  );
  return { ...s, id: Number(lastInsertRowid) };
}

export const segmentsOf = (meetingId: string) =>
  many<SegmentRow>("SELECT * FROM segments WHERE meeting_id = ? ORDER BY at, id", meetingId).map(toSegment);

interface CardRow {
  id: string;
  kind: Card["kind"];
  title: string;
  body: string;
  at: number;
  said_by: string | null;
  quote: string | null;
  source_url: string | null;
}

export function addCard(meetingId: string, c: Omit<Card, "id">): Card {
  const id = nanoid(12);
  run(
    `INSERT INTO cards (id, meeting_id, kind, title, body, at, said_by, quote, source_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    meetingId,
    c.kind,
    c.title,
    c.body,
    c.at,
    c.saidBy,
    c.quote,
    c.sourceUrl,
    Date.now()
  );
  return { ...c, id };
}

export const cardsOf = (meetingId: string): Card[] =>
  many<CardRow>("SELECT * FROM cards WHERE meeting_id = ? ORDER BY at, created_at", meetingId).map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    at: r.at,
    saidBy: r.said_by,
    quote: r.quote,
    sourceUrl: r.source_url,
  }));

export function addChat(meetingId: string, person: PersonRow, text: string): ChatMessage {
  const m: ChatMessage = { id: nanoid(12), personId: person.id, name: person.name, text, at: Date.now() };
  run(
    "INSERT INTO chat (id, meeting_id, person_id, name, text, at) VALUES (?, ?, ?, ?, ?, ?)",
    m.id,
    meetingId,
    m.personId,
    m.name,
    m.text,
    m.at
  );
  return m;
}

export const chatOf = (meetingId: string): ChatMessage[] =>
  many<{ id: string; person_id: string; name: string; text: string; at: number }>(
    "SELECT * FROM chat WHERE meeting_id = ? ORDER BY at",
    meetingId
  ).map((r) => ({ id: r.id, personId: r.person_id, name: r.name, text: r.text, at: r.at }));

/* -------------------------------------------------------------- handoffs */

const HANDOFF_MS = 10 * 60_000;

export interface HandoffRow {
  code: string;
  /** Set when a screen is waiting to receive a call: only that screen may collect it. */
  hash: string | null;
  person_id: string | null;
  expires_at: number;
}

/** A screen asks for a call (secretHash), or a call offers itself (personId). */
export function createHandoff(input: { secretHash?: string; personId?: string }): HandoffRow {
  run("DELETE FROM handoffs WHERE expires_at < ?", Date.now());
  const row: HandoffRow = {
    code: nanoid(16),
    hash: input.secretHash ?? null,
    person_id: input.personId ?? null,
    expires_at: Date.now() + HANDOFF_MS,
  };
  run(
    "INSERT INTO handoffs (code, hash, person_id, expires_at) VALUES (?, ?, ?, ?)",
    row.code,
    row.hash,
    row.person_id,
    row.expires_at
  );
  return row;
}

export const getHandoff = (code: string) =>
  one<HandoffRow>("SELECT * FROM handoffs WHERE code = ? AND expires_at > ?", code, Date.now());

export const giveHandoff = (code: string, personId: string) =>
  run("UPDATE handoffs SET person_id = ? WHERE code = ? AND person_id IS NULL", personId, code).changes === 1;

/** Handoffs work once. */
export const takeHandoff = (code: string) => run("DELETE FROM handoffs WHERE code = ?", code).changes === 1;
