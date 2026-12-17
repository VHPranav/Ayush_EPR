"use client";
// System health for administrators: is the server, database, document storage and backup in order, and what has gone
// wrong recently (unexpected API failures and errors in staff browsers).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { usePatient } from "@/lib/patient";
import { Download } from "lucide-react";
import { api, postForFile } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateTime } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { AreaField, Button, Card, Empty, Field, Input, Modal, PageHead, Pill, Select, StatCard, Table, Td, TextField } from "@/components/ui";

interface SystemError { error_id: string; occurred_at: string; source: "API" | "WEB"; method: string | null; path: string | null; message: string; detail: string | null; request_id: string | null; user_name: string | null }
interface Health {
  checkedAt: string;
  api: { uptimeSeconds: number; node: string; memoryMb: number; env: string };
  database: { version: string | null; bytes: number | null };
  migrations: { count: number; latest: string | null; applied_at: string | null };
  storage: { files: number; bytes: number } | null;
  backups: { configured: boolean; latest: string | null; name?: string; bytes?: number; count?: number; unreadable?: boolean;
    source?: "files" | "log"; maxAgeHours?: number; maxAgeDays?: number; kind?: string | null; by?: string | null; lastDrill?: string | null } | null;
  sessions: { active: number };
  outbox: { pending: number; dead: number };
  errors: { day: number; week: number; web_day: number; recent: SystemError[] };
}

const bytes = (n: number | null | undefined) => n == null ? "—" : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`;
const uptime = (s: number) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 86400 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.floor(s / 86400)} days`;

export default function SystemPage() {
  const { data, error, reload } = useFetch<Health>("/api/system/health");
  const { hasRole } = useAuth();
  const [backup, setBackup] = useState(false);
  return (
    <>
      <PageHead title="System health" subtitle="Server, database, documents and backups, and the errors recorded in the last 90 days."
        actions={<div className="flex flex-wrap gap-2">
          {hasRole("SUPER_ADMIN") && <Button onClick={() => setBackup(true)}><Download size={16} /> Download backup</Button>}
          <Button onClick={reload}>Check again</Button>
        </div>} />
      {backup && <BackupModal onClose={() => { setBackup(false); reload(); }} />}
      {error ? <Card><Empty>Could not check the system: {error}</Empty></Card> : !data ? <Card><Empty>Checking…</Empty></Card> : <HealthView h={data} />}
    </>
  );
}

function HealthView({ h }: { h: Health }) {
  const backupAgeH = h.backups?.latest ? (new Date(h.checkedAt).getTime() - new Date(h.backups.latest).getTime()) / 36e5 : null;
  const maxH = h.backups?.maxAgeHours ?? 26;
  const backupTone = !h.backups ? "gray" : backupAgeH == null ? "red" : backupAgeH > maxH ? "amber" : "green";
  return (
    <>
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Errors · 24 hours" value={h.errors.day} hint={<><Pill tone={h.errors.day ? "amber" : "green"}>{h.errors.day ? "Look below" : "All clear"}</Pill>{h.errors.week} in 7 days</>} />
        <StatCard label="Database" value={bytes(h.database.bytes)} hint={<><Pill tone="green">Connected</Pill>PostgreSQL {h.database.version?.split(" ")[0] ?? "—"}</>} />
        <StatCard label="Documents" value={h.storage ? h.storage.files : "—"} hint={h.storage ? <><Pill tone="green">Readable</Pill>{bytes(h.storage.bytes)}</> : <Pill tone="red">Storage not readable</Pill>} />
        <StatCard label="Last backup" value={h.backups?.latest ? fmtDateTime(h.backups.latest) : "—"}
          hint={<><Pill tone={backupTone}>{!h.backups ? "Not monitored here" : !h.backups.latest ? (h.backups.source === "log" ? "None recorded" : "None found")
            : backupAgeH! > maxH ? (h.backups.source === "log" ? `Older than ${h.backups.maxAgeDays} days` : "Older than a day") : "Recent"}</Pill>
            {h.backups?.source === "log" ? (h.backups.by ? `by ${h.backups.by}` : "") : h.backups?.count ? `${h.backups.count} kept` : ""}</>} />
      </div>
      <BackupLogCard />
      <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-[1fr_2fr] xl:items-start">
        <Card title="Server">
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            <dt className="text-muted">Checked</dt><dd className="m-0 text-ink">{fmtDateTime(h.checkedAt)}</dd>
            <dt className="text-muted">Running for</dt><dd className="m-0 text-ink">{uptime(h.api.uptimeSeconds)}</dd>
            <dt className="text-muted">Mode</dt><dd className="m-0 text-ink">{h.api.env} · Node {h.api.node} · {h.api.memoryMb} MB memory</dd>
            <dt className="text-muted">Database updates</dt><dd className="m-0 text-ink">{h.migrations.count} applied · latest {h.migrations.latest ?? "—"}</dd>
            <dt className="text-muted">Signed-in sessions</dt><dd className="m-0 text-ink">{h.sessions.active}</dd>
            <dt className="text-muted">Waflo deliveries</dt>
            <dd className="m-0 flex flex-wrap items-center gap-2 text-ink">{h.outbox.pending} waiting {h.outbox.dead ? <Pill tone="red">{h.outbox.dead} failed</Pill> : <Pill tone="green">none failed</Pill>}</dd>
          </dl>
          {!h.backups && <p className="m-0 mt-4 text-xs text-muted">Set BACKUP_DIR on the server to the folder where encrypted backups are written to see their age here. Backups are verified with deploy/scripts/verify-backup.mjs.</p>}
        </Card>
        <ErrorsCard errors={h.errors.recent} />
      </div>
      <DataQualityCard />
    </>
  );
}

