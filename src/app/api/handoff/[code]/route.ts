import { cookies } from "next/headers";
import { z } from "zod";
import { HttpError, readBody, requireMember, route, signIn } from "@/lib/server/http";
import { getHandoff, getPerson, giveHandoff, hash, takeHandoff } from "@/lib/server/store";

const expired = () => new HttpError(410, "expired", "This code has expired. Get a new one and scan it again.");

/** The waiting screen checks whether a phone has sent it a call, and collects it. */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/handoff/[code]">) => {
  const { code } = await ctx.params;
  const handoff = getHandoff(code);
  if (!handoff) throw expired();
  const secret = (await cookies()).get("cg_screen")?.value;
  if (!handoff.hash || !secret || hash(secret) !== handoff.hash) {
    throw new HttpError(403, "not_yours", "This code belongs to another screen.");
  }
  const person = handoff.person_id ? getPerson(handoff.person_id) : null;
  if (!person) return Response.json({ meetingId: null });
  if (!takeHandoff(code)) throw expired();
  await signIn(person);
  return Response.json({ meetingId: person.meeting_id });
});

const Body = z.union([z.object({ give: z.string() }), z.object({ take: z.literal(true) })]);

/**
 * From the device that scanned the code. `give` sends its call to the waiting
 * screen; `take` picks up a call that another device offered.
 */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/handoff/[code]">) => {
  const { code } = await ctx.params;
  const body = await readBody(req, Body);
  const handoff = getHandoff(code);
  if (!handoff) throw expired();
  if ("give" in body) {
    const { me } = await requireMember(body.give);
    if (!handoff.hash || !giveHandoff(code, me.id)) throw expired();
    return Response.json({ ok: true });
  }
  const person = !handoff.hash && handoff.person_id ? getPerson(handoff.person_id) : null;
  if (!person || !takeHandoff(code)) throw expired();
  await signIn(person);
  return Response.json({ meetingId: person.meeting_id });
});
