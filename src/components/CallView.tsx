"use client";

import {
  Captions,
  ChevronUp,
  Ellipsis,
  CaptionsOff,
  Copy,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  MonitorSmartphone,
  MonitorUp,
  MonitorX,
  NotebookText,
  SendHorizontal,
  Sparkles,
  Unplug,
  UserMinus,
  UsersRound,
  Video,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode, type TouchEvent } from "react";
import type { Call, CallState } from "@/lib/client/call";
import { apiPost, messageOf } from "@/lib/client/api";
import { saveChoice } from "@/lib/client/devices";
import { CARD_KINDS, clock, type AppId, type Card } from "@/lib/shared";
import { NotesView } from "./NotesView";
import { Qr } from "./Qr";
import { Stage } from "./Stage";
import { AskBox, Timeline, Transcript, useAsk } from "./Timeline";
import { Voice } from "./Tile";
import { Button, CopyButton, Menu, Spinner, Switch, useCompact } from "./ui";

type Panel = "happening" | "notes" | "people" | "chat" | "device" | "more";

export function CallView({ call }: { call: Call }) {
  const state = useSyncExternalStore(call.subscribe, call.getState, call.getState);
  const allowed = (app: AppId) => state.meeting.apps.includes(app);
  const ai = state.meeting.aiAvailable;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [captions, setCaptions] = useState(false);
  const asking = useAsk(state.meeting.id);

  // What's arrived in each panel since it was last open.
  const [seen, setSeen] = useState({ cards: 0, chat: 0 });
  if (panel === "happening" && seen.cards !== state.cards.length) setSeen({ ...seen, cards: state.cards.length });
  if (panel === "chat" && seen.chat !== state.chat.length) setSeen({ ...seen, chat: state.chat.length });

  const toggle = (p: Panel) => setPanel(panel === p ? null : p);
  const isHost = call.me.role === "host";
  const compact = useCompact();
  const newCards = state.cards.length - seen.cards;
  const newChat = state.chat.length - seen.chat;

  const disconnect = isHost ? (
    <Menu
      trigger={(open, isOpen) => (
        <Button tone="danger" icon={<Unplug />} onClick={open} aria-expanded={isOpen} title="Disconnect">
          {compact ? "Leave" : "Disconnect"}
        </Button>
      )}
    >
      <button type="button" onClick={call.leave}>
        Leave the call
      </button>
      <button type="button" onClick={() => void call.endForAll()}>
        End it for everyone
      </button>
    </Menu>
  ) : (
    <Button tone="danger" icon={<Unplug />} onClick={call.leave} title="Disconnect">
      {compact ? "Leave" : "Disconnect"}
    </Button>
  );
  const camera = (
    <Button
      tone={state.camera ? "solid" : "off"}
      title={state.camera ? "Turn camera off" : "Turn camera on"}
      icon={state.camera ? <Video /> : <VideoOff />}
      busy={state.camBusy}
      onClick={() => {
        saveChoice("camera", !state.camera);
        void call.setCamera(!state.camera);
      }}
    >
      {compact && "Camera"}
    </Button>
  );
  const mic = (
    <Button
      tone={state.mic ? "solid" : "off"}
      title={state.mic ? "Mute" : "Unmute"}
      icon={state.mic ? <Mic /> : <MicOff />}
      busy={state.micBusy}
      onClick={() => {
        saveChoice("microphone", !state.mic);
        void call.setMic(!state.mic);
      }}
    >
      {compact && "Mic"}
    </Button>
  );
  const hand = (
    <Button
      tone={state.hand ? "solid" : "soft"}
      title={state.hand ? "Lower hand" : "Raise hand"}
      icon={<Hand />}
      aria-pressed={state.hand}
      onClick={call.toggleHand}
    >
      {compact && "Hand"}
    </Button>
  );
  const chat = (
    <PanelButton name="chat" open={panel} onToggle={toggle} icon={<MessageSquare />} count={newChat} label={compact} />
  );

  return (
    <div className={compact ? "call call-compact" : "call"}>
      <div className="call-main">
        <Stage call={call} state={state} captions={captions} compact={compact} />
        {panel && compact && <div className="backdrop" onClick={() => setPanel(null)} />}
        {panel && (
          <PanelFrame name={panel} onClose={() => setPanel(null)}>
            {panel === "happening" && <Happening state={state} asking={asking} />}
            {panel === "notes" && <NotesPanel state={state} />}
            {panel === "people" && <People call={call} state={state} />}
            {panel === "chat" && <Chat call={call} state={state} />}
            {panel === "device" && <MoveDevice meetingId={state.meeting.id} compact={compact} />}
            {panel === "more" && (
              <div className="more">
                {allowed("hands") && (
                  <MoreRow
                    icon={<Hand />}
                    label={state.hand ? "Lower hand" : "Raise hand"}
                    onClick={() => {
                      call.toggleHand();
                      setPanel(null);
                    }}
                  />
                )}
                {ai && allowed("captions") && (
                  <MoreRow
                    icon={captions ? <Captions /> : <CaptionsOff />}
                    label={captions ? "Hide captions" : "Show captions"}
                    onClick={() => {
                      setCaptions(!captions);
                      setPanel(null);
                    }}
                  />
                )}
                {ai && allowed("notes") && <MoreRow icon={<NotebookText />} label="Notes" onClick={() => setPanel("notes")} />}
                <MoreRow
                  icon={<UsersRound />}
                  label="People"
                  detail={state.lobby.length ? `${state.lobby.length} waiting` : String(state.peers.length + 1)}
                  onClick={() => setPanel("people")}
                />
                <MoreRow icon={<MonitorSmartphone />} label="Move to another device" onClick={() => setPanel("device")} />
              </div>
            )}
          </PanelFrame>
        )}
      </div>

      <div className="notices" role="status">
        {state.phase === "reconnecting" && (
          <p className="notice">
            <Spinner /> Reconnecting…
          </p>
        )}
        {state.soundBlocked && (
          <p className="notice">
            Your browser is holding the sound back.
            <Button icon={<Volume2 />} onClick={() => void call.unblockSound()}>
              Turn sound on
            </Button>
          </p>
        )}
        {state.notice && <p className="notice">{state.notice}</p>}
        {isHost &&
          state.lobby.map((p) => (
            <p className="notice" key={p.id}>
              <span>{p.name} wants to join.</span>
              <Button onClick={() => void call.manage(p.id, "admit")}>Let in</Button>
              <Button tone="soft" onClick={() => void call.manage(p.id, "deny")}>
                Not now
              </Button>
            </p>
          ))}
      </div>

      {compact ? (
        <div className="dock">
          {ai && allowed("happening") && (
            <Peek latest={state.cards.at(-1)} count={newCards} onOpen={() => setPanel("happening")} />
          )}
          <div className="dock-row">
            {disconnect}
            {camera}
            {mic}
            {allowed("chat") ? chat : allowed("hands") && hand}
            <PanelButton name="more" open={panel} onToggle={toggle} icon={<Ellipsis />} count={state.lobby.length} label />
          </div>
        </div>
      ) : (
        <div className="controls">
          <div className="row">
            {disconnect}
            {camera}
            {mic}
            {allowed("hands") && hand}
            {ai && allowed("captions") && (
              <Button
                tone={captions ? "solid" : "soft"}
                title={captions ? "Hide captions" : "Show captions"}
                icon={captions ? <Captions /> : <CaptionsOff />}
                aria-pressed={captions}
                onClick={() => setCaptions(!captions)}
              />
            )}
            {allowed("screen") && "getDisplayMedia" in navigator.mediaDevices && (
              <Button
                tone={state.screen ? "solid" : "soft"}
                title={state.screen ? "Stop sharing" : "Share your screen"}
                icon={state.screen ? <MonitorX /> : <MonitorUp />}
                aria-pressed={state.screen !== null}
                onClick={() => void call.toggleScreen()}
              />
            )}
            <Button
              tone={panel === "device" ? "solid" : "soft"}
              title="Move to another device"
              icon={<MonitorSmartphone />}
              aria-pressed={panel === "device"}
              onClick={() => toggle("device")}
            />
          </div>
          <div className="row">
            {ai && allowed("happening") && (
              <PanelButton name="happening" open={panel} onToggle={toggle} icon={<Sparkles />} count={newCards} label />
            )}
            {ai && allowed("notes") && <PanelButton name="notes" open={panel} onToggle={toggle} icon={<NotebookText />} />}
            <PanelButton name="people" open={panel} onToggle={toggle} icon={<UsersRound />} count={state.lobby.length} />
            {allowed("chat") && chat}
          </div>
        </div>
      )}
    </div>
  );
}

