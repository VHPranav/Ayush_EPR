"use client";
// Duplicate patients: find records that look like the same person, ask for a merge with a reason, and (a second,
// senior person) approve it. On approval everything linked to the duplicate moves to the kept record; the duplicate is
// archived, never deleted, and its patient number still opens the kept record.
import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateEU, fmtDateTime } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { MergeCandidate, MergeRecord, MergeRequest, PatientSummary } from "@/lib/types";
import { AreaField, Button, Card, Empty, Grid, Input, Modal, PageHead, Pill, Table, Td } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

type Labels = Record<string, string>;
const STATUS: Record<MergeRequest["status"], { label: string; tone: "amber" | "green" | "red" | "gray" }> = {
  REQUESTED: { label: "Waiting for approval", tone: "amber" },
  APPROVED: { label: "Merged", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
  CANCELLED: { label: "Cancelled", tone: "gray" },
};
const FILLED: Record<string, string> = {
  dob: "date of birth", sex: "sex", phone: "phone", email: "email", nationality: "nationality", blood_group: "blood group", insurance: "payment type",
  emergency_contact: "emergency contact", referral: "referral source", primary_physician: "primary physician", address: "address",
  external_source: "online booking link", external_id: "online booking link",
};

const movedText = (m: MergeRequest["moved"], labels: Labels) => {
  if (!m) return "—";
  const parts = Object.entries(m.records).map(([t, n]) => `${labels[t] ?? t} ${n}`);
  return parts.length ? parts.join(" · ") : "Nothing linked";
};

/** Search box that picks one patient (by name, number or phone). */
function PatientPick({ label, value, onPick, exclude }: { label: string; value: PatientSummary | null; onPick: (p: PatientSummary | null) => void; exclude?: string }) {
  const [term, setTerm] = useState("");
  const { data } = useFetch<PatientSummary[]>(!value && term.trim().length >= 2 ? `/api/patients?q=${encodeURIComponent(term.trim())}` : null);
  if (value) return (
    <div>
      <div className="mb-1.5 text-sm font-medium text-ink-2">{label}</div>
      <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm">
        <span><span className="font-semibold text-ink">{value.name}</span> <span className="text-muted">· {value.uhid}{value.dob ? ` · ${fmtDateEU(value.dob)}` : ""}</span></span>
        <button type="button" className="text-sm font-semibold text-brand hover:underline" onClick={() => { onPick(null); setTerm(""); }}>Change</button>
      </div>
    </div>
  );
  const list = (data ?? []).filter(p => p.patient_id !== exclude).slice(0, 8);
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium text-ink-2">{label}</div>
      <Input value={term} onChange={e => setTerm(e.target.value)} placeholder="Name, patient number or phone" />
      {term.trim().length >= 2 && (
        <ul className="mt-1 space-y-0.5 rounded-xl border border-line bg-white p-1 text-sm">
          {list.length ? list.map(p => (
            <li key={p.patient_id}>
              <button type="button" className="w-full rounded-lg px-3 py-2 text-left hover:bg-subtle" onClick={() => onPick(p)}>
                <span className="font-medium text-ink">{p.name}</span> <span className="text-muted">· {[p.uhid, p.dob ? fmtDateEU(p.dob) : null, p.phone].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          )) : <li className="px-3 py-2 text-muted">{data === null ? "Searching…" : "No patients found"}</li>}
        </ul>
      )}
    </div>
  );
}

/** The two records side by side, with what is linked to each. */
function Compare({ keep, duplicate, labels }: { keep: MergeRecord; duplicate: MergeRecord; labels: Labels }) {
  const rows: [string, (r: MergeRecord) => string | null][] = [
    ["Patient number", r => r.uhid], ["Name", r => r.name], ["Date of birth", r => (r.dob ? fmtDateEU(r.dob) : null)], ["Sex", r => r.sex],
    ["Phone", r => r.phone], ["Email", r => r.email], ["Address", r => r.address], ["Registered", r => fmtDateEU(r.registered_at)],
  ];
  const tables = [...new Set([...Object.keys(keep.linked), ...Object.keys(duplicate.linked)])];
  const cell = (v: string | null) => v || <span className="text-muted">—</span>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th className="w-40 py-2 pr-3 font-medium text-muted" />
            <th className="py-2 pr-3"><Pill tone="green">Keep</Pill></th>
            <th className="py-2"><Pill tone="amber">Duplicate — archived</Pill></th>
          </tr>
        </thead>
        <tbody className="[&>tr>td]:border-t [&>tr>td]:border-line [&>tr>td]:py-2 [&>tr>td]:pr-3 [&>tr>td]:align-top">
          {rows.map(([k, f]) => (
            <tr key={k}><td className="text-muted">{k}</td><td className="text-ink">{cell(f(keep))}</td><td className="text-ink">{cell(f(duplicate))}</td></tr>
          ))}
          <tr><td className="text-muted">Linked records</td><td colSpan={2} className="text-muted">{tables.length ? "" : "None on either record"}</td></tr>
          {tables.map(t => (
            <tr key={t}><td className="pl-3 text-muted">{labels[t] ?? t}</td><td>{keep.linked[t] ?? 0}</td><td>{duplicate.linked[t] ?? 0}{duplicate.linked[t] ? <span className="text-muted"> → moves</span> : null}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function useCompare(keepId: string | null, duplicateId: string | null) {
  return useFetch<{ keep: MergeRecord; duplicate: MergeRecord; labels: Labels }>(
    keepId && duplicateId ? `/api/patient-merges/compare?keep=${keepId}&duplicate=${duplicateId}` : null);
}

/** Compare two records, choose which to keep, give the reason and send the request. */
function RequestDialog({ pair, onClose, onDone }: { pair: [string, string] | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [swap, setSwap] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const keepId = pair ? pair[swap ? 1 : 0] : null, dupId = pair ? pair[swap ? 0 : 1] : null;
  const cmp = useCompare(keepId, dupId);

  function close() { setSwap(false); setReason(""); onClose(); }
  async function send() {
    if (reason.trim().length < 5) return toast("Give the reason for the merge (at least 5 characters)");
    setBusy(true);
    try {
      await api("/api/patient-merges", { body: { keepId, duplicateId: dupId, reason } });
      toast("Merge requested: a second person must approve it");
      close();
      onDone();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!pair} onClose={close} width="max-w-2xl" title="Request a merge"
      description="Check that both records are the same person. Nothing changes until a second, senior person approves."
      footer={<>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={busy || !cmp.data} onClick={send}>Request merge</Button>
      </>}>
      {cmp.error ? <Empty>Could not load: {cmp.error}</Empty> : !cmp.data ? <Empty>Loading…</Empty> : (
        <div className="space-y-4">
          <Compare keep={cmp.data.keep} duplicate={cmp.data.duplicate} labels={cmp.data.labels} />
          <Button onClick={() => setSwap(s => !s)}><ArrowLeftRight size={15} /> Keep the other record</Button>
          <p className="m-0 text-sm text-muted">
            On approval, everything linked to the duplicate moves to the kept record, and details missing on the kept record are copied
            from the duplicate. The duplicate is archived, not deleted: its number {cmp.data.duplicate.uhid} will open the kept record.
          </p>
          <AreaField label="Reason*" value={reason} onChange={setReason} placeholder="e.g. Registered twice: same passport and phone" maxLength={1000} />
        </div>
      )}
    </Modal>
  );
}

/** Approve (carry out) or reject a request. */
function DecideDialog({ req, mode, onClose, onDone }: { req: MergeRequest | null; mode: "approve" | "reject"; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [noteText, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cmp = useCompare(req && mode === "approve" ? req.keep_id : null, req && mode === "approve" ? req.duplicate_id : null);

  function close() { setNote(""); onClose(); }
  async function send() {
    if (!req) return;
    if (mode === "reject" && !noteText.trim()) return toast("Give the reason for rejecting the merge");
    setBusy(true);
    try {
      await api(`/api/patient-merges/${req.merge_id}/${mode}`, { body: { note: noteText } });
      toast(mode === "approve" ? `Merged: ${req.duplicate_uhid} now opens ${req.keep_uhid}` : "Merge rejected");
      close();
      onDone();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!req} onClose={close} width={mode === "approve" ? "max-w-2xl" : "max-w-lg"}
      title={mode === "approve" ? "Approve and merge" : "Reject the merge"}
      description={req ? `${req.duplicate_name} (${req.duplicate_uhid}) into ${req.keep_name} (${req.keep_uhid}) · asked by ${req.requested_by_name}: “${req.reason}”` : undefined}
      footer={<>
        <Button onClick={close}>Cancel</Button>
        <Button variant={mode === "approve" ? "primary" : "danger"} disabled={busy || (mode === "approve" && !cmp.data)} onClick={send}>
          {mode === "approve" ? "Approve and merge" : "Reject"}
        </Button>
      </>}>
      <div className="space-y-4">
        {mode === "approve" && (cmp.error ? <Empty>Could not load: {cmp.error}</Empty> : !cmp.data ? <Empty>Loading…</Empty> : (
          <>
            <Compare keep={cmp.data.keep} duplicate={cmp.data.duplicate} labels={cmp.data.labels} />
            <p className="m-0 text-sm text-muted">The merge cannot be undone from the EPR. Portal links sent for the duplicate stop working.</p>
          </>
        ))}
        <AreaField label={mode === "approve" ? "Note (optional)" : "Reason*"} value={noteText} onChange={setNote} maxLength={1000} />
      </div>
    </Modal>
  );
}

export default function PatientMergePage() {
  const toast = useToast();
  const { user, can } = useAuth();
  const approver = can("patients.merge_approve");
  const candidates = useFetch<MergeCandidate[]>("/api/patient-merges/candidates");
  const open = useFetch<{ requests: MergeRequest[]; labels: Labels }>("/api/patient-merges");
  const all = useFetch<{ requests: MergeRequest[]; labels: Labels }>("/api/patient-merges?status=ALL");
  const [pair, setPair] = useState<[string, string] | null>(null);
  const [a, setA] = useState<PatientSummary | null>(null);
  const [b, setB] = useState<PatientSummary | null>(null);
  const [decide, setDecide] = useState<{ req: MergeRequest; mode: "approve" | "reject" } | null>(null);

  function reloadAll() { candidates.reload(); open.reload(); all.reload(); }

  // Opened from a possible-duplicate warning (?a=existing&b=new): compare the two records straight away.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const x = q.get("a"), y = q.get("b");
    const uuid = /^[0-9a-f-]{36}$/i;
    if (!(x && y && x !== y && uuid.test(x) && uuid.test(y))) return;
    const t = setTimeout(() => setPair([x, y]), 0);
    return () => clearTimeout(t);
  }, []);

  async function cancel(r: MergeRequest) {
    if (!await askConfirm(`Cancel the request to merge ${r.duplicate_uhid} into ${r.keep_uhid}?`, { danger: true })) return;
    try {
      await api(`/api/patient-merges/${r.merge_id}/cancel`, { body: {} });
      toast("Request cancelled");
      reloadAll();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const history = (all.data?.requests ?? []).filter(r => r.status !== "REQUESTED");
  const labels = all.data?.labels ?? open.data?.labels ?? {};

  return (
    <>
      <PageHead title="Duplicate patients"
        subtitle="Merge two records of the same person. One person asks with a reason, a second senior person approves. The duplicate is archived, never deleted, and its number still opens the kept record." />

      <Card title={`Waiting for approval${open.data?.requests.length ? ` · ${open.data.requests.length}` : ""}`} bodyClass="p-0">
        <div className="px-5 py-4">
          {open.error ? <Empty>Could not load: {open.error}</Empty> : open.data === null ? <Empty>Loading…</Empty> : open.data.requests.length ? (
            <Table head={["Keep", "Duplicate", "Reason", "Asked by", ""]}>
              {open.data.requests.map(r => {
                const mine = r.requested_by === user?.id;
                return (
                  <tr key={r.merge_id}>
                    <Td>{r.keep_name}<span className="block text-xs font-normal text-muted">{r.keep_uhid}</span></Td>
                    <Td>{r.duplicate_name}<span className="block text-xs text-muted">{r.duplicate_uhid}</span></Td>
                    <Td>{r.reason}</Td>
                    <Td>{r.requested_by_name}<span className="block text-xs text-muted">{fmtDateTime(r.requested_at)}</span></Td>
                    <Td>
                      <span className="flex justify-end gap-1.5">
                        {approver && !mine && <Button variant="primary" onClick={() => setDecide({ req: r, mode: "approve" })}>Approve</Button>}
                        {approver && !mine && <Button variant="danger" onClick={() => setDecide({ req: r, mode: "reject" })}>Reject</Button>}
                        {(mine || approver) && <Button onClick={() => cancel(r)}>Cancel</Button>}
                        {mine && !approver && <span className="self-center text-xs text-muted">Waiting for a senior colleague</span>}
                        {mine && approver && <span className="self-center text-xs text-muted">A second person must approve</span>}
                      </span>
                    </Td>
                  </tr>
                );
              })}
            </Table>
          ) : <Empty>No merge requests are waiting.</Empty>}
        </div>
      </Card>

      <Card title={`Possible duplicates${candidates.data?.length ? ` · ${candidates.data.length}` : ""}`} bodyClass="p-0">
        <div className="px-5 py-4">
          <p className="mb-3 mt-0 text-sm text-muted">Records with the same phone, the same email, or the same name and date of birth (or a missing date of birth).</p>
          {candidates.error ? <Empty>Could not load: {candidates.error}</Empty> : candidates.data === null ? <Empty>Loading…</Empty> : candidates.data.length ? (
            <Table head={["Record", "Possible duplicate", "Why", ""]}>
              {candidates.data.map(c => (
                <tr key={c.a_id + c.b_id}>
                  <Td>{c.a_name}<span className="block text-xs font-normal text-muted">{[c.a_uhid, c.a_dob ? fmtDateEU(c.a_dob) : null, c.a_phone].filter(Boolean).join(" · ")}</span></Td>
                  <Td>{c.b_name}<span className="block text-xs text-muted">{[c.b_uhid, c.b_dob ? fmtDateEU(c.b_dob) : null, c.b_phone].filter(Boolean).join(" · ")}</span></Td>
                  <Td><span className="flex flex-wrap gap-1">{c.reasons.map(r => <Pill key={r} tone="sky">{r}</Pill>)}</span></Td>
                  {/* The older registration is offered as the record to keep. */}
                  <Td><span className="flex justify-end"><Button onClick={() => setPair(c.a_registered <= c.b_registered ? [c.a_id, c.b_id] : [c.b_id, c.a_id])}>Compare</Button></span></Td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No likely duplicates found.</Empty>}
        </div>
      </Card>

      <Card title="Merge two records">
        <Grid cols={2}>
          <PatientPick label="Record to keep" value={a} onPick={setA} exclude={b?.patient_id} />
          <PatientPick label="Duplicate" value={b} onPick={setB} exclude={a?.patient_id} />
        </Grid>
        <div className="mt-4">
          <Button variant="primary" disabled={!a || !b} onClick={() => a && b && setPair([a.patient_id, b.patient_id])}>Compare and request</Button>
        </div>
      </Card>

      <Card title="History" bodyClass="p-0">
        <div className="px-5 py-4">
          {all.error ? <Empty>Could not load: {all.error}</Empty> : all.data === null ? <Empty>Loading…</Empty> : history.length ? (
            <Table head={["Kept", "Duplicate", "Status", "Asked by", "Decided by", "Moved"]}>
              {history.map(r => (
                <tr key={r.merge_id}>
                  <Td>{r.keep_name}<span className="block text-xs font-normal text-muted">{r.keep_uhid}</span></Td>
                  <Td>{r.duplicate_name}<span className="block text-xs text-muted">{r.duplicate_uhid}</span></Td>
                  <Td><Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill></Td>
                  <Td>{r.requested_by_name}<span className="block text-xs text-muted">{r.reason}</span></Td>
                  <Td>{r.decided_by_name ?? "—"}<span className="block text-xs text-muted">{[r.decided_at ? fmtDateTime(r.decided_at) : null, r.decision_note].filter(Boolean).join(" · ")}</span></Td>
                  <Td>
                    {r.status === "APPROVED" ? <>
                      {movedText(r.moved, labels)}
                      {!!r.moved?.filled.length && <span className="block text-xs text-muted">Copied: {[...new Set(r.moved.filled.map(f => FILLED[f] ?? f))].join(", ")}</span>}
                    </> : "—"}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No merges yet.</Empty>}
        </div>
      </Card>

      <RequestDialog pair={pair} onClose={() => setPair(null)} onDone={() => { setA(null); setB(null); reloadAll(); }} />
      <DecideDialog req={decide?.req ?? null} mode={decide?.mode ?? "approve"} onClose={() => setDecide(null)} onDone={reloadAll} />
    </>
  );
}
