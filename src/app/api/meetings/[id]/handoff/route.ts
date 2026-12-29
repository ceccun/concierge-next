import { requireMember, route } from "@/lib/server/http";
import { createHandoff } from "@/lib/server/store";

/** A one-time code that moves the caller's place in this call to another device. */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/meetings/[id]/handoff">) => {
  const { id } = await ctx.params;
  const { me } = await requireMember(id);
  const { code, expires_at } = createHandoff({ personId: me.id });
  return Response.json({ code, expiresAt: expires_at });
});
