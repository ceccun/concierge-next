import { cookies } from "next/headers";

/** The name this browser used last, or null. */
export async function knownName(): Promise<string | null> {
  const value = (await cookies()).get("cg_name")?.value;
  if (!value) return null;
  try {
    // Set encoded, and Next may or may not have decoded it already.
    return decodeURIComponent(value).slice(0, 60) || null;
  } catch {
    return value.slice(0, 60);
  }
}
