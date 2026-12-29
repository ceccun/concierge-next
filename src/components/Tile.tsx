"use client";

import { Hand, MicOff } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import type { RemoteVideo } from "@droidhub/sdk";
import type { Call } from "@/lib/client/call";

/** Plays a track from this device. */
export function TrackView({ track, mirror, contain }: { track: MediaStreamTrack; mirror?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current!;
    video.srcObject = new MediaStream([track]);
    return () => void (video.srcObject = null);
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={`${mirror ? "mirrored" : ""} ${contain ? "contain" : ""}`} />;
}

/** Plays someone else's video. */
export function RemoteView({ video, contain }: { video: RemoteVideo; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current!;
    video.attach(element);
    return () => void (element.srcObject = null);
  }, [video]);
  return <video ref={ref} autoPlay playsInline muted className={contain ? "contain" : ""} />;
}

/** Bars that move with someone's voice, and settle to dots when they're quiet. */
export function Voice({ call, id }: { call: Call; id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const shape = [0.45, 0.8, 1, 0.65, 0.9, 0.5];
    const timer = setInterval(() => {
      const root = ref.current;
      if (!root) return;
      const level = call.level(id);
      root.parentElement?.toggleAttribute("data-talking", level > 0.12);
      [...root.children].forEach((bar, i) => {
        const height = level > 0.06 ? 3 + 17 * Math.min(1, level * 1.6) * shape[i] : 3;
        (bar as HTMLElement).style.height = `${height}px`;
      });
    }, 100);
    return () => clearInterval(timer);
  }, [call, id]);
  return (
    <span className="voice" ref={ref} aria-hidden>
      <i />
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

export interface Seat {
  key: string;
  personId: string;
  name: string;
  /** What to show: this device's own track, someone else's video, or nothing. */
  own?: MediaStreamTrack | null;
  video?: RemoteVideo | null;
  isScreen?: boolean;
  mic: boolean;
  hand: boolean;
}

export const hasPicture = (s: Seat) => Boolean(s.own || s.video);

export function Tile({
  call,
  seat,
  talking,
  size,
  onPick,
  picked,
}: {
  call: Call;
  seat: Seat;
  talking: boolean;
  size?: CSSProperties;
  onPick: () => void;
  picked?: boolean;
}) {
  const contain = seat.isScreen;
  return (
    <button
      type="button"
      className={`tile ${talking && !seat.isScreen ? "tile-talking" : ""}`}
      style={size}
      onClick={onPick}
      aria-label={picked ? `${seat.name}. Back to everyone` : `Focus on ${seat.name}`}
    >
      {seat.own ? (
        <TrackView track={seat.own} mirror={!seat.isScreen} contain={contain} />
      ) : seat.video ? (
        <RemoteView video={seat.video} contain={contain} />
      ) : (
        <span className="tile-name-big">
          {seat.name} {seat.mic ? <Voice call={call} id={seat.personId} /> : <MicOff />}
        </span>
      )}
      {hasPicture(seat) && (
        <span className="tile-name">
          {seat.name}
          {!seat.isScreen && !seat.mic && <MicOff aria-label="Muted" />}
        </span>
      )}
      {seat.hand && !seat.isScreen && (
        <span className="tile-hand">
          <Hand aria-label="Hand raised" />
        </span>
      )}
    </button>
  );
}

/** Someone with no camera on: just a name and their voice. */
export function Pill({ call, seat, onPick }: { call: Call; seat: Seat; onPick: () => void }) {
  return (
    <button type="button" className="pill" onClick={onPick} aria-label={`Focus on ${seat.name}`}>
      {seat.name}
      {seat.hand && <Hand aria-label="Hand raised" />}
      {seat.mic ? <Voice call={call} id={seat.personId} /> : <MicOff aria-label="Muted" />}
    </button>
  );
}
