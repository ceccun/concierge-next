"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";

type Tone = "solid" | "soft" | "danger" | "bare" | "off";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  icon?: ReactNode;
  busy?: boolean;
}

/** A 48px button. With no children it's square, and needs a `title` to name it. */
export function Button({ tone = "solid", icon, busy, children, className = "", title, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
      aria-label={rest["aria-label"] ?? title}
      data-tip={children ? undefined : title}
      className={`btn btn-${tone} ${children ? "" : "btn-square"} ${className}`}
    >
      {busy ? <Spinner /> : icon}
      {children && <span>{children}</span>}
    </button>
  );
}

export function LinkButton({ tone = "solid", icon, children, title, ...rest }: ComponentProps<typeof Link> & { tone?: Tone; icon?: ReactNode }) {
  return (
    <Link
      {...rest}
      aria-label={title}
      data-tip={title}
      className={`btn btn-${tone} ${children ? "" : "btn-square"}`}
    >
      {icon}
      {children && <span>{children}</span>}
    </Link>
  );
}

export const Spinner = () => <span className="spinner" aria-hidden />;

/** The tinted row that every form control sits in. */
export function Field({ icon, end, label, children }: { icon: ReactNode; end?: ReactNode; label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-icon">{icon}</span>
      <span className="sr-only">{label}</span>
      {children}
      {end && <span className="field-end">{end}</span>}
    </label>
  );
}

export function Switch({ on, onChange, label, about }: { on: boolean; onChange: (on: boolean) => void; label: string; about?: string }) {
  return (
    <label className="switch-row">
      <span>
        <span className="switch-name">{label}</span>
        {about && <span className="switch-about">{about}</span>}
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function CopyButton({ text, children, tone = "soft", icon }: { text: () => string; children: string; tone?: Tone; icon?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button tone={tone} icon={icon} onClick={() => void navigator.clipboard.writeText(text()).then(() => setCopied(true))}>
      {copied ? "Copied" : children}
    </Button>
  );
}

/** A button that opens a small menu. Escape or a click elsewhere closes it. */
export function Menu({ trigger, children }: { trigger: (open: () => void, isOpen: boolean) => ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="menu-root" ref={root}>
      {trigger(() => setOpen((o) => !o), open)}
      {open && (
        <div className="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

/** Reloads a server-rendered page every so often, while something is still being made. */
export function RefreshWhile({ when, everyMs }: { when: boolean; everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!when) return;
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [when, everyMs, router]);
  return null;
}

const never = () => () => {};
/** Text that depends on the reader's clock, language and time zone, so it's left out of the server's HTML. */
export const useLocalText = (make: () => string) => useSyncExternalStore(never, make, () => "");

const PHONE = "(max-width: 780px), (max-height: 500px)";
const watchPhone = (changed: () => void) => {
  const query = matchMedia(PHONE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
/** Whether there's only room for one thing at a time. */
export const useCompact = () => useSyncExternalStore(watchPhone, () => matchMedia(PHONE).matches, () => false);
