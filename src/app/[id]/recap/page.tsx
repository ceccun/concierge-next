import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Recap } from "@/components/Recap";
import { Shell } from "@/components/Shell";
import { LinkButton } from "@/components/ui";
import { whoIs } from "@/lib/server/http";
import { attendees, cardsOf, getMeeting, meetingInfo, notesOf, segmentsOf } from "@/lib/server/store";
import { MEETING_ID } from "@/lib/shared";

export const metadata: Metadata = { title: "Recap", robots: { index: false } };

export default async function Page({ params }: PageProps<"/[id]/recap">) {
  const { id } = await params;
  const meeting = MEETING_ID.test(id) ? getMeeting(id) : undefined;
  if (!meeting) notFound();
  if ((await whoIs(id))?.status !== "in") {
    return (
      <Shell single>
        <h1 className="title">This recap is private</h1>
        <p>Only people who were in the call can read it, on a device they joined from.</p>
        <div className="row">
          <LinkButton href="/">Back to home</LinkButton>
        </div>
      </Shell>
    );
  }
  if (meeting.status !== "ended") redirect(`/${id}`);
  return (
    <Recap
      meeting={meetingInfo(meeting)}
      people={attendees(id)}
      notes={notesOf(meeting)}
      followup={meeting.followup}
      cards={cardsOf(id)}
      segments={segmentsOf(id)}
    />
  );
}
