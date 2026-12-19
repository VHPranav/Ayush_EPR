"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate, fmtDateTime, money } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { usePatientData } from "@/lib/use-patient-data";
import type { Prescription, Programme, ProgrammeEnrolment, ProgrammeRemaining, ProgrammeReview, StaffMember, TreatmentMaster, TreatmentRoom, TreatmentSession } from "@/lib/types";
import { SESSION_FIELDS, SESSION_TYPES, detailRows, detailsForm, detailsPayload, detailsProblem, guessSessionType, sessionTypeLabel, type SessionDetails, type SessionType } from "@/lib/session-types";
import { AreaField, Button, Card, DataList, Grid, PageHead, Pill, RequirePatient, SelectField, TextField, Field, Input, Select, ViewOnly } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

const blank = {
  prescriptionTreatmentId: "", sessionDate: "", startTime: "", endTime: "", status: "COMPLETED", roomId: "", therapistId: "", preAssessment: "", procedureNotes: "", materials: "",
  tolerance: "", adverseEvent: "", response: "", postAssessment: "", sessionType: "",
};

export default function SessionsPage() {
  return (
    <>
      <PageHead title="Treatments" subtitle="See what was prescribed, then record each session: assessment before and after, tolerance and any adverse event." />
      <RequirePatient><Sessions /></RequirePatient>
    </>
  );
}

