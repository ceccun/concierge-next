/** Calls our own API, and turns its errors into ones that can be shown. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

async function send(path: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "offline", "Can't reach Concierge. Check your connection and try again.");
  }
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  throw new ApiError(res.status, body?.error?.code ?? "unknown", body?.error?.message ?? "Something went wrong. Try again.");
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const apiGet = async <T>(path: string) => (await (await send(path, { cache: "no-store" })).json()) as T;
export const apiPost = async <T>(path: string, body: unknown = {}) => (await (await send(path, post(body))).json()) as T;

/** Reads a streamed text answer, calling back with everything so far. */
export async function apiStream(
  path: string,
  body: unknown,
  onText: (soFar: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await send(path, { ...post(body), signal });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += value;
    onText(text);
  }
  if (!text) throw new ApiError(502, "empty", "Concierge couldn't answer just now. Try again.");
}

export const messageOf = (err: unknown) =>
  err instanceof Error && err.message ? err.message : "Something went wrong. Try again.";
