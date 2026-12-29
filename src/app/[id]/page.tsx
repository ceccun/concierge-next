import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Meeting } from "@/components/Meeting";
import { whoIs } from "@/lib/server/http";
import { knownName } from "@/lib/server/name";
import { getMeeting, meetingInfo, toMe } from "@/lib/server/store";
import { MEETING_ID } from "@/lib/shared";

const find = (id: string) => (MEETING_ID.test(id) ? getMeeting(id) : undefined);

export async function generateMetadata({ params }: PageProps<"/[id]">): Promise<Metadata> {
  const meeting = find((await params).id);
  return { title: meeting?.title ?? "No call here", robots: { index: false } };
}

export default async function Page({ params, searchParams }: PageProps<"/[id]">) {
  const { id } = await params;
  const meeting = find(id);
  if (!meeting) notFound();
  const me = await whoIs(id);
  return (
    <Meeting
      meeting={meetingInfo(meeting)}
      me={me ? toMe(me) : null}
      name={(await knownName()) ?? ""}
      go={(await searchParams).go !== undefined}
    />
  );
}
