"use client";

import { CircleUserRound, Mic, MicOff, NotebookText, Video, VideoOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Call, type Ending } from "@/lib/client/call";
import { apiGet, apiPost, messageOf } from "@/lib/client/api";
import { openDevice, readChoice, rememberCall, saveChoice, type Device } from "@/lib/client/devices";
import type { Me, MeetingInfo } from "@/lib/shared";
import { CallView } from "./CallView";
import { Shell } from "./Shell";
import { TrackView } from "./Tile";
import { Button, Field, LinkButton, Spinner, useLocalText } from "./ui";

/** A call link, from the door to the end: details, lobby, call, goodbye. */
export function Meeting({
  meeting: initial,
  me: initialMe,
  name: known,
  go,
}: {
  meeting: MeetingInfo;
  me: Me | null;
  name: string;
  go: boolean;
}) {
  const [meeting, setMeeting] = useState(initial);
  const [me, setMe] = useState(initialMe);
  const [call, setCall] = useState<Call | null>(null);
  const [ending, setEnding] = useState<Ending | null>(null);
  const [joining, setJoining] = useState(go);
  const [error, setError] = useState<string | null>(null);

  const enter = useCallback(
    async (person: Me, tracks: { camera: MediaStreamTrack | null; mic: MediaStreamTrack | null }) => {
      const next = new Call(meeting, person, tracks);
      next.subscribe(() => {
        const { phase, ending, meeting } = next.getState();
        if (phase !== "over") return;
        setMeeting(meeting);
        setEnding(ending);
        setCall(null);
        setJoining(false);
      });
      try {
        await next.connect();
        if (next.getState().phase !== "over") setCall(next);
        return true;
      } catch (err) {
        next.leave();
        setEnding(null);
        setError(messageOf(err));
        return false;
      }
    },
    [meeting]
  );

  /** Opens the devices people last used, and joins without whatever is refused. */
  const enterDirectly = useCallback(
    async (person: Me) => {
      setJoining(true);
      setEnding(null);
      setError(null);
      const open = async (d: Device) => (readChoice(d) ? openDevice(d).catch(() => null) : null);
      const [camera, mic] = await Promise.all([open("camera"), open("microphone")]);
      await enter(person, { camera, mic });
    },
    [enter]
  );

  const enterFromDoor = useCallback(
    (person: Me, tracks: { camera: MediaStreamTrack | null; mic: MediaStreamTrack | null }) => {
      setMe(person);
      setError(null);
      return enter(person, tracks);
    },
    [enter]
  );

  const started = useRef(false);
  useEffect(() => {
    if (!go || started.current) return;
    started.current = true;
    history.replaceState(null, "", location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- joins once, straight from the page before
    if (me?.status === "in" && meeting.status !== "ended") void enterDirectly(me);
    else setJoining(false);
  }, [go, me, meeting.status, enterDirectly]);

  // Going back leaves the call. React may unmount and remount at once in
  // development, so give it a moment to come back first.
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (leaving.current) clearTimeout(leaving.current);
    return () => {
      leaving.current = setTimeout(() => call?.leave(), 300);
    };
  }, [call]);

  if (call) return <CallView call={call} />;
  if (meeting.status === "ended") return <Ended meeting={meeting} member={me?.status === "in"} />;
  if (me?.status === "removed") return <Goodbye ending="removed" meeting={meeting} onReturn={() => {}} />;
  if (ending) return <Goodbye ending={ending} meeting={meeting} onReturn={() => me && void enterDirectly(me)} />;
  if (joining) {
    return (
      <Shell single>
        <p className="waiting" role="status">
          <Spinner /> Joining {meeting.title}…
        </p>
      </Shell>
    );
  }
  return (
    <Door
      meeting={meeting}
      me={me}
      name={known}
      error={error}
      onEnter={enterFromDoor}
    />
  );
}

