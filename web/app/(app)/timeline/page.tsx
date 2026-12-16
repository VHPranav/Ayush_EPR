"use client";
import Link from "next/link";
import { useState } from "react";
import { actionLabel, detailText } from "@/lib/audit-labels";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useFetch } from "@/lib/use-fetch";
import { usePatientData } from "@/lib/use-patient-data";
import type { TimelineEvent } from "@/lib/types";
import { Button, Card, Empty, Modal, PageHead, Pill, RequirePatient, Table, Td } from "@/components/ui";

export default function TimelinePage() {
  return (
    <>
      <PageHead title="Longitudinal Patient Timeline" subtitle="Single chronological view of the central patient record. Click an entry to see it in full, with its history." />
      <RequirePatient><Timeline /></RequirePatient>
    </>
  );
}

/** Where each kind of entry is worked on. */
const PAGE: Record<string, string> = {
  APPOINTMENT: "/appointments", "THERAPY SESSION": "/sessions", INVOICE: "/billing", PRESCRIPTION: "/prescription",
  "INITIAL EXAM": "/exam", DOCTOR: "/doctor", "INTAKE FORM": "/doctor", NOTE: "/notes", PROBLEM: "/clinical", REFERRAL: "/clinical", ENCOUNTER: "/record",
};

interface EntryDetail {
  type: string;
  fields: [string, string][];
  lines: { group: string; text: string; at?: string }[];
  history: { event_time: string; action: string; details: Record<string, unknown> | null; display_name: string | null }[];
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const show = (v: string) => (ISO.test(v) ? fmtDateTime(v) : DAY.test(v) ? fmtDate(v) : v);

function Timeline() {
  const { data, loading, error } = usePatientData<TimelineEvent[]>("timeline");
  const [picked, setPicked] = useState<TimelineEvent | null>(null);
  return (
    <Card>
      {error ? <Empty>Could not load timeline: {error}</Empty> : loading ? <Empty>Loading…</Empty> : data?.length ? (
        <Table head={["Date/Time", "Type", "Title", "Detail"]}>
          {data.map((x, i) => (
            <tr key={x.event_id + i} tabIndex={0} role="button" aria-label={`Open ${x.event_type.toLowerCase()} ${x.title ?? ""}`}
              onClick={() => setPicked(x)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPicked(x); } }}
              className="cursor-pointer hover:bg-hover focus-visible:bg-hover">
              <Td>{fmtDateTime(x.event_time)}</Td><Td><Pill>{x.event_type}</Pill></Td><Td>{x.title}</Td><Td>{x.detail}</Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No timeline events recorded yet.</Empty>}
      <EntryDialog entry={picked} onClose={() => setPicked(null)} />
    </Card>
  );
}

/** One timeline entry in full: its details, lines (medicines, dispensed batches, items, payments) and history. */
function EntryDialog({ entry, onClose }: { entry: TimelineEvent | null; onClose: () => void }) {
  const { patient } = usePatient();
  const url = entry && patient ? `/api/patients/${patient.patient_id}/timeline/${entry.event_id}?type=${encodeURIComponent(entry.event_type)}` : null;
  const { data, error } = useFetch<EntryDetail>(url);
  const groups = [...new Set((data?.lines ?? []).map(l => l.group))];
  const page = entry ? PAGE[entry.event_type] : undefined;
  return (
    <Modal open={!!entry} onClose={onClose} width="max-w-2xl"
      title={entry ? `${entry.title || entry.event_type} · ${fmtDateTime(entry.event_time)}` : ""}
      description={entry ? entry.event_type.charAt(0) + entry.event_type.slice(1).toLowerCase() : undefined}
      footer={<>
        {page && <Link href={page} onClick={onClose}><Button>Open page</Button></Link>}
        <Button variant="primary" onClick={onClose}>Close</Button>
      </>}>
      {error ? <Empty>Could not load: {error}</Empty> : !data ? <Empty>Loading…</Empty> : (
        <div className="flex flex-col gap-5">
          {data.fields.length > 0 && (
            <dl className="m-0 grid grid-cols-[minmax(120px,180px)_1fr] gap-x-4 gap-y-1.5 text-sm">
              {data.fields.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className="m-0 whitespace-pre-line text-ink">{show(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          {groups.map(g => (
            <section key={g}>
              <h3 className="mb-1.5 text-sm font-semibold text-ink">{g}</h3>
              <ul className="m-0 list-none space-y-1 p-0 text-sm text-ink">
                {data.lines.filter(l => l.group === g).map((l, i) => (
                  <li key={i}>{l.at && <span className="mr-2 text-muted">{fmtDateTime(l.at)}</span>}{l.text}</li>
                ))}
              </ul>
            </section>
          ))}
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-ink">History</h3>
            {data.history.length ? (
              <ol className="m-0 list-none space-y-2 border-l border-line p-0 pl-4 text-sm">
                {data.history.map((h, i) => (
                  <li key={i}>
                    <div className="text-ink"><span className="font-semibold">{actionLabel(h.action)}</span>{h.display_name ? ` · ${h.display_name}` : ""}</div>
                    <div className="text-xs text-muted">{fmtDateTime(h.event_time)}{detailText(h.details) ? ` · ${detailText(h.details)}` : ""}</div>
                  </li>
                ))}
              </ol>
            ) : <p className="m-0 text-sm text-muted">No changes recorded.</p>}
          </section>
        </div>
      )}
    </Modal>
  );
}
