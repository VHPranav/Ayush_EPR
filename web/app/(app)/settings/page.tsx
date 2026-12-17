"use client";
// One page for the clinic's configuration: every setting in short with its current value, when and by whom it was last
// changed (where that is kept) and a link to the page where it is changed. Only the settings the user may open show.
import { useCallback, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Download, Pencil, Printer, TriangleAlert } from "lucide-react";
import { InvoiceSettingsCard } from "@/components/invoice-settings-card";
import { PrescriptionSettingsCard } from "@/components/prescription-settings-card";
import { ScalesCard } from "@/components/scales-card";
import { TemplatesModal } from "@/components/clinical-documents";
import { LetterTemplatesEditor } from "@/components/letter-templates";
import { fmtDateTime } from "@/lib/format";
import { printReport } from "@/lib/print";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { Button, Card, Empty, PageHead, Pill } from "@/components/ui";

const csvCell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
/** "dd/mm/yyyy hh:mm by Name", or "—" when the setting does not keep who changed it. */
const changedText = (x: SettingItem) => x.changedAt ? `${fmtDateTime(x.changedAt)}${x.changedBy ? ` by ${x.changedBy}` : ""}` : "—";
/** The value as printed: the summary, and the warning after it when there is one. */
const valueText = (x: SettingItem) => x.warning ? `${x.summary} — CHECK: ${x.warning}` : x.summary;

interface SettingItem {
  group: string; id: string; title: string; summary: string; where: string; href: string; perm: string;
  changedAt: string | null; changedBy: string | null; warning?: string | null;
}

export default function SettingsPage() {
  const { data, loading, error, reload } = useFetch<SettingItem[]>("/api/settings/overview");
  // The setting being edited on this page (editors that need no patient open), or null.
  const [editing, setEditing] = useState<string | null>(null);
  const close = useCallback(() => { setEditing(null); reload(); }, [reload]);
  /** The editor for a setting, shown under its row (cards) or over the page (template editors). */
  const editor = (id: string): ReactNode => {
    switch (id) {
      case "letterhead": return <PrescriptionSettingsCard onSaved={reload} />;
      case "invoice": return <InvoiceSettingsCard onSaved={reload} />;
      case "reviews": case "scales": return <ScalesCard />;
      case "document-templates": return <TemplatesModal onClose={close} />;
      case "letter-templates": return <LetterTemplatesEditor onClose={close} />;
      default: return null;
    }
  };
  const EDITABLE = new Set(["letterhead", "invoice", "reviews", "scales", "document-templates", "letter-templates"]);
  const MODAL = new Set(["document-templates", "letter-templates"]);
  const groups = [...new Set((data ?? []).map(x => x.group))];
  const { user } = useAuth();
  const toast = useToast();
  const who = user?.name ?? "";
  /** All settings on one printed document (clinic records, handover), grouped as on the page. */
  const printAll = () => {
    if (!data?.length) return;
    const ok = printReport("Clinic configuration", `All settings${who ? ` visible to ${who}` : ""} · ${data.length} settings`,
      groups.map(g => ({ heading: g, head: ["Setting", "Current value", "Changed in", "Last changed"],
        rows: data.filter(x => x.group === g).map(x => [x.title, valueText(x), x.where, changedText(x)]) })),
      { footer: "Settings the printing user may not change are not listed." });
    if (!ok) toast("Allow pop-ups for this site to print");
  };
  /** The same list as a CSV file. */
  const exportCsv = () => {
    if (!data?.length) return;
    const head = ["Group", "Setting", "Current value", "Check", "Changed in", "Last changed", "Changed by"];
    const body = data.map(x => [x.group, x.title, x.summary, x.warning ?? "", x.where, x.changedAt ? fmtDateTime(x.changedAt) : "", x.changedBy ?? ""]);
    const url = URL.createObjectURL(new Blob(["\uFEFF" + [head, ...body].map(r => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `clinic-configuration-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const warnings = (data ?? []).filter(x => x.warning).length;
  return (
    <>
      <PageHead title="Settings" subtitle="The clinic's configuration in one place: what is set now, when it was last changed, and where to change it."
        actions={data?.length ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={printAll}><Printer size={16} /> Print configuration</Button>
            <Button onClick={exportCsv}><Download size={16} /> Export CSV</Button>
          </div>
        ) : undefined} />
      {loading ? <Card><Empty>Loading…</Empty></Card> : error ? <Card><Empty>{error}</Empty></Card> : !data?.length ? <Card><Empty>No settings you can change.</Empty></Card> : (
        <>
          {warnings > 0 && (
            // T-15: name each setting that needs attention, say why, and link to where it is changed.
            <div role="status" className="mb-3 rounded-2xl border border-warn bg-warn-soft px-4 py-3 text-sm text-ink">
              <p className="m-0 flex items-center gap-2 font-semibold">
                <TriangleAlert size={18} className="shrink-0" /> {warnings === 1 ? "One setting needs attention" : `${warnings} settings need attention`}
              </p>
              <ul className="m-0 mt-1.5 list-none space-y-1 p-0 pl-6.5">
                {data.filter(x => x.warning).map(x => (
                  <li key={x.id} className="flex flex-wrap items-baseline gap-x-2">
                    <b>{x.title}:</b> <span>{x.warning}</span>
                    <Link href={x.href} className="font-medium text-brand underline-offset-2 hover:underline">Open {x.where}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {groups.map(g => {
            const items = data.filter(x => x.group === g);
            return (
              <Card key={g} title={g} aside={<Pill tone="gray">{items.length}</Pill>}>
                <ul className="m-0 list-none p-0">
                  {items.map(x => (
                    <li key={x.id} className="border-b border-line last:border-0">
                      <div className="flex items-center gap-2">
                      <Link href={x.href} className="-mx-2 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-xl px-2 py-3 hover:bg-subtle">
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-ink">{x.title}</span>
                            {x.warning && <Pill tone="amber">Check</Pill>}
                          </span>
                          <span className="mt-0.5 block text-sm text-ink-2">{x.summary}</span>
                          {x.warning && <span className="mt-0.5 block text-sm font-medium text-ink">{x.warning}</span>}
                          <span className="mt-0.5 block text-xs text-muted">
                            Changed in {x.where}{x.changedAt ? ` · last changed ${fmtDateTime(x.changedAt)}${x.changedBy ? ` by ${x.changedBy}` : ""}` : ""}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand">Open <ChevronRight size={16} /></span>
                      </Link>
                      {EDITABLE.has(x.id) && (
                        <button type="button" aria-expanded={editing === x.id} onClick={() => (editing === x.id ? close() : setEditing(x.id))}
                          className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-sm font-semibold text-ink-2 hover:bg-subtle">
                          <Pencil size={14} /> {editing === x.id && !MODAL.has(x.id) ? "Close" : "Edit here"}
                        </button>
                      )}
                      </div>
                      {editing === x.id && !MODAL.has(x.id) && <div className="pb-3">{editor(x.id)}</div>}
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
          {editing && MODAL.has(editing) && editor(editing)}
        </>
      )}
    </>
  );
}
