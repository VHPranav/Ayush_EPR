"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { InvoiceSettings } from "@/lib/types";
import { AreaField, Button, Card, Field, Grid, Pill, Select, TextField } from "@/components/ui";

export type Vat = "EXEMPT" | "0" | "7" | "15" | "21";
export const VATS: [Vat, string][] = [["EXEMPT", "Exempt"], ["0", "0 %"], ["7", "7 %"], ["15", "15 %"], ["21", "21 %"]];
export const vatOf = (v: number | null | undefined): Vat => (v === null || v === undefined ? "EXEMPT" : (String(v) as Vat));

/** Seller details printed on every invoice (company, PIB, bank account …); Super Admin only. */
export function InvoiceSettingsCard({ onSaved }: { onSaved?: () => void } = {}) {
  const { can, user } = useAuth();
  const toast = useToast();
  const multi = (user?.locations?.length ?? 0) > 1;
  const { data, reload } = useFetch<InvoiceSettings>(can("users.manage") ? "/api/settings/invoice" : null);
  const [open, setOpen] = useState(false);
  if (!can("users.manage") || !data) return null;
  return (
    <Card title="Invoice settings" aside={<Button onClick={() => setOpen(o => !o)}>{open ? "Close" : "Edit seller details"}</Button>}>
      {!open ? (
        <>
          <p className="m-0 text-sm text-muted">{data.seller.name} · PIB {data.seller.pib || "—"} · {data.seller.bankName || "no bank"} {data.seller.bankAccount} · pay within {data.dueDays} days</p>
          {multi && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              <Pill tone="gray">Invoices here: {data.invoicePrefix ?? "PR"} n/year</Pill>
              {data.ownForLocation ? <>
                <Pill tone="sky">Own seller details for {user?.location?.name}</Pill>
                <Button onClick={async () => { try { await api("/api/settings/invoice/location", { method: "DELETE" }); toast("This location now uses the shared seller details"); reload(); } catch (e) { toast(errMsg(e)); } }}>Use the shared details here</Button>
              </> : <span className="text-xs text-muted">Shared by all locations</span>}
            </div>
          )}
        </>
      ) : <SettingsForm initial={data} locationName={multi ? user?.location?.name : undefined} onSaved={() => { setOpen(false); reload(); onSaved?.(); }} />}
    </Card>
  );
}

function SettingsForm({ initial, locationName, onSaved }: { initial: InvoiceSettings; locationName?: string; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [scope, setScope] = useState<"all" | "location">(initial.ownForLocation ? "location" : "all");
  const seller = (k: keyof InvoiceSettings["seller"]) => (v: string) => setF(s => ({ ...s, seller: { ...s.seller, [k]: v } }));
  async function save() {
    try {
      await api("/api/settings/invoice", { method: "PUT", body: { ...f, scope: locationName ? scope : "all" } });
      toast("Invoice settings saved. New invoices use them; earlier invoices keep the details they were issued with.");
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <>
      {locationName && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Applies to">
          {([["all", "All locations"], ["location", `Only ${locationName}`]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${scope === k ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      )}
      <AreaField label="Company name (as registered)" value={f.seller.name} onChange={seller("name")} />
      <Grid cols={3}>
        <TextField label="Address" value={f.seller.address ?? ""} onChange={seller("address")} />
        <TextField label="Postcode and city" value={f.seller.city ?? ""} onChange={seller("city")} />
        <TextField label="PIB" value={f.seller.pib ?? ""} onChange={seller("pib")} />
        <TextField label="VAT no. · PDV broj" value={f.seller.pdv ?? ""} onChange={seller("pdv")} />
        <TextField label="Phone" value={f.seller.phone ?? ""} onChange={seller("phone")} />
        <TextField label="Email" value={f.seller.email ?? ""} onChange={seller("email")} />
        <TextField label="Bank account (Žiro račun / IBAN)" value={f.seller.bankAccount ?? ""} onChange={seller("bankAccount")} />
        <TextField label="Bank name" value={f.seller.bankName ?? ""} onChange={seller("bankName")} />
        <TextField label="SWIFT" value={f.seller.swift ?? ""} onChange={seller("swift")} />
        <TextField label="Place of issue · Mjesto" value={f.place} onChange={v => setF(s => ({ ...s, place: v }))} />
        <TextField label="Payment term (days)" type="number" min={0} max={365} value={String(f.dueDays)} onChange={v => setF(s => ({ ...s, dueDays: Number(v) }))} />
        <TextField label="Default unit · JM" value={f.defaultUnit} onChange={v => setF(s => ({ ...s, defaultUnit: v }))} />
        <Field label="Default VAT · PDV">
          <Select value={vatOf(f.defaultVat)} onChange={e => setF(s => ({ ...s, defaultVat: e.target.value === "EXEMPT" ? null : Number(e.target.value) }))}>
            {VATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
      </Grid>
      <AreaField label="Default note (Napomena)" value={f.note} onChange={v => setF(s => ({ ...s, note: v }))} />
      <Button variant="primary" onClick={save}>Save settings</Button>
    </>
  );
}
