"use client";

import {
  ArrowLeft,
  CalendarClock,
  CalendarPlus,
  ChevronDown,
  CircleUserRound,
  Copy,
  LayoutGrid,
  Lock,
  LockOpen,
  Minus,
  MonitorSmartphone,
  Plus,
  Sparkles,
  TimerOff,
  Type,
  Video,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ALL_APPS, APPS, type Access, type AppId, type MeetingInfo } from "@/lib/shared";
import { apiPost, messageOf } from "@/lib/client/api";
import { Button, CopyButton, Field, LinkButton, Switch, useLocalText } from "./ui";

/** Tomorrow at ten, in the form a datetime-local input wants. */
function tomorrowAtTen(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function NewCall({ name: known, later }: { name: string; later: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(known);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const suggested = useLocalText(tomorrowAtTen);
  const when = picked ?? suggested;
  const [access, setAccess] = useState<Access>("open");
  const [apps, setApps] = useState<AppId[]>(ALL_APPS);
  const [showApps, setShowApps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scheduled, setScheduled] = useState<MeetingInfo | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { meeting } = await apiPost<{ meeting: MeetingInfo }>("/api/meetings", {
        name,
        title: title || undefined,
        access,
        apps,
        language: navigator.language.slice(0, 2).toLowerCase(),
        scheduledAt: later ? new Date(when).getTime() : undefined,
      });
      if (later) setScheduled(meeting);
      else return router.push(`/${meeting.id}?go=1`);
    } catch (err) {
      setError(messageOf(err));
    }
    setBusy(false);
  }

  if (scheduled) return <Scheduled meeting={scheduled} />;

  return (
    <>
      <form className="col-main" onSubmit={submit}>
        <h1 className="title">{later ? "Schedule a call" : "Before you start"}</h1>
        <p>
          {later
            ? "Pick a time and you'll get a link to send people."
            : "You need to provide some information before you start your call."}
        </p>
        <div className="stack">
          <Field icon={<CircleUserRound />} label="Your name">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
              maxLength={60}
              required
            />
          </Field>
          {later && (
            <>
              <Field icon={<Type />} label="What the call is about">
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What's it about?" maxLength={100} />
              </Field>
              <Field icon={<CalendarClock />} label="When">
                <input
                  type="datetime-local"
                  value={when}
                  onChange={(e) => setPicked(e.target.value)}
                  required
                />
              </Field>
            </>
          )}
          <Field icon={access === "open" ? <LockOpen /> : <Lock />} label="Who can join" end={<ChevronDown />}>
            <select value={access} onChange={(e) => setAccess(e.target.value as Access)}>
              <option value="open">Anyone can join</option>
              <option value="ask">I let people in</option>
            </select>
          </Field>
          <div className={`apps ${showApps ? "apps-open" : ""}`}>
            <button type="button" className="field" aria-expanded={showApps} onClick={() => setShowApps(!showApps)}>
              <span className="field-icon">
                <LayoutGrid />
              </span>
              <span className="field-text">
                {apps.length} {apps.length === 1 ? "app" : "apps"} allowed
              </span>
              <span className="field-end">{showApps ? <Minus /> : <Plus />}</span>
            </button>
            {showApps && (
              <div className="apps-list">
                {APPS.map((app) => (
                  <Switch
                    key={app.id}
                    label={app.name}
                    about={app.about}
                    on={apps.includes(app.id)}
                    onChange={(on) => setApps(ALL_APPS.filter((a) => (a === app.id ? on : apps.includes(a))))}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row row-ends row-main">
          <LinkButton href="/" tone="bare" title="Back" icon={<ArrowLeft />} />
          <Button type="submit" busy={busy} icon={later ? <CalendarPlus /> : <Video />}>
            {later ? "Schedule" : "Start"}
          </Button>
        </div>
      </form>
      <aside className="col-side col-points">
        <Point icon={<Sparkles />} title="Never lose the thread">
          Concierge listens and posts what&apos;s happening, explains new words, and writes the notes.
        </Point>
        <Point icon={<MonitorSmartphone />} title="Switch easily">
          Transfer your calls to and from your smartphone without having to leave.
        </Point>
        <Point icon={<TimerOff />} title="No time limit">
          Stay connected for as long as you want without interruptions.
        </Point>
      </aside>
    </>
  );
}

const Point = ({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) => (
  <div className="point">
    <h2>
      {icon} {title}
    </h2>
    <p>{children}</p>
  </div>
);

function Scheduled({ meeting }: { meeting: MeetingInfo }) {
  const link = `${location.origin}/${meeting.id}`;
  const at = new Date(meeting.scheduledAt!);

  function addToCalendar() {
    const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
    const safe = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`);
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Concierge//EN",
      "BEGIN:VEVENT",
      `UID:${meeting.id}@concierge`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(at)}`,
      `DTEND:${stamp(new Date(at.getTime() + 30 * 60_000))}`,
      `SUMMARY:${safe(meeting.title)}`,
      `DESCRIPTION:Join: ${link}`,
      `URL:${link}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${meeting.id}.ics` });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="col-main">
      <h1 className="title">You&apos;re all set</h1>
      <p>
        {meeting.title}, {at.toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}.
        Send this link to anyone you want there.
      </p>
      <p className="link-box">{link}</p>
      <div className="row">
        <CopyButton tone="solid" icon={<Copy />} text={() => link}>
          Copy link
        </CopyButton>
        <Button tone="soft" icon={<CalendarPlus />} onClick={addToCalendar}>
          Add to calendar
        </Button>
      </div>
      <div className="row">
        <LinkButton href="/" tone="bare" title="Back" icon={<ArrowLeft />} />
      </div>
    </section>
  );
}
