import { z } from "zod";
import { announceSoon } from "@/lib/server/droidhub";
import { HttpError, limit, meetingOr404, nameField, readBody, rememberName, route, signIn, whoIs } from "@/lib/server/http";
import { addGuest, getPerson, renamePerson, setPersonStatus, toMe } from "@/lib/server/store";

const Body = z.object({ name: nameField });

/** Asks to be in a call: let in at once, or put in the lobby if the host approves people. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/join">) => {
  const { id } = await ctx.params;
  const { name } = await readBody(req, Body);
  const meeting = meetingOr404(id);
  if (meeting.status === "ended") throw new HttpError(410, "ended", "This call has ended.");
  limit(`join:${id}`, 120, 60_000);

  let me = await whoIs(id);
  if (me?.status === "removed") throw new HttpError(403, "removed", "The host removed you from this call.");
  if (me) {
    if (me.name !== name) renamePerson(me.id, name);
    // Someone turned away may ask once more.
    if (me.status === "denied") setPersonStatus(me.id, "waiting");
    me = getPerson(me.id)!;
  } else {
    me = addGuest(id, name, meeting.access === "open" ? "in" : "waiting");
    await signIn(me);
  }
  await rememberName(name);
  if (me.status === "waiting") announceSoon(meeting, "lobby", {}, [meeting.host_id]);
  return Response.json({ me: toMe(me) });
});