/** A panel beside the call, or on a phone, a sheet over it that a downward swipe on its top closes. */
function PanelFrame({ name, onClose, children }: { name: Panel; onClose: () => void; children: ReactNode }) {
  const sheet = useRef<HTMLElement>(null);
  const from = useRef<number | null>(null);
  const pull = (e: TouchEvent) => Math.max(0, e.touches[0].clientY - from.current!);
  return (
    <aside className={`panel panel-${name}`} aria-label={PANEL_NAMES[name]} ref={sheet}>
      <header
        onTouchStart={(e) => (from.current = e.touches[0].clientY)}
        onTouchMove={(e) => (sheet.current!.style.translate = `0 ${pull(e)}px`)}
        onTouchEnd={(e) => {
          if (e.changedTouches[0].clientY - from.current! > 90) return onClose();
          sheet.current!.style.translate = "";
        }}
      >
        <h2>{PANEL_NAMES[name]}</h2>
        <Button tone="bare" title="Close" icon={<X />} onClick={onClose} />
      </header>
      {children}
    </aside>
  );
}

/** The newest card in one line, which opens the rest. */
function Peek({ latest, count, onOpen }: { latest?: Card; count: number; onOpen: () => void }) {
  return (
    <button type="button" className="peek" onClick={onOpen} aria-label="What's happening">
      <Sparkles />
      {latest ? (
        <span className="peek-text" key={latest.id}>
          <small>{CARD_KINDS[latest.kind]}</small>
          {latest.title}
        </span>
      ) : (
        <span className="peek-text">What&apos;s happening</span>
      )}
      {count > 0 && <b>{count > 99 ? "99+" : count}</b>}
      <ChevronUp />
    </button>
  );
}