interface BackupEntry { log_id: string; kind: string; taken_at: string; file_name: string | null; bytes: number | null; stored_where: string | null; verified: boolean | null; note: string | null; recorded_by: string | null }
interface BackupLog { entries: BackupEntry[]; kinds: Record<string, string>; policy: { maxAgeDays: number } }
const RECORDABLE = ["RENDER_BACKUP", "MANUAL_EXPORT", "SERVER_BACKUP", "RESTORE_DRILL"] as const;
/** "2026-12-15T09:30" in the browser's time, for a datetime-local input. */
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/**
 * The backup log: downloads from this page are added on their own; backups made elsewhere (Render's database backup,
 * a manual export, the own-server script) and restore drills are recorded here, so the Last backup figure is right
 * where the server cannot see the backups. The policy sets after how many days a backup counts as overdue.
 */
function BackupLogCard() {
  const toast = useToast();
  const { data, error, reload } = useFetch<BackupLog>("/api/system/backups");
  const [form, setForm] = useState<null | { kind: string; takenAt: string; storedWhere: string; verified: boolean; note: string }>(null);
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (error) return <Card title="Backups"><Empty>{error}</Empty></Card>;
  if (!data) return <Card title="Backups"><Empty>Loading…</Empty></Card>;
  const save = async () => {
    if (!form) return;
    setBusy(true); setErr("");
    try {
      await api("/api/system/backups", { body: { kind: form.kind, takenAt: new Date(form.takenAt).toISOString(), storedWhere: form.storedWhere, verified: form.verified, note: form.note } });
      toast(form.kind === "RESTORE_DRILL" ? "Restore drill recorded" : "Backup recorded");
      setForm(null); reload();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save"); } finally { setBusy(false); }
  };
  const savePolicy = async () => {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 90) return toast("Days: a whole number from 1 to 90");
    try { await api("/api/system/backup-policy", { method: "PUT", body: { maxAgeDays: n } }); toast("Saved"); setDays(""); reload(); }
    catch (e) { toast(e instanceof Error ? e.message : "Could not save"); }
  };
  const drill = form?.kind === "RESTORE_DRILL";
  return (
    <Card title="Backups" aside={<Button onClick={() => { setErr(""); setForm({ kind: "RENDER_BACKUP", takenAt: localNow(), storedWhere: "", verified: false, note: "" }); }}>Record a backup or drill</Button>}>
      <div className="mb-3 flex flex-wrap items-end gap-2 text-sm text-ink-2">
        <span>A backup is overdue after <b className="text-ink">{data.policy.maxAgeDays} day{data.policy.maxAgeDays === 1 ? "" : "s"}</b>.</span>
        <Input className="!w-24" inputMode="numeric" placeholder="Days" aria-label="Days before a backup is overdue" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ""))} />
        <Button onClick={savePolicy} disabled={!days}>Change</Button>
      </div>
      {form && (
        <div className="mb-4 rounded-2xl border border-line p-3">
          <div className="grid gap-x-3 sm:grid-cols-2">
            <Field label="What was done">
              <Select value={form.kind} onChange={e => setForm(f => f && { ...f, kind: e.target.value })}>
                {RECORDABLE.map(k => <option key={k} value={k}>{data.kinds[k]}</option>)}
              </Select>
            </Field>
            <Field label="When"><Input type="datetime-local" value={form.takenAt} max={localNow()} onChange={e => setForm(f => f && { ...f, takenAt: e.target.value })} /></Field>
          </div>
          <TextField label={drill ? "Restored where (test machine or database)" : "Where it is kept"} value={form.storedWhere} onChange={v => setForm(f => f && { ...f, storedWhere: v })}
            placeholder={drill ? "e.g. Test laptop, empty database" : "e.g. Render, Recovery tab; encrypted USB drive in the office safe"} />
          <label className="my-2 flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={form.verified} onChange={e => setForm(f => f && { ...f, verified: e.target.checked })} />
            {drill ? "The restore worked: patients, records and documents were there" : "Checked: it opens / verify-backup ended with VERIFIED"}
          </label>
          <AreaField label="Note (optional)" value={form.note} onChange={v => setForm(f => f && { ...f, note: v })} />
          {err && <p className="m-0 mb-2 text-sm font-medium text-danger">{err}</p>}
          <div className="flex justify-end gap-2"><Button onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button variant="primary" onClick={save} disabled={busy}>Save</Button></div>
        </div>
      )}
      {!data.entries.length ? <Empty>No backup recorded yet. Download one above, or record a Render backup you checked.</Empty> : (
        <Table head={["When", "What", "Where / file", "Checked", "By"]}>
          {data.entries.map(e => (
            <tr key={e.log_id} className="bg-subtle">
              <Td>{fmtDateTime(e.taken_at)}</Td>
              <Td>{data.kinds[e.kind] ?? e.kind}{e.note ? <span className="block text-xs text-muted">{e.note}</span> : null}</Td>
              <Td>{e.stored_where ?? "—"}{e.file_name ? <span className="block text-xs text-muted">{e.file_name}{e.bytes != null ? ` · ${bytes(e.bytes)}` : ""}</span> : null}</Td>
              <Td>{e.verified ? <Pill tone="green">Yes</Pill> : e.verified === false ? <Pill tone="gray">No</Pill> : "—"}</Td>
              <Td>{e.recorded_by ?? "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

/**
 * Downloads an encrypted backup of the database and the uploaded documents, made on the server with the passphrase
 * typed here (AYUSHBK2; deploy/scripts/verify-backup.mjs and restore-encrypted.sh open it with a file holding the
 * passphrase). The passphrase is sent once and not stored. Super Administrators only.
 */
function BackupModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const problem = pass.length < 12 ? "Use at least 12 characters" : pass !== again ? "The two passphrases are not the same" : "";
  const go = async () => {
    if (problem) return setErr(problem);
    setBusy(true); setErr("");
    try {
      const url = await postForFile("/api/system/backup", { passphrase: pass });
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
      const a = document.createElement("a");
      a.href = url; a.download = `ayush_${stamp}.ayushbak`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast("Backup downloaded. Store it off this computer and keep the passphrase separately.");
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The backup could not be made");
    } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={busy ? () => {} : onClose} title="Download backup"
      description="The whole database and all uploaded documents, in one encrypted file."
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={go} disabled={busy}>{busy ? "Making the backup…" : "Download backup"}</Button>
      </>}>
      <div className="grid gap-3">
        <TextField label="Passphrase (12 characters or more)" type="password" autoComplete="new-password" value={pass} onChange={setPass} disabled={busy} />
        <TextField label="Passphrase again" type="password" autoComplete="new-password" value={again} onChange={setAgain} disabled={busy} />
        <div className="rounded-xl border border-warn bg-warn-soft px-3 py-2 text-sm text-ink">
          Without this passphrase the backup cannot be opened, and no one can recover it. Write it down and keep it apart
          from the file. Store the file on an encrypted drive or approved storage, not on a shared computer.
        </div>
        {busy && <p className="m-0 text-sm text-muted">This can take a minute for a large database. Keep this page open.</p>}
        {err && <p className="m-0 text-sm font-medium text-danger">{err}</p>}
      </div>
    </Modal>
  );
}

function ErrorsCard({ errors }: { errors: SystemError[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Recent errors" aside={<span className="text-xs text-muted">Last 50</span>}>
      {!errors.length ? <Empty>No errors recorded.</Empty> : (
        <Table head={["When", "Where", "Error", "User", ""]}>
          {errors.map(e => (
            <tr key={e.error_id} className="align-top">
              <Td><span className="whitespace-nowrap">{fmtDateTime(e.occurred_at)}</span></Td>
              <Td><div className="flex flex-col items-start gap-1"><Pill tone={e.source === "API" ? "red" : "amber"}>{e.source === "API" ? "Server" : "Browser"}</Pill><span className="break-all text-xs text-muted">{e.method && e.method !== "PAGE" ? `${e.method} ` : ""}{e.path ?? ""}</span></div></Td>
              <Td>
                <div className="text-ink">{e.message}</div>
                {open === e.error_id && (
                  <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-subtle p-3 text-xs text-ink-2">{e.detail || "No further detail."}{e.request_id ? `\n\nRequest id: ${e.request_id}` : ""}</pre>
                )}
              </Td>
              <Td>{e.user_name ?? "—"}</Td>
              <Td><Button onClick={() => setOpen(o => o === e.error_id ? null : e.error_id)}>{open === e.error_id ? "Hide" : "Details"}</Button></Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

interface QualityRow { patient_id: string; uhid: string; name: string; problems: string[] }

/**
 * Patients whose details need checking (T-10): a phone or date of birth the EPR would no longer accept, a one-word
 * name, or neither date of birth nor phone. Read-only: open the patient and correct the details there.
 */
function DataQualityCard() {
  const { data, error } = useFetch<{ checked: number; count: number; patients: QualityRow[] }>("/api/patients/data-quality");
  const { open } = usePatient();
  const router = useRouter();
  const toast = useToast();
  const [showAll, setShowAll] = useState(false);
  const go = async (id: string) => {
    try { await open(id); router.push("/record-management"); } catch (e) { toast(errMsg(e)); }
  };
  const rows = data ? (showAll ? data.patients : data.patients.slice(0, 15)) : [];
  return (
    <Card title="Patient details to check" aside={data ? <Pill tone={data.count ? "amber" : "green"}>{data.count ? `${data.count} of ${data.checked}` : "All clear"}</Pill> : null}>
      {error ? <Empty>{error}</Empty> : !data ? <Empty>Loading…</Empty> : !data.count ? <Empty>Every patient has a valid phone and date of birth, and a first and last name.</Empty> : (
        <>
          <p className="m-0 mb-2 text-sm text-muted">Records saved before the current checks, or imported. Nothing is changed here: open the patient and correct the details under Visits &amp; corrections.</p>
          <Table head={["Patient", "What to check", ""]}>
            {rows.map(r => (
              <tr key={r.patient_id}>
                <Td><b className="text-ink">{r.name}</b> <span className="text-muted">{r.uhid}</span></Td>
                <Td>{r.problems.join(" · ")}</Td>
                <Td><Button onClick={() => go(r.patient_id)}>Open</Button></Td>
              </tr>
            ))}
          </Table>
          {data.patients.length > 15 && <Button className="mt-2" onClick={() => setShowAll(v => !v)}>{showAll ? "Show fewer" : `Show all ${data.patients.length}`}</Button>}
          {data.count > data.patients.length && <p className="m-0 mt-2 text-xs text-muted">The first {data.patients.length} are listed.</p>}
        </>
      )}
    </Card>
  );
}
