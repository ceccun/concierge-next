import { z } from "zod";
import { announceSoon } from "@/lib/server/droidhub";
import { HttpError, limit, readBody, requireMember, route } from "@/lib/server/http";
import { addChat, appsOf } from "@/lib/server/store";

const Body = z.object({ text: z.string().trim().min(1).max(2000, "Keep messages under 2,000 characters.") });

/** Sends a message to everyone, and keeps it for people who join later. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/chat">) => {
  const { id } = await ctx.params;
  const { text } = await readBody(req, Body);
  const { meeting, me } = await requireMember(id);
  if (!appsOf(meeting).includes("chat")) throw new HttpError(403, "not_allowed", "The host turned chat off for this call.");
  limit(`chat:${me.id}`, 30, 30_000);
  const message = addChat(id, me, text);
  announceSoon(meeting, "chat", message);
  return Response.json({ message });
});
