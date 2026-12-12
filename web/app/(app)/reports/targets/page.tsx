"use client";

// KPI targets: which key figures the Reports page checks against a target, and the meaningful change of each
// outcome scale (smaller changes count as "unchanged" in the outcome summary). Saved for the whole clinic.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Empty, Input, PageHead, Table, Td, ViewOnly } from "@/components/ui";

interface KpiDef { id: string; label: string; unit: string; better: "higher" | "lower"; target: number | null }
interface Scale { scale_id: string; name: string; unit: string | null; min_score: string | number; max_score: string | number; higher_is_better: boolean | null }
interface Settings {
  catalogue: KpiDef[];
  kpis: Record<string, { enabled: boolean; target: number | null }>;
  meaningfulChange: Record<string, number>;
  scales: Scale[];
}

export default function KpiTargetsPage() {
  const { can } = useAuth();
  const toast = useToast();
  const allowed = can("reports.read");
  const canEdit = can("reports.manage");
  const { data, error, reload } = useFetch<Settings>(allowed ? "/api/reports/kpi-settings" : null);
  const [kpis, setKpis] = useState<Record<string, { enabled: boolean; target: string }>>({});
  const [mcid, setMcid] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => {
      setKpis(Object.fromEntries(data.catalogue.map(k => [k.id, { enabled: data.kpis[k.id]?.enabled ?? false, target: data.kpis[k.id]?.target == null ? "" : String(data.kpis[k.id].target) }])));
      setMcid(Object.fromEntries(data.scales.map(s => [s.scale_id, data.meaningfulChange[s.scale_id] == null ? "" : String(data.meaningfulChange[s.scale_id])])));
    }, 0);
    return () => clearTimeout(t);
  }, [data]);

  if (!allowed) return <><PageHead title="KPI targets" /><ViewOnly what="reports" /></>;

  async function save() {
    for (const k of data?.catalogue ?? []) {
      const v = kpis[k.id];
      if (v?.enabled && !v.target.trim()) return toast(`${k.label}: give a target to show it`);
    }
    setBusy(true);
    try {
      await api("/api/reports/kpi-settings", { method: "PUT", body: {
        kpis: Object.fromEntries(Object.entries(kpis).map(([id, v]) => [id, { enabled: v.enabled, target: v.target.trim() === "" ? null : Number(v.target) }])),
        meaningfulChange: Object.fromEntries(Object.entries(mcid).filter(([, v]) => v.trim() !== "").map(([id, v]) => [id, Number(v)])),
      } });
      toast("KPI targets saved");
      reload();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const unitText = (k: KpiDef) => (k.unit === "%" ? "%" : k.unit === "€" ? "€" : ` ${k.unit}`);

  return (
    <>
      <PageHead title="KPI targets" subtitle="Choose the key figures the Reports page checks, the target for each, and what counts as a real change on each outcome scale." />
      <p className="-mt-2 mb-3 text-sm"><Link href="/reports" className="font-semibold text-brand hover:underline">← Back to Reports</Link></p>
      {!canEdit && <ViewOnly what="KPI targets" />}
      {error ? <Card><Empty>Could not load: {error}</Empty></Card> : !data ? <Card><Empty>Loading…</Empty></Card> : (
        <>
          <Card title="Key figures and targets" aside={<span className="text-xs text-muted">Shown on Reports as met / not met for the chosen period</span>}>
            <Table head={["Show", "Key figure", "Target", "Meets the target when"]}>
              {data.catalogue.map(k => {
                const v = kpis[k.id] ?? { enabled: false, target: "" };
                return (
                  <tr key={k.id}>
                    <Td>
                      <input type="checkbox" aria-label={`Show ${k.label}`} className="h-4 w-4 accent-[var(--color-brand)]" disabled={!canEdit}
                        checked={v.enabled} onChange={e => setKpis(s => ({ ...s, [k.id]: { ...v, enabled: e.target.checked } }))} />
                    </Td>
                    <Td>{k.label}</Td>
                    <Td>
                      <span className="flex items-center gap-1.5">
                        <Input type="number" min={0} max={k.unit === "%" ? 100 : undefined} step="any" className="max-w-[140px]" aria-label={`${k.label} target`} disabled={!canEdit}
                          value={v.target} onChange={e => setKpis(s => ({ ...s, [k.id]: { ...v, target: e.target.value } }))} />
                        <span className="text-sm text-muted">{unitText(k).trim()}</span>
                      </span>
                    </Td>
                    <Td><span className="text-sm text-ink-2">{k.better === "higher" ? "at or above the target" : "at or below the target"}</span></Td>
                  </tr>
                );
              })}
            </Table>
          </Card>

          <Card title="Meaningful change per outcome scale" aside={<span className="text-xs text-muted">Leave empty to count any change</span>}>
            <p className="mt-0 text-sm text-ink-2">A patient counts as improved (or worse) only when their score changed by at least this much. For example, Pain 2 means a drop from 6 to 5 counts as unchanged, from 6 to 4 as improved.</p>
            {!data.scales.length ? <Empty>No outcome scales. Add them in Treatment Master.</Empty> : (
              <Table head={["Scale", "Range", "Better when", "Meaningful change"]}>
                {data.scales.map(s => (
                  <tr key={s.scale_id}>
                    <Td>{s.name}</Td>
                    <Td>{Number(s.min_score)}–{Number(s.max_score)}{s.unit ? ` ${s.unit}` : ""}</Td>
                    <Td>{s.higher_is_better === null ? "—" : s.higher_is_better ? "higher" : "lower"}</Td>
                    <Td>
                      {s.higher_is_better === null ? <span className="text-sm text-muted">No direction</span> : (
                        <Input type="number" min={0} step="any" className="max-w-[140px]" aria-label={`${s.name} meaningful change`} disabled={!canEdit}
                          value={mcid[s.scale_id] ?? ""} onChange={e => setMcid(m => ({ ...m, [s.scale_id]: e.target.value }))} placeholder="Any" />
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          {canEdit && <Button variant="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save KPI targets"}</Button>}
        </>
      )}
    </>
  );
}
