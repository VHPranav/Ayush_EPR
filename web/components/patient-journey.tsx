"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";
import type { Patient, TreatmentSession } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";

type State = "done" | "part" | "todo" | "none";
interface Stage { label: string; state: State; detail?: string; href: string }

const STYLE: Record<State, string> = {
  done: "border-good bg-good-soft text-good",
  part: "border-warn bg-warn-soft text-warn",
  todo: "border-line-strong bg-white text-muted",
  none: "border-line bg-subtle text-muted",
};
const MARK: Record<State, string> = { done: "✓", part: "…", todo: "✗", none: "–" };

/** Counts as "a of b": done when all are done, part-way when some are, to do when none are, nothing to do when b is 0. */
const progress = (a: number, b: number): State => (b === 0 ? "none" : a >= b ? "done" : a > 0 ? "part" : "todo");

/**
 * Where the patient is in the clinic's journey, on one line: registration, booking, arrival, exam, assessment,
 * prescription, plan, sessions, pharmacy, payment and discharge. Each stage opens the page where it is done.
 */
export function PatientJourney({ patient, sessions }: { patient: Patient; sessions: TreatmentSession[] | null }) {
  const { can } = useAuth();
  const bills = useFetch<{ accounts: { status: string; total?: number | string; paid?: number | string }[] }>(
    can("billing.read") ? `/api/patients/${patient.patient_id}/billing` : null);
  const sections = new Set(patient.clinicalRecords.map(r => r.section));
  const appts = ((patient.appointments ?? []) as { status: string; checked_in_at?: string | null }[]).filter(a => a.status !== "CANCELLED");
  const arrived = appts.filter(a => a.checked_in_at || ["CHECKED_IN", "IN_CONSULTATION", "COMPLETED"].includes(a.status));
  const rxs = patient.prescriptions.filter(r => r.status !== "CANCELLED");
  const withMeds = rxs.filter(r => (r.medicines?.length ?? 0) > 0);
  const dispensed = withMeds.filter(r => r.status === "DISPENSED");
  const live = (sessions ?? []).filter(s => s.status !== "CANCELLED");
  const given = live.filter(s => s.status === "COMPLETED");
  const invoices = (bills.data?.accounts ?? []).filter(b => b.status !== "VOID");
  const paid = invoices.filter(b => b.status === "PAID");
  const yes = (v: boolean): State => (v ? "done" : "todo");

  const stages: Stage[] = [
    { label: "Registered", state: "done", href: "/record" },
    { label: "Booked", state: yes(appts.length > 0), detail: appts.length > 1 ? String(appts.length) : undefined, href: "/appointments" },
    { label: "Checked in", state: yes(arrived.length > 0), href: "/queue" },
    { label: "Exam", state: yes(sections.has("INITIAL_EXAM")), href: "/exam" },
    { label: "Assessment", state: yes(sections.has("INTEGRATED_CLINICAL_ASSESSMENT")), href: "/doctor" },
    { label: "Prescription", state: yes(rxs.length > 0), href: "/prescription" },
    { label: "Plan", state: yes(sections.has("TREATMENT_PLAN")), href: "/treatment-plan" },
    { label: "Sessions", state: sessions === null ? "none" : progress(given.length, live.length), detail: live.length ? `${given.length}/${live.length}` : undefined, href: "/sessions" },
    { label: "Dispensed", state: progress(dispensed.length, withMeds.length), detail: withMeds.length > 1 ? `${dispensed.length}/${withMeds.length}` : undefined, href: can("pharmacy.write") ? "/dispense" : "/prescription" },
    ...(can("billing.read") ? [{ label: "Paid", state: bills.data ? progress(paid.length, invoices.length) : "none" as State, detail: invoices.length > 1 ? `${paid.length}/${invoices.length}` : undefined, href: "/billing" }] : []),
    { label: "Discharge", state: yes((patient.discharges?.length ?? 0) > 0), href: "/discharge" },
  ];
  return (
    <nav aria-label="Patient journey" className="mb-4 flex flex-wrap items-center gap-1.5">
      {stages.map((s, i) => (
        <span key={s.label} className="flex items-center gap-1.5">
          {i > 0 && <span aria-hidden className="text-muted">›</span>}
          <Link href={s.href} title={{ done: "Done", part: "Part done", todo: "Not yet", none: "Nothing to do" }[s.state]}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold hover:underline ${STYLE[s.state]}`}>
            {s.label}{s.detail ? ` ${s.detail}` : ""} <span aria-hidden>{MARK[s.state]}</span>
          </Link>
        </span>
      ))}
    </nav>
  );
}
