"use client";

// Progress & reviews: the patient's scores on standard scales (pain, sleep, stress, wellbeing…) recorded at baseline,
// around sessions and at the planned review points (2 / 4 / 12 weeks by default), and a chart per scale showing the
// change since the baseline.
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDate } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { usePatientData } from "@/lib/use-patient-data";
import type { AssessmentScale, Outcome, ReviewPoint, ScaleProgress, Timepoint } from "@/lib/types";
import { Button, Card, DataList, Empty, Field, Input, PageHead, Pill, RequirePatient, Select, Textarea } from "@/components/ui";

const TIMEPOINTS: [Timepoint, string][] = [["BASELINE", "Baseline"], ["BEFORE", "Before a session"], ["AFTER", "After a session"], ["REVIEW", "Review"], ["FOLLOW_UP", "Follow-up"]];
const TP_LABEL = Object.fromEntries(TIMEPOINTS.map(([k, l]) => [k, l.replace(/ \(.*\)$/, "")])) as Record<Timepoint, string>;
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtNum = (n: number) => String(Math.round(n * 100) / 100);

export default function ProgressPage() {
  return (
    <>
      <PageHead title="Progress & reviews" subtitle="Scores on standard scales at baseline, around sessions and at each review, and how they changed." />
      <RequirePatient><Progress /></RequirePatient>
    </>
  );
}

function Progress() {
  const [nonce, setNonce] = useState(0);
  const [reviewFor, setReviewFor] = useState<string>("");
  const bump = () => setNonce(n => n + 1);
  return (
    <>
      <ProgressCharts nonce={nonce} />
      <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start">
        <ScoresCard nonce={nonce} reviewFor={reviewFor} onSaved={() => { setReviewFor(""); bump(); }} />
        <ReviewsCard nonce={nonce} onRecord={id => { setReviewFor(id); document.getElementById("record-scores")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} onChanged={bump} />
      </div>
      <HistoryCard nonce={nonce} />
    </>
  );
}

/** One small chart per scale: scores over time, the baseline as a dashed line, and the change since then. */
function ProgressCharts({ nonce }: { nonce: number }) {
  const { patient } = usePatient();
  const { data, error, loading } = useFetch<ScaleProgress[]>(patient ? `/api/patients/${patient.patient_id}/progress?n=${nonce}` : null);
  return (
    <Card title="Progress">
      {error ? <Empty>Could not load: {error}</Empty> : loading ? <Empty>Loading…</Empty> : !data?.length ? <Empty>No scores yet. Record a baseline below to start following the patient&apos;s progress.</Empty> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {data.map(s => <ScaleChart key={s.scale_id} s={s} />)}
        </div>
      )}
    </Card>
  );
}

