"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, money } from "@/lib/format";
import { FORMS } from "@/lib/prescription-text";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Grid, Input, Select, TextField } from "@/components/ui";

interface HerbalItem { name: string; form: string; unit: string; rate: number }
interface HerbalPrices { prices: Record<string, number | null>; units: Record<string, string>; items: HerbalItem[] }
const PER: Record<string, string> = { l: "litre", gr: "gram", kom: "piece", kg: "kilogram", jar: "jar" };
type ItemDraft = Omit<HerbalItem, "rate"> & { rate: string };

/** The price of each herbal type (elixir per litre, powder per gram…), used on invoices for formulas that have no price of
 *  their own in the pharmacy, and the products with their own price (Malt-CE per jar…); Super Admin only. */
export function HerbalPricesCard() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch<HerbalPrices>(can("users.manage") ? "/api/settings/herbal-prices" : null);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [items, setItems] = useState<ItemDraft[]>([]);
  if (!can("users.manage") || !data) return null;
  const types = FORMS.filter(f => data.units[f.key]);
  const per = (key: string) => PER[data.units[key]] ?? data.units[key];
  const patch = (i: number, v: Partial<ItemDraft>) => setItems(all => all.map((x, j) => (j === i ? { ...x, ...v } : x)));
  function toggle() {
    if (draft || !data) return setDraft(null);
    setDraft(Object.fromEntries(types.map(f => [f.key, data.prices[f.key] == null ? "" : String(data.prices[f.key])])));
    setItems(data.items.map(i => ({ ...i, rate: String(i.rate) })));
  }
  async function save() {
    const rows = items.filter(i => i.name.trim() || i.rate.trim());
    if (rows.some(i => !i.name.trim() || !i.rate.trim())) return toast("Each product needs a name and a price");
    try {
      await api("/api/settings/herbal-prices", { method: "PUT", body: { prices: Object.fromEntries(Object.entries(draft ?? {}).map(([k, v]) => [k, v.trim() === "" ? null : Number(v)])), items: rows.map(i => ({ ...i, name: i.name.trim(), rate: Number(i.rate) })) } });
      toast("Herbal prices saved. New invoices use them; earlier invoices do not change.");
      setDraft(null);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <Card title="Herbal prices" aside={<Button onClick={toggle}>{draft ? "Close" : "Edit prices"}</Button>}>
      <p className="m-0 text-sm text-muted">By type: used on a new invoice for a prescribed formula that has no selling price of its own in the Pharmacy. A product listed by name always takes its own price.</p>
      {!draft ? (
        <>
        <p className="mb-0 mt-2 text-sm text-ink-2">{types.map(f => `${f.short}: ${data.prices[f.key] == null ? "no price" : `${money(data.prices[f.key])} per ${per(f.key)}`}`).join(" · ")}</p>
        {data.items.length > 0 && <p className="mb-0 mt-1 text-sm text-ink-2">{data.items.map(i => `${i.name}: ${money(i.rate)} per ${PER[i.unit] ?? i.unit}`).join(" · ")}</p>}
        </>
      ) : (
        <div className="mt-3">
          <Grid cols={3}>
            {types.map(f => <TextField key={f.key} label={`${f.short}, price per ${per(f.key)}`} type="number" min={0} step="0.01" placeholder="No price" value={draft[f.key] ?? ""} onChange={v => setDraft(d => ({ ...d, [f.key]: v }))} />)}
          </Grid>
          <h3 className="mb-2 mt-1 text-sm font-semibold text-ink-2">Products with their own price</h3>
          {items.map((x, i) => (
            <div key={i} className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-[2fr_1.3fr_1fr_1.2fr_auto]">
              <Input aria-label="Product name" placeholder="Name as written on the prescription" value={x.name} maxLength={200} onChange={e => patch(i, { name: e.target.value })} />
              <Select aria-label="Type" value={x.form} onChange={e => patch(i, { form: e.target.value })}>{FORMS.map(f => <option key={f.key} value={f.key}>{f.short}</option>)}</Select>
              <Input aria-label="Price" type="number" min={0} step="0.01" placeholder="Price" value={x.rate} onChange={e => patch(i, { rate: e.target.value })} />
              <Select aria-label="Price is per" value={x.unit} onChange={e => patch(i, { unit: e.target.value })}>{["jar", "l", "kg", "gr", "kom"].map(u => <option key={u} value={u}>per {PER[u]}</option>)}</Select>
              <Button onClick={() => setItems(all => all.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          <div className="mb-3"><Button onClick={() => setItems(all => [...all, { name: "", form: "OTHER", unit: "jar", rate: "" }])}>+ Add product</Button></div>
          <Button variant="primary" onClick={save}>Save prices</Button>
        </div>
      )}
    </Card>
  );
}
