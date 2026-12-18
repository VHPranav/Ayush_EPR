"use client";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { FollowUp, TreatmentRoom } from "@/lib/types";
import { Select } from "@/components/ui";
import { AppointmentCalendar, VISIT_TYPES, withClashCheck } from "@/components/appointment-calendar";
import { Button, Card, ChoosePatient, Empty, Grid, PageHead, SelectField, Table, TextField, Td } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

export default function AppointmentsPage() {
  const { patient } = usePatient();
  const { can } = useAuth();
  const toast = useToast();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [type, setType] = useState("FOLLOW-UP");
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("30");
  const { data: list, error, reload } = useFetch<FollowUp[]>("/api/reception/followups?days=365");
  const { data: providers } = useFetch<{ user_id: string; display_name: string; kind?: "DOCTOR" | "THERAPIST" }[]>(can("appointments.write") ? "/api/providers" : null);
  const [provider, setProvider] = useState("");
  const { data: rooms } = useFetch<TreatmentRoom[]>(can("appointments.write") ? "/api/rooms" : null);
  const [room, setRoom] = useState("");
  // Kept for this browser tab, so opening a patient from the List view (which re-renders the page) stays on List.
  const [tab, setTabState] = useState<"calendar" | "list">("calendar");
  const setTab = (t: "calendar" | "list") => { setTabState(t); try { sessionStorage.setItem("AYUSH_APPT_TAB", t); } catch {} };
  useEffect(() => {
    const t = setTimeout(() => { try { if (sessionStorage.getItem("AYUSH_APPT_TAB") === "list") setTabState("list"); } catch {} }, 0);
    return () => clearTimeout(t);
  }, []);
  const [booked, setBooked] = useState<{ id: string; text: string } | null>(null);
  const [onlyThis, setOnlyThis] = useState(true);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const rowRef = useRef<HTMLTableRowElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);

  const single = onlyThis && !!patient; // one patient's list: the Patient and UHID columns would only repeat the header
  const shown = (list ?? []).filter(x => !(onlyThis && patient) || !x.patient_id || x.patient_id === patient.patient_id);

  async function setStatus(x: FollowUp, status: "COMPLETED" | "CANCELLED" | "NO_SHOW") {
    if (!x.appointment_id) return;
    if (status === "CANCELLED" && !await askConfirm(`Cancel the appointment for ${x.name}?`, { danger: true })) return;
    if (status === "NO_SHOW" && !await askConfirm(`Record ${x.name} as not attended?`, { danger: true })) return;
    try {
      await api(`/api/appointments/${x.appointment_id}`, { method: "PUT", body: { status } });
      toast(status === "COMPLETED" ? "Marked as completed" : status === "NO_SHOW" ? "Recorded as no-show" : "Appointment cancelled");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function save() {
    if (!date || !time) return toast("Choose a date and time");
    const past = new Date(`${date}T${time}`).getTime() < Date.now() - 5 * 60_000;
    // A past time records a visit that already took place: staff confirm first.
    if (past && !await askConfirm("This time has already passed. Add it to the calendar anyway?")) return;
    try {
      const when = new Date(`${date}T${time}`);
      const made = await withClashCheck(c => api<{ appointment_id: string }>(`/api/patients/${patient!.patient_id}/appointments`, { body: { appointmentAt: when.toISOString(), durationMinutes: Number(minutes), type, reason, providerUser: provider || null, roomId: room || null, allowPast: past, confirmClash: c } }));
      if (!made) return;
      const doc = providers?.find(p => p.user_id === provider)?.display_name;
      const roomName = rooms?.find(r => r.room_id === room)?.name;
      setBooked({ id: made.appointment_id, text: `${patient!.name} · ${fmtDateTime(when.toISOString())} · ${minutes} min · ${type.toLowerCase()}${doc ? ` · ${doc}` : ""}${roomName ? ` · ${roomName}` : ""}` });
      setReason("");
      reload();
      setTimeout(() => confirmRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 100);
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      <PageHead title="Appointments" subtitle={tab === "calendar" ? "Click a day or a free slot to book; click an appointment for details." : "Book a visit for the open patient, and see who is coming next."}
        actions={
          <div role="tablist" aria-label="Appointments view" className="flex gap-1 rounded-xl bg-hover p-1">
            {([["calendar", "Calendar"], ["list", "List"]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)} className={`rounded-lg px-4 py-1.5 text-sm font-medium ${tab === k ? "bg-white text-ink shadow-xs" : "text-ink-2 hover:text-ink"}`}>{label}</button>
            ))}
          </div>
        } />
      {tab === "calendar" ? <Card className="mb-0" bodyClass="p-3"><AppointmentCalendar /></Card> : <>
      {booked && (
        <div ref={confirmRef} role="status" className="mb-3 rounded-2xl bg-good-soft p-5 text-good">
          <div className="font-semibold">Appointment booked</div>
          <div className="mt-1 text-sm">{booked.text}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => { setBooked(null); setDate(""); setTime(""); }}>Book another</Button>
            {can("billing.read") && <Link href="/billing"><Button>Go to Billing</Button></Link>}
          </div>
        </div>
      )}
      {!can("appointments.write") ? null : patient ? (
        <Card>
          <Grid cols={4}>
            <TextField label="Date" type="date" value={date} onChange={setDate} />
            <TextField label="Time" type="time" value={time} onChange={setTime} />
            <SelectField label="Length (minutes)" value={minutes} onChange={setMinutes} options={["15", "30", "45", "60", "75", "90", "120", "150", "180", "240"]} />
            <SelectField label="Type" value={type} onChange={setType} options={VISIT_TYPES} />
          </Grid>
          <div className="max-w-xl"><TextField label="Reason" value={reason} onChange={setReason} /></div>
          {providers?.length ? (
            <div className="max-w-sm">
              <label className="my-2 block"><span className="mb-1.5 block text-sm font-medium text-ink-2">Doctor or therapist (optional)</span>
                <Select aria-label="Doctor" value={provider} onChange={e => setProvider(e.target.value)}>
                  <option value="">Any available</option>
                  {([["DOCTOR", "Doctors"], ["THERAPIST", "Therapists"]] as const).map(([k, label]) => providers.some(p => (p.kind ?? "DOCTOR") === k) && (
                    <optgroup key={k} label={label}>{providers.filter(p => (p.kind ?? "DOCTOR") === k).map(p => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}</optgroup>
                  ))}
                </Select>
              </label>
            </div>
          ) : null}
          {rooms?.length ? (
            <div className="max-w-sm">
              <label className="my-2 block"><span className="mb-1.5 block text-sm font-medium text-ink-2">Room (optional)</span>
                <Select aria-label="Room" value={room} onChange={e => setRoom(e.target.value)}>
                  <option value="">No room</option>
                  {rooms.map(r => <option key={r.room_id} value={r.room_id}>{r.name}</option>)}
                </Select>
              </label>
            </div>
          ) : null}
          <Button variant="primary" onClick={save}>Save &amp; book</Button>
        </Card>
      ) : (
        <ChoosePatient title="Open a patient to book an appointment" hint="Find the patient here, or pick one of today's or your recent patients; the booking form then opens for them." />
      )}
      <Card
        title="Upcoming appointments"
        aside={patient ? <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={onlyThis} onChange={e => setOnlyThis(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" /> Only {patient.name}</label> : undefined}
      >
        {error ? <Empty>Could not load appointments: {error}</Empty> : list === null ? <Empty>Loading…</Empty> : shown.length ? (
          <Table head={[...(single ? ["Date/time"] : ["Date/time", "Patient", "UHID"]), "Type", "Doctor", "Reason", ...(can("appointments.write") ? [""] : [])]}>
            {shown.map((x, i) => (
              <Fragment key={x.appointment_id ?? i}>
              <tr ref={x.appointment_id === booked?.id ? rowRef : undefined} className={x.appointment_id === booked?.id ? "[&>td]:bg-good-soft" : undefined}>
                <Td>{fmtDateTime(x.appointment_at)}</Td>{!single && <><Td>{x.name}</Td><Td>{x.uhid}</Td></>}<Td>{x.type}</Td><Td>{x.provider_name || "—"}</Td><Td>{x.reason}</Td>
                {can("appointments.write") && (
                  <Td>
                    <span className="flex gap-1.5">
                      <Button onClick={() => setStatus(x, "COMPLETED")}>Complete</Button>
                      <Button onClick={() => setStatus(x, "NO_SHOW")}>No-show</Button>
                      <Button variant="danger" onClick={() => setStatus(x, "CANCELLED")}>Cancel</Button>
                      {x.appointment_id && <Button onClick={() => setHistoryOf(h => h === x.appointment_id ? null : x.appointment_id!)}>{historyOf === x.appointment_id ? "Hide history" : "History"}</Button>}
                    </span>
                  </Td>
                )}
              </tr>
              {historyOf && historyOf === x.appointment_id && (
                <tr><td colSpan={(single ? 1 : 3) + 3 + (can("appointments.write") ? 1 : 0)} className="px-4 pb-3"><AppointmentHistory id={historyOf} /></td></tr>
              )}
              </Fragment>
            ))}
          </Table>
        ) : <Empty>{onlyThis && patient ? "No upcoming appointments for this patient." : "No upcoming appointments."}</Empty>}
      </Card>
      </>}
    </>
  );
}

interface AppointmentChange {
  change_id: string; changed_at: string; changed_by_name: string | null; reason: string | null;
  old_at: string | null; new_at: string | null; old_status: string | null; new_status: string | null;
  old_duration: number | null; new_duration: number | null; old_provider_name: string | null; new_provider_name: string | null;
  old_provider: string | null; new_provider: string | null;
}

/** Every change to one appointment (time, doctor, length, status), newest first, with who made it and why. */
function AppointmentHistory({ id }: { id: string }) {
  const { data, error } = useFetch<AppointmentChange[]>(`/api/appointments/${id}/history`);
  if (error) return <div className="text-sm text-danger">Could not load the history: {error}</div>;
  if (!data) return <div className="text-sm text-muted">Loading…</div>;
  if (!data.length) return <div className="rounded-xl bg-subtle px-4 py-3 text-sm text-muted">No changes since it was booked.</div>;
  return (
    <div className="divide-y divide-line rounded-xl bg-subtle px-4">
      {data.map(c => {
        const parts: string[] = [];
        if (c.old_at !== c.new_at) parts.push(`Moved from ${c.old_at ? fmtDateTime(c.old_at) : "—"} to ${c.new_at ? fmtDateTime(c.new_at) : "—"}`);
        if (c.old_provider !== c.new_provider) parts.push(`Doctor ${c.old_provider_name ?? "any"} → ${c.new_provider_name ?? "any"}`);
        if (c.old_duration !== c.new_duration) parts.push(`Length ${c.old_duration ?? "—"} → ${c.new_duration ?? "—"} min`);
        if (c.old_status !== c.new_status) parts.push(`Status ${(c.old_status ?? "—").toLowerCase()} → ${(c.new_status ?? "—").toLowerCase()}`);
        return (
          <div key={c.change_id} className="py-2.5 text-sm">
            <div className="font-medium text-ink">{parts.join(" · ") || "Changed"}</div>
            <div className="text-xs text-muted">{fmtDateTime(c.changed_at)} · {c.changed_by_name ?? "Online booking sync"}{c.reason ? ` · ${c.reason}` : ""}</div>
          </div>
        );
      })}
    </div>
  );
}
