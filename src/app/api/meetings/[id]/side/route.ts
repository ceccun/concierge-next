import { z } from "zod";
import { connectSide } from "@/lib/server/droidhub";
import { HttpError, limit, readBody, requireMember, route } from "@/lib/server/http";
import { appsOf } from "@/lib/server/store";

const Body = z.object({ kind: z.enum(["cam", "screen"]) });

/** A key for a second video: a shared screen, or a camera turned on after joining. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/side">) => {
  const { id } = await ctx.params;
  const { kind } = await readBody(req, Body);
  const { meeting, me } = await requireMember(id);
  if (kind === "screen" && !appsOf(meeting).includes("screen")) {
    throw new HttpError(403, "not_allowed", "The host turned screen sharing off for this call.");
  }
  limit(`side:${me.id}`, 20, 60_000);
  return Response.json(await connectSide(meeting, me, kind));
});
