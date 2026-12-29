import { after } from "next/server";
import { announce, closeRoom } from "@/lib/server/droidhub";
import { requireHost, route } from "@/lib/server/http";
import { getMeeting, markEnded, meetingInfo } from "@/lib/server/store";

/** Ends the call for everyone. */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]/end">) => {
  const { id } = await ctx.params;
  const { meeting } = await requireHost(id);
  if (markEnded(id)) {
    after(async () => {
      // Closing the room also gets everyone out, so don't let a slow goodbye hold it up.
      const told = announce(meeting, "meeting", meetingInfo(getMeeting(id)!));
      await Promise.race([told, new Promise((r) => setTimeout(r, 1500))]);
      if (meeting.room_id) await closeRoom(meeting.room_id);
    });
  }
  return Response.json({ meeting: meetingInfo(getMeeting(id)!) });
});
