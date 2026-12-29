import { requireMember, route } from "@/lib/server/http";
import { cardsOf, chatOf, meetingInfo, notesOf, segmentsOf } from "@/lib/server/store";

/** Everything said and made so far: what a page needs when it opens or reconnects. */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]/timeline">) => {
  const { id } = await ctx.params;
  const { meeting } = await requireMember(id);
  return Response.json({
    meeting: meetingInfo(meeting),
    cards: cardsOf(id),
    segments: segmentsOf(id),
    chat: chatOf(id),
    notes: notesOf(meeting),
    followup: meeting.followup,
  });
});
