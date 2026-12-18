"use client";
// Today's visit for the open patient, on every patient page (J-13): Check-in › Exam › Prescription › Dispense ›
// Invoice › Discharge › Complete, each with its state, and one "Next" button to the first step still to do.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { DATA_CHANGED_EVENT } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { usePatient } from "@/lib/patient";
import { useToday } from "@/lib/queue";
import { useToast } from "@/lib/toast";
import type { Perm } from "@/lib/types";
import { PATIENTS_CHANGED, useFetch } from "@/lib/use-fetch";

interface VisitToday {
  appointment: { appointment_id: string; appointment_at: string; type: string | null; status: string; checked_in_at: string | null } | null;
  exam: { initial: number; any: number; everInitial: boolean } | null;
  prescriptions: { total: number; with_meds: number; dispensed: number } | null;
  invoices: { total: number; paid: number } | null;
  discharges: number | null;
}

type State = "done" | "now" | "todo" | "optional" | "none";
interface Step { key: string; label: string; state: State; href: string; detail?: string; optional?: boolean }

const STYLE: Record<State, string> = {
  done: "border-good bg-good-soft text-good",
  now: "border-warn bg-warn-soft text-ink",
  todo: "border-line-strong bg-white text-ink-2",
  optional: "border-dashed border-line-strong bg-white text-muted",
  none: "border-line bg-subtle text-muted",
};
const MARK: Record<State, string> = { done: "✓", now: "●", todo: "", optional: "", none: "–" };
const TITLE: Record<State, string> = { done: "Done", now: "Next to do", todo: "Not yet", optional: "Optional: only when needed", none: "Nothing to do" };

/** The steps of today's visit from the counts; null when the patient has no visit today (or it was a no-show). */
export function visitSteps(v: VisitToday, can: (p: Perm) => boolean): Step[] | null {
  const a = v.appointment;
  if (!a || a.status === "NO_SHOW") return null;
  const arrived = !!a.checked_in_at || ["CHECKED_IN", "IN_CONSULTATION", "COMPLETED"].includes(a.status);
  const steps: Step[] = [{ key: "checkin", label: "Check-in", state: arrived ? "done" : "todo", href: "/queue" }];
  if (v.exam) {
    // A new-exam visit, or a patient never examined, starts on the Initial exam; otherwise the Doctor page.
    // (An initial exam written today keeps the step named so after it is saved.)
    const initial = (a.type ?? "").toUpperCase() === "NEW EXAM" || !v.exam.everInitial || v.exam.initial > 0;
    steps.push({ key: "exam", label: initial ? "Initial exam" : "Doctor", state: (initial ? v.exam.initial : v.exam.any) > 0 ? "done" : "todo", href: initial ? "/exam" : "/doctor" });
  }
  if (v.prescriptions) {
    const rx = v.prescriptions;
    steps.push({ key: "rx", label: "Prescription", state: rx.total > 0 ? "done" : "optional", href: "/prescription", optional: true });
    steps.push({ key: "dispense", label: "Dispense", href: can("pharmacy.write") ? "/dispensing" : "/prescription",
      state: rx.with_meds === 0 ? "none" : rx.dispensed >= rx.with_meds ? "done" : "todo",
      detail: rx.with_meds > 1 ? `${rx.dispensed}/${rx.with_meds}` : undefined });
  }
  if (v.invoices) {
    const b = v.invoices;
    steps.push({ key: "invoice", label: b.total > 0 && b.paid < b.total ? "Invoice · unpaid" : "Invoice", href: "/billing",
      state: b.total > 0 && b.paid >= b.total ? "done" : "todo", detail: b.total > 1 ? `${b.paid}/${b.total}` : undefined });
  }
  if (v.discharges !== null) steps.push({ key: "discharge", label: "Discharge", state: v.discharges > 0 ? "done" : "optional", href: "/discharge", optional: true });
  steps.push({ key: "complete", label: "Complete", state: a.status === "COMPLETED" ? "done" : "todo", href: "/queue" });
  // The first required step not done is the one to do now.
  const next = steps.find(s => !s.optional && s.state === "todo");
  if (next) next.state = "now";
  return steps;
}

