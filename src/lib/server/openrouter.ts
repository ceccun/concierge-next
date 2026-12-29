import { z } from "zod";

/** Whisper and DeepSeek, both through OpenRouter. */

const BASE = "https://openrouter.ai/api/v1";
export const CHAT_MODEL = process.env.CONCIERGE_CHAT_MODEL ?? "deepseek/deepseek-v4.1-flash";
export const SPEECH_MODEL = process.env.CONCIERGE_SPEECH_MODEL ?? "openai/whisper-large-v3";

/** Only providers that don't keep or train on what's sent: these are private conversations. */
const PRIVATE = { data_collection: "deny" } as const;

export interface ChatTurn {
  role: "system" | "user" | "assistant";
  content: string;
}

async function post(path: string, body: unknown, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY isn't set");
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`OpenRouter ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

/** One retry: a dropped sentence or missed card is worth a second try, not a third. */
async function twice<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch {
    await new Promise((r) => setTimeout(r, 400));
    return work();
  }
}

/** Turns one stretch of speech (a WAV file) into text. */
export function transcribe(wav: Buffer, options: { language?: string | null; prompt?: string }): Promise<string> {
  const body = {
    model: SPEECH_MODEL,
    input_audio: { data: wav.toString("base64"), format: "wav" },
    temperature: 0,
    provider: PRIVATE,
    ...(options.language ? { language: options.language } : {}),
    ...(options.prompt ? { prompt: options.prompt } : {}),
  };
  return twice(async () => {
    const json = (await (await post("/audio/transcriptions", body, 20_000)).json()) as { text?: string };
    return (json.text ?? "").replace(/\s+/g, " ").trim();
  });
}

/** Asks for an answer in a fixed shape, and checks that it has that shape. */
export function askForJson<T extends z.ZodType>(
  name: string,
  schema: T,
  messages: ChatTurn[],
  options: { think?: boolean; maxTokens?: number; timeoutMs?: number } = {}
): Promise<z.infer<T>> {
  const body = {
    model: CHAT_MODEL,
    messages,
    max_tokens: options.maxTokens ?? 3000,
    temperature: 0.2,
    reasoning: options.think ? { effort: "low" } : { enabled: false },
    response_format: { type: "json_schema", json_schema: { name, strict: true, schema: z.toJSONSchema(schema) } },
    provider: { ...PRIVATE, require_parameters: true },
  };
  return twice(async () => {
    const res = await post("/chat/completions", body, options.timeoutMs ?? 30_000);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content ?? "";
    return schema.parse(JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
  });
}

/** Streams a plain-text answer as it's written. */
export async function streamAnswer(messages: ChatTurn[], signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const res = await post(
    "/chat/completions",
    {
      model: CHAT_MODEL,
      messages,
      stream: true,
      max_tokens: 1200,
      temperature: 0.3,
      reasoning: { enabled: false },
      provider: PRIVATE,
    },
    60_000,
    signal
  );
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  return res.body!.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
          const event = JSON.parse(line.slice(6)) as {
            choices?: { delta?: { content?: string } }[];
            error?: { message: string };
          };
          if (event.error) throw new Error(event.error.message);
          const text = event.choices?.[0]?.delta?.content;
          if (text) controller.enqueue(encoder.encode(text));
        }
      },
    })
  );
}
