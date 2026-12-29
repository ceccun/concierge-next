import { DroidHub, type RoomConnection } from "@droidhub/sdk-node";
import { BOT_IDENTITY, readIdentity, type Segment } from "../src/lib/shared";
import { transcribe } from "../src/lib/server/openrouter";
import { draftCards, transcriptText, writeNotes } from "../src/lib/server/prompts";
import {
  addCard,
  addSegment,
  appsOf,
  attendees,
  cardsOf,
  getMeeting,
  getPerson,
  saveNotes,
  segmentsOf,
  type MeetingRow,
} from "../src/lib/server/store";
import { isNoise, SAMPLE_RATE, SpeechCutter, wav, type Speech } from "./speech";
import { lookUp } from "./wikipedia";

const words = (segments: Segment[]) => segments.reduce((n, s) => n + s.text.split(" ").length, 0);

/** Post cards this soon after something worth reading, or this long after anything at all. */
const CARD_WORDS = 14;
const CARD_GAP_MS = 5_000;
const CARD_WAIT_MS = 12_000;
/** Rewrite the notes at most this often. */
const NOTES_GAP_MS = 25_000;
const NOTES_WORDS = 30;

/**
 * Concierge in one call. It joins the DroidHub room as a visible participant,
 * hears each person on their own track, and tells the room what it writes.
 */
export class Notetaker {
  private conn: RoomConnection | null = null;
  private readonly cutters = new Map<string, SpeechCutter>();
  private readonly transcribing = new Set<Promise<void>>();
  /** Said, but not yet looked at for cards. */
  private fresh: Segment[] = [];
  private recent: Segment[] = [];
  private freshSince = 0;
  private cardsAt = 0;
  private cardsBusy: Promise<void> | null = null;
  private notesWords = 0;
  private notesAt = 0;
  private notesBusy: Promise<void> | null = null;
  private ticker: NodeJS.Timeout | null = null;
  private leaving = false;
  private left: Promise<void> | null = null;

  constructor(
    readonly meeting: MeetingRow,
    private readonly dh: DroidHub,
    private readonly onLost: () => void
  ) {}

  private log(message: string, detail: unknown = ""): void {
    console.log(`[${this.meeting.id}]`, message, detail);
  }

  async join(): Promise<void> {
    const conn = await this.dh.room(this.meeting.room_id!).connect({
      identity: BOT_IDENTITY,
      name: "Concierge",
      can: ["audio.receive", "data.publish"],
    });
    this.conn = conn;
    conn.audio.on("stream", (sound) => {
      const { personId, side } = readIdentity(sound.from);
      if (side) return; // the sound of a shared screen isn't someone talking
      const cutter = new SpeechCutter((speech) => this.heard(personId, speech));
      this.cutters.set(sound.from, cutter);
      void (async () => {
        try {
          for await (const frame of sound.frames({ sampleRate: SAMPLE_RATE, channels: 1 })) cutter.push(frame.samples);
        } catch (err) {
          this.log("stopped hearing someone", err);
        }
        cutter.finish();
      })();
    });
    conn.audio.on("ended", (sound) => this.cutters.get(sound.from)?.finish());
    conn.on("disconnected", () => {
      if (!this.leaving) this.onLost();
    });
    this.recent = segmentsOf(this.meeting.id).slice(-30);
    this.ticker = setInterval(() => this.tick(), 1000);
    this.log("joined");
  }

  /** How many people are connected, not counting Concierge or side connections. */
  people(): number {
    return (this.conn?.participants() ?? []).filter((p) => readIdentity(p.identity).side === null).length;
  }

  /** Leaves the call, after writing down anything still being said. */
  leave(): Promise<void> {
    return (this.left ??= this.finishUp());
  }

  private async finishUp(): Promise<void> {
    this.leaving = true;
    if (this.ticker) clearInterval(this.ticker);
    for (const cutter of this.cutters.values()) cutter.finish();
    await this.conn?.disconnect().catch(() => {});
    await Promise.allSettled(this.transcribing);
    await Promise.allSettled([this.cardsBusy, this.notesBusy]);
    if (this.fresh.length) await this.postCards();
    this.log("left");
  }

