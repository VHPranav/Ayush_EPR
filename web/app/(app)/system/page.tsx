"use client";
// System health for administrators: is the server, database, document storage and backup in order, and what has gone
// wrong recently (unexpected API failures and errors in staff browsers).
import { useState } from "react";
import { fmtDateTime } from "@/lib/format";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Empty, PageHead, Pill, StatCard, Table, Td } from "@/components/ui";

interface SystemError { error_id: string; occurred_at: string; source: "API" | "WEB"; method: string | null; path: string | null; message: string; detail: string | null; request_id: string | null; user_name: string | null }
interface Health {
  checkedAt: string;
  api: { uptimeSeconds: number; node: string; memoryMb: number; env: string };
  database: { version: string | null; bytes: number | null };
  migrations: { count: number; latest: string | null; applied_at: string | null };
  storage: { files: number; bytes: number } | null;
  backups: { configured: boolean; latest: string | null; name?: string; bytes?: number; count?: number; unreadable?: boolean } | null;
  sessions: { active: number };
  outbox: { pending: number; dead: number };
  errors: { day: number; week: number; web_day: number; recent: SystemError[] };
}

const bytes = (n: number | null | undefined) => n == null ? "—" : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`;
const uptime = (s: number) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 86400 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.floor(s / 86400)} days`;

export default function SystemPage() {
  const { data, error, reload } = useFetch<Health>("/api/system/health");
  return (
    <>
      <PageHead title="System health" subtitle="Server, database, documents and backups, and the errors recorded in the last 90 days."
        actions={<Button onClick={reload}>Check again</Button>} />
      {error ? <Card><Empty>Could not check the system: {error}</Empty></Card> : !data ? <Card><Empty>Checking…</Empty></Card> : <HealthView h={data} />}
    </>
  );
}

function HealthView({ h }: { h: Health }) {
  const backupAgeH = h.backups?.latest ? (new Date(h.checkedAt).getTime() - new Date(h.backups.latest).getTime()) / 36e5 : null;
  const backupTone = !h.backups ? "gray" : backupAgeH == null ? "red" : backupAgeH > 26 ? "amber" : "green";
  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Errors · 24 hours" value={h.errors.day} hint={<><Pill tone={h.errors.day ? "amber" : "green"}>{h.errors.day ? "Look below" : "All clear"}</Pill>{h.errors.week} in 7 days</>} />
        <StatCard label="Database" value={bytes(h.database.bytes)} hint={<><Pill tone="green">Connected</Pill>PostgreSQL {h.database.version?.split(" ")[0] ?? "—"}</>} />
        <StatCard label="Documents" value={h.storage ? h.storage.files : "—"} hint={h.storage ? <><Pill tone="green">Readable</Pill>{bytes(h.storage.bytes)}</> : <Pill tone="red">Storage not readable</Pill>} />
        <StatCard label="Last backup" value={h.backups?.latest ? fmtDateTime(h.backups.latest) : "—"}
          hint={<><Pill tone={backupTone}>{!h.backups ? "Not monitored here" : !h.backups.latest ? "None found" : backupAgeH! > 26 ? "Older than a day" : "Recent"}</Pill>{h.backups?.count ? `${h.backups.count} kept` : ""}</>} />
      </div>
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
    </>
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
