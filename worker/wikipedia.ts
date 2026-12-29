import { articleMatches } from "../src/lib/server/prompts";

/** Looks a term up on Wikipedia. Only the term is sent, never what was said. */

interface Article {
  text: string;
  url: string;
}

async function summary(title: string): Promise<Article | null> {
  const res = await fetch(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.trim().replaceAll(" ", "_"))}`,
    { headers: { "User-Agent": "video-call-notetaker/1.0" }, signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) return null;
  const page = (await res.json()) as { type?: string; extract?: string; content_urls?: { desktop?: { page?: string } } };
  const url = page.content_urls?.desktop?.page;
  if (page.type !== "standard" || !page.extract || !url) return null;
  return { text: page.extract, url };
}

/** The first sentence or two, short enough for a card. */
function opening(text: string): string {
  const sentences = [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)].map((s) => s.segment);
  let out = "";
  for (const s of sentences) {
    if (out && (out + s).length > 260) break;
    out += s;
  }
  return out.trim();
}

/** The article for a term, if there is one and it's about the same thing people meant. */
export async function lookUp(title: string, term: string, meaning: string, line: string): Promise<Article | null> {
  try {
    const article = await summary(title);
    if (!article || !(await articleMatches(term, meaning, line, article.text.slice(0, 600)))) return null;
    const text = opening(article.text);
    // A long first sentence is harder to read mid-call than our own explanation.
    return { url: article.url, text: text.length <= 320 ? text : meaning };
  } catch {
    return null;
  }
}
