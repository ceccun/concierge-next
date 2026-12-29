import { headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { roomFor } from "@/lib/server/droidhub";
import { limit, nameField, readBody, rememberName, route, signIn } from "@/lib/server/http";
import { createMeeting, meetingInfo } from "@/lib/server/store";
import { ALL_APPS, type AppId } from "@/lib/shared";

const Body = z.object({
  name: nameField,
  title: z.string().trim().max(100, "Use a shorter title.").optional(),
  access: z.enum(["open", "ask"]).default("open"),
  apps: z.array(z.enum(ALL_APPS as [AppId, ...AppId[]])).optional(),
  language: z.string().regex(/^[a-z]{2}$/).optional(),
  scheduledAt: z.number().int().optional(),
});

/** Starts a call, or schedules one. The caller becomes its host. */
export const POST = route(async (req: Request) => {
  const from = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  limit(`create:${from}`, 30, 3_600_000);
  const body = await readBody(req, Body);
  const { meeting, host } = createMeeting(body);
  await signIn(host);
  await rememberName(body.name);
  // Starting now: have the room ready by the time their camera is.
  if (!body.scheduledAt) after(() => roomFor(meeting).catch((err) => console.error("Couldn't open the room early:", err)));
  return Response.json({ meeting: meetingInfo(meeting) }, { status: 201 });
});
