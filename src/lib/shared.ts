/** Types and constants used by the browser, the server and the notetaker. */

/** The notetaker's identity in a DroidHub room. Only our server can mint it. */
export const BOT_IDENTITY = "concierge-notetaker";
/**
 * A DroidHub connection carries one video, and may only publish it if it was
 * let in with that right. So a screen, or a camera turned on after joining
 * with it off, is a second connection: `<personId>~screen`, `<personId>~cam`.
 */
export type SideKind = "cam" | "screen";
export const sideIdentity = (personId: string, kind: SideKind) => `${personId}~${kind}`;
/** Whose connection this is, and which side connection, if it's one. */
export function readIdentity(identity: string): { personId: string; side: SideKind | null } {
  const [personId, side] = identity.split("~");
  return { personId, side: side === "cam" || side === "screen" ? side : null };
}
/** DroidHub carries at most this many video streams in one room. */
export const MAX_VIDEO_STREAMS = 8;

export const APPS = [
  { id: "happening", name: "What's happening", about: "Live cards on what was said, decided and meant" },
  { id: "captions", name: "Live captions", about: "Words on screen as people talk" },
  { id: "notes", name: "Meeting notes", about: "Summary, decisions and to-dos" },
  { id: "ask", name: "Ask Concierge", about: "Private answers about the call" },
  { id: "screen", name: "Screen sharing", about: "Show a window or your whole screen" },
  { id: "chat", name: "Chat", about: "Messages everyone can see" },
  { id: "hands", name: "Raise hand", about: "Ask to speak without interrupting" },
] as const;

export type AppId = (typeof APPS)[number]["id"];
export const ALL_APPS: AppId[] = APPS.map((a) => a.id);
/** The apps that need the notetaker to listen. */
export const LISTENING_APPS: AppId[] = ["happening", "captions", "notes", "ask"];

export type Access = "open" | "ask";
export type MeetingStatus = "scheduled" | "live" | "ended";
export type PersonStatus = "waiting" | "in" | "denied" | "removed";
export type RecapStatus = "none" | "writing" | "ready" | "failed";

export interface Me {
  id: string;
  name: string;
  role: "host" | "guest";
  status: PersonStatus;
  /** Changes each time this person connects; a mismatch means they moved device. */
  connectionId: string | null;
}

export interface MeetingInfo {
  id: string;
  title: string;
  status: MeetingStatus;
  access: Access;
  apps: AppId[];
  hostName: string;
  scheduledAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  recap: RecapStatus;
  /** Whether the notetaker is switched on for this call. */
  listening: boolean;
  /** Whether this server has an AI key at all. */
  aiAvailable: boolean;
}

export interface RosterEntry {
  id: string;
  name: string;
  role: "host" | "guest";
}

export interface ConnectInfo {
  roomId: string;
  streamKey: string;
  identity: string;
  connectionId: string;
  /** The name their camera goes out under, or null if they joined without a camera spot. */
  video: string | null;
  startedAt: number;
}

export interface SideInfo {
  roomId: string;
  streamKey: string;
  video: string;
}

export interface Segment {
  id: number;
  personId: string;
  name: string;
  text: string;
  /** Epoch milliseconds. */
  at: number;
  endAt: number;
}

export const CARD_KINDS = {
  topic: "New topic",
  word: "New word",
  decision: "Decision",
  todo: "To do",
  change: "Change of plan",
  question: "Open question",
  detail: "In case you missed it",
} as const;
export type CardKind = keyof typeof CARD_KINDS;

export interface Card {
  id: string;
  kind: CardKind;
  title: string;
  body: string;
  /** When it was said, epoch milliseconds. */
  at: number;
  saidBy: string | null;
  /** The words it's based on. */
  quote: string | null;
  sourceUrl: string | null;
}

export interface Notes {
  title: string;
  summary: string;
  topics: { title: string; points: string[] }[];
  decisions: string[];
  todos: { task: string; owner: string | null; due: string | null }[];
  questions: string[];
}

export interface ChatMessage {
  id: string;
  personId: string;
  name: string;
  text: string;
  at: number;
}

/** What each person tells the others about themselves, on the `state` topic. */
export interface Presence {
  mic: boolean;
  cam: boolean;
  hand: boolean;
}

/** Minutes and seconds since the call began, like 01:03. */
export function clock(at: number, startedAt: number): string {
  const s = Math.max(0, Math.floor((at - startedAt) / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** A meeting's code, like `bcd-fghj-kmn`. */
export const MEETING_ID = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
