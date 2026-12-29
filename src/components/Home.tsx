"use client";

import { CalendarPlus, Check, Pencil, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { apiGet, apiPost, ApiError } from "@/lib/client/api";
import { Qr } from "./Qr";
import { Button, LinkButton } from "./ui";

export function Home({ name: known }: { name: string | null }) {
  const [name, setName] = useState(known);
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function save() {
    const next = input.current!.value.replace(/\s+/g, " ").trim().slice(0, 60);
    document.cookie = `cg_name=${encodeURIComponent(next)}; path=/; max-age=${next ? 31536000 : 0}; samesite=lax`;
    setName(next || null);
    setEditing(false);
  }

  return (
    <>
      <section className="col-main col-centre">
        {editing ? (
          <form
            className="name-edit"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input
              ref={input}
              defaultValue={name ?? ""}
              aria-label="Your name"
              maxLength={60}
              autoFocus
              autoComplete="name"
              onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
            />
            <Button type="submit" tone="bare" title="Save name" icon={<Check />} />
          </form>
        ) : (
          <h1 className="title">
            {name ? `Hey there, ${name.split(" ")[0]}` : "Concierge"}
            {name && <Button tone="bare" title="Change your name" icon={<Pencil />} onClick={() => setEditing(true)} />}
          </h1>
        )}
        <p>Let&apos;s get that meeting started.</p>
        <div className="row home-actions">
          <LinkButton href="/new" icon={<Video />}>
            New call
          </LinkButton>
          <LinkButton href="/new?later=1" tone="soft" icon={<CalendarPlus />} title="Schedule a call">
            <span className="phone-only">Schedule a call</span>
          </LinkButton>
        </div>
        <p>Use a call link to join an existing conversation.</p>
      </section>
      <Receive />
    </>
  );
}

interface Waiting {
  code: string;
  expiresAt: number;
}
// Shared across mounts, so that going back and forth keeps one code alive.
let waiting: Promise<Waiting> | null = null;

/** Shows a code that a phone in a call can scan to move the call to this screen. */
function Receive() {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    let current: Waiting | null = null;
    async function check() {
      if (stop || document.hidden || matchMedia("(max-width: 600px)").matches) return;
      try {
        if (!current || current.expiresAt - Date.now() < 30_000) {
          if (current) waiting = null;
          const next = await (waiting ??= apiPost<Waiting>("/api/handoff"));
          if (stop) return;
          // A code left over from an earlier visit may be about to lapse.
          if (next.expiresAt - Date.now() < 30_000) return void (waiting = null);
          current = next;
          setCode(next.code);
          return;
        }
        const { meetingId } = await apiGet<{ meetingId: string | null }>(`/api/handoff/${current.code}`);
        if (meetingId && !stop) {
          waiting = null;
          router.push(`/${meetingId}?go=1`);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status !== 0) {
          waiting = null;
          current = null;
        }
      }
    }
    void check();
    const timer = setInterval(() => void check(), 2500);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [router]);

  return (
    <aside className="col-qr">
      <Qr value={code && `${location.origin}/h/${code}`} label="Code for moving a call to this screen" />
      <p>Scan this QR code on your phone to transfer your conversation here.</p>
    </aside>
  );
}
