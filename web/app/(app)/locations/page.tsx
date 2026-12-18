"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { Department, LocationOverview, LocationRecord } from "@/lib/types";
import { money } from "@/lib/format";
import { roleLabel } from "@/lib/roles";
import Link from "next/link";
import { Button, Card, Empty, Grid, PageHead, Pill, Table, TextField, Td } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

// Clinic locations (Ayush Montenegro, Ayush London, Vivum centres…). Patient records are shared by every location;
// rooms, schedules, appointments, programmes and invoices belong to one. Staff are given locations on the Users page.
const blank = { name: "", code: "", country: "", address: "", invoicePrefix: "" };

export default function LocationsPage() {
  const toast = useToast();
  const { data: list, error, reload } = useFetch<LocationRecord[]>("/api/locations?all=1");
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<LocationRecord | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: k === "code" || k === "invoicePrefix" ? v.toUpperCase() : v }));

  function reset() {
    setEditing(null);
    setF(blank);
  }

  async function save(active = true, target = editing) {
    const body = target && !active ? { name: target.name, code: target.code, country: target.country, address: target.address, active } : { ...f, active };
    if (!target || active) {
      if (!f.name.trim()) return toast("Location name is required");
      if (!/^[A-Z0-9]{2,8}$/.test(f.code)) return toast("Short code: 2–8 letters or digits, e.g. ME or LDN");
    }
    try {
      if (target) await api(`/api/locations/${target.location_id}`, { method: "PUT", body });
      else await api("/api/locations", { body });
      toast(!active ? "Location closed" : target ? "Location updated" : "Location added");
      reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function reopen(l: LocationRecord) {
    try {
      await api(`/api/locations/${l.location_id}`, { method: "PUT", body: { name: l.name, code: l.code, country: l.country, address: l.address, active: true } });
      toast("Location reopened");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      <PageHead title="Locations & departments" subtitle="Clinic locations. Patient records are shared; rooms, schedules, appointments, programmes and invoices are kept per location. Give staff their locations and departments on the Users page." />
      <Card title={editing ? `Edit ${editing.name}` : "Add a location"}>
        <Grid cols={4}>
          <TextField label="Name*" value={f.name} onChange={set("name")} placeholder="e.g. Ayush London" />
          <TextField label="Short code*" value={f.code} onChange={set("code")} placeholder="e.g. LDN" maxLength={8} />
          <TextField label="Country" value={f.country} onChange={set("country")} />
          <TextField label="Address" value={f.address} onChange={set("address")} />
        </Grid>
        <div className="max-w-sm">
          <TextField label="Invoice series" value={f.invoicePrefix} onChange={set("invoicePrefix")} maxLength={12}
            placeholder={editing?.is_default ? "PR (main location)" : `PR-${f.code || "CODE"} (default)`} />
        </div>
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => save()}>{editing ? "Save changes" : "Add location"}</Button>
          {editing && <Button onClick={reset}>Cancel</Button>}
        </div>
      </Card>
      <Card>
        {error ? <Empty>Could not load: {error}</Empty> : list === null ? <Empty>Loading…</Empty> : list.length ? (
          <Table head={["Location", "Code", "Country", "Invoices", "Staff", "Status", ""]}>
            {list.map(l => (
              <tr key={l.location_id}>
                <Td>{l.name}{l.is_default && <span className="ml-2 text-xs font-normal text-muted">(main)</span>}</Td>
                <Td>{l.code}</Td>
                <Td>{l.country || "—"}</Td>
                <Td>{l.invoice_prefix || (l.is_default ? "PR" : `PR-${l.code}`)} n/year</Td>
                <Td>{l.staff}</Td>
                <Td><Pill tone={l.active ? "green" : "gray"}>{l.active ? "Open" : "Closed"}</Pill></Td>
                <Td>
                  <span className="flex justify-end gap-1.5">
                    <Button variant={viewing === l.location_id ? "primary" : undefined} onClick={() => setViewing(v => v === l.location_id ? null : l.location_id)}>{viewing === l.location_id ? "Hide" : "View"}</Button>
                    {l.active ? <>
                      <Button onClick={() => { setEditing(l); setF({ name: l.name, code: l.code, country: l.country ?? "", address: l.address ?? "", invoicePrefix: l.invoice_prefix ?? "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button>
                      {!l.is_default && <Button variant="danger" onClick={async () => { if (await askConfirm(`Close ${l.name}? Staff can no longer work there; its records are kept.`, { title: "Close location", confirmLabel: "Close location", danger: true })) save(false, l); }}>Close</Button>}
                    </> : <Button onClick={() => reopen(l)}>Reopen</Button>}
                  </span>
                </Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No locations.</Empty>}
      </Card>
      {viewing && <LocationOverviewCard id={viewing} onClose={() => setViewing(null)} />}
      <CrossLocationCard />
      <DepartmentsCard />
    </>
  );
}

/**
 * One location at a glance: who works there, its rooms, which services it offers and at what price. Read-only;
 * staff are changed on the Users page and rooms, services and location prices in Treatment master.
 */
function LocationOverviewCard({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: o, error } = useFetch<LocationOverview>(`/api/locations/${id}/overview`);
  if (error) return <Card title="Location overview"><Empty>Could not load: {error}</Empty></Card>;
  if (!o) return <Card title="Location overview"><Empty>Loading…</Empty></Card>;
  const offered = o.services.filter(s => s.offered);
  const notOffered = o.services.filter(s => !s.offered);
  const ownPrices = o.services.filter(s => s.location_rate != null).length;
  return (
    <Card title={`${o.location.name} overview`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Pill tone={o.location.active ? "green" : "gray"}>{o.location.active ? "Open" : "Closed"}</Pill>
        <span className="text-muted">{[o.location.code, o.location.country, o.location.address].filter(Boolean).join(" · ")}</span>
        <span className="ml-auto"><Button onClick={onClose}>Close overview</Button></span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Staff" value={o.staff.length} />
        <Stat label="Rooms" value={o.rooms.length} />
        <Stat label="Services offered" value={`${offered.length} of ${o.services.length}`} />
        <Stat label="Patients registered here" value={o.counts.patients} />
        <Stat label="Upcoming appointments" value={o.counts.upcoming_appointments} />
      </div>

      <h3 className="mb-1 mt-4 text-sm font-semibold">Staff</h3>
      <p className="mt-0 text-xs text-muted">Change who works here on the <Link className="font-semibold text-brand hover:underline" href="/users">Users</Link> page. Super Administrators work at every location.</p>
      {o.staff.length ? (
        <Table head={["Name", "Roles", "Departments"]}>
          {o.staff.map(s => (
            <tr key={s.user_id}>
              <Td>{s.display_name}{!s.assigned && <span className="ml-2 text-xs text-muted">(all locations)</span>}</Td>
              <Td>{s.roles.map(roleLabel).join(", ") || "—"}</Td>
              <Td>{s.departments.join(", ") || "—"}</Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No staff work here yet.</Empty>}

      <h3 className="mb-1 mt-4 text-sm font-semibold">Rooms</h3>
      {o.rooms.length ? (
        <Table head={["Room", "Department", "Description"]}>
          {o.rooms.map(r => <tr key={r.room_id}><Td>{r.name}</Td><Td>{r.department || "—"}</Td><Td>{r.description || "—"}</Td></tr>)}
        </Table>
      ) : <Empty>No rooms at this location.</Empty>}

      <h3 className="mb-1 mt-4 text-sm font-semibold">Services and prices</h3>
      <p className="mt-0 text-xs text-muted">
        {ownPrices ? `${ownPrices} service${ownPrices === 1 ? " has" : "s have"} a price of its own here; the rest use the clinic rate.` : "All services use the clinic rate here."}
        {" "}To change what is offered or set a location price, switch to this location and open <Link className="font-semibold text-brand hover:underline" href="/treatment-master">Treatment master</Link>.
      </p>
      {o.services.length ? (
        <Table head={["Service", "Category", "Department", "Clinic rate", "Price here", "Offered here"]}>
          {[...offered, ...notOffered].map(s => (
            <tr key={s.treatment_id} className={s.offered ? undefined : "text-muted"}>
              <Td>{s.name}</Td>
              <Td>{s.category || "—"}</Td>
              <Td>{s.department || "—"}</Td>
              <Td>{s.rate != null ? money(s.rate) : "—"}</Td>
              <Td>{s.location_rate != null ? <strong>{money(s.location_rate)}</strong> : <span className="text-muted">Clinic rate</span>}</Td>
              <Td><Pill tone={s.offered ? "green" : "gray"}>{s.offered ? "Yes" : "Not offered"}</Pill></Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No services in Treatment master yet.</Empty>}
    </Card>
  );
}

const POLICIES: { value: "OPEN" | "REASON" | "RESTRICTED"; label: string; blurb: string }[] = [
  { value: "OPEN", label: "Open", blurb: "Staff open any patient's record. Records opened from another location are marked in the Audit log." },
  { value: "REASON", label: "Ask for a reason", blurb: "Staff give a reason (continuing care, emergency, administration or their own) before the record opens; it then stays open to them for 12 hours. The reason is kept in the Audit log." },
  { value: "RESTRICTED", label: "Super Administrator and Medical Director only", blurb: "Other staff cannot open the record of a patient from another location; refusals are kept in the Audit log." },
];

/**
 * Whether staff may open the record of a patient registered at another location who was never booked or treated at
 * theirs. Patients with an appointment or a session at the user's location are always open there.
 */
function CrossLocationCard() {
  const toast = useToast();
  const { data, reload } = useFetch<{ policy: string; hours: number }>("/api/cross-location-access");
  const [busy, setBusy] = useState(false);
  async function choose(policy: string) {
    if (policy === data?.policy) return;
    setBusy(true);
    try {
      await api("/api/cross-location-access", { method: "PUT", body: { policy } });
      toast("Saved");
      reload();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Records from other locations">
      <p className="mt-0 text-sm text-muted">
        Patient records are shared by every location. Choose who may open the record of a patient registered at another
        location who has never been booked or treated at theirs. Super Administrators and the Medical Director can always open them.
      </p>
      {!data ? <Empty>Loading…</Empty> : (
        <div className="space-y-2">
          {POLICIES.map(p => (
            <label key={p.value} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${data.policy === p.value ? "border-brand bg-brand-soft" : "border-line"}`}>
              <input type="radio" name="cross-location" className="mt-1" checked={data.policy === p.value} disabled={busy} onChange={() => choose(p.value)} />
              <span>
                <span className="block text-sm font-semibold">{p.label}</span>
                <span className="block text-xs text-muted">{p.blurb}</span>
              </span>
            </label>
          ))}
        </div>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-line bg-white p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}

const blankDept = { name: "", description: "" };

/**
 * Clinic-wide departments (e.g. Consultation, Panchakarma, Yoga, Physiotherapy). Staff are put in departments on the
 * Users page; rooms and services get theirs in Treatment master, where each location also chooses which services it offers.
 */
function DepartmentsCard() {
  const toast = useToast();
  const { data: list, error, reload } = useFetch<Department[]>("/api/departments?all=1");
  const [f, setF] = useState(blankDept);
  const [editing, setEditing] = useState<Department | null>(null);
  const reset = () => { setEditing(null); setF(blankDept); };

  async function save() {
    if (!f.name.trim()) return toast("Department name is required");
    try {
      const body = { ...f, sortOrder: editing?.sort_order ?? (list?.length ?? 0) };
      if (editing) await api(`/api/departments/${editing.department_id}`, { method: "PUT", body });
      else await api("/api/departments", { body });
      toast(editing ? "Department updated" : "Department added");
      reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function setActive(d: Department, active: boolean) {
    if (!active && !await askConfirm(`Close ${d.name}? Staff, rooms and services keep their history; it can no longer be chosen.`, { danger: true })) return;
    try {
      await api(`/api/departments/${d.department_id}`, { method: "PUT", body: { name: d.name, description: d.description, sortOrder: d.sort_order, active } });
      toast(active ? "Department reopened" : "Department closed");
      if (editing?.department_id === d.department_id) reset();
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <Card title="Departments">
      <p className="mt-0 text-sm text-muted">Departments are the same at every location. Put staff in them on the Users page; give rooms and services a department in Treatment master, where each location also marks the services it offers.</p>
      <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_2fr_auto]">
        <TextField label={editing ? "Department name*" : "New department*"} value={f.name} onChange={v => setF(s => ({ ...s, name: v }))} placeholder="e.g. Panchakarma" maxLength={100} />
        <TextField label="Description" value={f.description} onChange={v => setF(s => ({ ...s, description: v }))} placeholder="e.g. Detox therapies and oil treatments" />
        <div className="my-2 flex gap-2">
          <Button variant="primary" onClick={save}>{editing ? "Save changes" : "Add department"}</Button>
          {editing && <Button onClick={reset}>Cancel</Button>}
        </div>
      </div>
      {error ? <Empty>Could not load: {error}</Empty> : list === null ? <Empty>Loading…</Empty> : list.length ? (
        <Table head={["Department", "Description", "Staff", "Rooms here", "Services", "Status", ""]}>
          {list.map(d => (
            <tr key={d.department_id}>
              <Td>{d.name}</Td>
              <Td>{d.description || "—"}</Td>
              <Td>{d.staff}</Td>
              <Td>{d.rooms}</Td>
              <Td>{d.services}</Td>
              <Td><Pill tone={d.active ? "green" : "gray"}>{d.active ? "Open" : "Closed"}</Pill></Td>
              <Td>
                <span className="flex justify-end gap-1.5">
                  {d.active ? <>
                    <Button onClick={() => { setEditing(d); setF({ name: d.name, description: d.description ?? "" }); }}>Edit</Button>
                    <Button variant="danger" onClick={() => setActive(d, false)}>Close</Button>
                  </> : <Button onClick={() => setActive(d, true)}>Reopen</Button>}
                </span>
              </Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No departments yet.</Empty>}
    </Card>
  );
}
