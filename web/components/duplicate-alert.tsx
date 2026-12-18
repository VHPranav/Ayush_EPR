"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { DuplicateFlag } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { Button } from "./ui";
import { askConfirm } from "@/components/confirm-dialog";

/** Link to Patient merge with the two records ready to compare. */
export const mergeHref = (a: string, b: string) => `/patient-merge?a=${a}&b=${b}`;

/** Marks a warning "not a duplicate" after asking. Returns true when done. */
export async function dismissDuplicate(flag: DuplicateFlag, toast: (m: string) => void) {
  if (!await askConfirm(`${flag.name} (${flag.uhid}) is a different person from ${flag.matches.map(m => `${m.name} (${m.uhid})`).join(", ")}?`)) return false;
  try {
    await api(`/api/duplicate-flags/${flag.flag_id}/not-duplicate`, { body: {} });
    toast("Marked as not a duplicate");
    return true;
  } catch (e) {
    toast(errMsg(e));
    return false;
  }
}

/** Patient header warning: this record may be a second record of a patient who is already registered. */
export function DuplicateAlert({ patientId, className = "" }: { patientId: string; className?: string }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch<DuplicateFlag[]>(can("patients.view") ? `/api/duplicate-flags?patientId=${patientId}` : null);
  const flag = data?.find(f => f.matches.length);
  if (!flag) return null;
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-warn bg-warn-soft px-3.5 py-2 text-sm text-warn ${className}`}>
      <span className="min-w-0 flex-1">
        <b>Possible duplicate:</b> registered on the {flag.source} and may be the same person as{" "}
        {flag.matches.map((m, i) => <span key={m.patient_id} className="font-medium">{i ? ", " : ""}{m.name} ({m.uhid}: {m.reasons.join(", ")})</span>)}
      </span>
      {can("patients.merge") && (
        <span className="flex flex-wrap gap-2">
          <Link href={mergeHref(flag.matches[0].patient_id, flag.patient_id)}><Button className="px-3 py-1.5">Compare and merge</Button></Link>
          <Button className="px-3 py-1.5" onClick={async () => { if (await dismissDuplicate(flag, toast)) reload(); }}>Not a duplicate</Button>
        </span>
      )}
    </div>
  );
}
