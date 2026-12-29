import { DroidHub, type LocalAudio, type LocalVideo, type RemoteAudio, type RemoteVideo, type RoomConnection } from "@droidhub/sdk";
import {
  BOT_IDENTITY,
  readIdentity,
  type Card,
  type ChatMessage,
  type ConnectInfo,
  type Me,
  type MeetingInfo,
  type Notes,
  type Presence,
  type RosterEntry,
  type Segment,
  type SideInfo,
  type SideKind,
} from "../shared";
import { apiGet, apiPost, messageOf } from "./api";
import { openDevice, rememberCall } from "./devices";

export interface Peer extends Presence {
  id: string;
  name: string;
  host: boolean;
  camera: RemoteVideo | null;
  screen: RemoteVideo | null;
}

export type Phase = "connecting" | "live" | "reconnecting" | "over";
/** Why this device is no longer in the call. */
export type Ending = "left" | "ended" | "removed" | "moved" | "lost";

export interface CallState {
  phase: Phase;
  ending: Ending | null;
  meeting: MeetingInfo;
  startedAt: number;
  joinedAt: number;
  mic: boolean;
  micBusy: boolean;
  camera: MediaStreamTrack | null;
  camBusy: boolean;
  screen: MediaStreamTrack | null;
  hand: boolean;
  peers: Peer[];
  lobby: { id: string; name: string }[];
  /** Whoever is talking most right now: a person's id, or null. */
  speaker: string | null;
  /** Concierge is in the room and hearing people. */
  listening: boolean;
  cards: Card[];
  segments: Segment[];
  chat: ChatMessage[];
  notes: Notes | null;
  notice: string | null;
  soundBlocked: boolean;
}

interface Meter {
  analyser: AnalyserNode;
  source: MediaStreamAudioSourceNode;
  data: Uint8Array<ArrayBuffer>;
  level: number;
}

interface Timeline {
  meeting: MeetingInfo;
  cards: Card[];
  segments: Segment[];
  chat: ChatMessage[];
  notes: Notes | null;
}

/** Adds an item to a list kept in time order, unless it's there already. */
function place<T extends { id: string | number; at: number }>(list: T[], item: T): T[] {
  if (list.some((x) => x.id === item.id)) return list;
  const next = [...list, item];
  if (list.length && list.at(-1)!.at > item.at) next.sort((a, b) => a.at - b.at);
  return next;
}

/**
 * One device in one call: its DroidHub connection, what it sends, and
 * everything it hears about the others. Components read `state` and re-render
 * when it's replaced; levels are separate, since they change ten times a second.
 */
