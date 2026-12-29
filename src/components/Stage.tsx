"use client";

import { Copy, Ear, EarOff, MonitorUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Call, CallState } from "@/lib/client/call";
import { clock, type Segment } from "@/lib/shared";
import { hasPicture, Pill, Tile, type Seat } from "./Tile";
import { CopyButton } from "./ui";

const GAP = 26;
const SHAPE = 400 / 250;
const WIDEST = 640;

/** The biggest tile that lets `n` of them fit. */
function fit(n: number, width: number, height: number): number {
  let best = 0;
  for (let columns = 1; columns <= n; columns++) {
    const rows = Math.ceil(n / columns);
    const byWidth = (width - GAP * (columns - 1)) / columns;
    const byHeight = ((height - GAP * (rows - 1)) / rows) * SHAPE;
    best = Math.max(best, Math.min(byWidth, byHeight, WIDEST));
  }
  return Math.floor(best);
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const watcher = new ResizeObserver(([{ contentRect: { width, height } }]) => setSize({ width, height }));
    watcher.observe(ref.current!);
    return () => watcher.disconnect();
  }, []);
  return { ref, ...size };
}

export function Stage({ call, state, captions, compact }: { call: Call; state: CallState; captions: boolean; compact: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);

  const seats = useMemo(() => {
    const me: Seat = {
      key: call.me.id,
      personId: call.me.id,
      name: "You",
      own: state.camera,
      mic: state.mic,
      hand: state.hand,
    };
    const others = state.peers.map((p): Seat => ({ key: p.id, personId: p.id, name: p.name, video: p.camera, mic: p.mic, hand: p.hand }));
    const screens = state.peers
      .filter((p) => p.screen)
      .map((p): Seat => ({ key: `${p.id}~screen`, personId: p.id, name: `${p.name}'s screen`, video: p.screen, isScreen: true, mic: true, hand: false }));
    return { all: [...screens, ...others, me], screen: screens[0]?.key ?? null };
  }, [state.peers, state.camera, state.mic, state.hand, call.me.id]);

  // A shared screen takes the big spot by itself, until someone picks another.
  const [seenScreen, setSeenScreen] = useState<string | null>(null);
  if (seats.screen !== seenScreen) {
    setSeenScreen(seats.screen);
    setPicked(seats.screen);
  }

  const big = seats.all.find((s) => s.key === picked);
  const alone = state.peers.length === 0;
  const link = typeof location === "undefined" ? "" : `${location.origin}/${state.meeting.id}`;

  return (
    <div className="stage">
      <div className="stage-top">
        <Elapsed startedAt={state.startedAt} />
        {state.meeting.aiAvailable && (
          <span className={`listening ${state.listening ? "listening-on" : ""}`}>
            {state.listening ? <Ear /> : <EarOff />}
            {state.listening
              ? "Concierge is listening"
              : state.meeting.listening
                ? "Concierge is joining"
                : "Concierge isn't listening"}
          </span>
        )}
        {state.screen && (
          <span className="listening listening-on">
            <MonitorUp /> You&apos;re sharing your screen
          </span>
        )}
      </div>
      {compact ? (
        <Filled call={call} speaker={state.speaker} seats={seats.all} big={big ?? null} onPick={setPicked} />
      ) : big ? (
        <Spotlight call={call} speaker={state.speaker} big={big} rest={seats.all.filter((s) => s !== big)} onPick={setPicked} />
      ) : (
        <Grid call={call} speaker={state.speaker} seats={seats.all} onPick={setPicked} />
      )}
      {alone && (
        <div className="invite">
          <p>You&apos;re the only one here. Send people this link:</p>
          <p className="link-box">{link.replace(/^https?:\/\//, "")}</p>
          <CopyButton tone="solid" icon={<Copy />} text={() => link}>
            Copy link
          </CopyButton>
        </div>
      )}
      {captions && <Captions segments={state.segments} />}
    </div>
  );
}

function Grid({ call, speaker, seats, onPick }: { call: Call; speaker: string | null; seats: Seat[]; onPick: (key: string) => void }) {
  const { ref, width, height } = useSize();
  const pictures = seats.filter(hasPicture);
  const voices = seats.filter((s) => !hasPicture(s));
  const tile = pictures.length ? fit(pictures.length, width, height - (voices.length ? 80 : 0)) : 0;
  const columns = tile ? Math.max(1, Math.min(pictures.length, Math.floor((width + GAP) / (tile + GAP)))) : 1;
  return (
    <div className="grid" ref={ref}>
      {tile > 0 && (
        <div className="grid-tiles" style={{ gap: GAP, width: columns * tile + (columns - 1) * GAP }}>
          {pictures.map((s) => (
            <Tile
              key={s.key}
              call={call}
              seat={s}
              talking={speaker === s.personId}
              size={{ width: tile, height: tile / SHAPE }}
              onPick={() => onPick(s.key)}
            />
          ))}
        </div>
      )}
      {voices.length > 0 && (
        <div className="grid-voices" style={tile ? { width: columns * tile + (columns - 1) * GAP + 16 } : { justifyContent: "center" }}>
          {voices.map((s) => (
            <Pill key={s.key} call={call} seat={s} onPick={() => onPick(s.key)} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * For phones: the others fill the screen, and your own picture sits in the
 * corner. With one person or screen picked, whoever is talking takes the corner.
 */
function Filled({
  call,
  speaker,
  seats,
  big,
  onPick,
}: {
  call: Call;
  speaker: string | null;
  seats: Seat[];
  big: Seat | null;
  onPick: (key: string | null) => void;
}) {
  const me = seats.find((s) => s.key === call.me.id)!;
  const others = seats.filter((s) => s !== me);
  const shown = big ? [big] : others.length ? others : [me];
  const talking = big && others.find((s) => s.key === speaker && s !== big);
  const corner = talking || (shown.includes(me) ? null : me);
  return (
    <>
      <div className="filled" data-count={Math.min(shown.length, 7)}>
        {shown.map((s) => (
          <Tile
            key={s.key}
            call={call}
            seat={s}
            talking={shown.length > 1 && speaker === s.personId}
            picked={s === big}
            onPick={() => onPick(s === big ? null : s.key)}
          />
        ))}
      </div>
      {corner && (
        <div className="corner">
          <Tile call={call} seat={corner} talking={false} onPick={() => onPick(corner.key)} />
        </div>
      )}
    </>
  );
}

function Spotlight({
  call,
  speaker,
  big,
  rest,
  onPick,
}: {
  call: Call;
  speaker: string | null;
  big: Seat;
  rest: Seat[];
  onPick: (key: string | null) => void;
}) {
  return (
    <div className="spotlight">
      <div className="spotlight-big">
        <Tile call={call} seat={big} talking={speaker === big.personId} picked onPick={() => onPick(null)} />
      </div>
      {rest.length > 0 && (
        <div className="strip">
          {rest.map((s) => (
            <Tile key={s.key} call={call} seat={s} talking={speaker === s.personId} onPick={() => onPick(s.key)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="elapsed">{clock(now, startedAt)}</span>;
}

/** The last couple of things said, for as long as they're worth reading. */
function Captions({ segments }: { segments: Segment[] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const lines = segments.slice(-2).filter((s) => now - s.endAt < 10_000);
  if (!lines.length) return null;
  return (
    <div className="captions" aria-live="polite">
      {lines.map((s) => (
        <p key={s.id}>
          <b>{s.name}</b> {s.text}
        </p>
      ))}
    </div>
  );
}
