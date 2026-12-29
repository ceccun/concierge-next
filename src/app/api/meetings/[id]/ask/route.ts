import { z } from "zod";
import { HttpError, limit, readBody, requireMember, route } from "@/lib/server/http";
import { streamAnswer } from "@/lib/server/openrouter";
import { askMessages, transcriptText } from "@/lib/server/prompts";
import { aiAvailable, appsOf, segmentsOf } from "@/lib/server/store";

const Body = z.object({ question: z.string().trim().min(1).max(1000, "Ask something shorter.") });

/** Answers one person's question from the transcript, as a stream of plain text. */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/meetings/[id]/ask">) => {
  const { id } = await ctx.params;
  const { question } = await readBody(req, Body);
  const { meeting, me } = await requireMember(id);
  if (!aiAvailable()) throw new HttpError(503, "no_ai", "This server has no OpenRouter key, so Concierge can't answer.");
  if (!appsOf(meeting).includes("ask")) throw new HttpError(403, "not_allowed", "The host turned Ask Concierge off for this call.");
  limit(`ask:${me.id}`, 12, 60_000);
  const startedAt = meeting.started_at ?? meeting.created_at;
  const messages = askMessages({
    title: meeting.title,
    name: me.name,
    joinedAt: me.joined_at,
    startedAt,
    live: meeting.status === "live",
    transcript: transcriptText(segmentsOf(id), startedAt),
    question,
  });
  let answer: ReadableStream<Uint8Array>;
  try {
    answer = await streamAnswer(messages, req.signal);
  } catch (err) {
    console.error("Ask:", err);
    throw new HttpError(502, "ai_failed", "Concierge couldn't answer just now. Try again.");
  }
  return new Response(answer, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
});