export function VisitBar() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const pathname = usePathname();
  // Today in the browser's time zone, set after mount (and at midnight).
  const day = useToday();
  const id = patient?.patient_id;
  const visit = useFetch<VisitToday>(id && day ? `/api/patients/${id}/visit-today?from=${encodeURIComponent(day.from)}&to=${encodeURIComponent(day.to)}` : null);
  const { reload } = visit;
  // Asked again after every page change, a saved patient, a booking or invoice elsewhere, and when the window is back.
  useEffect(() => {
    const t = setTimeout(reload, 0);
    return () => clearTimeout(t);
  }, [pathname, patient, reload]);
  useEffect(() => {
    // Any save (exam, prescription, dispensing, invoice, payment, discharge, check-in): look again shortly after.
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(t); t = setTimeout(reload, 300); };
    window.addEventListener(PATIENTS_CHANGED, reload);
    window.addEventListener("focus", reload);
    window.addEventListener(DATA_CHANGED_EVENT, soon);
    return () => {
      clearTimeout(t);
      window.removeEventListener(PATIENTS_CHANGED, reload); window.removeEventListener("focus", reload); window.removeEventListener(DATA_CHANGED_EVENT, soon);
    };
  }, [reload]);

  // A step that has just become done (J-13): say so with the next step, and make the Next button stand out briefly.
  const toast = useToast();
  const seen = useRef<{ id: string; done: Set<string> } | null>(null);
  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    if (!id || !visit.data) return;
    const now = visitSteps(visit.data, can);
    const done = new Set((now ?? []).filter(s => s.state === "done").map(s => s.key));
    const before = seen.current?.id === id ? seen.current.done : null;
    seen.current = { id, done };
    if (!before || !now) return;
    const fresh = now.find(s => done.has(s.key) && !before.has(s.key));
    if (!fresh) return;
    const next = now.find(s => s.state === "now");
    toast(next ? `${fresh.label} done. Next: ${next.label}` : fresh.key === "complete" ? "Today's visit is complete." : `${fresh.label} done. Today's visit is complete.`);
    const on = setTimeout(() => setPulse(true), 0), off = setTimeout(() => setPulse(false), 4000);
    return () => { clearTimeout(on); clearTimeout(off); };
  }, [id, visit.data, can, toast]);

  const steps = visit.data ? visitSteps(visit.data, can) : null;
  if (!steps || !visit.data?.appointment) return null;
  const next = steps.find(s => s.state === "now");
  const at = new Date(visit.data.appointment.appointment_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

  return (
    <nav aria-label="Today's visit" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-white px-3.5 py-2.5">
      <span className="text-xs font-semibold text-muted" title={`Today's visit at ${at}${visit.data.appointment.type ? `, ${visit.data.appointment.type.toLowerCase()}` : ""}`}>Today {at}</span>
      <ol className="m-0 flex flex-1 list-none flex-wrap items-center gap-1 p-0">
        {steps.map((s, i) => (
          <li key={s.key} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden className="text-muted">›</span>}
            <Link href={s.href} title={TITLE[s.state]} aria-current={pathname === s.href ? "page" : undefined}
              className={`rounded-lg border px-2 py-0.5 text-xs font-semibold hover:underline ${STYLE[s.state]} ${pathname === s.href ? "ring-2 ring-brand/30" : ""}`}>
              {s.label}{s.detail ? ` ${s.detail}` : ""}{MARK[s.state] ? <span aria-hidden> {MARK[s.state]}</span> : null}
              <span className="sr-only"> ({TITLE[s.state]})</span>
            </Link>
          </li>
        ))}
      </ol>
      {next ? (
        <Link href={next.href} className={`inline-flex items-center gap-1.5 rounded-xl border border-brand bg-brand px-3 py-1.5 text-sm font-semibold text-white shadow-xs transition-shadow hover:bg-brand-hover ${pulse ? "animate-pulse ring-4 ring-brand/30" : ""}`}>
          Next: {next.label} <ArrowRight size={15} aria-hidden />
        </Link>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-good"><CheckCircle2 size={16} aria-hidden /> Visit complete</span>
      )}
    </nav>
  );
}
