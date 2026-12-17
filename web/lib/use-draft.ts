"use client";
// Saves a clinical form as an unsigned draft on the server while the clinician types (2 s after the last change),
// and brings the draft back when the form is opened again, on any computer. Signing the record is still a separate,
// deliberate step; the server removes the draft when the record is signed. See /api/patients/:id/drafts.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { usePatient } from "@/lib/patient";

export type DraftSection = "INTEGRATED_CLINICAL_ASSESSMENT" | "INITIAL_EXAM" | "AYURVEDA_ASSESSMENT" | "TREATMENT_PLAN" | "NOTE";
export type DraftState =
  | { state: "idle" }
  | { state: "saving" }
  | { state: "saved"; at: string }
  | { state: "error"; message: string };
interface SavedDraft { section: string; payload: unknown; created_at: string; updated_at: string }

const DELAY = 2000;
const RETRY = 10000;

/**
 * `value` is what to keep (any JSON object); `dirty` is true once the clinician has changed something.
 * `onRestore` receives a saved draft when the form opens. `signedAt` is when the record shown was signed:
 * a draft older than that is still restored, with `staleDraft` set so the page can say so.
 */
export function useDraft<T extends object>({ patientId, section, value, dirty, enabled, signedAt, onRestore }: {
  patientId: string; section: DraftSection; value: T; dirty: boolean; enabled: boolean; signedAt?: string | null;
  onRestore: (payload: T) => void;
}) {
  const [status, setStatus] = useState<DraftState>({ state: "idle" });
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const [staleDraft, setStaleDraft] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const json = JSON.stringify(value);
  const route = `/api/patients/${patientId}/drafts/${section}`;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const lastSaved = useRef<string | null>(null);
  const pending = useRef<string | null>(null);
  const stopped = useRef(false);
  const restore = useRef(onRestore);
  useEffect(() => { restore.current = onRestore; });
  const retry = useRef<((text: string) => Promise<void>) | null>(null);

  const put = useCallback(async (text: string) => {
    if (stopped.current) return;
    setStatus({ state: "saving" });
    const run = api<SavedDraft>(route, { method: "PUT", body: { payload: JSON.parse(text) } }).then(d => {
      lastSaved.current = text;
      if (pending.current === text) pending.current = null;
      if (!stopped.current) { setHasDraft(true); setStatus({ state: "saved", at: d.updated_at }); }
    }).catch(e => {
      if (stopped.current) return;
      setStatus({ state: "error", message: errMsg(e) });
      // Try again later with whatever is newest then.
      timer.current = setTimeout(() => { timer.current = null; if (pending.current) void retry.current?.(pending.current); }, RETRY);
    });
    inflight.current = run;
    await run;
    if (inflight.current === run) inflight.current = null;
  }, [route]);
  useEffect(() => { retry.current = put; }, [put]);

  // Bring back a saved draft when the form opens.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api<SavedDraft[]>(`/api/patients/${patientId}/drafts`).then(list => {
      const d = list.find(x => x.section === section);
      if (!live || !d || !d.payload || typeof d.payload !== "object") return;
      lastSaved.current = JSON.stringify(d.payload);
      restore.current(d.payload as T);
      setHasDraft(true);
      setRestoredAt(d.updated_at);
      setStaleDraft(!!signedAt && new Date(d.updated_at) < new Date(signedAt));
      setStatus({ state: "saved", at: d.updated_at });
    }).catch(() => {});
    return () => { live = false; };
    // Only when the form opens for this patient and form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, patientId, section]);

  // Save 2 s after the last change.
  useEffect(() => {
    if (!enabled || !dirty || json === lastSaved.current) return;
    pending.current = json;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; void put(json); }, DELAY);
  }, [enabled, dirty, json, put]);

  // Leaving the page: save at once; closing the browser tab before that warns.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pending.current && !stopped.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (timer.current) clearTimeout(timer.current);
      const text = pending.current;
      if (text && !stopped.current) api(route, { method: "PUT", body: { payload: JSON.parse(text) } }).catch(() => {});
    };
  }, [route]);

  /** Call before signing: waits for a save in progress and stops autosaving (the server removes the draft on signing). */
  const beforeSign = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    stopped.current = true;
    if (inflight.current) await inflight.current.catch(() => {});
  }, []);
  /** Signing failed: autosave again. */
  const resume = useCallback(() => { stopped.current = false; if (pending.current) void put(pending.current); }, [put]);
  /** After a successful sign. */
  const { markClean } = usePatient();
  const signed = useCallback(() => { pending.current = null; lastSaved.current = null; stopped.current = false; setHasDraft(false); setRestoredAt(null); setStatus({ state: "idle" }); markClean(); }, [markClean]);

  /** Throws away the draft; the caller puts the form back to the signed record. */
  const discard = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    stopped.current = true;
    if (inflight.current) await inflight.current.catch(() => {});
    await api(route, { method: "DELETE" });
    pending.current = null;
    lastSaved.current = null;
    setHasDraft(false);
    setRestoredAt(null);
    setStaleDraft(false);
    setStatus({ state: "idle" });
    stopped.current = false;
  }, [route]);

  return { status, hasDraft, restoredAt, staleDraft, beforeSign, resume, signed, discard };
}
