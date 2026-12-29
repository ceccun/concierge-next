"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDown, SendHorizontal } from "lucide-react";
import { apiStream, messageOf } from "@/lib/client/api";
import { CARD_KINDS, clock, type Card, type Segment } from "@/lib/shared";
import { Button } from "./ui";

/** A question only this person asked, and its answer. */
export interface Answer {
  id: string;
  question: string;
  text: string;
  at: number;
  busy: boolean;
  error: string | null;
}

export function useAsk(meetingId: string) {
  const [answers, setAnswers] = useState<Answer[]>([]);
  async function ask(question: string) {
    const id = crypto.randomUUID();
    const change = (c: Partial<Answer>) => setAnswers((all) => all.map((a) => (a.id === id ? { ...a, ...c } : a)));
    setAnswers((all) => [...all, { id, question, text: "", at: Date.now(), busy: true, error: null }]);
    try {
      await apiStream(`/api/meetings/${meetingId}/ask`, { question }, (text) => change({ text }));
      change({ busy: false });
    } catch (err) {
      change({ busy: false, error: messageOf(err) });
    }
  }
  return { answers, ask };
}

type Entry = { type: "card"; at: number; card: Card } | { type: "answer"; at: number; answer: Answer };

/**
 * What's happening: cards in the order things came up, newest at the bottom.
 * Opening one shows what was actually said around it, for anyone who missed
 * or misheard it.
 */
export function Timeline({
  cards,
  segments,
  answers,
  startedAt,
  joinedAt,
  live,
  empty,
}: {
  cards: Card[];
  segments: Segment[];
  answers: Answer[];
  startedAt: number;
  /** When this person came in, to mark what they missed. */
  joinedAt?: number;
  /** Open at the newest card, and keep up with it. */
  live: boolean;
  empty: string;
}) {
  const entries = useMemo(() => {
    const all: Entry[] = [
      ...cards.map((card): Entry => ({ type: "card", at: card.at, card })),
      ...answers.map((answer): Entry => ({ type: "answer", at: answer.at, answer })),
    ];
    return all.sort((a, b) => a.at - b.at);
  }, [cards, answers]);

  const { list, content, unseen, hold, toEnd } = useFollow(entries.length, live, answers.length);
  const late = joinedAt !== undefined && joinedAt - startedAt > 20_000 && entries.length > 0 && entries[0].at < joinedAt;
  const firstSeen = late ? entries.findIndex((e) => e.at >= joinedAt) : -1;
  const joinedLine = <p className="joined-line">You joined here</p>;

  return (
    <div className="timeline-wrap">
      <div className="timeline" ref={list} tabIndex={0} role="log" aria-label="What's happening">
        <div ref={content}>
          {entries.length === 0 && <p className="empty">{empty}</p>}
          {entries.map((entry, i) => (
            <div key={entry.type === "card" ? entry.card.id : entry.answer.id} className="entry">
              {i === firstSeen && joinedLine}
              {entry.type === "card" ? (
                <TimelineCard card={entry.card} segments={segments} startedAt={startedAt} onOpen={hold} />
              ) : (
                <AnswerCard answer={entry.answer} startedAt={live ? startedAt : null} />
              )}
            </div>
          ))}
          {late && firstSeen === -1 && joinedLine}
        </div>
      </div>
      {unseen > 0 && (
        <button type="button" className="unseen" onClick={toEnd}>
          <ArrowDown /> {unseen} new
        </button>
      )}
    </div>
  );
}

/**
 * Keeps the newest entry in view while the reader is at the bottom. If they've
 * scrolled up it leaves them be, and counts what has come in since.
 */
function useFollow(count: number, live: boolean, asked: number) {
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(live);
  const [atEnd, setAtEnd] = useState(live);
  const [seen, setSeen] = useState(count);
  if (atEnd && seen !== count) setSeen(count);

  useEffect(() => {
    const el = list.current!;
    let last = el.scrollTop;
    const onScroll = () => {
      // Only scrolling up lets go: on the way down it may still be catching up.
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) following.current = true;
      else if (el.scrollTop < last) following.current = false;
      last = el.scrollTop;
      setAtEnd(following.current);
    };
    // Also catches an answer growing as it's written.
    const grown = new ResizeObserver(() => following.current && el.scrollTo({ top: el.scrollHeight }));
    el.addEventListener("scroll", onScroll, { passive: true });
    grown.observe(content.current!);
    grown.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      grown.disconnect();
    };
  }, []);

  const toEnd = () => {
    following.current = true;
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  };
  // Your own question always comes into view.
  useEffect(() => {
    if (asked) toEnd();
  }, [asked]);

  return { list, content, unseen: atEnd ? 0 : count - seen, toEnd, hold: () => (following.current = false) };
}