function Sessions() {
  const { can, user } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const { data, loading, error, post, reload } = usePatientData<TreatmentSession[]>("treatment-sessions");
  const canWrite = can("sessions.write");
  const { data: rooms } = useFetch<TreatmentRoom[]>(canWrite ? "/api/rooms" : null);
  const { data: therapists } = useFetch<StaffMember[]>(canWrite ? "/api/therapists" : null);
  const [f, setF] = useState(blank);
  // The type-specific fields (yoga, physiotherapy) of the session being written.
  const [details, setDetails] = useState<SessionDetails>({});
  const { data: master } = useFetch<TreatmentMaster[]>(canWrite && can("treatments.read") ? "/api/treatment-master" : null);
  // A planned session being recorded as done (or changed): saved onto that session instead of adding a new one.
  const [editing, setEditing] = useState<TreatmentSession | null>(null);
  // Bumped when a session changes, so the programme progress is counted again.
  const [programmesNonce, setProgrammesNonce] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: v }));
  // Today (local date), read once mounted. A session after today can only be planned or cancelled, not done or missed.
  const [today, setToday] = useState("");
  const isFuture = (day: string) => !!today && !!day && day.slice(0, 10) > today;
  const futureForm = isFuture(f.sessionDate);
  // Moving the date into the future turns "Completed" into "Planned".
  const setDate = (v: string) => setF(s => ({ ...s, sessionDate: v, status: isFuture(v) && s.status === "COMPLETED" ? "PLANNED" : s.status }));
  // Today's date is filled in once mounted (wall-clock time can't be read during prerender); it can still be changed.
  useEffect(() => {
    const t = setTimeout(() => {
      const day = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
      setToday(day);
      setF(s => s.sessionDate ? s : { ...s, sessionDate: day });
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const prescribed = (patient!.prescriptions ?? []).filter(rx => rx.status !== "CANCELLED").flatMap(rx => (rx.treatments ?? []).map(t => ({ ...t, rx: rx.prescription_no })));
  const categoryOf = (name: string | null | undefined) => master?.find(m => m.name.toLowerCase() === (name ?? "").trim().toLowerCase())?.category ?? null;
  const roles = user?.roles ?? [];
  // A new session's type follows the chosen therapy's category (or the user's therapist role) until it is picked by hand.
  const [typeTouched, setTypeTouched] = useState(false);
  // Previous sessions shown: all, or one session type.
  const [listType, setListType] = useState("");
  // Cancelled sessions stay on record but are hidden unless asked for, so the list shows what is booked or given.
  const [showCancelled, setShowCancelled] = useState(false);
  const cancelledCount = (data ?? []).filter(x => x.status === "CANCELLED").length;
  const visible = data && !showCancelled ? data.filter(x => x.status !== "CANCELLED") : data;
  const typesInList = SESSION_TYPES.filter(t => (visible ?? []).some(x => (x.session_type ?? "OTHER") === t.value));
  const listed = visible && listType ? visible.filter(x => (x.session_type ?? "OTHER") === listType) : visible;
  const chosenName = prescribed.find(t => t.row_id === f.prescriptionTreatmentId)?.treatment_name;
  const sessionType = f.sessionType || (typeTouched ? "" : guessSessionType(categoryOf(chosenName), roles));
  const fields = SESSION_FIELDS[sessionType as SessionType] ?? [];

  function startRecording(x: TreatmentSession) {
    setEditing(x);
    setF({
      ...blank, prescriptionTreatmentId: x.prescription_treatment_id ?? "", sessionDate: x.session_date.slice(0, 10), startTime: x.start_time?.slice(0, 5) ?? "", endTime: x.end_time?.slice(0, 5) ?? "",
      status: isFuture(x.session_date) ? "PLANNED" : "COMPLETED", roomId: x.room_id ?? "", therapistId: x.therapist_id ?? "", preAssessment: x.pre_assessment ?? "", procedureNotes: x.procedure_notes ?? "",
      materials: x.materials ?? "", tolerance: x.tolerance ?? "", adverseEvent: x.adverse_event ?? "", response: x.response ?? "", postAssessment: x.post_assessment ?? "",
      sessionType: x.session_type ?? guessSessionType(categoryOf(x.treatment_name), roles),
    });
    setDetails(detailsForm(x.details));
    setTypeTouched(!!x.session_type);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  function stopEditing() {
    setEditing(null);
    setF(s => ({ ...blank, sessionDate: s.sessionDate }));
    setDetails({});
    setTypeTouched(false);
  }

  async function markMissed(x: TreatmentSession) {
    if (!await askConfirm(`Mark the session on ${fmtDate(x.session_date)} as missed (the patient did not come)?`, { danger: true })) return;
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
    if (!await askConfirm(`Cancel the planned session on ${fmtDate(x.session_date)}?`, { danger: true })) return;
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
    if (futureForm && f.status === "COMPLETED") return toast("A session dated in the future cannot be recorded as done. Book it as planned.");
    if (f.status === "COMPLETED" && !f.procedureNotes.trim()) return toast("Describe the procedure that was done");
    if (f.startTime && f.endTime && f.endTime <= f.startTime) return toast("The end time must be after the start time");
    if ((f.roomId || f.therapistId) && f.status !== "CANCELLED" && (!f.startTime || !f.endTime)) return toast("Give a start and end time to book a room or therapist");
    const problem = detailsProblem(sessionType, details);
    if (problem) return toast(problem);
    const body = { ...f, prescriptionTreatmentId: f.prescriptionTreatmentId || null, roomId: f.roomId || null, therapistId: f.therapistId || null,
      sessionType: sessionType || null, details: f.status === "PLANNED" ? null : detailsPayload(sessionType, details) };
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
    if (await post(body, f.status === "PLANNED" ? "Session booked" : "Treatment session saved")) {
      setF({ ...blank, sessionDate: f.sessionDate, prescriptionTreatmentId: f.prescriptionTreatmentId, roomId: f.roomId, therapistId: f.therapistId, sessionType: f.sessionType });
      setDetails({});
    }
  }

  return (
    <>
      {!canWrite && <ViewOnly what="therapy sessions" />}
      <ProgrammesCard patientId={patient!.patient_id} prescriptions={patient!.prescriptions ?? []} canWrite={canWrite} therapists={therapists ?? []} nonce={programmesNonce} onBooked={reload} />
      {prescribed.length > 0 && (
        <PrescribedCard patientId={patient!.patient_id} canWrite={canWrite} therapists={therapists ?? []} rooms={rooms ?? []}
          typeFor={name => guessSessionType(categoryOf(name), roles)} nonce={programmesNonce} onBooked={() => { reload(); setProgrammesNonce(n => n + 1); }} />
      )}

      <Card title="Previous sessions" aside={can("appointments.read") ? <Link href="/therapy-schedule" className="text-sm font-medium text-brand hover:underline">Room schedule</Link> : undefined}>
        {cancelledCount > 0 && (
          <label className="mb-2 flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={showCancelled} onChange={e => setShowCancelled(e.target.checked)} />
            Show cancelled sessions ({cancelledCount})
          </label>
        )}
        {typesInList.length > 1 && (
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Show sessions of type">
            {[{ value: "", label: "All" }, ...typesInList].map(t => (
              <button key={t.value} type="button" aria-pressed={listType === t.value} onClick={() => setListType(t.value)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${listType === t.value ? "bg-brand text-white" : "bg-subtle text-ink-2 hover:bg-hover"}`}>{t.label}</button>
            ))}
          </div>
        )}
        <DataList items={listed} loading={loading} error={error} empty={listType ? `No ${sessionTypeLabel(listType)} sessions.` : "No therapy sessions yet."} render={x => (
          <div key={x.id} className="border-b border-line py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              <b>{fmtDate(x.session_date)}</b>
              {(x.start_time || x.end_time) && <span className="text-sm text-muted">{[x.start_time, x.end_time].map(t => t?.slice(0, 5)).filter(Boolean).join("–")}</span>}
              <Pill tone={x.status === "COMPLETED" ? "green" : x.status === "CANCELLED" ? "gray" : x.status === "MISSED" ? "red" : "amber"}>{x.status}</Pill>
              {x.session_type && <Pill tone="gray">{sessionTypeLabel(x.session_type)}</Pill>}
              {x.treatment_name && <Pill tone="sky">{x.treatment_name}</Pill>}
              {x.programme_name && <Pill tone="lavender">{x.programme_name}</Pill>}
              {x.room_name && <span className="text-sm text-ink-2">· {x.room_name}</span>}
              {x.therapist_name && <span className="text-sm text-ink-2">· Therapist: {x.therapist_name}</span>}
              {x.practitioner_name && x.status !== "PLANNED" && <span className="text-sm text-muted">· Recorded by {x.practitioner_name}</span>}
              {canWrite && x.status === "PLANNED" && (
                <span className="ml-auto flex gap-1.5">
                  {isFuture(x.session_date) ? <>
                    <span className="self-center text-sm text-muted">Upcoming</span>
                    <Button onClick={() => startRecording(x)}>Change</Button>
                  </> : <>
                    <Button onClick={() => startRecording(x)}>Record as done</Button>
                    <Button onClick={() => markMissed(x)}>Missed</Button>
                  </>}
                  <Button variant="danger" onClick={() => cancelPlanned(x)}>Cancel</Button>
                </span>
              )}
            </div>
            {x.adverse_event && <div role="alert" className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"><b>Adverse event:</b> {x.adverse_event}</div>}
            <dl className="m-0 mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm text-ink-2 md:grid-cols-2">
              {([["Procedure", x.procedure_notes], ...detailRows(x.session_type, x.details), ["Before", x.pre_assessment], ["After", x.post_assessment], ["Tolerance", x.tolerance], ["Response", x.response], ["Materials", x.materials]] as [string, string | null | undefined][])
                .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="inline font-medium text-ink">{k}: </dt><dd className="inline whitespace-pre-line">{v}</dd></div>)}
            </dl>
          </div>
        )} />
      </Card>

      {canWrite && (
        <div ref={formRef} className="scroll-mt-4">
        <Card title={editing ? `${isFuture(editing.session_date) ? "Change" : "Record"} the planned session of ${fmtDate(editing.session_date)}` : "Record or book a session"} aside={editing ? <Button onClick={stopEditing}>Back to a new session</Button> : undefined}>
          {prescribed.length > 0 && !editing && (
            <Field label="Prescribed treatment (optional)">
              <Select aria-label="Prescribed treatment" value={f.prescriptionTreatmentId} onChange={e => set("prescriptionTreatmentId")(e.target.value)}>
                <option value="">Not linked to a prescription</option>
                {prescribed.map((t, i) => <option key={t.row_id ?? i} value={t.row_id}>{t.treatment_name}{t.frequency ? ` · ${t.frequency}` : ""} ({t.rx})</option>)}
              </Select>
            </Field>
          )}
          <Grid cols={4}>
            <TextField label="Date" type="date" value={f.sessionDate} onChange={setDate} />
            <TextField label="Start time" type="time" value={f.startTime} onChange={set("startTime")} />
            <TextField label="End time" type="time" value={f.endTime} onChange={set("endTime")} />
            <SelectField label="Status" value={f.status} onChange={set("status")} options={futureForm ? (editing ? ["PLANNED"] : ["PLANNED", "CANCELLED"]) : editing ? ["COMPLETED", "PLANNED"] : ["COMPLETED", "PLANNED", "CANCELLED"]} />
          </Grid>
          {futureForm && <p className="m-0 mb-2 text-sm text-muted">This date is in the future: the session can only be booked. Record it as done on the day.</p>}
          <Grid cols={3}>
            <Field label="Session type">
              <Select aria-label="Session type" value={sessionType} onChange={e => { setTypeTouched(true); set("sessionType")(e.target.value); }}>
                <option value="">Not chosen</option>
                {SESSION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
            </Field>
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
          {rooms && !rooms.length && <p className="-mt-1 mb-2 text-sm text-muted">No treatment rooms yet: add them in Treatment master.</p>}
          {f.status !== "PLANNED" && <>
            <AreaField label="Assessment before" value={f.preAssessment} onChange={set("preAssessment")} />
            <AreaField label="Procedure / therapy done*" value={f.procedureNotes} onChange={set("procedureNotes")} />
            {fields.length > 0 && (
              <fieldset className="mb-3 rounded-xl border border-line px-4 pb-1 pt-2">
                <legend className="px-1 text-sm font-semibold text-ink">{sessionTypeLabel(sessionType)} details</legend>
                <Grid cols={2}>
                  {fields.map(d => d.kind === "select"
                    ? <SelectField key={d.key} label={d.label} value={details[d.key] ?? ""} onChange={v => setDetails(s => ({ ...s, [d.key]: v }))} options={d.options ?? []} placeholder="Select…" />
                    : d.kind === "area"
                    ? <AreaField key={d.key} label={d.label} value={details[d.key] ?? ""} onChange={v => setDetails(s => ({ ...s, [d.key]: v }))} placeholder={d.placeholder} rows={2} />
                    : <TextField key={d.key} label={d.label} value={details[d.key] ?? ""} onChange={v => setDetails(s => ({ ...s, [d.key]: v }))} placeholder={d.placeholder}
                        {...(d.kind === "pain" ? { type: "number", min: 0, max: 10, step: 1, inputMode: "numeric" as const } : {})} />)}
                </Grid>
              </fieldset>
            )}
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

/** A booked session that did not get its planned room or therapist. From a programme, `moved` means another free room
 * was used instead and `gap` that a room or therapist is still missing (left out: missing). */
type Booking = { booked: number; conflicts: { date: string; time: string; treatment: string; problem: string; moved?: boolean; gap?: boolean }[] };

/** A treatment written in a prescription, with its sessions counted (GET /api/patients/:id/prescribed-treatments). */
interface PrescribedLine {
  row_id: string; treatment_name: string; frequency: string | null; duration: string | null; prescription_no: string; prescribed_at: string;
  prescriber_name: string | null; planned: number; done: number; missed: number; prescribed: number | null; remaining: number | null;
}
const PER_DAY: Record<string, number> = { "Once daily": 1, "Twice daily": 2, "Thrice daily": 3 };
const DEFAULT_TIMES = ["09:00", "14:00", "18:00"];

/** Prescribed treatments: how many sessions the doctor asked for, how many are booked / done, and booking the rest. */
function PrescribedCard({ patientId, canWrite, therapists, rooms, typeFor, nonce, onBooked }: {
  patientId: string; canWrite: boolean; therapists: { user_id: string; display_name: string }[]; rooms: TreatmentRoom[];
  typeFor: (name: string) => string; nonce: number; onBooked: () => void;
}) {
  const toast = useToast();
  const { data: lines, reload } = useFetch<PrescribedLine[]>(`/api/patients/${patientId}/prescribed-treatments?n=${nonce}`);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState({ startDate: "", times: DEFAULT_TIMES.slice(0, 1), durationMinutes: "60", roomId: "", therapistId: "", sessions: "" });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Booking | null>(null);
  const line = lines?.find(l => l.row_id === open);
  const perDay = PER_DAY[(line?.frequency ?? "").trim()] ?? 1;

  function start(l: PrescribedLine) {
    const n = PER_DAY[(l.frequency ?? "").trim()] ?? 1;
    setOpen(l.row_id);
    setResult(null);
    setF(s => ({ ...s, times: DEFAULT_TIMES.slice(0, n), sessions: l.remaining === null ? "" : String(l.remaining) }));
  }

  async function book() {
    if (!line) return;
    if (!f.startDate) return toast("Choose the start date");
    setBusy(true);
    try {
      const r = await api<Booking>(`/api/prescription-treatments/${line.row_id}/book`, {
        body: {
          startDate: f.startDate, times: f.times, durationMinutes: Number(f.durationMinutes), roomId: f.roomId || null, therapistId: f.therapistId || null,
          sessionType: typeFor(line.treatment_name) || null, sessions: f.sessions === "" ? null : Number(f.sessions),
        },
      });
      setResult(r);
      toast(`${r.booked} session${r.booked === 1 ? "" : "s"} of ${line.treatment_name} booked`);
      setOpen(null);
      reload();
      onBooked();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const toSchedule = (lines ?? []).filter(l => l.remaining === null || l.remaining > 0).length;
  return (
    <Card title="Prescribed treatments" aside={lines ? <Pill tone={toSchedule ? "amber" : "gray"}>{toSchedule ? `${toSchedule} to schedule` : "Nothing left to schedule"}</Pill> : undefined}>
      {!lines ? <p className="m-0 text-sm text-muted">Loading…</p> : (
        <ul className="m-0 list-none divide-y divide-line p-0 text-sm">
          {lines.map(l => (
            <li key={l.row_id} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-ink">{l.treatment_name}</b>
                <span className="text-ink-2">{[l.frequency, l.duration].filter(Boolean).join(" · ")}</span>
                <span className="text-xs text-muted">{l.prescription_no}{l.prescriber_name ? ` · ${l.prescriber_name}` : ""} · {fmtDate(l.prescribed_at)}</span>
                <span className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-muted">
                    {l.prescribed !== null ? `${l.prescribed} prescribed · ` : ""}{l.planned} upcoming · {l.done} done{l.missed ? ` · ${l.missed} missed` : ""}
                  </span>
                  {l.remaining === null
                    ? <Pill tone="gray">As required</Pill>
                    : l.remaining > 0 ? <Pill tone="amber">{l.remaining} to schedule</Pill> : <Pill>Nothing left to schedule</Pill>}
                  {canWrite && (l.remaining === null || l.remaining > 0) && open !== l.row_id && <Button onClick={() => start(l)}>Book sessions</Button>}
                </span>
              </div>
              {open === l.row_id && (
                <div className="mt-3 rounded-xl border border-line bg-subtle px-4 pb-1 pt-3">
                  <Grid cols={3}>
                    <TextField label="First day*" type="date" value={f.startDate} onChange={v => setF(s => ({ ...s, startDate: v }))} />
                    {f.times.map((t, i) => (
                      <TextField key={i} label={perDay > 1 ? `Time ${i + 1}*` : "Time*"} type="time" value={t}
                        onChange={v => setF(s => ({ ...s, times: s.times.map((x, j) => (j === i ? v : x)) }))} />
                    ))}
                    <TextField label="Minutes*" type="number" min={5} max={600} step={5} value={f.durationMinutes} onChange={v => setF(s => ({ ...s, durationMinutes: v }))} />
                    <TextField label={l.remaining === null ? "Sessions*" : `Sessions (up to ${l.remaining})`} type="number" min={1} max={l.remaining ?? 90}
                      value={f.sessions} onChange={v => setF(s => ({ ...s, sessions: v }))} />
                    <Field label="Room">
                      <Select value={f.roomId} onChange={e => setF(s => ({ ...s, roomId: e.target.value }))}>
                        <option value="">No room</option>
                        {rooms.map(r => <option key={r.room_id} value={r.room_id}>{r.name}</option>)}
                      </Select>
                    </Field>
                    <Field label="Therapist">
                      <Select value={f.therapistId} onChange={e => setF(s => ({ ...s, therapistId: e.target.value }))}>
                        <option value="">Not assigned</option>
                        {therapists.map(t => <option key={t.user_id} value={t.user_id}>{t.display_name}</option>)}
                      </Select>
                    </Field>
                  </Grid>
                  <p className="-mt-1 mb-2 text-xs text-muted">
                    {perDay > 1 ? `${perDay} sessions a day, ` : "One session a day, "}from the first day on. A room or therapist that is not free at a time is left empty on that session and listed below.
                  </p>
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Button variant="primary" disabled={busy} onClick={book}>{busy ? "Booking…" : "Book sessions"}</Button>
                    <Button onClick={() => setOpen(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {result && <BookingResult result={result} />}
    </Card>
  );
}

/** The patient's retreats / programmes with attendance, and enrolling them in one (which books all its sessions). */
function ProgrammesCard({ patientId, prescriptions, canWrite, therapists, nonce, onBooked }: { patientId: string; prescriptions: Prescription[]; canWrite: boolean; therapists: { user_id: string; display_name: string }[]; nonce: number; onBooked: () => void }) {
  const toast = useToast();
  const { data: list, reload } = useFetch<ProgrammeEnrolment[]>(`/api/patients/${patientId}/programmes?n=${nonce}`);
  const { data: programmes } = useFetch<Programme[]>(canWrite ? "/api/programmes" : null);
  const [f, setF] = useState({ programmeId: "", startDate: "", startTime: "", therapistId: "", price: "", prescriptionId: "", notes: "" });
  // Programmes the doctor prescribed that the patient is not enrolled in yet.
  const toEnrol = prescriptions.filter(rx => rx.programme_id && rx.status !== "CANCELLED"
    && !(list ?? []).some(e => e.prescription_id === rx.prescription_id && e.status !== "CANCELLED"));
  const [result, setResult] = useState<Booking | null>(null);
  // Why the last enrolment was refused (a room or therapist already booked): one line under the button.
  const [refusedFor, setRefused] = useState({ key: "", msg: "" });
  const [busy, setBusy] = useState(false);
  const chosen = programmes?.find(p => p.programme_id === f.programmeId);
  // The programme's own first start time (the template's), used when no start time is given.
  const templateTime = chosen?.items.length ? chosen.items.map(i => i.start_time.slice(0, 5)).sort()[0] : "";
  // Availability, checked as soon as a programme and start date are chosen (a dry run of the enrolment: nothing is kept).
  // Each answer carries the inputs it was for, so a stale one (the form changed since) is not shown. The enrolments'
  // statuses are among them: cancelling one here (its row stays, as CANCELLED) checks again.
  const checkKey = canWrite && f.programmeId && f.startDate ? [f.programmeId, f.startDate, f.startTime, f.therapistId, f.prescriptionId, nonce, (list ?? []).map(e => e.enrolment_id + e.status).join()].join("|") : "";
  const [checked, setChecked] = useState<{ key: string; state: "free" | "moved" | "clash"; msg: string } | null>(null);
  const refused = refusedFor.key === checkKey ? refusedFor.msg : "";
  const check = checkKey && checked?.key === checkKey ? checked : null;
  useEffect(() => {
    if (!checkKey) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await api<Booking>(`/api/patients/${patientId}/programmes/check`, { body: { programmeId: f.programmeId, startDate: f.startDate, startTime: f.startTime || null, therapistId: f.therapistId || null, prescriptionId: f.prescriptionId || null } });
        const moved = r.conflicts.filter(c => c.moved).length;
        if (live) setChecked(moved ? { key: checkKey, state: "moved", msg: `Free, but ${moved} of ${r.booked} sessions will be in another room: the programme's room is already booked then.` } : { key: checkKey, state: "free", msg: `Free: all ${r.booked} sessions can be booked.` });
      } catch (e) {
        // A server without the check answers 404 (not "Programme not found"): say nothing, the button still checks.
        if (e instanceof ApiError && e.status === 404 && !/programme/i.test(e.message)) return;
        if (live) setChecked({ key: checkKey, state: "clash", msg: errMsg(e) });
      }
    }, 400);
    return () => { live = false; clearTimeout(t); };
    // checkKey holds every input the check depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkKey]);
  const { can } = useAuth();
  const canReview = can("prescriptions.write");
  // The programme whose doctor review panel is open.
  const [reviewing, setReviewing] = useState<string | null>(null);
  // Cancelled enrolments stay on record but are hidden unless asked for.
  const [showCancelledProg, setShowCancelledProg] = useState(false);
  const cancelledProg = (list ?? []).filter(e => e.status === "CANCELLED").length;
  const shownProg = (list ?? []).filter(e => showCancelledProg || e.status !== "CANCELLED");

  async function enrol() {
    if (!f.programmeId) return toast("Choose a programme");
    if (!f.startDate) return toast("Choose the start date");
    setBusy(true);
    setResult(null);
    setRefused({ key: "", msg: "" });
    try {
      const r = await api<Booking>(`/api/patients/${patientId}/programmes`, { body: { ...f, startTime: f.startTime || null, therapistId: f.therapistId || null, prescriptionId: f.prescriptionId || null } });
      setResult(r);
      toast(`Enrolled: ${r.booked} sessions booked`);
      setF({ programmeId: "", startDate: "", startTime: "", therapistId: "", price: "", prescriptionId: "", notes: "" });
      reload();
      onBooked();
    } catch (e) {
      setRefused({ key: checkKey, msg: errMsg(e) });
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(e: ProgrammeEnrolment, status: "COMPLETED" | "CANCELLED" | "ACTIVE") {
    const ask = status === "CANCELLED" ? `Cancel "${e.name}"? Its ${e.planned} sessions not yet given are cancelled too.` : status === "COMPLETED" ? `Mark "${e.name}" as completed?` : `Reopen "${e.name}"?`;
    if (!await askConfirm(ask)) return;
    try {
      await api(`/api/patient-programmes/${e.enrolment_id}`, { method: "PATCH", body: { status } });
      toast(status === "CANCELLED" ? "Programme cancelled" : status === "COMPLETED" ? "Programme completed" : "Programme reopened");
      reload();
      onBooked();
    } catch (err) {
      toast(errMsg(err));
    }
  }

  if (!list?.length && !canWrite && !toEnrol.length) return null;
  return (
    <Card title="Retreats & programmes">
      {toEnrol.length > 0 && (
        <div className="mb-3 rounded-xl bg-warn-soft px-4 py-3 text-sm text-ink">
          <b>Prescribed by the doctor, to enrol</b>
          <ul className="m-0 mt-1 list-none p-0">
            {toEnrol.map(rx => (
              <li key={rx.prescription_id} className="flex flex-wrap items-center gap-2 py-1">
                <span>
                  <b>{rx.programme_name}</b>{rx.programme_days ? ` · ${rx.programme_days} days` : ""}
                  {rx.programme_start ? ` · from ${rx.programme_start.split("-").reverse().join("/")}` : ""}
                  <span className="text-muted"> · {rx.prescription_no}, {fmtDate(rx.prescribed_at)}</span>
                  {rx.programme_notes ? <span className="text-ink-2"> · {rx.programme_notes}</span> : null}
                </span>
                {canWrite && (
                  <Button className="ml-auto" onClick={() => {
                    if (!(programmes ?? []).some(p => p.programme_id === rx.programme_id)) return toast("This programme is no longer offered here: choose another one below");
                    setF(s => ({ ...s, programmeId: rx.programme_id!, startDate: rx.programme_start ?? "", prescriptionId: rx.prescription_id, notes: rx.programme_notes ?? "", price: "" }));
                  }}>Enrol</Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {cancelledProg > 0 && (
        <label className="mb-2 flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={showCancelledProg} onChange={e => setShowCancelledProg(e.target.checked)} />
          Show cancelled programmes ({cancelledProg})
        </label>
      )}
      {shownProg.length > 0 && (
        <ul className="m-0 mb-2 list-none divide-y divide-line p-0">
          {shownProg.map(e => {
            const done = e.completed + e.missed;
            const pct = e.total ? Math.round((e.completed / e.total) * 100) : 0;
            return (
              <li key={e.enrolment_id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">{e.name}</b>
                  <span className="text-sm text-ink-2">{fmtDate(e.start_date)} – {fmtDate(e.end_date)}</span>
                  <Pill tone={e.status === "ACTIVE" ? "amber" : e.status === "COMPLETED" ? "green" : "gray"}>{e.status === "STOPPED" ? "STOPPED BY DOCTOR" : e.status}</Pill>
                  {e.price != null && <span className="text-sm text-muted">{money(Number(e.price))}</span>}
                  <span className="ml-auto flex gap-1.5">
                    {(canReview && e.status === "ACTIVE") || e.review_count
                      ? <Button onClick={() => setReviewing(r => (r === e.enrolment_id ? null : e.enrolment_id))}>{canReview && e.status === "ACTIVE" ? "Doctor review" : "Reviews"}{e.review_count ? ` (${e.review_count})` : ""}</Button>
                      : null}
                    {canWrite && <>
                      {e.status === "ACTIVE" && <Button onClick={() => setStatus(e, "COMPLETED")}>Complete</Button>}
                      {e.status === "COMPLETED" && <Button onClick={() => setStatus(e, "ACTIVE")}>Reopen</Button>}
                      {e.status !== "CANCELLED" && e.status !== "STOPPED" && <Button variant="danger" onClick={() => setStatus(e, "CANCELLED")}>Cancel</Button>}
                    </>}
                  </span>
                </div>
                {e.last_review && (
                  <p className="m-0 mt-1.5 text-sm text-ink-2">
                    Last doctor review: day {e.last_review.day_number}, {fmtDateTime(e.last_review.reviewed_at)}{e.last_review.reviewed_by_name ? ` · ${e.last_review.reviewed_by_name}` : ""} — <b className="text-ink">{DECISION[e.last_review.decision]}</b>, tolerance {TOLERANCE[e.last_review.tolerance].toLowerCase()}
                  </p>
                )}
                {reviewing === e.enrolment_id && (
                  <ProgrammeReviewPanel enrolment={e} canReview={canReview && e.status === "ACTIVE"} onSaved={() => { reload(); onBooked(); }} />
                )}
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
          <Grid cols={3}>
            <Field label="Enrol in programme">
              <Select aria-label="Programme" value={f.programmeId} onChange={e => setF(s => ({ ...s, programmeId: e.target.value, price: "", prescriptionId: "", notes: "" }))}>
                <option value="">Choose…</option>
                {(programmes ?? []).map(p => <option key={p.programme_id} value={p.programme_id}>{p.name} ({p.days} {p.days === 1 ? "day" : "days"})</option>)}
              </Select>
            </Field>
            <TextField label="Start date" type="date" value={f.startDate} onChange={v => setF(s => ({ ...s, startDate: v }))} />
            <TextField label={templateTime ? `Start time (programme: ${templateTime})` : "Start time"} type="time" value={f.startTime} onChange={v => setF(s => ({ ...s, startTime: v }))} />
            <Field label="Therapist (optional)">
              <Select aria-label="Programme therapist" value={f.therapistId} onChange={e => setF(s => ({ ...s, therapistId: e.target.value }))}>
                <option value="">Not chosen</option>
                {therapists.map(t => <option key={t.user_id} value={t.user_id}>{t.display_name}</option>)}
              </Select>
            </Field>
            <TextField label="Price" type="number" min={0} step="0.01" value={f.price} onChange={v => setF(s => ({ ...s, price: v }))} placeholder={chosen?.price != null ? String(chosen.price) : "Programme price"} />
          </Grid>
          {f.prescriptionId && <p className="-mt-1 mb-1 text-sm text-ink-2">From the doctor&apos;s prescription {prescriptions.find(r => r.prescription_id === f.prescriptionId)?.prescription_no}.</p>}
          {chosen && <p className="-mt-1 mb-2 text-sm text-muted">{chosen.items.reduce((n, i) => n + i.day_to - i.day_from + 1, 0)} sessions will be booked{chosen.items.length > 1 ? ` from ${f.startTime || templateTime} each day` : ` at ${f.startTime || templateTime}`}: {chosen.items.map(i => i.treatment_name).filter((v, i, a) => a.indexOf(v) === i).join(", ")}.</p>}
          {check && !refused && (
            <p role={check.state === "clash" ? "alert" : "status"} className={`m-0 mb-2 text-sm ${check.state === "clash" ? "text-danger" : check.state === "moved" ? "text-warn" : "text-good"}`}>{check.msg}</p>
          )}
          <Button variant="primary" disabled={busy || check?.state === "clash"} onClick={enrol}>{busy ? "Booking…" : "Enrol and book sessions"}</Button>
          {refused && <p role="alert" className="m-0 mt-2 text-sm text-danger">{refused}</p>}
        </>
      )}
      {result && <BookingResult result={result} />}
    </Card>
  );
}

/** After booking: sessions still missing a room or therapist (to fix; prescribed treatments only, a programme with a
 *  clash is refused), then how many sessions were moved to another free room. */
function BookingResult({ result }: { result: Booking }) {
  const gaps = result.conflicts.filter(c => c.gap !== false);
  const moved = result.conflicts.filter(c => c.moved && c.gap === false);
  const line = (c: Booking["conflicts"][number], i: number) => <li key={i}>{fmtDate(c.date)} {c.time} · {c.treatment}: {c.problem}</li>;
  return <>
    {gaps.length > 0 && (
      <div role="alert" className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-sm text-ink">
        <b>{gaps.length} of {result.booked} sessions need attention</b>: booked without the room or therapist that was not free. Fix them on the Room schedule.
        <ul className="m-0 mt-1 list-disc pl-5">{gaps.map(line)}</ul>
      </div>
    )}
    {moved.length > 0 && (
      <div role="status" className="mt-3 rounded-xl bg-brand-soft px-4 py-3 text-sm text-ink">
        <b>{moved.length} of {result.booked} sessions booked in another room</b>: the programme&apos;s room was already booked, so a free room was used.
      </div>
    )}
  </>;
}

const TOLERANCE = { GOOD: "Good", FAIR: "Fair", POOR: "Poor" } as const;
const DECISION = { CONTINUE: "Continue as planned", MODIFY: "Modify the programme", STOP: "Stop the programme" } as const;
type ChangeRow = { key: number; type: "STOP_THERAPY" | "REPLACE_THERAPY" | "ADD_THERAPY"; treatment: string; with: string; fromDate: string; toDate: string; startTime: string; durationMinutes: string };
const newChange = (key: number): ChangeRow => ({ key, type: "STOP_THERAPY", treatment: "", with: "", fromDate: "", toDate: "", startTime: "", durationMinutes: "60" });

/** What a review changed, in words. */
function changeText(c: ProgrammeReview["changes"][number]) {
  const n = `${c.sessions} session${c.sessions === 1 ? "" : "s"}`;
  if (c.type === "STOP_THERAPY") return `Stopped ${c.treatment} (${n} cancelled)`;
  if (c.type === "REPLACE_THERAPY") return `${c.treatment} replaced by ${c.with} (${n})`;
  if (c.type === "ADD_THERAPY") return `Added ${c.treatment} ${fmtDate(c.fromDate!)} – ${fmtDate(c.toDate!)} at ${c.startTime} (${n})`;
  return `Programme stopped (${n} cancelled)`;
}

/** The doctor's review of a running programme: therapies still to come, the review form, and earlier reviews. */
function ProgrammeReviewPanel({ enrolment, canReview, onSaved }: { enrolment: ProgrammeEnrolment; canReview: boolean; onSaved: () => void }) {
  const toast = useToast();
  const { data, reload } = useFetch<{ remaining: ProgrammeRemaining[]; reviews: ProgrammeReview[] }>(`/api/patient-programmes/${enrolment.enrolment_id}/reviews`);
  const { data: therapies } = useFetch<{ treatment_id: string; name: string; offered_here?: boolean }[]>(canReview ? "/api/treatment-master" : null);
  const [f, setF] = useState({ tolerance: "", progress: "", decision: "" });
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [busy, setBusy] = useState(false);
  const patch = (key: number, v: Partial<ChangeRow>) => setChanges(all => all.map(c => (c.key === key ? { ...c, ...v } : c)));
  const remaining = data?.remaining ?? [];
  const listId = `therapies-${enrolment.enrolment_id}`;

  async function save() {
    if (!f.tolerance) return toast("Choose how the patient tolerates the therapies");
    if (f.progress.trim().length < 3) return toast("Write how the patient is progressing");
    if (!f.decision) return toast("Choose continue, modify or stop");
    if (f.decision === "MODIFY" && !changes.length) return toast("Add at least one change");
    if (f.decision === "STOP" && !await askConfirm(`Stop "${enrolment.name}"? Every session still to come is cancelled.`, { danger: true })) return;
    setBusy(true);
    try {
      await api(`/api/patient-programmes/${enrolment.enrolment_id}/reviews`, { body: {
        ...f, changes: f.decision === "MODIFY" ? changes.map(c => ({ ...c, durationMinutes: Number(c.durationMinutes) })) : [],
      } });
      toast(f.decision === "STOP" ? "Programme stopped" : f.decision === "MODIFY" ? "Review saved; programme changed" : "Review saved");
      setF({ tolerance: "", progress: "", decision: "" });
      setChanges([]);
      reload();
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-3 rounded-xl border border-line bg-subtle p-4">
      <b className="text-sm">Still to come</b>
      {!data ? <p className="m-0 mt-1 text-sm text-muted">Loading…</p> : remaining.length ? (
        <ul className="m-0 mt-1 list-none p-0 text-sm text-ink-2">
          {remaining.map(r => <li key={r.treatment_name}><b className="text-ink">{r.treatment_name}</b> · {r.planned} session{r.planned === 1 ? "" : "s"} · {fmtDate(r.next_date)}{r.last_date !== r.next_date ? ` – ${fmtDate(r.last_date)}` : ""}</li>)}
        </ul>
      ) : <p className="m-0 mt-1 text-sm text-muted">No sessions planned from today.</p>}

      {canReview && (
        <div className="mt-4">
          <Grid cols={2}>
            <SelectField label="Tolerance*" value={f.tolerance ? TOLERANCE[f.tolerance as keyof typeof TOLERANCE] : ""} placeholder="Select…" options={Object.values(TOLERANCE)}
              onChange={v => setF(s => ({ ...s, tolerance: (Object.keys(TOLERANCE) as (keyof typeof TOLERANCE)[]).find(k => TOLERANCE[k] === v) ?? "" }))} />
            <SelectField label="Decision*" value={f.decision ? DECISION[f.decision as keyof typeof DECISION] : ""} placeholder="Select…" options={Object.values(DECISION)}
              onChange={v => { const d = (Object.keys(DECISION) as (keyof typeof DECISION)[]).find(k => DECISION[k] === v) ?? ""; setF(s => ({ ...s, decision: d })); if (d === "MODIFY" && !changes.length) setChanges([newChange(0)]); }} />
          </Grid>
          <AreaField label="Progress*" value={f.progress} onChange={v => setF(s => ({ ...s, progress: v }))} placeholder="How the patient is responding, symptoms, any reaction to the therapies…" />
          {f.decision === "MODIFY" && (
            <div className="mb-3">
              <datalist id={listId}>{(therapies ?? []).filter(x => x.offered_here !== false).map(x => <option key={x.treatment_id} value={x.name} />)}</datalist>
              {changes.map(c => (
                <div key={c.key} className="mb-2 grid grid-cols-1 items-end gap-3 rounded-xl border border-line bg-white p-3 md:grid-cols-4">
                  <Field label="Change">
                    <Select value={c.type} onChange={e => patch(c.key, { type: e.target.value as ChangeRow["type"], treatment: "" })}>
                      <option value="STOP_THERAPY">Stop a therapy</option>
                      <option value="REPLACE_THERAPY">Replace a therapy</option>
                      <option value="ADD_THERAPY">Add a therapy</option>
                    </Select>
                  </Field>
                  {c.type === "ADD_THERAPY" ? <>
                    <Field label="Therapy"><Input list={listId} value={c.treatment} onChange={e => patch(c.key, { treatment: e.target.value })} placeholder="Therapy name" /></Field>
                    <TextField label="From" type="date" value={c.fromDate} onChange={v => patch(c.key, { fromDate: v, toDate: c.toDate || v })} />
                    <TextField label="To" type="date" value={c.toDate} onChange={v => patch(c.key, { toDate: v })} />
                    <TextField label="Start time" type="time" value={c.startTime} onChange={v => patch(c.key, { startTime: v })} />
                    <TextField label="Minutes" type="number" min={5} max={600} value={c.durationMinutes} onChange={v => patch(c.key, { durationMinutes: v })} />
                  </> : <>
                    <Field label="Therapy">
                      <Select value={c.treatment} onChange={e => patch(c.key, { treatment: e.target.value })}>
                        <option value="">Choose…</option>
                        {remaining.map(r => <option key={r.treatment_name} value={r.treatment_name}>{r.treatment_name} ({r.planned})</option>)}
                      </Select>
                    </Field>
                    {c.type === "REPLACE_THERAPY" && <Field label="Give instead"><Input list={listId} value={c.with} onChange={e => patch(c.key, { with: e.target.value })} placeholder="Therapy name" /></Field>}
                  </>}
                  <div><Button onClick={() => setChanges(all => all.filter(x => x.key !== c.key))}>Remove</Button></div>
                </div>
              ))}
              <Button onClick={() => setChanges(all => [...all, newChange(Math.max(-1, ...all.map(x => x.key)) + 1)])}>+ Another change</Button>
            </div>
          )}
          <Button variant={f.decision === "STOP" ? "danger" : "primary"} disabled={busy} onClick={save}>{busy ? "Saving…" : f.decision === "STOP" ? "Save review and stop programme" : "Save review"}</Button>
        </div>
      )}

      {!!data?.reviews.length && (
        <div className="mt-4">
          <b className="text-sm">Doctor reviews</b>
          <ul className="m-0 mt-1 list-none divide-y divide-line p-0">
            {data.reviews.map(r => (
              <li key={r.review_id} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-ink">Day {r.day_number}</b>
                  <span className="text-muted">{fmtDateTime(r.reviewed_at)}{r.reviewed_by_name ? ` · ${r.reviewed_by_name}` : ""}</span>
                  <Pill tone={r.decision === "STOP" ? "red" : r.decision === "MODIFY" ? "amber" : "green"}>{DECISION[r.decision]}</Pill>
                  <Pill tone={r.tolerance === "POOR" ? "red" : r.tolerance === "FAIR" ? "amber" : "gray"}>Tolerance {TOLERANCE[r.tolerance].toLowerCase()}</Pill>
                </div>
                <p className="m-0 mt-1 whitespace-pre-wrap text-ink-2">{r.progress}</p>
                {r.changes.length > 0 && <ul className="m-0 mt-1 list-disc pl-5 text-ink-2">{r.changes.map((c, i) => <li key={i}>{changeText(c)}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
