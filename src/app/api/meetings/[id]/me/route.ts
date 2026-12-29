import { meetingOr404, route, whoIs } from "@/lib/server/http";
import { meetingInfo, toMe } from "@/lib/server/store";

/** The call, and where the caller stands in it. */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]/me">) => {
  const { id } = await ctx.params;
  const meeting = meetingOr404(id);
  const me = await whoIs(id);
  return Response.json({ meeting: meetingInfo(meeting), me: me ? toMe(me) : null });
});
