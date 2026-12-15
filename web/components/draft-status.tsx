"use client";
// What the clinical forms show about their automatic draft (lib/use-draft.ts): a banner when a draft was brought
// back, and the save state in the bar next to the Sign and save button.
import type { ReactNode } from "react";
import { fmtDateTime } from "@/lib/format";
import type { useDraft } from "@/lib/use-draft";
import { Button } from "@/components/ui";

type Draft = ReturnType<typeof useDraft>;

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });

/** "Your unsigned draft from … was restored", with Discard draft. */
export function DraftBanner({ draft, signedBy, onDiscard }: { draft: Draft; signedBy?: string | null; onDiscard: () => void }) {
  if (!draft.restoredAt) return null;
  return (
    <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn/40 bg-warn-soft px-5 py-3 text-sm text-ink">
      <span>
        <b>Your unsigned draft from {fmtDateTime(draft.restoredAt)} was restored.</b> It is not part of the record until you sign it.
        {draft.staleDraft && <> A newer record was signed after this draft{signedBy ? ` by ${signedBy}` : ""}: check it before signing.</>}
      </span>
      <Button onClick={onDiscard}>Discard draft</Button>
    </div>
  );
}

/** The save state for the bar: draft saving / saved / not saved, otherwise `fallback` (unsaved changes, last signed…). */
export function DraftStatus({ draft, fallback }: { draft: Draft; fallback: ReactNode }) {
  const st = draft.status;
  if (st.state === "saving") return <>Saving draft…</>;
  if (st.state === "error") return <b className="text-danger">Draft not saved ({st.message}). Retrying; do not close this page.</b>;
  if (st.state === "saved") return <>Draft saved {hhmm(st.at)} · <b className="text-warn">not signed yet</b></>;
  return <>{fallback}</>;
}

/** Discard draft next to the Sign and save button (when the banner is not already offering it). */
export function DiscardDraftButton({ draft, onDiscard }: { draft: Draft; onDiscard: () => void }) {
  return draft.hasDraft && !draft.restoredAt ? <Button onClick={onDiscard}>Discard draft</Button> : null;
}
