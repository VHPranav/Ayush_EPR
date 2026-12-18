"use client";
// Reception waiting queue: today's appointments at this location as Expected → Waiting → In consultation → Finished.
// Reception checks patients in; the doctor (or reception) calls them in and completes the visit. Refreshes itself.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MonitorPlay, RefreshCw, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { BOOK_VISIT_HREF, patientHome } from "@/lib/permissions";
import { clock, groupQueue, minutesSince, useNow, useQueue } from "@/lib/queue";
import { useToast } from "@/lib/toast";
import type { InvoiceRow, Patient, Prescription, QueueEntry } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { Avatar, Button, Card, Empty, Modal, PageHead, Pill, Select, StatCard, Table, Td } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

const titleCase = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
type Lane = "expected" | "waiting" | "consulting";

/** Waiting time colour: fine, getting long (20+ min), too long (40+ min). */
const waitTone = (m: number | null) => (m === null ? "gray" : m >= 40 ? "red" : m >= 20 ? "amber" : "green");

/** After a visit: what is still open for the patient, each with a button to the page where it is done. */
function NextSteps({ visit, onClose, onOpen }: { visit: QueueEntry | null; onClose: () => void; onOpen: (patientId: string, page: string) => void }) {
  const { can } = useAuth();
  const id = visit?.patient_id ?? null;
  const rec = useFetch<Patient>(id ? `/api/patients/${id}` : null);
  const bills = useFetch<{ accounts: (InvoiceRow & { account_date: string; paid: number; refunded: number })[] }>(id && can("billing.read") ? `/api/patients/${id}/billing` : null);
  const now = useNow();
  const today = now === null ? "" : new Date(now).toLocaleDateString("en-CA");
  const p = rec.data;
  const steps: { text: string; done: boolean; action?: [string, string] }[] = [];
  if (p) {
    const waiting = (p.prescriptions as Prescription[] ?? []).filter(r => r.status === "ISSUED" && (r.medicines?.length ?? 0) > 0);
    steps.push(waiting.length
      ? { text: `${waiting.length} prescription${waiting.length === 1 ? "" : "s"} waiting at the pharmacy`, done: false, action: ["Open prescription", "/prescription"] }
      : { text: "No prescription waiting at the pharmacy", done: true });
    if (can("billing.read") && bills.data) {
      const live = bills.data.accounts.filter(b => b.status !== "VOID");
      const todays = live.filter(b => String(b.account_date).slice(0, 10) === today);
      const unpaid = live.filter(b => b.status === "OPEN");
      if (!todays.length) steps.push({ text: "No invoice for today's visit", done: false, action: ["Create invoice", "/billing"] });
      else if (unpaid.length) steps.push({ text: `${unpaid.length} invoice${unpaid.length === 1 ? "" : "s"} not paid in full`, done: false, action: ["Take payment", "/billing"] });
      else steps.push({ text: "Today's invoice is paid", done: true });
    }
    const next = ((p.appointments ?? []) as { status: string; appointment_at: string }[]).filter(a => a.status === "SCHEDULED" && new Date(a.appointment_at).getTime() > (now ?? 0));
    steps.push(next.length
      ? { text: `Next appointment ${new Date(next[next.length - 1].appointment_at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}`, done: true }
      : { text: "No next appointment booked", done: false, action: ["Book", BOOK_VISIT_HREF] });
  }
  return (
    <Modal open={!!visit} onClose={onClose} title={`Visit completed: ${visit?.name ?? ""}`} description="Still to do for this patient before they leave."
      footer={<Button onClick={onClose}>Done</Button>}>
      {rec.error ? <Empty>Could not load: {rec.error}</Empty> : !p ? <Empty>Loading…</Empty> : (
        <ul className="m-0 list-none space-y-2 p-0">
          {steps.map(s => (
            <li key={s.text} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-sm">
              <Pill tone={s.done ? "green" : "amber"}>{s.done ? "Done" : "To do"}</Pill>
              <span className="min-w-0 flex-1 text-ink">{s.text}</span>
              {s.action && <Button className="px-3 py-1.5" onClick={() => { onClose(); onOpen(visit!.patient_id, s.action![1]); }}>{s.action[0]}</Button>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export default function QueuePage() {
  const toast = useToast();
  const router = useRouter();
  const { user, can } = useAuth();
  const { open } = usePatient();
  const canWrite = can("appointments.write");
  const { data, error, loading, reload } = useQueue();
  // Optimistic moves: a card goes to its new lane as soon as the button is pressed. While the request runs the move
  // always shows; once it succeeds it shows until the next queue load (which has the real times), and on an error
  // it is dropped so the card goes back.
  const [moves, setMoves] = useState<Record<string, { fields: Partial<QueueEntry>; until: object | null }>>({});
  // The card just moved: brought into view in its new lane and outlined for a moment.
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    const raf = requestAnimationFrame(() => document.querySelector(`[data-appt="${flash}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    const t = setTimeout(() => setFlash(f => (f === flash ? null : f)), 3000);
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [flash]);
  const dataRef = useRef(data);
  useEffect(() => { dataRef.current = data; }, [data]);
  const groups = useMemo(() => groupQueue((data?.appointments ?? []).map(a => {
    const m = moves[a.appointment_id];
    return m && (m.until === null || m.until === data) ? { ...a, ...m.fields } : a;
  })), [data, moves]);
  const now = useNow();
  const [doctor, setDoctor] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // The visit just completed: what is still to do for the patient (pharmacy, invoice, next appointment).
  const [finished, setFinished] = useState<QueueEntry | null>(null);

  const doctors = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of data?.appointments ?? []) if (a.provider_user) m.set(a.provider_user, a.provider_name ?? "Doctor");
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);
  const mine = !!user && doctors.some(([id]) => id === user.id);
  const keep = (a: QueueEntry) => !doctor || a.provider_user === doctor;
  const lanes = { expected: groups.expected.filter(keep), waiting: groups.waiting.filter(keep), consulting: groups.consulting.filter(keep) };
  const done = groups.done.filter(keep);
  // Entries nobody closed: booked over 2 hours ago and never arrived, or with the doctor for over 3 hours.
  const STALE_LATE = 120, STALE_CONSULT = 180;
  const staleLate = now === null ? [] : lanes.expected.filter(a => (minutesSince(a.appointment_at, now) ?? 0) > STALE_LATE);
  const staleConsult = now === null ? [] : lanes.consulting.filter(a => (minutesSince(a.consultation_started_at ?? a.appointment_at, now) ?? 0) > STALE_CONSULT);
  async function closeStale(list: QueueEntry[], status: "NO_SHOW" | "COMPLETED") {
    const what = status === "NO_SHOW" ? "as not attended (no-show)" : "as completed";
    if (!(await askConfirm(`Record ${list.length} visit${list.length === 1 ? "" : "s"} ${what}?\n\n${list.map(a => a.name).join("\n")}`, { title: "Close old entries", confirmLabel: "Record" }))) return;
    let ok = 0;
    for (const a of list) {
      try { await api(`/api/appointments/${a.appointment_id}`, { method: "PUT", body: { status, changeReason: "Closed from the waiting room (old entry)" } }); ok++; } catch (e) { toast(errMsg(e)); }
    }
    toast(`${ok} visit${ok === 1 ? "" : "s"} recorded ${what}`);
    reload();
  }

  async function setStatus(a: QueueEntry, status: string, message: string) {
    const id = a.appointment_id, at = new Date().toISOString();
    const fields: Partial<QueueEntry> = { status,
      ...(status === "CHECKED_IN" && a.status !== "IN_CONSULTATION" ? { checked_in_at: at } : {}),
      ...(status === "IN_CONSULTATION" ? { consultation_started_at: at } : {}),
      ...(status === "COMPLETED" || status === "NO_SHOW" ? { completed_at: at } : {}) };
    setBusy(id);
    setMoves(m => ({ ...m, [id]: { fields, until: null } }));
    if (status === "SCHEDULED" || status === "CHECKED_IN" || status === "IN_CONSULTATION") setFlash(id);
    try {
      await api(`/api/appointments/${id}`, { method: "PUT", body: { status } });
      setMoves(m => (m[id] ? { ...m, [id]: { ...m[id], until: dataRef.current ?? {} } } : m));
      toast(message);
      reload();
      return true;
    } catch (e) {
      setMoves(m => { const { [id]: _drop, ...rest } = m; void _drop; return rest; });
      toast(errMsg(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** Checks the patient in; more than an hour before the booked time asks first (perhaps the wrong patient or day). */
  async function checkIn(a: QueueEntry) {
    const early = new Date(a.appointment_at).getTime() - (now ?? new Date(a.appointment_at).getTime());
    if (early > 60 * 60_000) {
      const at = new Date(a.appointment_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
      const ok = await askConfirm(`${a.name} is booked for ${at}, ${Math.round(early / 60_000)} minutes from now. Check in now?`, { title: "Early check-in", confirmLabel: "Check in" });
      if (!ok) return;
    }
    await setStatus(a, "CHECKED_IN", `${a.name} checked in`);
  }

  /** Calls the patient in; a clinician goes straight to the patient's page, so the right patient is open: the Initial
   *  exam for a NEW EXAM visit (or any patient with no initial exam yet), otherwise the Doctor page. */
  async function callIn(a: QueueEntry) {
    if (!(await setStatus(a, "IN_CONSULTATION", `${a.name} called in`))) return;
    if (!can("clinical.write")) return;
    try {
      const p = await open(a.patient_id);
      const noExam = !p.clinicalRecords?.some(r => r.section === "INITIAL_EXAM");
      router.push((a.type ?? "").toUpperCase() === "NEW EXAM" || noExam ? "/exam" : "/doctor");
    } catch (e) { toast(errMsg(e)); }
  }

  async function complete(a: QueueEntry) {
    if (await setStatus(a, "COMPLETED", "Visit completed")) setFinished(a);
  }

  async function openPatient(id: string, page?: string) {
    try { await open(id); router.push(page ?? patientHome(can)); } catch (e) { toast(errMsg(e)); }
  }

  function actions(a: QueueEntry, lane: Lane) {
    if (!canWrite) return null;
    const off = busy === a.appointment_id;
    if (lane === "expected") return <>
      <Button variant="primary" disabled={off} onClick={() => checkIn(a)}>Check in</Button>
      <Button disabled={off} onClick={async () => { if (await askConfirm(`Record ${a.name} as not attended?`, { confirmLabel: "No-show", danger: true })) setStatus(a, "NO_SHOW", "Recorded as no-show"); }}>No-show</Button>
    </>;
    if (lane === "waiting") return <>
      <Button variant="primary" disabled={off} onClick={() => callIn(a)}>Call in</Button>
      <Button disabled={off} onClick={() => setStatus(a, "SCHEDULED", "Check-in undone")}>Undo</Button>
    </>;
    return <>
      <Button variant="primary" disabled={off} onClick={() => complete(a)}>Complete</Button>
      <Button disabled={off} onClick={() => setStatus(a, "CHECKED_IN", "Back in the waiting room")}>Back to waiting</Button>
    </>;
  }

  function entry(a: QueueEntry, lane: Lane, pos: number) {
    const late = lane === "expected" ? minutesSince(a.appointment_at, now) : null;
    const waited = lane === "waiting" ? minutesSince(a.checked_in_at, now) : lane === "consulting" ? minutesSince(a.consultation_started_at, now) : null;
    return (
      <li key={a.appointment_id} data-appt={a.appointment_id} className={`scroll-mt-14 scroll-mb-3 rounded-xl border bg-white p-3.5 transition-shadow ${flash === a.appointment_id ? "border-brand ring-2 ring-brand/40" : "border-line"}`}>
        <div className="flex items-start gap-3">
          <Avatar name={a.name} size={36} />
          <div className="min-w-0 flex-1">
            <button type="button" onClick={() => openPatient(a.patient_id)} className="block max-w-full truncate text-left font-semibold text-ink hover:text-brand hover:underline">
              {lane === "waiting" && <span className="mr-1.5 text-muted">{pos}.</span>}{a.name}
            </button>
            <div className="mt-0.5 text-xs text-muted">{[a.uhid, clock(a.appointment_at), a.provider_name, a.type ? titleCase(a.type) : null].filter(Boolean).join(" · ")}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {lane === "expected" && late !== null && late >= 10 && new Date(a.appointment_at).getTime() < (now ?? 0) && <Pill tone="amber">Late {late} min</Pill>}
              {lane === "waiting" && <Pill tone={waitTone(waited)}>Waiting {waited ?? "…"} min · since {clock(a.checked_in_at)}</Pill>}
              {lane === "consulting" && <Pill tone="sky">With doctor {waited ?? "…"} min</Pill>}
              {a.red_flags > 0 && <Pill tone={a.critical_flags ? "red" : "amber"}><ShieldAlert size={12} className="mr-1 inline" />{a.red_flags} red flag{a.red_flags === 1 ? "" : "s"}</Pill>}
            </div>
          </div>
        </div>
        {canWrite && <div className="mt-3 flex flex-wrap gap-1.5 [&_button]:px-3 [&_button]:py-1.5">{actions(a, lane)}</div>}
      </li>
    );
  }

  const lane = (key: Lane, title: string, empty: string) => (
    <section className="flex min-w-0 flex-col rounded-2xl bg-subtle p-3">
      <div className="sticky top-0 z-10 -mx-3 -mt-3 mb-2 flex items-center justify-between rounded-t-2xl bg-subtle px-4.5 pb-2 pt-3">
        <h2 className="m-0 text-base font-semibold text-ink">{title}</h2>
        <span className="rounded-md bg-white px-2 py-0.5 text-sm font-semibold text-ink-2">{lanes[key].length}</span>
      </div>
      {lanes[key].length ? <ul className="m-0 flex list-none flex-col gap-2 p-0">{lanes[key].map((a, i) => entry(a, key, i + 1))}</ul>
        : <div className="px-1.5 py-6 text-center text-sm text-muted">{empty}</div>}
    </section>
  );

  const longest = Math.max(0, ...lanes.waiting.map(a => minutesSince(a.checked_in_at, now) ?? 0));

  return (
    <>
      <NextSteps visit={finished} onClose={() => setFinished(null)} onOpen={(id, page) => openPatient(id, page)} />
      <PageHead title="Waiting room"
        subtitle="Today's patients at this location. Check patients in when they arrive, call them in when the doctor is ready, and complete the visit. The list refreshes by itself."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {doctors.length > 0 && (
              <div className="w-56"><Select value={doctor} onChange={e => setDoctor(e.target.value)} aria-label="Doctor">
                <option value="">All doctors</option>
                {mine && user && <option value={user.id}>Only my patients</option>}
                {doctors.filter(([id]) => id !== user?.id).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </Select></div>
            )}
            <Button onClick={reload}><RefreshCw size={15} /> Refresh</Button>
            <Button onClick={() => window.open("/queue-display", "ayush-queue-display")}><MonitorPlay size={15} /> Waiting-room screen</Button>
          </div>
        } />

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Expected" value={loading && !data ? "…" : lanes.expected.length} />
        <StatCard label="Waiting" value={loading && !data ? "…" : lanes.waiting.length}
          hint={lanes.waiting.length ? <Pill tone={waitTone(longest)}>Longest wait {longest} min</Pill> : null} />
        <StatCard label="In consultation" value={loading && !data ? "…" : lanes.consulting.length} />
        <StatCard label="Seen today" value={loading && !data ? "…" : done.filter(a => a.status === "COMPLETED").length}
          hint={done.some(a => a.status === "NO_SHOW") ? <span>{done.filter(a => a.status === "NO_SHOW").length} no-show</span> : null} />
      </div>

      {canWrite && (staleLate.length > 0 || staleConsult.length > 0) && (
        <div role="note" className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-warn bg-warn-soft px-4 py-3 text-sm text-ink-2">
          <span className="min-w-0 flex-1">
            <b>Old entries still open:</b>{" "}
            {[staleLate.length && `${staleLate.length} booked over 2 hours ago and not checked in`, staleConsult.length && `${staleConsult.length} with the doctor for over 3 hours`].filter(Boolean).join(" · ")}.
            Close them so the counts are right.
          </span>
          {staleLate.length > 0 && <Button onClick={() => closeStale(staleLate, "NO_SHOW")}>Mark {staleLate.length} as no-show</Button>}
          {staleConsult.length > 0 && <Button onClick={() => closeStale(staleConsult, "COMPLETED")}>Complete {staleConsult.length}</Button>}
        </div>
      )}
      {error && !data ? <Card><Empty>Could not load the queue: {error}</Empty></Card> : (
        <div className="mb-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
          {lane("expected", "Expected", "Nobody else is expected today.")}
          {lane("waiting", "Waiting", "Nobody is waiting.")}
          {lane("consulting", "In consultation", "No consultation in progress.")}
        </div>
      )}

      <Card title={`Finished today${done.length ? ` · ${done.length}` : ""}`}>
        {done.length ? (
          <Table head={["Patient", "Booked", "Doctor", "Arrived", "Called in", "Finished", "Status"]}>
            {done.map(a => (
              <tr key={a.appointment_id}>
                <Td><button type="button" className="text-left hover:text-brand hover:underline" onClick={() => openPatient(a.patient_id)}>{a.name}</button><span className="block text-xs font-normal text-muted">{a.uhid}</span></Td>
                <Td>{clock(a.appointment_at)}</Td>
                <Td>{a.provider_name ?? "—"}</Td>
                <Td>{clock(a.checked_in_at)}</Td>
                <Td>{clock(a.consultation_started_at)}</Td>
                <Td>{clock(a.completed_at)}</Td>
                <Td><Pill tone={a.status === "COMPLETED" ? "green" : "gray"}>{a.status === "COMPLETED" ? "Completed" : "No-show"}</Pill></Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No finished visits yet today.</Empty>}
      </Card>
    </>
  );
}
