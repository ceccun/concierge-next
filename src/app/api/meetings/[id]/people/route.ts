import { z } from "zod";
import { announceSoon, disconnectPerson } from "@/lib/server/droidhub";
import { HttpError, readBody, requireHost, requireMember, route } from "@/lib/server/http";
import { getPerson, lobby, roster, setPersonStatus } from "@/lib/server/store";

/** Who's allowed in the call, and for the host, who's waiting. */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]/people">) => {
  const { id } = await ctx.params;
  const { me } = await requireMember(id);
  return Response.json({ people: roster(id), lobby: me.role === "host" ? lobby(id) : [] });
});

const Body = z.object({ personId: z.string(), action: z.enum(["admit", "deny", "mute", "remove"]) });

/** What a host can do to someone. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/people">) => {
  const { id } = await ctx.params;
  const { personId, action } = await readBody(req, Body);
  const { meeting, me } = await requireHost(id);
  const person = getPerson(personId);
  if (!person || person.meeting_id !== id || person.id === me.id) {
    throw new HttpError(404, "not_found", "That person isn't in this call.");
  }
  if (action === "mute") {
    announceSoon(meeting, "control", { type: "mute" }, [person.id]);
  } else if (action === "remove") {
    setPersonStatus(person.id, "removed");
    await disconnectPerson(person);
  } else if (person.status === "waiting") {
    setPersonStatus(person.id, action === "admit" ? "in" : "denied");
  }
  return Response.json({ people: roster(id), lobby: lobby(id) });
});