/** "Join this call": a name, a look in the mirror, and the lobby if there is one. */
function Door({
  meeting,
  me,
  name: known,
  error: outside,
  onEnter,
}: {
  meeting: MeetingInfo;
  me: Me | null;
  name: string;
  error: string | null;
  onEnter: (me: Me, tracks: { camera: MediaStreamTrack | null; mic: MediaStreamTrack | null }) => Promise<boolean>;
}) {
  const [name, setName] = useState(me?.name ?? known);
  const [camera, setCamera] = useState<MediaStreamTrack | null>(null);
  const [mic, setMic] = useState<MediaStreamTrack | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(me?.status === "waiting");
  const [error, setError] = useState<string | null>(null);
  const held = useRef<{ camera: MediaStreamTrack | null; mic: MediaStreamTrack | null }>({ camera: null, mic: null });
  /** Once handed to the call, the tracks aren't ours to stop. */
  const handed = useRef(false);
  const gone = useRef(false);

  const toggle = useCallback(async (kind: Device, on: boolean, remember = true) => {
    const slot = kind === "camera" ? "camera" : "mic";
    const show = kind === "camera" ? setCamera : setMic;
    const hold = (track: MediaStreamTrack | null) => {
      held.current[slot]?.stop();
      held.current[slot] = track;
      show(track);
    };
    hold(null);
    if (remember) saveChoice(kind, on);
    if (!on) return;
    try {
      const track = await openDevice(kind);
      if (gone.current) track.stop();
      else hold(track);
    } catch (err) {
      setError(messageOf(err));
    }
  }, []);

  useEffect(() => {
    const devices = held.current;
    gone.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the preview starts with the page
    if (readChoice("camera")) void toggle("camera", true, false);
    if (readChoice("microphone")) void toggle("microphone", true, false);
    return () => {
      gone.current = true;
      if (handed.current) return;
      devices.camera?.stop();
      devices.mic?.stop();
    };
  }, [toggle]);

  const enter = useCallback(
    async (person: Me) => {
      handed.current = true;
      if (await onEnter(person, { ...held.current })) return;
      // The call that failed stopped the tracks it was given.
      handed.current = false;
      held.current.camera = held.current.mic = null;
      setCamera(null);
      setMic(null);
      setBusy(false);
      setWaiting(false);
    },
    [onEnter]
  );

  useEffect(() => {
    if (!waiting) return;
    let stop = false;
    const timer = setInterval(async () => {
      try {
        const { me } = await apiGet<{ me: Me | null }>(`/api/meetings/${meeting.id}/me`);
        if (stop || !me || me.status === "waiting") return;
        stop = true;
        clearInterval(timer);
        setWaiting(false);
        if (me.status === "in") {
          setBusy(true);
          return void enter(me);
        }
        setBusy(false);
        setError("The host didn't let you in this time.");
      } catch {
        // Try again on the next tick.
      }
    }, 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [waiting, meeting.id, enter]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { me } = await apiPost<{ me: Me }>(`/api/meetings/${meeting.id}/join`, { name });
      if (me.status === "waiting") return setWaiting(true);
      await enter(me);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  const problem = error ?? outside;
  const planned = useLocalText(() =>
    meeting.status === "scheduled" && meeting.scheduledAt
      ? new Date(meeting.scheduledAt).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
      : ""
  );
  return (
    <Shell>
      <form className="col-main" onSubmit={submit}>
        <h1 className="title">Join this call</h1>
        <p>
          {waiting
            ? `${meeting.hostName} will let you in soon. Keep this page open.`
            : planned
              ? `${meeting.title} is planned for ${planned}. You can join early.`
              : "You need to provide some information before you join this call."}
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
              disabled={waiting}
            />
          </Field>
        </div>
        {meeting.listening && (
          <p className="fine">
            Concierge listens to this call to write captions and notes that everyone in it can read. The host can switch it
            off.
          </p>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <div className="row row-end row-main">
          <Button type="submit" icon={<Video />} busy={busy || waiting}>
            {waiting ? "Waiting" : meeting.access === "ask" && me?.status !== "in" ? "Ask to join" : "Join"}
          </Button>
        </div>
      </form>
      <aside className="col-side col-mirror">
        <div className="mirror">
          {camera ? <TrackView track={camera} mirror /> : <span>Your camera is off</span>}
        </div>
        <div className="row row-centre">
          <Button
            tone={camera ? "solid" : "off"}
            title={camera ? "Turn camera off" : "Turn camera on"}
            icon={camera ? <Video /> : <VideoOff />}
            onClick={() => void toggle("camera", !camera)}
          />
          <Button
            tone={mic ? "solid" : "off"}
            title={mic ? "Mute" : "Unmute"}
            icon={mic ? <Mic /> : <MicOff />}
            onClick={() => void toggle("microphone", !mic)}
          />
        </div>
      </aside>
    </Shell>
  );
}

function Ended({ meeting, member }: { meeting: MeetingInfo; member: boolean }) {
  useEffect(() => rememberCall(null), []);
  const recap = member && meeting.recap !== "none";
  return (
    <Shell single>
      <h1 className="title">This call has ended</h1>
      <p>
        {recap
          ? `${meeting.recap === "writing" ? "Concierge is writing it up. " : ""}The recap has the notes, the timeline and everything that was said.`
          : "Start a new one whenever you're ready."}
      </p>
      <div className="row">
        {recap && (
          <LinkButton href={`/${meeting.id}/recap`} icon={<NotebookText />}>
            See the recap
          </LinkButton>
        )}
        <LinkButton href="/" tone={recap ? "soft" : "solid"}>
          Back to home
        </LinkButton>
      </div>
    </Shell>
  );
}

const GOODBYES: Record<Exclude<Ending, "ended">, { title: string; text: string; back: string | null }> = {
  left: { title: "You left the call", text: "It's still going if you want to go back.", back: "Rejoin" },
  moved: { title: "You're on another device", text: "This call moved there. You can bring it back to this screen.", back: "Bring it back here" },
  lost: { title: "You lost connection", text: "Check your internet connection, then go back in.", back: "Rejoin" },
  removed: { title: "You were removed", text: "The host removed you from this call.", back: null },
};

function Goodbye({ ending, meeting, onReturn }: { ending: Ending; meeting: MeetingInfo; onReturn: () => void }) {
  if (ending === "ended") return <Ended meeting={meeting} member />;
  const { title, text, back } = GOODBYES[ending];
  return (
    <Shell single>
      <h1 className="title">{title}</h1>
      <p>{text}</p>
      <div className="row">
        {back && (
          <Button icon={<Video />} onClick={onReturn}>
            {back}
          </Button>
        )}
        <LinkButton href="/" tone="soft">
          Back to home
        </LinkButton>
      </div>
    </Shell>
  );
}