function TimelineCard({
  card,
  segments,
  startedAt,
  onOpen,
}: {
  card: Card;
  segments: Segment[];
  startedAt: number;
  /** Called before the card grows, so the list doesn't jump away from it. */
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const around = open ? segments.filter((s) => s.at > card.at - 20_000 && s.at < card.at + 15_000) : [];
  return (
    <>
      <p className="stamp">
        <time>{clock(card.at, startedAt)}</time> – {CARD_KINDS[card.kind]}
      </p>
      <article className={`tcard tcard-${card.kind}`}>
        <h3>
          {card.sourceUrl && (
            <a href={card.sourceUrl} target="_blank" rel="noreferrer" className="wiki" title="Read more on Wikipedia">
              W
            </a>
          )}
          {card.title}
        </h3>
        <p>{card.body}</p>
        {card.quote && (
          <button
            type="button"
            className="said"
            aria-expanded={open}
            onClick={() => {
              onOpen();
              setOpen(!open);
            }}
          >
            {open ? "Hide what was said" : card.saidBy ? `From what ${card.saidBy} said` : "What was said"}
          </button>
        )}
        {open && (
          <blockquote>
            {around.length ? (
              around.map((s) => (
                <p key={s.id} className={s.at === card.at ? "said-here" : ""}>
                  <b>{s.name}</b> {s.text}
                </p>
              ))
            ) : (
              <p>{card.quote}</p>
            )}
          </blockquote>
        )}
      </article>
    </>
  );
}

function AnswerCard({ answer, startedAt }: { answer: Answer; startedAt: number | null }) {
  return (
    <>
      <p className="stamp">
        {startedAt !== null && (
          <>
            <time>{clock(answer.at, startedAt)}</time> –{" "}
          </>
        )}
        Only you can see this
      </p>
      <article className="tcard tcard-answer" aria-busy={answer.busy}>
        <h3>{answer.question}</h3>
        {answer.error ? <p className="error">{answer.error}</p> : <p className="answer">{answer.text || "Thinking…"}</p>}
      </article>
    </>
  );
}

/** Ask Concierge, privately. */
export function AskBox({ onAsk, live }: { onAsk: (question: string) => void; live: boolean }) {
  const [text, setText] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    onAsk(text.trim());
    setText("");
  }
  const ideas = live ? ["What did I miss?", "Explain the last bit simply"] : ["What did we agree?", "What do I need to do?"];
  return (
    <form className="ask" onSubmit={submit}>
      <div className="ideas">
        {ideas.map((q) => (
          <button key={q} type="button" onClick={() => onAsk(q)}>
            {q}
          </button>
        ))}
      </div>
      <div className="ask-row">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about this call" aria-label="Ask about this call" maxLength={1000} />
        <Button type="submit" tone="bare" title="Ask" icon={<SendHorizontal />} disabled={!text.trim()} />
      </div>
    </form>
  );
}

/** Everything said, oldest first, following along while you're at the bottom. */
export function Transcript({ segments, startedAt, empty }: { segments: Segment[]; startedAt: number; empty: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    const el = ref.current!;
    if (following.current) el.scrollTop = el.scrollHeight;
  }, [segments.length]);
  return (
    <div
      className="timeline transcript"
      ref={ref}
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
    >
      {segments.length === 0 && <p className="empty">{empty}</p>}
      {segments.map((s, i) => (
        <div key={s.id} className="line">
          {segments[i - 1]?.personId !== s.personId && (
            <p className="stamp">
              <time>{clock(s.at, startedAt)}</time> – {s.name}
            </p>
          )}
          <p>{s.text}</p>
        </div>
      ))}
    </div>
  );
}
