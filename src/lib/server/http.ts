import { DroidHubError } from "@droidhub/sdk";
import { cookies } from "next/headers";
import { z } from "zod";
import { MEETING_ID } from "../shared";
import { getMeeting, newSession, personBySecret, type MeetingRow, type PersonRow } from "./store";

/** Errors, sign-in cookies and input checks for the API routes. */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const DROIDHUB_MESSAGES: Record<string, string> = {
  too_many_rooms: "Too many calls are running at once on this DroidHub plan.",
  too_many_connections: "Too many people are connected at once on this DroidHub plan.",
  room_full: "This call is full.",
  usage_limit_reached: "This month's free DroidHub minutes have run out.",
  spend_cap_reached: "This month's DroidHub spend cap has been reached.",
};

/** Wraps a route so that every failure comes back as { error: { code, message } }. */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.status, err.code, err.message);
      if (err instanceof z.ZodError) return fail(400, "invalid_request", err.issues[0]?.message ?? "Check what you entered.");
      if (err instanceof DroidHubError) {
        console.error("DroidHub:", err.code, err.message, err.requestId ?? "");
        return fail(502, err.code, DROIDHUB_MESSAGES[err.code] ?? "The call service didn't respond as expected. Try again.");
      }
      console.error(err);
      return fail(500, "internal", "Something went wrong on our side. Try again.");
    }
  };
}

const fail = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

export async function readBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "invalid_request", "Send JSON.");
  }
  return schema.parse(json);
}

export const nameField = z
  .string()
  .transform((s) => s.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1, "Enter your name.").max(60, "Use a shorter name."));

export function meetingOr404(id: string): MeetingRow {
  const m = MEETING_ID.test(id) ? getMeeting(id) : null;
  if (!m) throw new HttpError(404, "not_found", "There's no call at this link.");
  return m;
}

/* -------------------------------------------------------------- sign-in */

const MONTH = 60 * 60 * 24 * 30;
export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: MONTH,
} as const;

/** Each call has its own cookie: being in one says nothing about another. */
const cookieFor = (meetingId: string) => `cg_${meetingId.replaceAll("-", "")}`;

export async function signIn(person: PersonRow): Promise<void> {
  (await cookies()).set(cookieFor(person.meeting_id), newSession(person.id), cookieOptions);
}

/** Remembers a name for next time. Pages read it, so it isn't httpOnly. */
export async function rememberName(name: string): Promise<void> {
  (await cookies()).set("cg_name", encodeURIComponent(name), { ...cookieOptions, httpOnly: false, maxAge: MONTH * 12 });
}

export async function whoIs(meetingId: string): Promise<PersonRow | null> {
  const secret = (await cookies()).get(cookieFor(meetingId))?.value;
  const person = secret ? personBySecret(secret) : null;
  return person?.meeting_id === meetingId ? person : null;
}

/** The caller, if they've been let into this call. */
export async function requireMember(id: string): Promise<{ meeting: MeetingRow; me: PersonRow }> {
  const meeting = meetingOr404(id);
  const me = await whoIs(id);
  if (!me || me.status !== "in") throw new HttpError(403, "not_in_call", "You're not in this call.");
  return { meeting, me };
}

export async function requireHost(id: string) {
  const found = await requireMember(id);
  if (found.me.role !== "host") throw new HttpError(403, "host_only", "Only the host can do that.");
  return found;
}

/* ----------------------------------------------------------- rate limits */

const hits = new Map<string, number[]>();

/** At most `max` calls per `windowMs` for one key, counted in this process. */
export function limit(key: string, max: number, windowMs: number): void {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
  if (recent.length >= max) throw new HttpError(429, "slow_down", "That's a lot at once. Wait a moment and try again.");
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (v.at(-1)! < now - 3_600_000) hits.delete(k);
}
