import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/**
 * One SQLite file, shared by the web server and the notetaker process. WAL
 * lets both use it at once.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  host_id TEXT NOT NULL,
  access TEXT NOT NULL,
  apps TEXT NOT NULL,
  language TEXT,
  status TEXT NOT NULL,
  room_id TEXT,
  scheduled_at INTEGER,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  listening INTEGER NOT NULL DEFAULT 1,
  recap TEXT NOT NULL DEFAULT 'none',
  notes TEXT,
  followup TEXT
);
CREATE INDEX IF NOT EXISTS meetings_status ON meetings(status);
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  key_id TEXT,
  screen_key_id TEXT,
  cam_key_id TEXT,
  connection_id TEXT,
  created_at INTEGER NOT NULL,
  joined_at INTEGER
);
CREATE INDEX IF NOT EXISTS people_meeting ON people(meeting_id);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS segments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  end_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS segments_meeting ON segments(meeting_id, at);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  at INTEGER NOT NULL,
  said_by TEXT,
  quote TEXT,
  source_url TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cards_meeting ON cards(meeting_id, at);
CREATE TABLE IF NOT EXISTS chat (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_meeting ON chat(meeting_id, at);
CREATE TABLE IF NOT EXISTS handoffs (
  code TEXT PRIMARY KEY,
  hash TEXT,
  person_id TEXT REFERENCES people(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
`;

const store = globalThis as unknown as { conciergeDb?: DatabaseSync };

export function db(): DatabaseSync {
  if (store.conciergeDb) return store.conciergeDb;
  const file = resolve(/*turbopackIgnore: true*/ process.env.CONCIERGE_DB ?? "data/concierge.db");
  mkdirSync(dirname(file), { recursive: true });
  const handle = new DatabaseSync(file);
  handle.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  handle.exec(SCHEMA);
  store.conciergeDb = handle;
  return handle;
}

export function one<T>(sql: string, ...args: SQLInputValue[]): T | null {
  return (db().prepare(sql).get(...args) as T | undefined) ?? null;
}

export function many<T>(sql: string, ...args: SQLInputValue[]): T[] {
  return db().prepare(sql).all(...args) as T[];
}

export function run(sql: string, ...args: SQLInputValue[]) {
  return db().prepare(sql).run(...args);
}
