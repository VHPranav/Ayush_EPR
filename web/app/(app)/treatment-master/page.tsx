"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { Department, TreatmentMaster, TreatmentRoom } from "@/lib/types";
import { AreaField, Button, Card, Empty, Field, Grid, PageHead, Pill, RowMenu, Select, Table, TextField, Td } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";
import { ScalesCard } from "@/components/scales-card";

const blank = { name: "", category: "", frequency: "", duration: "", rate: "", localRate: "", instructions: "", precautions: "", departmentId: "" };
// Suggested categories; the invoice uses the category to group lines (consultations are entries here too).
const CATEGORIES = ["Consultation", "Panchakarma", "Therapy", "Yoga", "Physiotherapy", "Diet", "Procedure", "Other"];

export default function TreatmentMasterPage() {
  const toast = useToast();
  const { can, user } = useAuth();
  // With more than one location, each can have its own price; otherwise the standard rate is all there is.
  const here = (user?.locations?.length ?? 0) > 1 ? user?.location ?? null : null;
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const { data: list, error, reload } = useFetch<TreatmentMaster[]>("/api/treatment-master");
  const { data: departments } = useFetch<Department[]>("/api/departments");
  const hasDepartments = (departments?.length ?? 0) > 0;
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: v }));

  async function save() {
    if (!f.name.trim()) return toast("Name is required");
    try {
      const body = { ...f, departmentId: f.departmentId || null };
      const saved = editing ? await api<{ treatment_id: string }>(`/api/treatment-master/${editing}`, { method: "PUT", body }) : await api<{ treatment_id: string }>("/api/treatment-master", { body });
      if (here && (editing || f.localRate !== "")) await api(`/api/treatment-master/${saved.treatment_id}/location-price`, { method: "PUT", body: { rate: f.localRate === "" ? null : Number(f.localRate) } });
      setF(blank);
      setEditing(null);
      toast(editing ? "Treatment updated" : "Treatment added");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  function startEdit(x: TreatmentMaster) {
    setEditing(x.treatment_id);
    setF({ name: x.name, category: x.category ?? "", frequency: x.default_frequency ?? "", duration: x.default_duration ?? "", rate: x.rate == null ? "" : String(x.rate), localRate: x.location_rate == null ? "" : String(x.location_rate), instructions: x.instructions ?? "", precautions: x.precautions ?? "", departmentId: x.department_id ?? "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Whether the location the user works in offers this service; pick lists and invoices there hide it when not.
  async function setOffered(x: TreatmentMaster, offered: boolean) {
    try {
      await api(`/api/treatment-master/${x.treatment_id}/offered`, { method: "PUT", body: { offered } });
      toast(offered ? `${x.name} is offered at ${here?.name}` : `${x.name} is no longer offered at ${here?.name}`);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function remove(x: TreatmentMaster) {
    if (!await askConfirm(`Remove "${x.name}" from the catalogue? Existing prescriptions keep it.`, { title: "Remove treatment", confirmLabel: "Remove", danger: true })) return;
    try {
      await api(`/api/treatment-master/${x.treatment_id}`, { method: "DELETE" });
      toast(`"${x.name}" removed`, { action: { label: "Undo", run: async () => {
        try { await api(`/api/treatment-master/${x.treatment_id}/restore`, { method: "POST" }); toast(`"${x.name}" is back`); reload(); } catch (e) { toast(errMsg(e)); }
      } } });
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const canEdit = can("treatments.write");
  const canDelete = can("treatments.delete");

  return (
    <>
      <PageHead title="Treatment master" subtitle="Central catalogue used by prescription and billing. Each rate is the fixed price billed per session or visit." />
      {can("treatments.write") && (
      <Card title={editing ? "Edit treatment" : "Add treatment"}>
        <Grid cols={4}>
          <TextField label="Name*" value={f.name} onChange={set("name")} />
          <TextField label="Category" value={f.category} onChange={set("category")} list="treatment-categories" placeholder="Choose or type" />
          <TextField label="Default frequency" value={f.frequency} onChange={set("frequency")} />
          <TextField label="Default duration" value={f.duration} onChange={set("duration")} />
        </Grid>
        <datalist id="treatment-categories">{CATEGORIES.map(c => <option key={c} value={c} />)}</datalist>
        {hasDepartments && (
          <div className="max-w-sm">
            <Field label="Department">
              <Select value={f.departmentId} onChange={e => setF(s => ({ ...s, departmentId: e.target.value }))}>
                <option value="">No department</option>
                {departments!.map(d => <option key={d.department_id} value={d.department_id}>{d.name}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <div className="grid max-w-2xl grid-cols-1 gap-x-3 sm:grid-cols-2">
          <TextField label={here ? "Standard rate per session / visit" : "Rate per session / visit"} type="number" min={0} step="0.01" value={f.rate} onChange={set("rate")} />
          {here && <TextField label={`Price at ${here.name} (empty: standard rate)`} type="number" min={0} step="0.01" value={f.localRate} onChange={set("localRate")} />}
        </div>
        <AreaField label="Description/instructions" value={f.instructions} onChange={set("instructions")} />
        <AreaField label="Safety note / precautions" value={f.precautions} onChange={set("precautions")} />
        <div className="flex gap-2">
          <Button variant="primary" onClick={save}>{editing ? "Update treatment" : "Add treatment"}</Button>
          {editing && <Button onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}
        </div>
      </Card>
      )}
      <Card>
        {error ? <Empty>Could not load: {error}</Empty> : list === null ? <Empty>Loading…</Empty> : list.length ? (
          <Table head={["Name", "Category", ...(hasDepartments ? ["Department"] : []), "Frequency", "Duration", "Rate", ...(here ? [`At ${here.name}`] : []), ...(canEdit ? [""] : [])]}>
            {list.map(x => (
              <tr key={x.treatment_id}>
                <Td>{x.name}{x.precautions && <span className="block text-xs text-muted">Safety: {x.precautions}</span>}</Td><Td>{x.category || "—"}</Td>{hasDepartments && <Td>{x.department_name || "—"}</Td>}<Td>{x.default_frequency || "—"}</Td><Td>{x.default_duration || "—"}</Td><Td>{x.location_rate != null ? <>{money(Number(x.location_rate))} <span className="block text-xs text-muted">here · standard {x.rate == null ? "—" : money(Number(x.rate))}</span></> : x.rate == null ? "—" : money(Number(x.rate))}</Td>
                {here && <Td>{x.offered_here === false ? <Pill tone="gray">Not offered</Pill> : <Pill>Offered</Pill>}</Td>}
                {canEdit && <Td><span className="flex gap-1.5"><Button onClick={() => startEdit(x)}>Edit</Button><RowMenu label={`More actions for ${x.name}`} items={[
                  { label: x.offered_here === false ? "Offer here" : "Not offered here", onClick: () => setOffered(x, x.offered_here === false), hidden: !here },
                  { label: "Remove…", onClick: () => remove(x), danger: true, hidden: !canDelete },
                ]} /></span></Td>}
              </tr>
            ))}
          </Table>
        ) : <Empty>No treatments in master catalogue.</Empty>}
      </Card>
      <RoomsCard />
      <ScalesCard />
    </>
  );
}

/** The clinic's treatment rooms, chosen when a therapy session is booked (see the Room schedule). */
function RoomsCard() {
  const toast = useToast();
  const { can } = useAuth();
  const { data: rooms, error, reload } = useFetch<TreatmentRoom[]>("/api/rooms");
  const { data: departments } = useFetch<Department[]>("/api/departments");
  const hasDepartments = (departments?.length ?? 0) > 0;
  const [departmentId, setDepartmentId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<TreatmentRoom | null>(null);
  const canEdit = can("treatments.write");

  async function save() {
    if (!name.trim()) return toast("Room name is required");
    try {
      const body = { name, description, sortOrder: editing?.sort_order ?? (rooms?.length ?? 0), departmentId: departmentId || null };
      if (editing) await api(`/api/rooms/${editing.room_id}`, { method: "PUT", body });
      else await api("/api/rooms", { body });
      toast(editing ? "Room updated" : "Room added");
      setName(""); setDescription(""); setDepartmentId(""); setEditing(null);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function remove(r: TreatmentRoom) {
    if (!await askConfirm(`Stop using "${r.name}"? Sessions already booked in it keep it.`, { title: "Remove room", confirmLabel: "Remove", danger: true })) return;
    const body = { name: r.name, description: r.description, sortOrder: r.sort_order };
    try {
      await api(`/api/rooms/${r.room_id}`, { method: "PUT", body: { ...body, active: false } });
      toast(`Room "${r.name}" removed`, { action: { label: "Undo", run: async () => {
        try { await api(`/api/rooms/${r.room_id}`, { method: "PUT", body: { ...body, active: true } }); toast(`Room "${r.name}" is back`); reload(); } catch (e) { toast(errMsg(e)); }
      } } });
      if (editing?.room_id === r.room_id) { setEditing(null); setName(""); setDescription(""); }
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <Card title="Treatment rooms">
      {canEdit && (
        <div className={`mb-4 grid grid-cols-1 items-end gap-3 ${hasDepartments ? "md:grid-cols-[1fr_1fr_2fr_auto]" : "md:grid-cols-[1fr_2fr_auto]"}`}>
          <TextField label={editing ? "Room name*" : "New room*"} value={name} onChange={setName} placeholder="e.g. Abhyanga room" />
          {hasDepartments && (
            <Field label="Department">
              <Select value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
                <option value="">No department</option>
                {departments!.map(d => <option key={d.department_id} value={d.department_id}>{d.name}</option>)}
              </Select>
            </Field>
          )}
          <TextField label="Description" value={description} onChange={setDescription} placeholder="e.g. Droni table, steam box" />
          <div className="my-2 flex gap-2">
            <Button variant="primary" onClick={save}>{editing ? "Update room" : "Add room"}</Button>
            {editing && <Button onClick={() => { setEditing(null); setName(""); setDescription(""); setDepartmentId(""); }}>Cancel</Button>}
          </div>
        </div>
      )}
      {error ? <Empty>Could not load: {error}</Empty> : rooms === null ? <Empty>Loading…</Empty> : rooms.length ? (
        <Table head={["Room", ...(hasDepartments ? ["Department"] : []), "Description", ...(canEdit ? [""] : [])]}>
          {rooms.map(r => (
            <tr key={r.room_id}>
              <Td>{r.name}</Td>{hasDepartments && <Td>{r.department_name || "—"}</Td>}<Td>{r.description || "—"}</Td>
              {canEdit && <Td><span className="flex gap-1.5"><Button onClick={() => { setEditing(r); setName(r.name); setDescription(r.description ?? ""); setDepartmentId(r.department_id ?? ""); }}>Edit</Button><RowMenu label={`More actions for ${r.name}`} items={[{ label: "Remove…", onClick: () => remove(r), danger: true }]} /></span></Td>}
            </tr>
          ))}
        </Table>
      ) : <Empty>No treatment rooms yet.</Empty>}
    </Card>
  );
}