  private async tell(topic: string, body: unknown): Promise<void> {
    try {
      if (this.conn?.state === "connected") await this.conn.data.send(topic, JSON.stringify(body));
    } catch (err) {
      // The room closing under the last few words is normal: they're saved, and in the recap.
      if (!this.leaving) this.log(`couldn't send ${topic}:`, err instanceof Error ? err.message : err);
    }
  }

  private heard(personId: string, speech: Speech): void {
    const work = this.writeDown(personId, speech).catch((err) => this.log("couldn't transcribe", err));
    this.transcribing.add(work);
    void work.finally(() => this.transcribing.delete(work));
  }

  private async writeDown(personId: string, speech: Speech): Promise<void> {
    const person = getPerson(personId);
    if (!person) return;
    // Names and terms already in play help Whisper spell them.
    const terms = cardsOf(this.meeting.id)
      .filter((c) => c.kind === "word")
      .slice(-8)
      .map((c) => c.title);
    const text = await transcribe(wav(speech.samples), {
      language: this.meeting.language,
      prompt: [...attendees(this.meeting.id), ...terms].join(", "),
    });
    if (isNoise(text)) return;
    const segment = addSegment(this.meeting.id, {
      personId,
      name: person.name,
      text,
      at: speech.at,
      endAt: speech.endAt,
    });
    if (!this.fresh.length) this.freshSince = Date.now();
    this.fresh.push(segment);
    await this.tell("caption", segment);
  }

  private tick(): void {
    const now = Date.now();
    const apps = appsOf(this.meeting);
    if (apps.includes("happening") && this.fresh.length && !this.cardsBusy && now - this.cardsAt > CARD_GAP_MS) {
      if (words(this.fresh) >= CARD_WORDS || now - this.freshSince > CARD_WAIT_MS) {
        this.cardsBusy = this.postCards().finally(() => (this.cardsBusy = null));
      }
    } else if (!apps.includes("happening")) this.fresh = [];
    if (apps.includes("notes") && !this.notesBusy && now - this.notesAt > NOTES_GAP_MS) {
      const said = segmentsOf(this.meeting.id);
      const count = words(said);
      if (count - this.notesWords < NOTES_WORDS) return;
      this.notesAt = now;
      this.notesWords = count;
      this.notesBusy = this.updateNotes(said).finally(() => (this.notesBusy = null));
    }
  }

  private async postCards(): Promise<void> {
    this.cardsAt = Date.now();
    const fresh = this.fresh.sort((a, b) => a.at - b.at);
    this.fresh = [];
    const before = this.recent;
    this.recent = [...before, ...fresh].slice(-30);
    try {
      const drafts = await draftCards({
        title: this.meeting.title,
        people: attendees(this.meeting.id),
        startedAt: getMeeting(this.meeting.id)!.started_at!,
        posted: cardsOf(this.meeting.id),
        before,
        fresh,
      });
      await Promise.all(
        drafts.map(async (draft) => {
          const line = fresh[draft.line - 1] ?? fresh.at(-1)!;
          const known = cardsOf(this.meeting.id).some(
            (c) => c.kind === draft.kind && c.title.toLowerCase() === draft.title.toLowerCase()
          );
          if (known || !draft.title.trim() || !draft.body.trim()) return;
          const article =
            draft.kind === "word" && draft.wikipedia
              ? await lookUp(draft.wikipedia, draft.title, draft.body, line.text)
              : null;
          const card = addCard(this.meeting.id, {
            kind: draft.kind,
            title: draft.title.trim().replace(/\.$/, ""),
            body: article?.text ?? draft.body.trim(),
            at: line.at,
            saidBy: line.name,
            quote: line.text,
            sourceUrl: article?.url ?? null,
          });
          this.log(`card: ${card.kind}`, card.title);
          await this.tell("card", card);
        })
      );
    } catch (err) {
      this.log("couldn't write cards", err);
    }
  }

  private async updateNotes(said: Segment[]): Promise<void> {
    try {
      const m = getMeeting(this.meeting.id)!;
      saveNotes(m.id, await writeNotes(m.title, attendees(m.id), transcriptText(said, m.started_at!)));
      // The notes can outgrow a data message, so pages fetch them.
      await this.tell("notes", {});
    } catch (err) {
      this.log("couldn't write notes", err);
    }
  }
}
