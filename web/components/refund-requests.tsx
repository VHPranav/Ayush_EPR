"use client";
// Money paid back (refunds on invoices and returns of deposits) waits here until a second person approves it.
// Used on Finance (every request at the location) and on Billing (the open patient's requests).
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateTime, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { RefundRequest } from "@/lib/types";
import { Button, Card, Empty, Pill } from "./ui";
import { askConfirm } from "@/components/confirm-dialog";

const METHOD: Record<RefundRequest["method"], string> = { CASH: "cash", CARD: "card", BANK: "bank transfer", OTHER: "other" };
const STATUS: Record<RefundRequest["status"], ["amber" | "green" | "red" | "gray", string]> = {
  REQUESTED: ["amber", "Waiting for approval"], APPROVED: ["green", "Approved"], REJECTED: ["red", "Rejected"], CANCELLED: ["gray", "Withdrawn"],
};

/** Refund and deposit-return requests with approve / reject (another person) and withdraw (the requester). */
export function RefundRequests({ patientId, nonce = 0, onChanged, hideWhenEmpty = false }: { patientId?: string; nonce?: number; onChanged?: () => void; hideWhenEmpty?: boolean }) {
  const toast = useToast();
  const { can, user } = useAuth();
  const [all, setAll] = useState(false);
  const [mine, setMine] = useState(0);
  const params = new URLSearchParams({ ...(all ? { status: "ALL" } : {}), ...(patientId ? { patientId } : {}), n: String(nonce + mine) });
  const { data, error } = useFetch<RefundRequest[]>(`/api/refund-requests?${params}`);
  const [busy, setBusy] = useState<string | null>(null);

  async function act(q: RefundRequest, action: "approve" | "reject" | "cancel") {
    let note: string | null = null;
    if (action === "reject") {
      note = window.prompt("Why is this request rejected?");
      if (!note?.trim()) return;
    } else if (action === "approve") {
      if (!await askConfirm(`Approve paying back ${money(q.amount)} by ${METHOD[q.method]} to ${q.patient_name}? It is recorded as paid back now.`)) return;
    } else if (!await askConfirm("Withdraw this request?", { danger: true })) return;
    setBusy(q.request_id);
    try {
      const r = await api<RefundRequest>(`/api/refund-requests/${q.request_id}/${action}`, { body: note ? { note } : {} });
      toast(action === "approve" ? `Approved · ${r.receipt_number ?? r.deposit_entry_number ?? ""}` : action === "reject" ? "Request rejected" : "Request withdrawn");
      setMine(n => n + 1);
      onChanged?.();
    } catch (e) {
      toast(errMsg(e));
    } finally { setBusy(null); }
  }

  if (hideWhenEmpty && !all && !data?.length) return null;
  return (
    <Card title="Refunds waiting for approval" aside={
      <span className="flex gap-2" role="group" aria-label="Show">
        {([[false, "Waiting"], [true, "All"]] as const).map(([v, label]) => (
          <button key={label} type="button" aria-pressed={all === v} onClick={() => setAll(v)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${all === v ? "bg-brand text-white" : "bg-hover text-ink-2 hover:text-ink"}`}>{label}</button>
        ))}
      </span>}>
      <p className="m-0 mb-2 text-sm text-muted">Money is paid back only after another person approves it (Finance or a Manager).</p>
      {error ? <Empty>Could not load: {error}</Empty> : data === null ? <Empty>Loading…</Empty> : !data.length ? <Empty>{all ? "No refund requests." : "Nothing is waiting for approval."}</Empty> : data.map(q => {
        const own = q.requested_by === user?.id;
        return (
          <div key={q.request_id} className="border-b border-line py-3 text-sm last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-base">{money(q.amount)}</b>
              <Pill tone={q.kind === "DEPOSIT_RETURN" ? "sky" : "gray"}>{q.kind === "DEPOSIT_RETURN" ? "Deposit return" : `Refund on ${q.invoice_number}`}</Pill>
              <Pill tone={STATUS[q.status][0]}>{STATUS[q.status][1]}</Pill>
              {!patientId && <span className="text-ink-2">{q.patient_name} <span className="text-muted">{q.uhid}</span></span>}
              <span className="text-muted">by {METHOD[q.method]}</span>
              <span className="ml-auto flex flex-wrap gap-1.5">
                {q.status === "REQUESTED" && can("billing.refund") && !own && <>
                  <Button variant="primary" disabled={busy === q.request_id} onClick={() => act(q, "approve")}>Approve</Button>
                  <Button variant="danger" disabled={busy === q.request_id} onClick={() => act(q, "reject")}>Reject</Button>
                </>}
                {q.status === "REQUESTED" && own && <Button disabled={busy === q.request_id} onClick={() => act(q, "cancel")}>Withdraw</Button>}
              </span>
            </div>
            <div className="mt-1 text-ink-2">{q.reason}</div>
            <div className="mt-0.5 text-xs text-muted">
              Asked by {q.requested_by_name ?? "—"} · {fmtDateTime(q.requested_at)}
              {q.status === "REQUESTED" && own && " · another person must approve it"}
              {q.decided_at && q.status !== "CANCELLED" && ` · ${q.status === "APPROVED" ? "approved" : "rejected"} by ${q.decided_by_name ?? "—"} · ${fmtDateTime(q.decided_at)}`}
              {q.decision_note && ` — ${q.decision_note}`}
              {(q.receipt_number || q.deposit_entry_number) && ` · ${q.receipt_number ?? q.deposit_entry_number}`}
            </div>
          </div>
        );
      })}
    </Card>
  );
}
