"use client";

import { MonitorSmartphone, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { apiPost, messageOf } from "@/lib/client/api";
import { Button, LinkButton } from "./ui";

const never = () => () => {};
const readCall = () => {
  try {
    return localStorage.getItem("cg_call");
  } catch {
    return null;
  }
};

export function Handoff({
  code,
  kind,
  offer,
}: {
  code: string;
  /** `give`: a screen is waiting for this device's call. `take`: another device offers one. */
  kind: "give" | "take" | "expired";
  offer: { title: string; name: string } | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stored = useSyncExternalStore(never, readCall, () => null);
  const mine = stored ? (JSON.parse(stored) as { id: string; title?: string }) : null;

  async function go(body: object, then: (r: { meetingId?: string }) => void) {
    setBusy(true);
    setError(null);
    try {
      then(await apiPost<{ meetingId?: string }>(`/api/handoff/${code}`, body));
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  const problem = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  const home = (
    <div className="row">
      <LinkButton href="/" tone="soft">
        Back to home
      </LinkButton>
    </div>
  );

  if (kind === "expired") {
    return (
      <>
        <h1 className="title">This code has expired</h1>
        <p>Codes work once, for ten minutes. Get a new one on the other device and scan it again.</p>
        {home}
      </>
    );
  }
  if (kind === "take") {
    return (
      <>
        <h1 className="title">Carry on here</h1>
        <p>
          Join {offer!.title} on this device as {offer!.name}. The other device drops out.
        </p>
        <div className="row">
          <Button icon={<Video />} busy={busy} onClick={() => void go({ take: true }, (r) => router.replace(`/${r.meetingId}?go=1`))}>
            Continue here
          </Button>
        </div>
        {problem}
      </>
    );
  }
  if (sent) {
    return (
      <>
        <h1 className="title">It&apos;s on its way</h1>
        <p>Your call opens on the other screen in a few seconds. You can close this page.</p>
      </>
    );
  }
  if (!mine) {
    return (
      <>
        <h1 className="title">No call to move</h1>
        <p>You&apos;re not in a call in this browser. Join one first, then scan the code again.</p>
        {home}
      </>
    );
  }
  return (
    <>
      <h1 className="title">Move your call?</h1>
      <p>{mine.title ?? "Your call"} will carry on at the screen you scanned, and leave this device.</p>
      <div className="row">
        <Button icon={<MonitorSmartphone />} busy={busy} onClick={() => void go({ give: mine.id }, () => setSent(true))}>
          Move it there
        </Button>
      </div>
      {problem}
    </>
  );
}
