"use client";
// Reception waiting queue: today's appointments at this location as Expected → Waiting → In consultation → Finished.
// Reception checks patients in; the doctor (or reception) calls them in and completes the visit. Refreshes itself.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MonitorPlay, RefreshCw, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { patientHome } from "@/lib/permissions";
import { clock, minutesSince, useNow, useQueue } from "@/lib/queue";
import { useToast } from "@/lib/toast";
import type { QueueEntry } from "@/lib/types";
import { Avatar, Button, Card, Empty, PageHead, Pill, Select, StatCard, Table, Td } from "@/components/ui";

const titleCase = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
type Lane = "expected" | "waiting" | "consulting";

/** Waiting time colour: fine, getting long (20+ min), too long (40+ min). */
const waitTone = (m: number | null) => (m === null ? "gray" : m >= 40 ? "red" : m >= 20 ? "amber" : "green");

export default function QueuePage() {
  const toast = useToast();
  const router = useRouter();
  const { user, can } = useAuth();
  const { open } = usePatient();
  const canWrite = can("appointments.write");
  const { data, error, loading, reload, groups } = useQueue();
  const now = useNow();
  const [doctor, setDoctor] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const doctors = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of data?.appointments ?? []) if (a.provider_user) m.set(a.provider_user, a.provider_name ?? "Doctor");
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);
  const mine = !!user && doctors.some(([id]) => id === user.id);
  const keep = (a: QueueEntry) => !doctor || a.provider_user === doctor;
  const lanes = { expected: groups.expected.filter(keep), waiting: groups.waiting.filter(keep), consulting: groups.consulting.filter(keep) };
  const done = groups.done.filter(keep);

  async function setStatus(a: QueueEntry, status: string, message: string) {
    setBusy(a.appointment_id);
    try {
      await api(`/api/appointments/${a.appointment_id}`, { method: "PUT", body: { status } });
      toast(message);
      reload();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function openPatient(id: string) {
    try { await open(id); router.push(patientHome(can)); } catch (e) { toast(errMsg(e)); }
  }

  function actions(a: QueueEntry, lane: Lane) {
    if (!canWrite) return null;
    const off = busy === a.appointment_id;
    if (lane === "expected") return <>
      <Button variant="primary" disabled={off} onClick={() => setStatus(a, "CHECKED_IN", `${a.name} checked in`)}>Check in</Button>
      <Button disabled={off} onClick={() => window.confirm(`Record ${a.name} as not attended?`) && setStatus(a, "NO_SHOW", "Recorded as no-show")}>No-show</Button>
    </>;
    if (lane === "waiting") return <>
      <Button variant="primary" disabled={off} onClick={() => setStatus(a, "IN_CONSULTATION", `${a.name} called in`)}>Call in</Button>
      <Button disabled={off} onClick={() => setStatus(a, "SCHEDULED", "Check-in undone")}>Undo</Button>
    </>;
    return <>
      <Button variant="primary" disabled={off} onClick={() => setStatus(a, "COMPLETED", "Visit completed")}>Complete</Button>
      <Button disabled={off} onClick={() => setStatus(a, "CHECKED_IN", "Back in the waiting room")}>Back to waiting</Button>
    </>;
  }

  function entry(a: QueueEntry, lane: Lane, pos: number) {
    const late = lane === "expected" ? minutesSince(a.appointment_at, now) : null;
    const waited = lane === "waiting" ? minutesSince(a.checked_in_at, now) : lane === "consulting" ? minutesSince(a.consultation_started_at, now) : null;
    return (
      <li key={a.appointment_id} className="rounded-xl border border-line bg-white p-3.5">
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
      <div className="mb-2 flex items-center justify-between px-1.5">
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

      <div className="mb-5 grid grid-cols-2 gap-5 lg:grid-cols-4">
        <StatCard label="Expected" value={loading && !data ? "…" : lanes.expected.length} />
        <StatCard label="Waiting" value={loading && !data ? "…" : lanes.waiting.length}
          hint={lanes.waiting.length ? <Pill tone={waitTone(longest)}>Longest wait {longest} min</Pill> : null} />
        <StatCard label="In consultation" value={loading && !data ? "…" : lanes.consulting.length} />
        <StatCard label="Seen today" value={loading && !data ? "…" : done.filter(a => a.status === "COMPLETED").length}
          hint={done.some(a => a.status === "NO_SHOW") ? <span>{done.filter(a => a.status === "NO_SHOW").length} no-show</span> : null} />
      </div>

      {error && !data ? <Card><Empty>Could not load the queue: {error}</Empty></Card> : (
        <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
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