const MoreRow = ({ icon, label, detail, onClick }: { icon: ReactNode; label: string; detail?: string; onClick: () => void }) => (
  <button type="button" onClick={onClick}>
    {icon}
    <span>{label}</span>
    {detail && <em>{detail}</em>}
  </button>
);

const PANEL_NAMES: Record<Panel, string> = {
  happening: "What's happening",
  notes: "Notes",
  people: "People",
  chat: "Chat",
  device: "Move this call",
  more: "More",
};

function PanelButton({
  name,
  open,
  onToggle,
  icon,
  count = 0,
  label,
}: {
  name: Panel;
  open: Panel | null;
  onToggle: (p: Panel) => void;
  icon: ReactNode;
  count?: number;
  /** Show its name beside the icon. */
  label?: boolean;
}) {
  const on = open === name;
  return (
    <span className="panel-button">
      <Button
        tone={on ? "solid" : "soft"}
        title={PANEL_NAMES[name]}
        icon={icon}
        aria-pressed={on}
        className={label ? "btn-wide" : ""}
        onClick={() => onToggle(name)}
      >
        {label && PANEL_NAMES[name]}
      </Button>
      {!on && count > 0 && <span className="badge">{count > 99 ? "99+" : count}</span>}
    </span>
  );
}

function Happening({ state, asking }: { state: CallState; asking: ReturnType<typeof useAsk> }) {
  const [view, setView] = useState<"cards" | "words">("cards");
  const waiting = !state.meeting.listening
    ? "Concierge isn't listening. The host can switch it on in People."
    : "Start talking. Cards appear here as things come up: new words, decisions, plans that change.";
  return (
    <>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={view === "cards"} onClick={() => setView("cards")}>
          Highlights
        </button>
        <button type="button" role="tab" aria-selected={view === "words"} onClick={() => setView("words")}>
          Everything said
        </button>
      </div>
      {view === "cards" ? (
        <Timeline
          cards={state.cards}
          segments={state.segments}
          answers={asking.answers}
          startedAt={state.startedAt}
          joinedAt={state.joinedAt}
          live
          empty={waiting}
        />
      ) : (
        <Transcript segments={state.segments} startedAt={state.startedAt} empty="Nobody has said anything yet." />
      )}
      {state.meeting.apps.includes("ask") && (
        <AskBox
          live
          onAsk={(q) => {
            setView("cards");
            void asking.ask(q);
          }}
        />
      )}
    </>
  );
}

