import { z } from "zod";
import { announceSoon } from "@/lib/server/droidhub";
import { readBody, requireHost, route } from "@/lib/server/http";
import { getMeeting, meetingInfo, setListening } from "@/lib/server/store";

const Body = z.object({ on: z.boolean() });

/** The host switches the notetaker on or off. It leaves the call within a second or two. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/listening">) => {
  const { id } = await ctx.params;
  const { on } = await readBody(req, Body);
  await requireHost(id);
  setListening(id, on);
  const meeting = getMeeting(id)!;
  const info = meetingInfo(meeting);
  announceSoon(meeting, "meeting", info);
  return Response.json({ meeting: info });
});
