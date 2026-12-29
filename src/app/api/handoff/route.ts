import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cookieOptions, limit, route } from "@/lib/server/http";
import { createHandoff, hash } from "@/lib/server/store";

/** A screen with no call shows a code, ready to receive one from a phone. */
export const POST = route(async () => {
  const from = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  limit(`handoff:${from}`, 60, 600_000);
  const secret = randomBytes(24).toString("base64url");
  const { code, expires_at } = createHandoff({ secretHash: hash(secret) });
  // Only this browser may collect the call: seeing the code isn't enough.
  (await cookies()).set("cg_screen", secret, { ...cookieOptions, maxAge: 900 });
  return Response.json({ code, expiresAt: expires_at });
});