function NotesPanel({ state }: { state: CallState }) {
  return (
    <div className="panel-scroll">
      {state.notes ? (
        <NotesView notes={state.notes} />
      ) : (
        <p className="empty">
          {state.meeting.listening
            ? "Notes start once there's something to write down, and keep up as you talk."
            : "Concierge isn't listening. The host can switch it on in People."}
        </p>
      )}
    </div>
  );
}

function People({ call, state }: { call: Call; state: CallState }) {
  const isHost = call.me.role === "host";
  const link = `${location.origin}/${state.meeting.id}`;
  return (
    <div className="panel-scroll">
      <div className="invite-row">
        <span className="link-box">{link.replace(/^https?:\/\//, "")}</span>
        <CopyButton icon={<Copy />} text={() => link}>
          Copy
        </CopyButton>
      </div>
      <ul className="people">
        <li>
          <span className="person">
            {call.me.name} <em>you{isHost ? ", host" : ""}</em>
          </span>
          {state.mic ? <Voice call={call} id={call.me.id} /> : <MicOff aria-label="Muted" />}
        </li>
        {state.peers.map((p) => (
          <li key={p.id}>
            <span className="person">
              {p.name} {p.host && <em>host</em>} {p.hand && <Hand aria-label="Hand raised" />}
            </span>
            {p.mic ? <Voice call={call} id={p.id} /> : <MicOff aria-label="Muted" />}
            {isHost && (
              <>
                {p.mic && <Button tone="bare" title={`Mute ${p.name}`} icon={<Mic />} onClick={() => void call.manage(p.id, "mute")} />}
                <Button tone="bare" title={`Remove ${p.name}`} icon={<UserMinus />} onClick={() => void call.manage(p.id, "remove")} />
              </>
            )}
          </li>
        ))}
      </ul>
      {isHost && state.meeting.aiAvailable && (
        <Switch
          label="Let Concierge listen"
          about="It writes captions, cards and notes. Switch it off for anything private."
          on={state.meeting.listening}
          onChange={(on) => void call.setListening(on)}
        />
      )}
    </div>
  );
}

/** Text with its web addresses made into links. */
const Linked = ({ text }: { text: string }) =>
  text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,!?;:)\]])/).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer nofollow">
        {part}
      </a>
    ) : (
      part
    )
  );

function Chat({ call, state }: { call: Call; state: CallState }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [state.chat.length]);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await call.sendChat(text.trim());
      setText("");
    } catch (err) {
      call.notice(messageOf(err));
    }
    setBusy(false);
  }
  return (
    <>
      <div className="panel-scroll chat">
        {state.chat.length === 0 && <p className="empty">No messages yet. Everyone in the call sees what you send.</p>}
        {state.chat.map((m, i) => (
          <div key={m.id} className="line">
            {(state.chat[i - 1]?.personId !== m.personId || m.at - state.chat[i - 1].at > 120_000) && (
              <p className="stamp">
                <time>{clock(m.at, state.startedAt)}</time> – {m.personId === call.me.id ? "You" : m.name}
              </p>
            )}
            <p>
              <Linked text={m.text} />
            </p>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="ask" onSubmit={send}>
        <div className="ask-row">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message everyone" aria-label="Message everyone" maxLength={2000} autoFocus />
          <Button type="submit" tone="bare" title="Send" icon={<SendHorizontal />} busy={busy} disabled={!text.trim()} />
        </div>
      </form>
    </>
  );
}

/** A code that moves this person's place in the call to the device that scans it. */
function MoveDevice({ meetingId, compact }: { meetingId: string; compact: boolean }) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const get = () =>
      apiPost<{ code: string }>(`/api/meetings/${meetingId}/handoff`).then(
        ({ code }) => !stop && setCode(code),
        (err) => !stop && setError(messageOf(err))
      );
    void get();
    const timer = setInterval(get, 9 * 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [meetingId]);
  return (
    <div className="panel-scroll move">
      <Qr value={code && `${location.origin}/h/${code}`} label="Code for moving this call to another device" />
      <p>
        {compact
          ? "Scan this with the other device's camera to carry on there. This one drops out once it's in."
          : "Scan this with your phone to carry on there. This screen drops out once your phone is in."}
      </p>
      <p className="fine">The code lets one device join as you, so don&apos;t share it.</p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
