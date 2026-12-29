import { z } from "zod";
import { announceSoon, connectPerson } from "@/lib/server/droidhub";
import { HttpError, limit, readBody, requireMember, route } from "@/lib/server/http";

const Body = z.object({ camera: z.boolean() });

/** The key that lets this browser into the call. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/connect">) => {
  const { id } = await ctx.params;
  const { camera } = await readBody(req, Body);
  const { meeting, me } = await requireMember(id);
  if (meeting.status === "ended") throw new HttpError(410, "ended", "This call has ended.");
  limit(`connect:${me.id}`, 20, 60_000);
  const info = await connectPerson(meeting, me, camera);
  announceSoon({ ...meeting, room_id: info.roomId }, "roster", {});
  return Response.json(info);
});
