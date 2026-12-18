"use client";

// Red flags (alerts shown on every screen of the patient until resolved), the patient's privacy and contact
// preferences, and the GDPR export of everything held on them.
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { AreaField, Button, Card, Empty, Field, PageHead, Pill, RequirePatient, Select, TextField } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

interface Alert {
  alert_id: string; severity: "CRITICAL" | "WARNING"; category: string; title: string; details: string | null; active: boolean; created_at: string;
  created_by_name: string | null; resolved_at: string | null; resolved_by_name: string | null; resolution: string | null;
}
interface Privacy {
  contact_email: boolean; contact_sms: boolean; contact_phone: boolean; reminders: boolean; marketing: boolean; share_with_gp: boolean; research: boolean; photos: boolean;
  notes: string | null; updated_at: string | null; updated_by_name?: string | null; recorded?: boolean; updated_via?: "STAFF" | "PORTAL" | null;
}

const CATEGORIES: [string, string][] = [["RED_FLAG", "Red flag"], ["CLINICAL", "Clinical"], ["SAFEGUARDING", "Safeguarding"], ["ADMIN", "Administrative"]];
const PREFS: [keyof Privacy, string, string][] = [
  ["contact_phone", "Phone calls", "About appointments and care"],
  ["contact_sms", "SMS / WhatsApp", "About appointments and care"],
  ["contact_email", "Email", "About appointments and care"],
  ["reminders", "Appointment reminders", "Automatic reminders before visits"],
  ["share_with_gp", "Share with GP / other doctors", "Letters and results sent to their doctor"],
  ["marketing", "News and offers", "Retreats, events and newsletters"],
  ["research", "Anonymised research", "Use of anonymised data for audits and studies"],
  ["photos", "Photos", "Clinical photos taken for the record"],
];

export default function SafetyPage() {
  return (
    <>
      <PageHead title="Red flags & privacy" subtitle="Alerts everyone sees when they open the patient, the patient's contact and data-sharing choices, and their data export." />
      <RequirePatient><Safety /></RequirePatient>
    </>
  );
}

function Safety() {
  return (
    <>
      <div className="grid grid-cols-1 gap-x-5 xl:grid-cols-2 xl:items-start">
        <AlertsCard />
        <div>
          <PrivacyCard />
          <PortalCard />
          <ExportCard />
        </div>
      </div>
    </>
  );
}