export class Call {
  state: CallState;
  private readonly listeners = new Set<() => void>();
  private conn: RoomConnection | null = null;
  private connectionId = "";
  private people = new Map<string, RosterEntry>();
  private presence = new Map<string, Presence>();
  private micTrack: MediaStreamTrack | null = null;
  private micOut: LocalAudio | null = null;
  private camOut: LocalVideo | null = null;
  private camSide: RoomConnection | null = null;
  private screenSide: RoomConnection | null = null;
  private readonly sounds = new Map<RemoteAudio, HTMLAudioElement>();
  private readonly meters = new Map<string, Meter>();
  private audio: AudioContext | null = null;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private lobbyTimer: ReturnType<typeof setInterval> | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    meeting: MeetingInfo,
    readonly me: Me,
    tracks: { camera: MediaStreamTrack | null; mic: MediaStreamTrack | null }
  ) {
    this.micTrack = tracks.mic;
    this.state = {
      phase: "connecting",
      ending: null,
      meeting,
      startedAt: meeting.startedAt ?? Date.now(),
      joinedAt: Date.now(),
      mic: false,
      micBusy: false,
      camera: tracks.camera,
      camBusy: false,
      screen: null,
      hand: false,
      peers: [],
      lobby: [],
      speaker: null,
      listening: false,
      cards: [],
      segments: [],
      chat: [],
      notes: null,
      notice: null,
      soundBlocked: false,
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  private get over(): boolean {
    return this.state.phase === "over";
  }

  private set(change: Partial<CallState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  notice(text: string): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.set({ notice: text });
    this.noticeTimer = setTimeout(() => this.set({ notice: null }), 6000);
  }

  private url = (path: string) => `/api/meetings/${this.state.meeting.id}/${path}`;

  /* --------------------------------------------------------- connecting */

  /** Joins. Call it from a click: browsers only play sound after one. */
  async connect(): Promise<void> {
    this.audio = new AudioContext();
    const wantsCamera = this.state.camera !== null;
    const info = await apiPost<ConnectInfo>(this.url("connect"), { camera: wantsCamera });
    if (this.over) return;
    this.connectionId = info.connectionId;
    const conn = await new DroidHub({ key: info.streamKey })
      .room(info.roomId)
      .connect({ name: this.me.name, ...(info.video ? { video: info.video } : {}) });
    if (this.over) return void conn.disconnect();
    this.conn = conn;
    this.listen(conn);
    this.set({ phase: "live", startedAt: info.startedAt, joinedAt: Date.now() });
    rememberCall(this.state.meeting.id, this.state.meeting.title);
    this.meterTimer = setInterval(() => this.measure(), 100);

    await Promise.all([this.loadPeople(), this.loadTimeline()]).catch((err) => this.notice(messageOf(err)));
    this.refreshPeers();
    if (this.micTrack) await this.setMic(true);
    if (this.state.camera) await this.sendCamera(this.state.camera);
    this.tellPresence();
    if (this.me.role === "host" && this.state.meeting.access === "ask") {
      this.lobbyTimer = setInterval(() => void this.loadPeople().catch(() => {}), 5000);
    }
  }

  private listen(conn: RoomConnection): void {
    conn.video.on("stream", () => this.refreshPeers());
    conn.video.on("ended", () => this.refreshPeers());
    conn.audio.on("stream", (sound) => this.play(sound));
    conn.audio.on("ended", (sound) => this.stopPlaying(sound));
    conn.audio.on("blocked", (blocked) => this.set({ soundBlocked: blocked }));
    for (const sound of conn.audio.streams()) this.play(sound);
    this.set({ soundBlocked: conn.audio.blocked });

    conn.on("participant.joined", (p) => {
      const { personId, side } = readIdentity(p.identity);
      this.refreshPeers();
      if (side === null && p.identity !== BOT_IDENTITY) {
        if (!this.people.has(personId)) void this.loadPeople().catch(() => {});
        this.tellPresence([p.identity]);
      }
    });
    conn.on("participant.left", (p) => {
      if (readIdentity(p.identity).side === null) this.presence.delete(p.identity);
      this.refreshPeers();
    });
    conn.on("reconnecting", () => this.set({ phase: "reconnecting" }));
    conn.on("reconnected", () => {
      this.set({ phase: "live" });
      this.refreshPeers();
      this.tellPresence();
      void this.loadTimeline().catch(() => {});
    });
    conn.on("disconnected", () => void this.dropped());

    conn.data.on("state", (m) => {
      if (!m.from) return;
      const { mic, cam, hand } = m.json<Presence>();
      this.presence.set(m.from, { mic: Boolean(mic), cam: Boolean(cam), hand: Boolean(hand) });
      this.refreshPeers();
    });
    // Our server's messages have no sender, and Concierge's carry an identity
    // only our server can mint. Anything else on these topics is ignored.
    const trusted = <T>(topic: string, handler: (body: T) => void) =>
      conn.data.on(topic, (m) => {
        if (m.from === null || m.from === BOT_IDENTITY) handler(m.json<T>());
      });
    trusted<Segment>("caption", (s) => this.set({ segments: place(this.state.segments, s) }));
    trusted<Card>("card", (c) => this.set({ cards: place(this.state.cards, c) }));
    trusted<ChatMessage>("chat", (c) => this.set({ chat: place(this.state.chat, c) }));
    trusted("notes", () => void this.loadTimeline().catch(() => {}));
    trusted("roster", () => void this.loadPeople().catch(() => {}));
    trusted("lobby", () => void this.loadPeople().catch(() => {}));
    trusted<MeetingInfo>("meeting", (meeting) => {
      this.set({ meeting });
      if (meeting.status === "ended") this.finish("ended");
    });
    trusted<{ type: string }>("control", ({ type }) => {
      if (type === "mute" && this.state.mic) {
        void this.setMic(false);
        this.notice("The host muted you. Unmute when you want to speak.");
      }
    });
  }

  private async loadPeople(): Promise<void> {
    const { people, lobby } = await apiGet<{ people: RosterEntry[]; lobby: CallState["lobby"] }>(this.url("people"));
    this.people = new Map(people.map((p) => [p.id, p]));
    this.set({ lobby });
    this.refreshPeers();
  }

  private async loadTimeline(): Promise<void> {
    const t = await apiGet<Timeline>(this.url("timeline"));
    // Live messages can beat this answer: keep anything it doesn't have.
    this.set({
      meeting: t.meeting,
      notes: t.notes,
      cards: this.state.cards.reduce(place, t.cards),
      segments: this.state.segments.reduce(place, t.segments),
      chat: this.state.chat.reduce(place, t.chat),
    });
  }

  /** Rebuilds the list of others from who's connected and what they publish. */
  private refreshPeers(): void {
    if (!this.conn) return;
    const present = this.conn.participants();
    const cameras = new Map<string, RemoteVideo>();
    const screens = new Map<string, RemoteVideo>();
    for (const video of this.conn.video.streams()) {
      const { personId, side } = readIdentity(video.from);
      (side === "screen" ? screens : cameras).set(personId, video);
    }
    const peers = present
      .filter((p) => p.identity !== BOT_IDENTITY && readIdentity(p.identity).side === null && p.identity !== this.me.id)
      .map((p): Peer => {
        const known = this.people.get(p.identity);
        const presence = this.presence.get(p.identity);
        const camera = cameras.get(p.identity) ?? null;
        return {
          id: p.identity,
          // The server's list is the authority: a connection could call itself anything.
          name: known?.name ?? "Joining…",
          host: known?.role === "host",
          mic: presence?.mic ?? false,
          hand: presence?.hand ?? false,
          cam: camera !== null,
          camera,
          screen: screens.get(p.identity) ?? null,
        };
      });
    this.set({ peers, listening: present.some((p) => p.identity === BOT_IDENTITY) });
  }

  private tellPresence(to?: string[]): void {
    if (this.conn?.state !== "connected") return;
    const presence: Presence = { mic: this.state.mic, cam: this.state.camera !== null, hand: this.state.hand };
    void this.conn.data.send("state", JSON.stringify(presence), to ? { to } : undefined).catch(() => {});
  }

  /* -------------------------------------------------- what this one sends */

  setMic = async (on: boolean): Promise<void> => {
    if (this.state.micBusy || !this.conn) return;
    this.set({ micBusy: true });
    try {
      if (on) {
        if (!this.micTrack || this.micTrack.readyState === "ended") {
          await this.micOut?.stop();
          this.micOut = null;
          this.micTrack = await openDevice("microphone");
        }
        this.meter(this.me.id, this.micTrack);
        if (this.micOut) await this.micOut.unmute();
        else this.micOut = await this.conn.audio.publish(this.micTrack);
      } else await this.micOut?.mute();
      this.set({ mic: on });
      this.tellPresence();
    } catch (err) {
      this.notice(messageOf(err));
    } finally {
      this.set({ micBusy: false });
    }
  };

  setCamera = async (on: boolean): Promise<void> => {
    if (this.state.camBusy || !this.conn) return;
    this.set({ camBusy: true });
    try {
      if (on) await this.sendCamera(await openDevice("camera"));
      else {
        const { camera } = this.state;
        this.set({ camera: null });
        await this.camOut?.stop().catch(() => {});
        camera?.stop();
        this.camOut = null;
        await this.camSide?.disconnect();
        this.camSide = null;
      }
      this.tellPresence();
    } catch (err) {
      this.notice(messageOf(err));
    } finally {
      this.set({ camBusy: false });
    }
  };

  /** Publishes on the main connection if it may, or on a second one if it can't. */
  private async sendCamera(track: MediaStreamTrack): Promise<void> {
    this.set({ camera: track });
    track.addEventListener("ended", () => {
      if (this.state.camera === track) void this.setCamera(false);
    });
    try {
      let from = this.conn!;
      if (!from.can.includes("video.publish")) from = this.camSide = await this.openSide("cam");
      this.camOut = await from.video.publish(track);
    } catch (err) {
      track.stop();
      this.set({ camera: null });
      this.notice(messageOf(err));
    }
  }

  private async openSide(kind: SideKind): Promise<RoomConnection> {
    const info = await apiPost<SideInfo>(this.url("side"), { kind });
    return new DroidHub({ key: info.streamKey }).room(info.roomId).connect({ video: info.video, name: this.me.name });
  }

  toggleScreen = async (): Promise<void> => {
    if (this.state.screen) return this.stopScreen();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: true });
    } catch {
      return; // they closed the picker
    }
    const [track] = stream.getVideoTracks();
    const [sound] = stream.getAudioTracks();
    track.addEventListener("ended", () => void this.stopScreen());
    try {
      this.screenSide = await this.openSide("screen");
      await this.screenSide.video.publish(track, { resolution: "1080p", framerate: 15, priority: "resolution" });
      if (sound) await this.screenSide.audio.publish(sound, { quality: "music_stereo" });
      this.set({ screen: track });
    } catch (err) {
      for (const t of stream.getTracks()) t.stop();
      await this.stopScreen();
      this.notice(messageOf(err));
    }
  };

  private async stopScreen(): Promise<void> {
    this.state.screen?.stop();
    this.set({ screen: null });
    const side = this.screenSide;
    this.screenSide = null;
    await side?.disconnect();
  }

  toggleHand = (): void => {
    this.set({ hand: !this.state.hand });
    this.tellPresence();
  };

  sendChat = async (text: string): Promise<void> => {
    const { message } = await apiPost<{ message: ChatMessage }>(this.url("chat"), { text });
    this.set({ chat: place(this.state.chat, message) });
  };

  /** What a host does to someone else. */
  manage = async (personId: string, action: "admit" | "deny" | "mute" | "remove"): Promise<void> => {
    try {
      const { people, lobby } = await apiPost<{ people: RosterEntry[]; lobby: CallState["lobby"] }>(this.url("people"), {
        personId,
        action,
      });
      this.people = new Map(people.map((p) => [p.id, p]));
      this.set({ lobby });
      this.refreshPeers();
    } catch (err) {
      this.notice(messageOf(err));
    }
  };

  setListening = async (on: boolean): Promise<void> => {
    try {
      const { meeting } = await apiPost<{ meeting: MeetingInfo }>(this.url("listening"), { on });
      this.set({ meeting });
    } catch (err) {
      this.notice(messageOf(err));
    }
  };

  /* --------------------------------------------------------------- sound */

  private play(sound: RemoteAudio): void {
    const { personId, side } = readIdentity(sound.from);
    // Your own shared tab is already playing on this device.
    if (personId === this.me.id || this.sounds.has(sound)) return;
    const element = sound.attach();
    element.hidden = true;
    document.body.append(element);
    this.sounds.set(sound, element);
    if (side === null && sound.track) this.meter(personId, sound.track as MediaStreamTrack);
  }

  private stopPlaying(sound: RemoteAudio): void {
    this.sounds.get(sound)?.remove();
    this.sounds.delete(sound);
    const { personId, side } = readIdentity(sound.from);
    if (side === null) this.dropMeter(personId);
  }

  unblockSound = async (): Promise<void> => {
    await this.conn?.audio.unblock();
    await this.audio?.resume();
  };

  private meter(id: string, track: MediaStreamTrack): void {
    if (!this.audio) return;
    this.dropMeter(id);
    const source = this.audio.createMediaStreamSource(new MediaStream([track]));
    const analyser = this.audio.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    this.meters.set(id, { source, analyser, data: new Uint8Array(analyser.fftSize), level: 0 });
  }

  private dropMeter(id: string): void {
    this.meters.get(id)?.source.disconnect();
    this.meters.delete(id);
  }

  /** How loud someone is, from 0 to 1. */
  level = (id: string): number => this.meters.get(id)?.level ?? 0;

  private measure(): void {
    let loudest: string | null = null;
    let most = 0.12;
    for (const [id, m] of this.meters) {
      const muted = id === this.me.id && !this.state.mic;
      m.analyser.getByteTimeDomainData(m.data);
      let sum = 0;
      for (const v of m.data) sum += (v - 128) ** 2;
      const now = muted ? 0 : Math.min(1, (Math.sqrt(sum / m.data.length) / 128) * 6);
      // Rise at once, fall slowly, so that gaps between words don't flicker.
      m.level = now > m.level ? now : m.level * 0.82 + now * 0.18;
      if (m.level > most) {
        most = m.level;
        loudest = id;
      }
    }
    if (loudest !== this.state.speaker) this.set({ speaker: loudest });
  }

  /* -------------------------------------------------------------- leaving */

  /** The connection ended without us asking. Find out why. */
  private async dropped(): Promise<void> {
    if (this.over) return;
    try {
      const { meeting, me } = await apiGet<{ meeting: MeetingInfo; me: Me | null }>(this.url("me"));
      this.set({ meeting });
      if (meeting.status === "ended") return this.finish("ended");
      if (me?.status === "removed") return this.finish("removed");
      if (me && me.connectionId !== this.connectionId) return this.finish("moved");
    } catch {
      // Offline: the page offers a way back in.
    }
    this.finish("lost");
  }

  leave = (): void => this.finish("left");

  endForAll = async (): Promise<void> => {
    try {
      const { meeting } = await apiPost<{ meeting: MeetingInfo }>(this.url("end"));
      this.set({ meeting });
      this.finish("ended");
    } catch (err) {
      this.notice(messageOf(err));
    }
  };

  private finish(ending: Ending): void {
    if (this.over) return;
    for (const timer of [this.meterTimer, this.lobbyTimer]) if (timer) clearInterval(timer);
    if (ending !== "lost") rememberCall(null);
    this.micTrack?.stop();
    this.state.camera?.stop();
    this.state.screen?.stop();
    for (const element of this.sounds.values()) element.remove();
    this.sounds.clear();
    this.meters.clear();
    void this.audio?.close().catch(() => {});
    this.set({ phase: "over", ending, camera: null, screen: null, mic: false, peers: [] });
    for (const c of [this.conn, this.camSide, this.screenSide]) void c?.disconnect().catch(() => {});
  }
}
