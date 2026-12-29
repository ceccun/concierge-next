"use client";

import { Copy, House } from "lucide-react";
import { useState } from "react";
import type { Card, MeetingInfo, Notes, Segment } from "@/lib/shared";
import { NotesView, notesMarkdown } from "./NotesView";
import { AskBox, Timeline, Transcript, useAsk } from "./Timeline";
import { CopyButton, LinkButton, RefreshWhile, Spinner, useLocalText } from "./ui";

export function Recap({
  meeting,
  people,
  notes,
  followup,
  cards,
  segments,
}: {
  meeting: MeetingInfo;
  people: string[];
  notes: Notes | null;
  followup: string | null;
  cards: Card[];
  segments: Segment[];
}) {
  const [view, setView] = useState<"cards" | "words">("cards");
  const { answers, ask } = useAsk(meeting.id);
  const startedAt = meeting.startedAt ?? meeting.endedAt!;
  const minutes = Math.max(1, Math.round((meeting.endedAt! - startedAt) / 60_000));
  const date = useLocalText(() => new Date(startedAt).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" }));
  const title = notes?.title ?? meeting.title;
  const writing = meeting.recap === "writing";

  return (
    <main className="recap">
      <RefreshWhile when={writing} everyMs={2500} />
      <div className="recap-head">
        <div>
          <h1 className="title">{title}</h1>
          <p>
            {date} · {minutes} {minutes === 1 ? "minute" : "minutes"}
            {people.length > 0 && ` · ${people.join(", ")}`}
          </p>
        </div>
        <div className="row">
          {notes && (
            <CopyButton tone="solid" icon={<Copy />} text={() => notesMarkdown(title, date, people, notes)}>
              Copy notes
            </CopyButton>
          )}
          <LinkButton href="/" tone="soft" icon={<House />} title="Home" />
        </div>
      </div>
      <div className="recap-columns">
        <div className="recap-main">
          <section className="sheet">
            {writing && (
              <p className="waiting" role="status">
                <Spinner /> Concierge is writing this up. It usually takes under half a minute.
              </p>
            )}
            {!writing && meeting.recap === "failed" && (
              <p className="error">Concierge couldn&apos;t finish the write-up. {notes ? "These are the notes from during the call." : "Everything said is still here."}</p>
            )}
            {!writing && notes && <NotesView notes={notes} />}
            {!writing && !notes && meeting.recap !== "failed" && (
              <p>There&apos;s nothing to write up: Concierge didn&apos;t hear anything on this call.</p>
            )}
          </section>
          {!writing && followup && (
            <section className="sheet">
              <div className="sheet-head">
                <h2>Follow-up email</h2>
                <CopyButton icon={<Copy />} text={() => followup}>
                  Copy
                </CopyButton>
              </div>
              <p className="followup">{followup}</p>
            </section>
          )}
        </div>
        <aside className="panel" aria-label="What happened">
          <header>
            <h2>What happened</h2>
          </header>
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={view === "cards"} onClick={() => setView("cards")}>
              Highlights
            </button>
            <button type="button" role="tab" aria-selected={view === "words"} onClick={() => setView("words")}>
              Everything said
            </button>
          </div>
          {view === "cards" ? (
            <Timeline cards={cards} segments={segments} answers={answers} startedAt={startedAt} live={false} empty="No cards came out of this call." />
          ) : (
            <Transcript segments={segments} startedAt={startedAt} empty="Nothing was said." />
          )}
          {meeting.aiAvailable && meeting.apps.includes("ask") && segments.length > 0 && (
            <AskBox
              live={false}
              onAsk={(q) => {
                setView("cards");
                void ask(q);
              }}
            />
          )}
        </aside>
      </div>
    </main>
  );
}
