"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, money } from "@/lib/format";
import { FORMS } from "@/lib/prescription-text";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Grid, TextField } from "@/components/ui";

interface HerbalPrices { prices: Record<string, number | null>; units: Record<string, string> }
const PER: Record<string, string> = { l: "litre", gr: "gram", kom: "piece" };

/** The price of each herbal type (elixir per litre, powder per gram…), used on invoices for formulas that have no price of
 *  their own in the pharmacy; Super Admin only. */
export function HerbalPricesCard() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch<HerbalPrices>(can("users.manage") ? "/api/settings/herbal-prices" : null);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  if (!can("users.manage") || !data) return null;
  const types = FORMS.filter(f => data.units[f.key]);
  const per = (key: string) => PER[data.units[key]] ?? data.units[key];
  async function save() {
    try {
      await api("/api/settings/herbal-prices", { method: "PUT", body: { prices: Object.fromEntries(Object.entries(draft ?? {}).map(([k, v]) => [k, v.trim() === "" ? null : Number(v)])) } });
      toast("Herbal prices saved. New invoices use them; earlier invoices do not change.");
      setDraft(null);
      reload();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <Card title="Herbal prices by type" aside={<Button onClick={() => setDraft(d => (d ? null : Object.fromEntries(types.map(f => [f.key, data.prices[f.key] == null ? "" : String(data.prices[f.key])]))))}>{draft ? "Close" : "Edit prices"}</Button>}>
      <p className="m-0 text-sm text-muted">Used on a new invoice for a prescribed formula that has no selling price of its own in the Pharmacy.</p>
      {!draft ? (
        <p className="mb-0 mt-2 text-sm text-ink-2">{types.map(f => `${f.short}: ${data.prices[f.key] == null ? "no price" : `${money(data.prices[f.key])} per ${per(f.key)}`}`).join(" · ")}</p>
      ) : (
        <div className="mt-3">
          <Grid cols={3}>
            {types.map(f => <TextField key={f.key} label={`${f.short}, price per ${per(f.key)}`} type="number" min={0} step="0.01" placeholder="No price" value={draft[f.key] ?? ""} onChange={v => setDraft(d => ({ ...d, [f.key]: v }))} />)}
          </Grid>
          <Button variant="primary" onClick={save}>Save prices</Button>
        </div>
      )}
    </Card>
  );
}
