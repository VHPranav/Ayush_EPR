"use client";
// Medicine master: one entry per medicine (name, formulation, strength, unit) with its ingredients. Stock batches and
// prescriptions use it; an entry can be linked to its Herbal product sheet, whose ingredients it copies.
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { FORMS } from "@/lib/prescription-text";
import type { Medicine } from "@/lib/types";
import { AreaField, Button, Card, Empty, Field, Grid, Input, PageHead, Pill, Select, Table, Td, TextField } from "@/components/ui";
import { askConfirm } from "@/components/confirm-dialog";

interface HerbalProductLite { id: string; code: string; name: string; product_type: string; ingredients: string }

const blank = { name: "", form: "", strength: "", unit: "", ingredients: "", category: "", notes: "", herbalProductId: "" };
// Suggested categories (classical Ayurvedic preparations); any other can be typed.
const CATEGORIES = ["Churna", "Kashaya", "Arishta / Asava", "Gulika / Vati", "Guggulu", "Taila", "Ghrita", "Lehya / Avaleha", "Bhasma", "Supplement", "Other"];
const formName = (key: string | null | undefined) => (key ? FORMS.find(f => f.key === key)?.short ?? key : "—");

export default function MedicinesPage() {
  const { can } = useAuth();
  const toast = useToast();
  const canEdit = can("products.write");
  const [showArchived, setShowArchived] = useState(false);
  const { data: list, error, reload } = useFetch<Medicine[]>(`/api/medicines${showArchived ? "?all=1" : ""}`);
  const { data: catalogue } = useFetch<{ products: HerbalProductLite[] }>(can("products.read") ? "/api/herbal-products" : null);
  const products = catalogue?.products ?? [];
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof blank) => (v: string) => setF(s => ({ ...s, [k]: v }));

  function linkProduct(id: string) {
    const p = products.find(x => x.id === id);
    // Taking the product's ingredients (and formulation when none is chosen) saves typing them twice.
    setF(s => ({ ...s, herbalProductId: id, ...(p ? { ingredients: s.ingredients.trim() ? s.ingredients : p.ingredients, form: s.form || (FORMS.some(x => x.key === p.product_type) ? p.product_type : "OTHER"), name: s.name || p.name } : {}) }));
  }

  async function save() {
    if (!f.name.trim()) return toast("Medicine name is required");
    setBusy(true);
    try {
      const body = { ...f, form: f.form || null, herbalProductId: f.herbalProductId || null };
      if (editing) await api(`/api/medicines/${editing}`, { method: "PATCH", body });
      else await api("/api/medicines", { body });
      toast(editing ? "Medicine updated" : "Medicine added");
      setF(blank);
      setEditing(null);
      reload();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(m: Medicine) {
    setEditing(m.medicine_id);
    setF({ name: m.name, form: m.form ?? "", strength: m.strength ?? "", unit: m.unit ?? "", ingredients: m.ingredients ?? "", category: m.category ?? "", notes: m.notes ?? "", herbalProductId: m.herbal_product_id ?? "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function setActive(m: Medicine, active: boolean) {
    if (!active && !await askConfirm(`Archive "${m.name}"? It is no longer offered for new stock or prescriptions; existing ones keep it.`, { danger: true })) return;
    try {
      await api(`/api/medicines/${m.medicine_id}`, { method: "PATCH", body: { active } });
      toast(active ? "Medicine restored" : "Medicine archived");
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }

  async function importAll() {
    if (!await askConfirm("Add a medicine for every name in stock and every herbal product not in the list yet? Check the new entries afterwards and fill in strength and ingredients.")) return;
    setBusy(true);
    try {
      const r = await api<{ added: number; linkedBatches: number }>("/api/medicines/import", { body: {} });
      toast(r.added ? `${r.added} ${r.added === 1 ? "medicine" : "medicines"} added, ${r.linkedBatches} stock ${r.linkedBatches === 1 ? "batch" : "batches"} linked` : "Nothing new to add");
      reload();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const needle = q.trim().toLowerCase();
  const shown = (list ?? []).filter(m => !needle || [m.name, m.ingredients, m.category, m.strength, formName(m.form)].some(v => (v ?? "").toLowerCase().includes(needle)));

  return (
    <>
      <PageHead title="Medicines" subtitle="The medicine master list: name, formulation, strength and ingredients of every medicine the clinic stocks or prescribes." />
      {canEdit && (
        <Card title={editing ? "Edit medicine" : "Add medicine"} aside={!editing && <Button disabled={busy} onClick={importAll}>Import from stock and herbal products</Button>}>
          <Grid cols={4}>
            <TextField label="Name*" value={f.name} onChange={set("name")} placeholder="e.g. Triphala churna" />
            <Field label="Formulation">
              <Select value={f.form} onChange={e => setF(s => ({ ...s, form: e.target.value }))}>
                <option value="">Not set</option>
                {FORMS.map(x => <option key={x.key} value={x.key}>{x.short}</option>)}
              </Select>
            </Field>
            <TextField label="Strength" value={f.strength} onChange={set("strength")} placeholder="e.g. 500 mg, 10 ml" />
            <TextField label="Unit" value={f.unit} onChange={set("unit")} placeholder="e.g. g, ml, caps, tab" />
          </Grid>
          <Grid cols={2}>
            <TextField label="Category" value={f.category} onChange={set("category")} list="medicine-categories" placeholder="Choose or type" />
            <Field label="Herbal product (optional)">
              <Select value={f.herbalProductId} onChange={e => linkProduct(e.target.value)}>
                <option value="">Not linked</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
              </Select>
            </Field>
          </Grid>
          <datalist id="medicine-categories">{CATEGORIES.map(c => <option key={c} value={c} />)}</datalist>
          <AreaField label="Ingredients" value={f.ingredients} onChange={set("ingredients")} placeholder="e.g. Haritaki (Terminalia chebula), Bibhitaki (Terminalia bellirica), Amalaki (Emblica officinalis)" />
          <AreaField label="Notes" value={f.notes} onChange={set("notes")} />
          <div className="flex gap-2">
            <Button variant="primary" disabled={busy} onClick={save}>{editing ? "Update medicine" : "Add medicine"}</Button>
            {editing && <Button onClick={() => { setEditing(null); setF(blank); }}>Cancel</Button>}
          </div>
        </Card>
      )}
      <Card title={`Medicine list${list ? ` · ${shown.length}` : ""}`} aside={
        <span className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 whitespace-nowrap text-sm text-muted"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Show archived</label>
          <Input aria-label="Search medicines" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, ingredient…" className="w-56" />
        </span>
      }>
        {error ? <Empty>Could not load: {error}</Empty> : list === null ? <Empty>Loading…</Empty> : shown.length ? (
          <Table head={["Name", "Formulation", "Strength", "Unit", "Ingredients", "Stock", ...(canEdit ? [""] : [])]}>
            {shown.map(m => (
              <tr key={m.medicine_id} className={m.active ? "" : "opacity-60"}>
                <Td>
                  <b>{m.name}</b>
                  {m.category && <span className="block text-xs text-muted">{m.category}</span>}
                  {m.herbal_product_code && <span className="block text-xs text-muted">Herbal product {m.herbal_product_code}</span>}
                  {!m.active && <Pill tone="gray">Archived</Pill>}
                </Td>
                <Td>{formName(m.form)}</Td>
                <Td>{m.strength || "—"}</Td>
                <Td>{m.unit || "—"}</Td>
                <Td><span className="line-clamp-3 max-w-md text-sm" title={m.ingredients}>{m.ingredients || <span className="text-muted">Not entered</span>}</span></Td>
                <Td>{m.stock_batches ? `${m.stock_batches} batch${m.stock_batches === 1 ? "" : "es"}` : "—"}</Td>
                {canEdit && <Td><span className="flex gap-1.5">
                  {m.active && <Button onClick={() => startEdit(m)}>Edit</Button>}
                  <Button variant={m.active ? "danger" : undefined} onClick={() => setActive(m, !m.active)}>{m.active ? "Archive" : "Restore"}</Button>
                </span></Td>}
              </tr>
            ))}
          </Table>
        ) : <Empty>{needle ? "No medicine matches." : canEdit ? "No medicines yet. Add one, or import them from stock and herbal products." : "No medicines yet."}</Empty>}
      </Card>
    </>
  );
}
