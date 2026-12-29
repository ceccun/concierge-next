/**
 * Cuts one person's sound into stretches of speech, by loudness against the
 * room's own background noise. Each person arrives on their own track, so
 * there's no working out who's talking.
 */

export const SAMPLE_RATE = 16_000;
const WINDOW = SAMPLE_RATE / 50; // 20 ms
const PREROLL = 15; // 300 ms kept from before speech was noticed
const START = 3; // 60 ms of sound starts a stretch
const END = 32; // 640 ms of quiet ends it
const SOFT_LIMIT = 350; // after 7 s, end at the next 160 ms breath
const BREATH = 8;
const HARD_LIMIT = 700; // 14 s
const MIN_VOICED = 10; // 200 ms, or it was a cough or a click
const QUIETEST = 0.006;

export interface Speech {
  samples: Int16Array;
  at: number;
  endAt: number;
}

export class SpeechCutter {
  private pending: number[] = [];
  private preroll: Int16Array[] = [];
  private stretch: Int16Array[] | null = null;
  private floor = 0.003;
  private loud = 0;
  private quiet = 0;
  private voiced = 0;
  private startedAt = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly onSpeech: (speech: Speech) => void) {}

  push(samples: Int16Array): void {
    for (const s of samples) this.pending.push(s);
    while (this.pending.length >= WINDOW) this.window(Int16Array.from(this.pending.splice(0, WINDOW)));
    // Muting stops the sound entirely, so quiet has to be noticed by the clock too.
    if (this.timer) clearTimeout(this.timer);
    this.timer = this.stretch ? setTimeout(() => this.finish(), 900) : null;
  }

  /** Ends the current stretch now, for when someone leaves or the call ends. */
  finish(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const stretch = this.stretch;
    this.stretch = null;
    this.loud = this.quiet = 0;
    if (!stretch || this.voiced < MIN_VOICED) return;
    const samples = new Int16Array(stretch.length * WINDOW);
    stretch.forEach((w, i) => samples.set(w, i * WINDOW));
    this.onSpeech({ samples, at: this.startedAt, endAt: this.startedAt + stretch.length * 20 });
  }

  private window(w: Int16Array): void {
    let sum = 0;
    for (const s of w) sum += s * s;
    const level = Math.sqrt(sum / w.length) / 32768;
    const speaking = level > Math.max(this.floor * 3, QUIETEST);
    // Follow the background down quickly and up slowly, and not during speech.
    if (level < this.floor) this.floor = this.floor * 0.8 + level * 0.2;
    else if (!speaking || !this.stretch) this.floor = Math.min(this.floor * 0.995 + level * 0.005, 0.02);

    if (!this.stretch) {
      this.preroll.push(w);
      if (this.preroll.length > PREROLL) this.preroll.shift();
      this.loud = speaking ? this.loud + 1 : 0;
      if (this.loud < START) return;
      this.stretch = this.preroll;
      this.preroll = [];
      this.voiced = this.loud;
      this.quiet = 0;
      this.startedAt = Date.now() - this.stretch.length * 20;
      return;
    }
    this.stretch.push(w);
    if (speaking) {
      this.voiced++;
      this.quiet = 0;
    } else this.quiet++;
    const length = this.stretch.length;
    if (this.quiet >= END || (length > SOFT_LIMIT && this.quiet >= BREATH) || length >= HARD_LIMIT) this.finish();
  }
}

/** Wraps 16-bit mono samples as a WAV file. */
export function wav(samples: Int16Array): Buffer {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(SAMPLE_RATE, 24);
  head.writeUInt32LE(SAMPLE_RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Things Whisper writes when it hears noise. None of them are said in calls. */
const NOISE = /^(?:[\s.,!?…-]*|\[.*\]|\(.*\)|♪.*|(?:thanks|thank you)(?: so much| very much)? for watching.*|(?:please )?(?:like and )?subscribe.*|subtitles? (?:by|created).*)$/i;

export const isNoise = (text: string) => NOISE.test(text);