function AlertsCard() {
  const { can } = useAuth();
  const toast = useToast();
  const { patient, refresh } = usePatient();
  const { data, error, reload } = useFetch<Alert[]>(patient ? `/api/patients/${patient.patient_id}/alerts` : null);
  const [f, setF] = useState({ title: "", details: "", severity: "CRITICAL", category: "RED_FLAG" });
  const [resolving, setResolving] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const canWrite = can("chart.write");

  async function changed(message: string) {
    toast(message);
    reload();
    await refresh(); // the banner on every patient screen
  }
  async function add() {
    if (!patient || !f.title.trim()) return toast("Describe the red flag");
    try {
      await api(`/api/patients/${patient.patient_id}/alerts`, { body: f });
      setF({ title: "", details: "", severity: "CRITICAL", category: "RED_FLAG" });
      await changed("Red flag added: everyone opening this patient will see it");
    } catch (e) {
      toast(errMsg(e));
    }
  }
  async function setActive(a: Alert, active: boolean) {
    if (!active && !resolution.trim()) return toast("Say how it was dealt with");
    try {
      await api(`/api/alerts/${a.alert_id}`, { method: "PATCH", body: { active, resolution: active ? undefined : resolution } });
      setResolving(null); setResolution("");
      await changed(active ? "Red flag active again" : "Red flag resolved");
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <Card title="Red flags and alerts">
      {canWrite && (
        <div className="mb-4 rounded-xl bg-subtle p-4">
          <TextField label="Red flag*" value={f.title} onChange={v => setF(s => ({ ...s, title: v }))} placeholder="e.g. Unexplained weight loss — refer before treatment" maxLength={200} />
          <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
            <Field label="Severity">
              <Select value={f.severity} onChange={e => setF(s => ({ ...s, severity: e.target.value }))}>
                <option value="CRITICAL">Critical (red)</option><option value="WARNING">Warning</option>
              </Select>
            </Field>
            <Field label="Type">
              <Select value={f.category} onChange={e => setF(s => ({ ...s, category: e.target.value }))}>
                {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
          </div>
          <AreaField label="Details / what to do" value={f.details} onChange={v => setF(s => ({ ...s, details: v }))} maxLength={2000} />
          <Button variant="primary" onClick={add}>Add red flag</Button>
        </div>
      )}
      {error ? <Empty>Could not load: {error}</Empty> : data === null ? <Empty>Loading…</Empty> : !data.length ? <Empty>No red flags recorded.</Empty> : (
        <div className="divide-y divide-line">
          {data.map(a => (
            <div key={a.alert_id} className={`py-3 ${a.active ? "" : "opacity-70"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={!a.active ? "gray" : a.severity === "CRITICAL" ? "red" : "amber"}>{!a.active ? "Resolved" : a.severity === "CRITICAL" ? "Critical" : "Warning"}</Pill>
                <span className="font-semibold text-ink">{a.title}</span>
                <span className="text-xs text-muted">{CATEGORIES.find(c => c[0] === a.category)?.[1]}</span>
              </div>
              {a.details && <p className="m-0 mt-1 text-sm text-ink-2">{a.details}</p>}
              <div className="mt-1 text-xs text-muted">
                Added {fmtDateTime(a.created_at)}{a.created_by_name ? ` by ${a.created_by_name}` : ""}
                {!a.active && a.resolved_at ? ` · resolved ${fmtDateTime(a.resolved_at)}${a.resolved_by_name ? ` by ${a.resolved_by_name}` : ""}: ${a.resolution ?? ""}` : ""}
              </div>
              {canWrite && (resolving === a.alert_id ? (
                <div className="mt-2">
                  <AreaField label="How was it dealt with?*" value={resolution} onChange={setResolution} maxLength={2000} />
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => setActive(a, false)}>Resolve</Button>
                    <Button onClick={() => { setResolving(null); setResolution(""); }}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <div className="mt-2">{a.active ? <Button onClick={() => { setResolving(a.alert_id); setResolution(""); }}>Resolve…</Button> : <Button onClick={() => setActive(a, true)}>Make active again</Button>}</div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function PrivacyCard() {
  const { patient } = usePatient();
  const { data } = useFetch<Privacy>(patient ? `/api/patients/${patient.patient_id}/privacy` : null);
  return (
    <Card title="Privacy and contact preferences">
      {!data ? <Empty>Loading…</Empty> : <PrivacyForm key={data.updated_at ?? "new"} initial={data} />}
    </Card>
  );
}

function PrivacyForm({ initial }: { initial: Privacy }) {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const [f, setF] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const canWrite = can("patients.register");
  async function save() {
    if (!patient) return;
    try {
      const r = await api<Privacy>(`/api/patients/${patient.patient_id}/privacy`, { method: "PUT", body: {
        contactEmail: f.contact_email, contactSms: f.contact_sms, contactPhone: f.contact_phone, reminders: f.reminders, marketing: f.marketing,
        shareWithGp: f.share_with_gp, research: f.research, photos: f.photos, notes: f.notes ?? "" } });
      setSaved({ ...r, updated_by_name: "you" });
      toast("Preferences saved");
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <>
      <div className="mb-3 divide-y divide-line rounded-xl border border-line">
        {PREFS.map(([k, label, hint]) => (
          <label key={k} className="flex items-center gap-3 px-3 py-2.5">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-brand)]" disabled={!canWrite} checked={!!f[k]} onChange={e => setF(s => ({ ...s, [k]: e.target.checked }))} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink">{label}</span>
              <span className="block text-xs text-muted">{hint}</span>
            </span>
            <Pill tone={f[k] ? "green" : "gray"}>{f[k] ? "Yes" : "No"}</Pill>
          </label>
        ))}
      </div>
      <AreaField label="Notes (e.g. call only after 17:00)" value={f.notes ?? ""} onChange={v => setF(s => ({ ...s, notes: v }))} maxLength={1000} disabled={!canWrite} />
      <div className="flex flex-wrap items-center gap-3">
        {canWrite && <Button variant="primary" onClick={save}>Save preferences</Button>}
        <span className="text-xs text-muted">{saved.updated_at ? `Last changed ${fmtDateTime(saved.updated_at)}${saved.updated_via === "PORTAL" ? " by the patient (portal)" : saved.updated_by_name ? ` by ${saved.updated_by_name}` : ""}` : "Not recorded yet: the defaults are shown."}</span>
      </div>
    </>
  );
}

interface PortalLink { link_id: string; created_at: string; expires_at: string; revoked_at: string | null; last_used_at: string | null; use_count: number; created_by_name: string | null; active: boolean }

/** A private, expiring link for the patient: read-only view of their record and their contact preferences. */
function PortalCard() {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const { data, reload } = useFetch<PortalLink[]>(patient ? `/api/patients/${patient.patient_id}/portal-links` : null);
  const [days, setDays] = useState("14");
  const [made, setMade] = useState<{ url: string; expires: string } | null>(null);
  const canWrite = can("patients.register");
  async function create() {
    if (!patient) return;
    try {
      const r = await api<{ token: string; expires_at: string }>(`/api/patients/${patient.patient_id}/portal-links`, { body: { days: Number(days) } });
      setMade({ url: `${window.location.origin}/portal#${r.token}`, expires: r.expires_at });
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  async function copy() {
    if (!made) return;
    try { await navigator.clipboard.writeText(made.url); toast("Link copied"); } catch { toast("Select the link and copy it"); }
  }
  async function revoke(l: PortalLink) {
    if (!await askConfirm("Stop this link working? The patient will need a new one.", { danger: true })) return;
    try {
      await api(`/api/portal-links/${l.link_id}`, { method: "DELETE" });
      toast("Link revoked");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  if (!patient) return null;
  return (
    <Card title="Patient portal link">
      <p className="m-0 mb-3 text-sm text-ink-2">A private link the patient opens on their phone, without an account: upcoming appointments, prescriptions, allergies, invoices and planned reviews (read-only), and their contact preferences. No notes or red flags are shown.</p>
      {canWrite && (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <Field label="Valid for">
            <Select value={days} onChange={e => setDays(e.target.value)}>
              {["7", "14", "30", "90"].map(d => <option key={d} value={d}>{d} days</option>)}
            </Select>
          </Field>
          <div className="mb-2"><Button variant="primary" onClick={create}>Create link</Button></div>
        </div>
      )}
      {made && (
        <div className="mb-3 rounded-xl bg-good-soft p-4 text-sm text-good">
          <div className="font-semibold">Link ready: send it to the patient only</div>
          <input readOnly value={made.url} onFocus={e => e.target.select()} aria-label="Portal link" className="mt-2 w-full rounded-lg border border-line-strong bg-white px-3 py-2 text-xs text-ink" />
          <div className="mt-2 flex flex-wrap items-center gap-2"><Button onClick={copy}>Copy link</Button><span className="text-xs">Works until {fmtDateTime(made.expires)}. It is shown only now.</span></div>
        </div>
      )}
      {!data?.length ? <p className="m-0 text-xs text-muted">No links given yet.</p> : (
        <div className="divide-y divide-line">
          {data.map(l => (
            <div key={l.link_id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <Pill tone={l.active ? "green" : "gray"}>{l.active ? "Active" : l.revoked_at ? "Revoked" : "Expired"}</Pill>
              <span className="min-w-0 flex-1 text-xs text-muted">
                Given {fmtDateTime(l.created_at)}{l.created_by_name ? ` by ${l.created_by_name}` : ""} · until {fmtDateTime(l.expires_at)} · {l.use_count ? `opened ${l.use_count}×, last ${fmtDateTime(l.last_used_at)}` : "not opened yet"}
              </span>
              {canWrite && l.active && <Button variant="danger" onClick={() => revoke(l)}>Revoke</Button>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** GDPR right of access / portability: everything held on the patient as one JSON file (administrator only). */
function ExportCard() {
  const { can } = useAuth();
  const toast = useToast();
  const { patient } = usePatient();
  const [busy, setBusy] = useState(false);
  if (!can("users.manage") || !patient) return null;
  async function download() {
    if (!patient) return;
    setBusy(true);
    try {
      const data = await api<unknown>(`/api/patients/${patient.patient_id}/export`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `patient-${patient.uhid.replace(/[^\w-]/g, "_")}-export.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("Export downloaded. It is recorded in the audit log.");
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Data export (GDPR)">
      <p className="m-0 mb-3 text-sm text-ink-2">Everything held on this patient (record, notes, prescriptions, sessions, invoices, preferences and who accessed the record) as one file, for a subject access or portability request. Uploaded documents are listed; send the files themselves separately.</p>
      <Button onClick={download} disabled={busy}>{busy ? "Preparing…" : "Download all data"}</Button>
    </Card>
  );
}
