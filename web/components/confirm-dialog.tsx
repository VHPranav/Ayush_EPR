"use client";
// In-page confirmation in place of the browser's own pop-up (window.confirm): askConfirm() can be called from any code,
// such as an API helper, and resolves true when staff press the confirm button. <ConfirmHost /> is mounted once.
import { useEffect, useId, useState } from "react";
import { Button, Modal } from "@/components/ui";

interface Ask {
  title: string; message: string; confirmLabel: string; danger: boolean;
  /** When set, staff must type a reason of at least minLength characters before confirming. */
  reason?: { label: string; minLength: number };
  resolve: (answer: string | null) => void;
}
let show: ((a: Ask) => void) | null = null;

type Opts = { title?: string; confirmLabel?: string; danger?: boolean };

export function askConfirm(message: string, opts: Opts = {}): Promise<boolean> {
  // Before the host is mounted (should not happen) fall back to the browser's pop-up.
  if (!show) return Promise.resolve(window.confirm(message));
  const open = show;
  return new Promise(resolve => open({ title: opts.title ?? "Please confirm", message, confirmLabel: opts.confirmLabel ?? "Continue",
    danger: !!opts.danger, resolve: a => resolve(a !== null) }));
}

/** U-11: like askConfirm, but the action needs a written reason (kept in the audit log). Resolves the reason, or null on Cancel. */
export function askReason(message: string, opts: Opts & { reasonLabel?: string; minLength?: number } = {}): Promise<string | null> {
  if (!show) { const r = window.prompt(message); return Promise.resolve(r && r.trim() ? r.trim() : null); }
  const open = show;
  return new Promise(resolve => open({ title: opts.title ?? "Please confirm", message, confirmLabel: opts.confirmLabel ?? "Continue",
    danger: opts.danger ?? true, reason: { label: opts.reasonLabel ?? "Reason", minLength: opts.minLength ?? 5 }, resolve }));
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    show = setAsk;
    return () => { show = null; };
  }, []);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const id = useId();
  const close = (a: string | null) => { ask?.resolve(a); setAsk(null); setReason(""); setTried(false); };
  const need = ask?.reason;
  const short = !!need && reason.trim().length < need.minLength;
  const confirm = () => {
    if (!need) return close("");
    if (short) { setTried(true); return; }
    close(reason.trim());
  };
  return (
    <Modal open={!!ask} onClose={() => close(null)} title={ask?.title ?? ""} footer={<>
      <Button onClick={() => close(null)}>Cancel</Button>
      <Button variant={ask?.danger ? "dangerSolid" : "primary"} onClick={confirm}>{ask?.confirmLabel}</Button>
    </>}>
      <p className="m-0 whitespace-pre-line text-sm text-ink-2">{ask?.message}</p>
      {need && (
        <div className="mt-3">
          <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">{need.label}</label>
          <textarea id={id} autoFocus rows={2} value={reason} onChange={e => setReason(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); confirm(); } }}
            aria-invalid={tried && short} aria-describedby={`${id}-hint`}
            className={`w-full rounded-xl border bg-white px-3 py-2 text-sm text-ink outline-none focus:ring-2 focus:ring-brand-ring ${tried && short ? "border-danger" : "border-line-strong"}`} />
          <p id={`${id}-hint`} className={`m-0 mt-1 text-xs ${tried && short ? "text-danger" : "text-muted"}`}>
            {tried && short ? `Write at least ${need.minLength} characters.` : "Saved in the audit log with your name."}
          </p>
        </div>
      )}
    </Modal>
  );
}