function ScaleChart({ s }: { s: ScaleProgress }) {
  const W = 320, H = 150, L = 34, R = 14, T = 12, B = 24;
  const times = s.points.map(p => new Date(`${p.date}T12:00:00`).getTime());
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const x = (t: number) => (t1 === t0 ? L + (W - L - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  // Short scales (0–10) keep their full range; on wide ones (weight 20–300 kg) the axis fits the scores so change shows.
  const scores = s.points.map(p => p.score);
  const lo = Math.min(...scores), hi = Math.max(...scores), span = s.max_score - s.min_score;
  const fit = span > 20 && hi - lo < span * 0.3;
  const pad = Math.max((hi - lo) * 0.25, span * 0.02, 1);
  const yMin = fit ? Math.max(s.min_score, Math.floor(lo - pad)) : s.min_score;
  const yMax = fit ? Math.min(s.max_score, Math.ceil(hi + pad)) : s.max_score;
  const y = (v: number) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);
  const mid = (yMin + yMax) / 2;
  const path = s.points.map((p, i) => `${i ? "L" : "M"}${x(times[i]).toFixed(1)},${y(p.score).toFixed(1)}`).join(" ");
  const last = s.points[s.points.length - 1];
  const Icon = s.change === 0 ? ArrowRight : s.change > 0 ? ArrowUpRight : ArrowDownRight;
  const tone = s.improved === null ? "gray" : s.improved ? "green" : "red";
  const unit = s.unit ? ` ${s.unit}` : "";
  return (
    <figure className="m-0 rounded-xl border border-line p-4">
      <figcaption className="mb-1 flex items-start justify-between gap-2">
        <span>
          <span className="block text-sm font-semibold text-ink">{s.name}</span>
          <span className="text-xs text-muted">{s.domain} · {s.higher_is_better === null ? "" : s.higher_is_better ? "higher is better · " : "lower is better · "}{s.points.length} score{s.points.length === 1 ? "" : "s"}</span>
        </span>
        <Pill tone={tone}>
          <span className="inline-flex items-center gap-1"><Icon size={13} aria-hidden />{s.change > 0 ? "+" : ""}{fmtNum(s.change)}{unit}</span>
        </Pill>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${s.name}: baseline ${fmtNum(s.baseline)}, latest ${fmtNum(s.latest)}`}>
        {[yMin, mid, yMax].map(v => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-line" strokeWidth={1} />
            <text x={L - 6} y={y(v) + 3.5} textAnchor="end" className="fill-muted" fontSize={10}>{fmtNum(v)}</text>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={y(s.baseline)} y2={y(s.baseline)} stroke="currentColor" className="text-muted" strokeWidth={1} strokeDasharray="4 3" />
        <path d={path} fill="none" stroke="var(--color-brand)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {s.points.map((p, i) => (
          <g key={p.id}>
            {/* a larger invisible target, so the tooltip is easy to reach */}
            <circle cx={x(times[i])} cy={y(p.score)} r={10} fill="transparent">
              <title>{`${fmtDate(p.date)} · ${fmtNum(p.score)}${unit}${p.timepoint ? ` · ${p.review_label ?? TP_LABEL[p.timepoint]}` : ""}${p.patient_reported ? " · patient-reported" : ""}`}</title>
            </circle>
            <circle cx={x(times[i])} cy={y(p.score)} r={4} fill="var(--color-brand)" stroke="white" strokeWidth={2} pointerEvents="none" />
          </g>
        ))}
        <text x={x(times[times.length - 1])} y={y(last.score) - 9} textAnchor={s.points.length > 1 ? "end" : "middle"} fontSize={11} fontWeight={600} className="fill-ink">{fmtNum(last.score)}</text>
        <text x={L} y={H - 6} fontSize={10} className="fill-muted">{fmtDate(s.points[0].date)}</text>
        {t1 !== t0 && <text x={W - R} y={H - 6} textAnchor="end" fontSize={10} className="fill-muted">{fmtDate(last.date)}</text>}
      </svg>
      <div className="mt-1 text-xs text-muted">Baseline {fmtNum(s.baseline)}{unit} (dashed) → latest {fmtNum(s.latest)}{unit}</div>
    </figure>
  );
}

/** Scores for several scales at once, for one date and point in the treatment (or a planned review). */
function ScoresCard({ nonce, reviewFor, onSaved }: { nonce: number; reviewFor: string; onSaved: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const { data: scales } = useFetch<AssessmentScale[]>("/api/assessment-scales");
  const { data: reviews } = useFetch<ReviewPoint[]>(patient ? `/api/patients/${patient.patient_id}/reviews?n=${nonce}` : null);
  const [date, setDate] = useState("");
  const [timepoint, setTimepoint] = useState<Timepoint>("BASELINE");
  const [reviewId, setReviewId] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = setTimeout(() => setDate(d => d || localToday()), 0); return () => clearTimeout(t); }, []);
  // "Record scores" on a review fills it in here.
  useEffect(() => {
    if (!reviewFor) return;
    const t = setTimeout(() => { setReviewId(reviewFor); setTimepoint("REVIEW"); }, 0);
    return () => clearTimeout(t);
  }, [reviewFor]);

  if (!can("outcomes.write")) return null;
  const due = (reviews ?? []).filter(r => r.status === "DUE");
  const filled = (scales ?? []).filter(s => (scores[s.scale_id] ?? "").trim() !== "");

  async function save() {
    if (!patient || !filled.length) return toast("Enter at least one score");
    for (const s of filled) {
      const v = Number(scores[s.scale_id]);
      if (!Number.isFinite(v) || v < Number(s.min_score) || v > Number(s.max_score)) return toast(`${s.name}: enter a score from ${Number(s.min_score)} to ${Number(s.max_score)}`);
    }
    setBusy(true);
    try {
      for (const s of filled) {
        await api(`/api/patients/${patient.patient_id}/outcomes`, { body: { scaleId: s.scale_id, score: Number(scores[s.scale_id]), date, timepoint, reviewId: timepoint === "REVIEW" && reviewId ? reviewId : undefined, narrative: note || undefined } });
      }
      toast(`${filled.length} score${filled.length === 1 ? "" : "s"} saved`);
      setScores({}); setNote("");
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="record-scores" className="scroll-mt-24">
      <Card title="Record scores">
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
          <Field label="Date"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
          <Field label="When">
            <Select value={timepoint} onChange={e => setTimepoint(e.target.value as Timepoint)}>
              {TIMEPOINTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </Field>
        </div>
        {timepoint === "REVIEW" && (
          <Field label="Review">
            <Select value={reviewId} onChange={e => setReviewId(e.target.value)}>
              <option value="">Not one of the planned reviews</option>
              {due.map(r => <option key={r.review_id} value={r.review_id}>{r.label} · due {fmtDate(r.due_date)}</option>)}
            </Select>
          </Field>
        )}
        {!scales ? <Empty>Loading…</Empty> : !scales.length ? <Empty>No scales set up yet (Treatment Master).</Empty> : (
          <div className="mb-3 divide-y divide-line rounded-xl border border-line">
            {scales.map(s => (
              <label key={s.scale_id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink">{s.name}{s.patient_reported && <span className="ml-2 align-middle"><Pill tone="sky">Patient-reported</Pill></span>}</span>
                  <span className="block text-xs text-muted">{s.description || s.domain} · {Number(s.min_score)}–{Number(s.max_score)}{s.unit ? ` ${s.unit}` : ""}</span>
                </span>
                <Input type="number" inputMode="decimal" min={Number(s.min_score)} max={Number(s.max_score)} step="any" aria-label={s.name} className="!w-24 text-right"
                  value={scores[s.scale_id] ?? ""} onChange={e => setScores(x => ({ ...x, [s.scale_id]: e.target.value }))} />
              </label>
            ))}
          </div>
        )}
        <Field label="Note (optional, saved with each score)"><Textarea value={note} onChange={e => setNote(e.target.value)} className="!min-h-[60px]" /></Field>
        <Button variant="primary" onClick={save} disabled={busy || !filled.length}>{busy ? "Saving…" : `Save ${filled.length || ""} score${filled.length === 1 ? "" : "s"}`.replace("  ", " ")}</Button>
      </Card>
    </div>
  );
}

/** Planned review points: plan the clinic's standard schedule from a start date, add one, mark done or cancel. */
function ReviewsCard({ nonce, onRecord, onChanged }: { nonce: number; onRecord: (reviewId: string) => void; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const { data, error, loading } = useFetch<ReviewPoint[]>(patient ? `/api/patients/${patient.patient_id}/reviews?n=${nonce}` : null);
  const { data: settings } = useFetch<{ weeks: number[] }>("/api/settings/reviews");
  const [start, setStart] = useState("");
  const [picked, setPicked] = useState<number[] | null>(null);
  const [oneDate, setOneDate] = useState("");
  const [oneLabel, setOneLabel] = useState("");
  const [today, setToday] = useState("");
  useEffect(() => { const t = setTimeout(() => { const d = localToday(); setToday(d); setStart(s => s || d); }, 0); return () => clearTimeout(t); }, []);
  const weeks = picked ?? settings?.weeks ?? [];
  const canWrite = can("outcomes.write");

  async function send(path: string, init: { method?: string; body: unknown }, done: string) {
    try {
      await api(path, init);
      toast(done);
      onChanged();
      return true;
    } catch (e) {
      toast(errMsg(e));
      return false;
    }
  }
  const plan = () => patient && weeks.length && send(`/api/patients/${patient.patient_id}/reviews`, { body: { startDate: start, weeks } }, "Reviews planned");
  const addOne = async () => {
    if (!patient || !oneDate) return toast("Choose the review date");
    if (await send(`/api/patients/${patient.patient_id}/reviews`, { body: { dueDate: oneDate, label: oneLabel || undefined } }, "Review added")) { setOneDate(""); setOneLabel(""); }
  };
  const setStatus = (r: ReviewPoint, status: ReviewPoint["status"]) => send(`/api/reviews/${r.review_id}`, { method: "PATCH", body: { status } },
    status === "DONE" ? "Review done" : status === "CANCELLED" ? "Review cancelled" : "Review reopened");

  return (
    <Card title="Review points">
      {error ? <Empty>Could not load: {error}</Empty> : loading ? <Empty>Loading…</Empty> : !data?.length ? <Empty>No reviews planned.</Empty> : (
        <div className="mb-4 divide-y divide-line">
          {data.map(r => {
            const overdue = r.status === "DUE" && !!today && r.due_date < today;
            return (
              <div key={r.review_id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="min-w-[200px] flex-1">
                  <span className="block text-sm font-medium text-ink">{r.label}{r.programme_name ? <span className="text-muted"> · {r.programme_name}</span> : null}</span>
                  <span className="block text-xs text-muted">
                    {r.status === "DONE" ? `Done ${fmtDate(r.done_at)}${r.done_by_name ? ` by ${r.done_by_name}` : ""}` : `Due ${fmtDate(r.due_date)}`}
                    {r.scores ? ` · ${r.scores} score${r.scores === 1 ? "" : "s"}` : ""}{r.notes ? ` · ${r.notes}` : ""}
                  </span>
                </span>
                <Pill tone={r.status === "DONE" ? "green" : r.status === "CANCELLED" ? "gray" : overdue ? "red" : "amber"}>{r.status === "DUE" ? (overdue ? "Overdue" : "Due") : r.status === "DONE" ? "Done" : "Cancelled"}</Pill>
                {canWrite && r.status === "DUE" && (
                  <span className="flex w-full justify-end gap-1.5">
                    <Button onClick={() => onRecord(r.review_id)}>Record scores</Button>
                    <Button variant="primary" onClick={() => setStatus(r, "DONE")}>Done</Button>
                    <Button variant="danger" onClick={() => setStatus(r, "CANCELLED")}>Cancel</Button>
                  </span>
                )}
                {canWrite && r.status !== "DUE" && <Button onClick={() => setStatus(r, "DUE")}>Reopen</Button>}
              </div>
            );
          })}
        </div>
      )}
      {canWrite && (
        <div className="rounded-xl bg-subtle p-4">
          <div className="mb-2 text-sm font-medium text-ink">Plan the standard reviews</div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Start of treatment"><Input type="date" value={start} onChange={e => setStart(e.target.value)} /></Field>
            <div className="mb-4 flex flex-wrap gap-3">
              {(settings?.weeks ?? []).map(w => (
                <label key={w} className="flex items-center gap-1.5 text-sm text-ink-2">
                  <input type="checkbox" className="accent-[var(--color-brand)]" checked={weeks.includes(w)} onChange={e => setPicked(e.target.checked ? [...weeks, w].sort((a, b) => a - b) : weeks.filter(x => x !== w))} />
                  {w} weeks
                </label>
              ))}
            </div>
            <div className="mb-4"><Button variant="primary" onClick={plan} disabled={!weeks.length || !start}>Plan reviews</Button></div>
          </div>
          <div className="mt-1 mb-2 text-sm font-medium text-ink">Or add one review</div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Date"><Input type="date" value={oneDate} onChange={e => setOneDate(e.target.value)} /></Field>
            <Field label="Label"><Input value={oneLabel} onChange={e => setOneLabel(e.target.value)} placeholder="Review" maxLength={120} /></Field>
            <div className="mb-4"><Button onClick={addOne}>Add</Button></div>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Every recorded score, newest first (the table view of the charts). */
function HistoryCard({ nonce }: { nonce: number }) {
  const { data, loading, error, reload } = usePatientData<Outcome[]>("outcomes");
  useEffect(() => { if (nonce) reload(); }, [nonce, reload]);
  const scored = data?.filter(o => o.scale_id) ?? null;
  return (
    <Card title="All scores">
      <DataList items={scored} loading={loading} error={error} empty="No scores recorded." render={o => (
        <div key={o.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-sm last:border-0">
          <span className="w-24 text-muted">{fmtDate(o.assessment_date)}</span>
          <span className="font-medium text-ink">{o.scale_name}</span>
          <span className="font-semibold text-ink">{o.score === null ? "—" : fmtNum(Number(o.score))}{o.unit ? ` ${o.unit}` : ""}</span>
          {o.timepoint && <Pill tone="gray">{o.review_label ?? TP_LABEL[o.timepoint]}</Pill>}
          {o.patient_reported && <Pill tone="sky">Patient-reported</Pill>}
          <span className="text-xs text-muted">{o.assessor_name ?? ""}{o.narrative ? ` · ${o.narrative}` : ""}</span>
        </div>
      )} />
    </Card>
  );
}
