"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, money } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { usePatientData } from "@/lib/use-patient-data";
import type { Programme, ProgrammeEnrolment, StaffMember, TreatmentRoom, TreatmentSession } from "@/lib/types";
import { AreaField, Button, Card, DataList, Grid, PageHead, Pill, RequirePatient, SelectField, TextField, Field, Select, ViewOnly } from "@/components/ui";

const blank = {
  prescriptionTreatmentId: "", sessionDate: "", startTime: "", endTime: "", status: "COMPLETED", roomId: "", therapistId: "", preAssessment: "", procedureNotes: "", materials: "",
  tolerance: "", adverseEvent: "", response: "", postAssessment: "",
};

export default function SessionsPage() {
  return (
    <>
      <PageHead title="Therapy / Panchakarma Sessions" subtitle="See what was prescribed, then record each session: assessment before and after, tolerance and any adverse event." />
      <RequirePatient><Sessions /></RequirePatient>
    </>
  );
}

function Sessions() {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const { data, loading, error, post, reload } = usePatientData<TreatmentSession[]>("treatment-sessions");
  const canWrite = can("sessions.write");
  const { data: rooms } = useFetch<TreatmentRoom[]>(canWrite ? "/api/rooms" : null);
  const { data: therapists } = useFetch<StaffMember[]>(canWrite ? "/api/therapists" : null);
  const [f, setF] = useState(blank);
  // A planned session being recorded as done (or changed): saved onto that session instead of adding a new one.
  const [editing, setEditing] = useState<TreatmentSession | null>(null);
  // Bumped when a session changes, so the programme progress is counted again.
  const [programmesNonce, setProgrammesNonce] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: v }));
  // Today's date is filled in once mounted (wall-clock time can't be read during prerender); it can still be changed.
  useEffect(() => {
    const t = setTimeout(() => setF(s => s.sessionDate ? s : { ...s, sessionDate: new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) }), 0);
    return () => clearTimeout(t);
  }, []);
  const prescribed = (patient!.prescriptions ?? []).filter(rx => rx.status !== "CANCELLED").flatMap(rx => (rx.treatments ?? []).map(t => ({ ...t, rx: rx.prescription_no })));

  function startRecording(x: TreatmentSession) {
    setEditing(x);
    setF({
      ...blank, prescriptionTreatmentId: x.prescription_treatment_id ?? "", sessionDate: x.session_date.slice(0, 10), startTime: x.start_time?.slice(0, 5) ?? "", endTime: x.end_time?.slice(0, 5) ?? "",
      status: "COMPLETED", roomId: x.room_id ?? "", therapistId: x.therapist_id ?? "", preAssessment: x.pre_assessment ?? "", procedureNotes: x.procedure_notes ?? "",
      materials: x.materials ?? "", tolerance: x.tolerance ?? "", adverseEvent: x.adverse_event ?? "", response: x.response ?? "", postAssessment: x.post_assessment ?? "",
    });
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  function stopEditing() {
    setEditing(null);
    setF(s => ({ ...blank, sessionDate: s.sessionDate }));
  }

  async function markMissed(x: TreatmentSession) {
    if (!window.confirm(`Mark the session on ${fmtDate(x.session_date)} as missed (the patient did not come)?`)) return;
    try {
      await api(`/api/treatment-sessions/${x.id}`, { method: "PATCH", body: { status: "MISSED" } });
      toast("Marked as missed");
      if (editing?.id === x.id) stopEditing();
      reload();
      setProgrammesNonce(n => n + 1);
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function cancelPlanned(x: TreatmentSession) {
    if (!window.confirm(`Cancel the planned session on ${fmtDate(x.session_date)}?`)) return;
    try {
      await api(`/api/treatment-sessions/${x.id}`, { method: "PATCH", body: { status: "CANCELLED" } });
      toast("Session cancelled");
      if (editing?.id === x.id) stopEditing();
      reload();
      setProgrammesNonce(n => n + 1);
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function save() {
    if (f.status === "COMPLETED" && !f.procedureNotes.trim()) return toast("Describe the procedure that was done");
    if (f.startTime && f.endTime && f.endTime <= f.startTime) return toast("The end time must be after the start time");
    if ((f.roomId || f.therapistId) && f.status !== "CANCELLED" && (!f.startTime || !f.endTime)) return toast("Give a start and end time to book a room or therapist");
    const body = { ...f, prescriptionTreatmentId: f.prescriptionTreatmentId || null, roomId: f.roomId || null, therapistId: f.therapistId || null };
    if (editing) {
      try {
        const { prescriptionTreatmentId: _ignored, ...changes } = body;
        void _ignored;
        await api(`/api/treatment-sessions/${editing.id}`, { method: "PATCH", body: changes });
        toast(f.status === "COMPLETED" ? "Session recorded" : "Session updated");
        stopEditing();
        reload();
        setProgrammesNonce(n => n + 1);
      } catch (e) {
        toast(errMsg(e));
      }
      return;
    }
    if (await post(body, f.status === "PLANNED" ? "Session booked" : "Treatment session saved")) setF({ ...blank, sessionDate: f.sessionDate, prescriptionTreatmentId: f.prescriptionTreatmentId, roomId: f.roomId, therapistId: f.therapistId });
  }

  return (
    <>
      {!canWrite && <ViewOnly what="therapy sessions" />}
      <ProgrammesCard patientId={patient!.patient_id} canWrite={canWrite} therapists={therapists ?? []} nonce={programmesNonce} onBooked={reload} />
      {prescribed.length > 0 && (
        <Card title="Prescribed treatments">
          <ul className="m-0 list-none divide-y divide-line p-0 text-sm">
            {prescribed.map((t, i) => (
              <li key={t.row_id ?? i} className="flex flex-wrap items-center gap-2 py-2">
                <b className="text-ink">{t.treatment_name}</b>
                <span className="text-ink-2">{[t.frequency, t.duration].filter(Boolean).join(" · ")}</span>
                <span className="ml-auto text-xs text-muted">{t.rx}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Previous sessions" aside={can("appointments.read") ? <Link href="/therapy-schedule" className="text-sm font-medium text-brand hover:underline">Room schedule</Link> : undefined}>
        <DataList items={data} loading={loading} error={error} empty="No therapy sessions yet." render={x => (
          <div key={x.id} className="border-b border-line py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              <b>{fmtDate(x.session_date)}</b>
              {(x.start_time || x.end_time) && <span className="text-sm text-muted">{[x.start_time, x.end_time].map(t => t?.slice(0, 5)).filter(Boolean).join("–")}</span>}
              <Pill tone={x.status === "COMPLETED" ? "green" : x.status === "CANCELLED" ? "gray" : x.status === "MISSED" ? "red" : "amber"}>{x.status}</Pill>
              {x.treatment_name && <Pill tone="sky">{x.treatment_name}</Pill>}
              {x.programme_name && <Pill tone="lavender">{x.programme_name}</Pill>}
              {x.room_name && <span className="text-sm text-ink-2">· {x.room_name}</span>}
              {x.therapist_name && <span className="text-sm text-ink-2">· Therapist: {x.therapist_name}</span>}
              {x.practitioner_name && x.status !== "PLANNED" && <span className="text-sm text-muted">· Recorded by {x.practitioner_name}</span>}
              {canWrite && x.status === "PLANNED" && (
                <span className="ml-auto flex gap-1.5">
                  <Button onClick={() => startRecording(x)}>Record as done</Button>
                  <Button onClick={() => markMissed(x)}>Missed</Button>
                  <Button variant="danger" onClick={() => cancelPlanned(x)}>Cancel</Button>
                </span>
              )}
            </div>
            {x.adverse_event && <div role="alert" className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"><b>Adverse event:</b> {x.adverse_event}</div>}
            <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm text-ink-2 md:grid-cols-2">
              {([["Procedure", x.procedure_notes], ["Before", x.pre_assessment], ["After", x.post_assessment], ["Tolerance", x.tolerance], ["Response", x.response], ["Materials", x.materials]] as const)
                .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="inline font-medium text-ink">{k}: </dt><dd className="inline">{v}</dd></div>)}
            </dl>
          </div>
        )} />
      </Card>

      {canWrite && (
        <div ref={formRef} className="scroll-mt-4">
        <Card title={editing ? `Record the planned session of ${fmtDate(editing.session_date)}` : "Record or book a session"} aside={editing ? <Button onClick={stopEditing}>Back to a new session</Button> : undefined}>
          {prescribed.length > 0 && !editing && (
            <Field label="Prescribed treatment (optional)">
              <Select aria-label="Prescribed treatment" value={f.prescriptionTreatmentId} onChange={e => set("prescriptionTreatmentId")(e.target.value)}>
                <option value="">Not linked to a prescription</option>
                {prescribed.map((t, i) => <option key={t.row_id ?? i} value={t.row_id}>{t.treatment_name}{t.frequency ? ` · ${t.frequency}` : ""} ({t.rx})</option>)}
              </Select>
            </Field>
          )}
          <Grid cols={4}>
            <TextField label="Date" type="date" value={f.sessionDate} onChange={set("sessionDate")} />
            <TextField label="Start time" type="time" value={f.startTime} onChange={set("startTime")} />
            <TextField label="End time" type="time" value={f.endTime} onChange={set("endTime")} />
            <SelectField label="Status" value={f.status} onChange={set("status")} options={editing ? ["COMPLETED", "PLANNED"] : ["COMPLETED", "PLANNED", "CANCELLED"]} />
          </Grid>
          <Grid cols={2}>
            <Field label="Treatment room">
              <Select aria-label="Treatment room" value={f.roomId} onChange={e => set("roomId")(e.target.value)}>
                <option value="">No room</option>
                {(rooms ?? []).map(r => <option key={r.room_id} value={r.room_id}>{r.name}</option>)}
              </Select>
            </Field>
            <Field label="Therapist">
              <Select aria-label="Therapist" value={f.therapistId} onChange={e => set("therapistId")(e.target.value)}>
                <option value="">Not chosen</option>
                {(therapists ?? []).map(t => <option key={t.user_id} value={t.user_id}>{t.display_name}</option>)}
              </Select>
            </Field>
          </Grid>
          {rooms && !rooms.length && <p className="-mt-1 mb-2 text-sm text-muted">No treatment rooms yet: add them in Treatment Master.</p>}
          {f.status !== "PLANNED" && <>
            <AreaField label="Assessment before" value={f.preAssessment} onChange={set("preAssessment")} />
            <AreaField label="Procedure / therapy done*" value={f.procedureNotes} onChange={set("procedureNotes")} />
            <AreaField label="Materials / products used" value={f.materials} onChange={set("materials")} />
            <Grid cols={3}>
              <TextField label="Tolerance" value={f.tolerance} onChange={set("tolerance")} />
              <TextField label="Adverse event (if any)" value={f.adverseEvent} onChange={set("adverseEvent")} />
              <TextField label="Response" value={f.response} onChange={set("response")} />
            </Grid>
            <AreaField label="Assessment after" value={f.postAssessment} onChange={set("postAssessment")} />
          </>}
          <Button variant="primary" onClick={save}>{f.status === "PLANNED" ? (editing ? "Save changes" : "Book session") : "Save session"}</Button>
        </Card>
        </div>
      )}
    </>
  );
}

type Booking = { booked: number; conflicts: { date: string; time: string; treatment: string; problem: string }[] };

/** The patient's retreats / programmes with attendance, and enrolling them in one (which books all its sessions). */
function ProgrammesCard({ patientId, canWrite, therapists, nonce, onBooked }: { patientId: string; canWrite: boolean; therapists: { user_id: string; display_name: string }[]; nonce: number; onBooked: () => void }) {
  const toast = useToast();
  const { data: list, reload } = useFetch<ProgrammeEnrolment[]>(`/api/patients/${patientId}/programmes?n=${nonce}`);
  const { data: programmes } = useFetch<Programme[]>(canWrite ? "/api/programmes" : null);
  const [f, setF] = useState({ programmeId: "", startDate: "", therapistId: "", price: "" });
  const [result, setResult] = useState<Booking | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = programmes?.find(p => p.programme_id === f.programmeId);

  async function enrol() {
    if (!f.programmeId) return toast("Choose a programme");
    if (!f.startDate) return toast("Choose the start date");
    setBusy(true);
    try {
      const r = await api<Booking>(`/api/patients/${patientId}/programmes`, { body: { ...f, therapistId: f.therapistId || null } });
      setResult(r);
      toast(`Enrolled: ${r.booked} sessions booked`);
      setF({ programmeId: "", startDate: "", therapistId: "", price: "" });
      reload();
      onBooked();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(e: ProgrammeEnrolment, status: "COMPLETED" | "CANCELLED" | "ACTIVE") {
    const ask = status === "CANCELLED" ? `Cancel "${e.name}"? Its ${e.planned} sessions not yet given are cancelled too.` : status === "COMPLETED" ? `Mark "${e.name}" as completed?` : `Reopen "${e.name}"?`;
    if (!window.confirm(ask)) return;
    try {
      await api(`/api/patient-programmes/${e.enrolment_id}`, { method: "PATCH", body: { status } });
      toast(status === "CANCELLED" ? "Programme cancelled" : status === "COMPLETED" ? "Programme completed" : "Programme reopened");
      reload();
      onBooked();
    } catch (err) {
      toast(errMsg(err));
    }
  }

  if (!list?.length && !canWrite) return null;
  return (
    <Card title="Retreats & programmes">
      {list && list.length > 0 && (
        <ul className="m-0 mb-2 list-none divide-y divide-line p-0">
          {list.map(e => {
            const done = e.completed + e.missed;
            const pct = e.total ? Math.round((e.completed / e.total) * 100) : 0;
            return (
              <li key={e.enrolment_id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{e.name}</b>
                  <span className="text-sm text-ink-2">{fmtDate(e.start_date)} – {fmtDate(e.end_date)}</span>
                  <Pill tone={e.status === "ACTIVE" ? "amber" : e.status === "COMPLETED" ? "green" : "gray"}>{e.status}</Pill>
                  {e.price != null && <span className="text-sm text-muted">{money(Number(e.price))}</span>}
                  {canWrite && (
                    <span className="ml-auto flex gap-1.5">
                      {e.status === "ACTIVE" && <Button onClick={() => setStatus(e, "COMPLETED")}>Complete</Button>}
                      {e.status === "COMPLETED" && <Button onClick={() => setStatus(e, "ACTIVE")}>Reopen</Button>}
                      {e.status !== "CANCELLED" && <Button variant="danger" onClick={() => setStatus(e, "CANCELLED")}>Cancel</Button>}
                    </span>
                  )}
                </div>
                {e.status !== "CANCELLED" && (
                  <div className="mt-2">
                    <div className="h-2 overflow-hidden rounded-full bg-hover" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${e.name} attended`}>
                      <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 text-sm text-ink-2">
                      <span><b className="text-ink">{e.completed}</b> of {e.total} sessions done</span>
                      {e.missed > 0 && <span className="text-danger">{e.missed} missed</span>}
                      <span>{e.planned} remaining</span>
                      {e.without_room > 0 && <span className="text-warn">{e.without_room} without a room</span>}
                      {done === e.total && e.status === "ACTIVE" && e.total > 0 && <span className="font-medium text-good">All sessions given</span>}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canWrite && (
        programmes && !programmes.length ? <p className="m-0 text-sm text-muted">No programmes yet: add them in Retreats &amp; programmes.</p> : <>
          <Grid cols={4}>
            <Field label="Enrol in programme">
              <Select aria-label="Programme" value={f.programmeId} onChange={e => setF(s => ({ ...s, programmeId: e.target.value, price: "" }))}>
                <option value="">Choose…</option>
                {(programmes ?? []).map(p => <option key={p.programme_id} value={p.programme_id}>{p.name} ({p.days} {p.days === 1 ? "day" : "days"})</option>)}
              </Select>
            </Field>
            <TextField label="Start date" type="date" value={f.startDate} onChange={v => setF(s => ({ ...s, startDate: v }))} />
            <Field label="Therapist (optional)">
              <Select aria-label="Programme therapist" value={f.therapistId} onChange={e => setF(s => ({ ...s, therapistId: e.target.value }))}>
                <option value="">Not chosen</option>
                {therapists.map(t => <option key={t.user_id} value={t.user_id}>{t.display_name}</option>)}
              </Select>
            </Field>
            <TextField label="Price" type="number" min={0} step="0.01" value={f.price} onChange={v => setF(s => ({ ...s, price: v }))} placeholder={chosen?.price != null ? String(chosen.price) : "Programme price"} />
          </Grid>
          {chosen && <p className="-mt-1 mb-2 text-sm text-muted">{chosen.items.reduce((n, i) => n + i.day_to - i.day_from + 1, 0)} sessions will be booked: {chosen.items.map(i => i.treatment_name).filter((v, i, a) => a.indexOf(v) === i).join(", ")}.</p>}
          <Button variant="primary" disabled={busy} onClick={enrol}>{busy ? "Booking…" : "Enrol and book sessions"}</Button>
        </>
      )}
      {result && result.conflicts.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-sm text-ink">
          <b>{result.conflicts.length} of {result.booked} sessions need attention</b>: booked without the room or therapist that was not free. Fix them on the Room schedule.
          <ul className="m-0 mt-1 list-disc pl-5">{result.conflicts.map((c, i) => <li key={i}>{fmtDate(c.date)} {c.time} · {c.treatment}: {c.problem}</li>)}</ul>
        </div>
      )}
    </Card>
  );
}
