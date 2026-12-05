"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { LocationRecord } from "@/lib/types";
import { Button, Card, Empty, Grid, PageHead, Pill, Table, TextField, Td } from "@/components/ui";

// Clinic locations (Ayush Montenegro, Ayush London, Vivum centres…). Patient records are shared by every location;
// rooms, schedules, appointments, programmes and invoices belong to one. Staff are given locations on the Users page.
const blank = { name: "", code: "", country: "", address: "", invoicePrefix: "" };

export default function LocationsPage() {
  const toast = useToast();
  const { data: list, error, reload } = useFetch<LocationRecord[]>("/api/locations?all=1");
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<LocationRecord | null>(null);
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
      <PageHead title="Locations" subtitle="Clinic locations. Patient records are shared; rooms, schedules, appointments, programmes and invoices are kept per location. Give staff their locations on the Users page." />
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
                    {l.active ? <>
                      <Button onClick={() => { setEditing(l); setF({ name: l.name, code: l.code, country: l.country ?? "", address: l.address ?? "", invoicePrefix: l.invoice_prefix ?? "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button>
                      {!l.is_default && <Button variant="danger" onClick={() => window.confirm(`Close ${l.name}? Staff can no longer work there; its records are kept.`) && save(false, l)}>Close</Button>}
                    </> : <Button onClick={() => reopen(l)}>Reopen</Button>}
                  </span>
                </Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No locations.</Empty>}
      </Card>
    </>
  );
}
