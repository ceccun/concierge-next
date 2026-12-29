import type { Metadata } from "next";
import { Handoff } from "@/components/Handoff";
import { Shell } from "@/components/Shell";
import { getHandoff, getMeeting, getPerson } from "@/lib/server/store";

export const metadata: Metadata = { title: "Move a call", robots: { index: false } };

/** Where a scanned code lands. Nothing moves until someone presses the button. */
export default async function Page({ params }: PageProps<"/h/[code]">) {
  const { code } = await params;
  const handoff = getHandoff(code);
  const person = handoff && !handoff.hash && handoff.person_id ? getPerson(handoff.person_id) : undefined;
  const meeting = person && getMeeting(person.meeting_id);
  return (
    <Shell single>
      <Handoff
        code={code}
        kind={!handoff ? "expired" : handoff.hash ? "give" : meeting ? "take" : "expired"}
        offer={person && meeting ? { title: meeting.title, name: person.name } : null}
      />
    </Shell>
  );
}
