"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { AUDIT_ACTIONS, actionLabel, detailRaw, detailText } from "@/lib/audit-labels";
import { errMsg, fmtDateTime } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { AuditEntry } from "@/lib/types";
import { Button, Card, Empty, Input, PageHead, Pill, Select, Table, Td } from "@/components/ui";

const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
const PAGE = 100;
const when = (v: string) => new Date(v).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
/** The record an entry is about: its name when known, else the table and a short id. */
function recordText(x: AuditEntry) {
  if (!x.table_name) return "";
  const id = x.record_id ?? "";
  const name = x.refs?.[id.toLowerCase()];
  // "sessions" here are sign-in sessions, not therapy sessions.
  const table = x.table_name === "sessions" ? "sign-in session" : x.table_name.replaceAll("_", " ");
  return `${table}${id ? ` · ${name ?? (id.length > 12 ? `record no. ${id.slice(0, 8)}…` : id)}` : ""}`;
}

export default function AuditPage() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [other, setOther] = useState(false);
  // Links from the Dashboard tiles open the log already filtered (?action=LOGIN_FAILURE, ?other=1).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const a = p.get("action"), o = p.get("other") === "1";
    if (!a && !o) return;
    const t = setTimeout(() => { if (a && a in AUDIT_ACTIONS) setAction(a); if (o) setOther(true); }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const qs = `q=${encodeURIComponent(term)}&action=${encodeURIComponent(action)}&from=${from}&to=${to}${other ? "&otherLocation=1" : ""}`;
  const { data: first, error, reload } = useFetch<AuditEntry[]>(`/api/audit?${qs}&limit=${PAGE}`);
  // Older pages, kept only for the filters they were loaded with (a new filter starts again from the newest).
  const [older, setOlder] = useState<{ key: string; rows: AuditEntry[]; done: boolean }>({ key: "", rows: [], done: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const extra = older.key === qs && first ? older : { key: qs, rows: [], done: (first?.length ?? 0) < PAGE };
  const log = first ? [...first, ...extra.rows] : null;
  const hasMore = !!first && !extra.done;

  async function loadMore() {
    const last = log?.[log.length - 1];
    if (!last?.audit_id) return;
    setLoadingMore(true);
    try {
      const rows = await api<AuditEntry[]>(`/api/audit?${qs}&limit=${PAGE}&before=${last.audit_id}`);
      setOlder({ key: qs, rows: [...extra.rows, ...rows], done: rows.length < PAGE });
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setLoadingMore(false);
    }
  }
  function refresh() {
    setOlder({ key: "", rows: [], done: false });
    reload();
  }

  async function exportCsv() {
    try {
      const rows = await api<AuditEntry[]>(`/api/audit?${qs}&limit=5000`);
      const head = ["Time", "User", "Action code", "Action", "Table", "Record", "Record name", "Details", "Details (ids)", "Working at", "Patient's location", "Other location", "IP address"];
      const body = rows.map(x => [x.event_time, x.username ?? "", x.action, actionLabel(x.action), x.table_name ?? "", x.record_id ?? "", x.refs?.[(x.record_id ?? "").toLowerCase()] ?? "", detailText(x.details, x.refs), detailRaw(x.details), x.location_name ?? "", x.patient_location_name ?? "", x.details?.otherLocation === true ? "yes" : "", x.ip_address ?? ""]);
      const csv = [head, ...body].map(r => r.map(csvCell).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Exported ${rows.length} entries`);
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const filtered = !!(term || action || from || to || other);
  return (
    <>
      <PageHead title="Audit log" subtitle="Who did what, and when. Entries are append-only and cannot be edited or deleted." actions={<Button onClick={exportCsv}>Export CSV</Button>} />
      {/* U-13: what the short codes are, for staff who are not technical. */}
      <p className="-mt-1 mb-3 text-sm text-muted">
        Names, patient numbers and invoice numbers are shown where the EPR knows them. A <b className="font-medium text-ink-2">record no. 3f9a2c1b…</b> is
        the start of the internal number of a record that has no name (for example one that was deleted); point at the details to see the whole
        number, or use <b className="font-medium text-ink-2">Export CSV</b> to give it to support.
      </p>
      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search user, action or record" aria-label="Search" />
          <Select aria-label="Action" value={action} onChange={e => setAction(e.target.value)}>
            <option value="">All actions</option>
            {Object.entries(AUDIT_ACTIONS).sort((x, y) => x[1].localeCompare(y[1])).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
          <label className="flex items-center gap-2 text-sm text-ink-2">From <Input type="date" aria-label="From date" value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="flex items-center gap-2 text-sm text-ink-2">To <Input type="date" aria-label="To date" value={to} onChange={e => setTo(e.target.value)} /></label>
        </div>
        <label className="mb-3 flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={other} onChange={e => setOther(e.target.checked)} />
          Only records opened from another location (patient registered elsewhere and never booked or treated at the user&apos;s location)
        </label>
        <div className="mb-2 flex flex-wrap items-center gap-3 text-sm text-muted">
          <span>{log ? `${log.length} ${log.length === 1 ? "entry" : "entries"}${hasMore ? " shown, newest first. Older entries: Load more below" : ""}` : ""}</span>
          {filtered && <Button onClick={() => { setQ(""); setAction(""); setFrom(""); setTo(""); setOther(false); }}>Clear filters</Button>}
          <Button onClick={refresh}>Refresh</Button>
        </div>
        {error ? <Empty>Audit access is restricted or the log is unavailable.</Empty> : log === null ? <Empty>Loading…</Empty> : !log.length ? <Empty>No entries match.</Empty> : (
          <Table head={["Time", "User", "Action", "Location", "Details"]}>
            {log.map(x => (
              <tr key={x.audit_id ?? `${x.event_time}${x.action}${x.record_id}`}>
                <Td><span className="whitespace-nowrap" title={fmtDateTime(x.event_time)}>{when(x.event_time)}</span></Td>
                <Td><span className="whitespace-nowrap" title={x.display_name ?? undefined}>{x.username || "—"}</span></Td>
                <Td><span className="flex flex-wrap items-center gap-1.5">{actionLabel(x.action)}{x.action === "LOGIN_FAILURE" && <Pill tone="red">check</Pill>}</span></Td>
                <Td>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    {x.location_name || "—"}
                    {x.details?.otherLocation === true && <Pill tone="amber">Patient at {x.patient_location_name}</Pill>}
                  </span>
                </Td>
                <Td><span className="text-xs text-muted" title={[detailRaw(x.details), x.record_id && `Record: ${x.record_id}`].filter(Boolean).join(" · ") || undefined}>{x.patient_uhid && !x.refs?.[String(x.details?.patientId ?? "").toLowerCase()] && <>Patient {x.patient_uhid} · </>}{detailText(x.details, x.refs) || recordText(x) || "—"}</span></Td>
              </tr>
            ))}
          </Table>
        )}
        {log && log.length > 0 && (
          <div className="mt-3 flex items-center gap-3 text-sm text-muted">
            {hasMore ? <Button onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Loading…" : `Load ${PAGE} more`}</Button> : <span>That is the oldest entry for these filters.</span>}
          </div>
        )}
      </Card>
    </>
  );
}
