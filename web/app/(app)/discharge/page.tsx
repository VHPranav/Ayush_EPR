"use client";
import { useState } from "react";
import { Printer } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { fmtDateEU } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { printDischarge } from "@/lib/print";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import { usePatientData } from "@/lib/use-patient-data";
import type { Discharge, PrescriptionSettings } from "@/lib/types";
import { AreaField, Button, Card, DataList, PageHead, RequirePatient, ViewOnly } from "@/components/ui";

const blank = {
  admissionSummary: "", diagnoses: "", procedures: "", medicines: "", treatmentCourse: "",
  conditionAtDischarge: "", followupPlan: "", warnings: "",
};
const FIELDS: [keyof typeof blank, string][] = [
  ["admissionSummary", "Admission / presenting summary"], ["diagnoses", "Diagnoses"], ["procedures", "Procedures / treatments"],
  ["medicines", "Medicines on discharge"], ["treatmentCourse", "Treatment course"], ["conditionAtDischarge", "Condition at discharge"],
  ["followupPlan", "Follow-up plan"], ["warnings", "Warnings / safety advice"],
];

export default function DischargePage() {
  return (
    <>
      <PageHead title="Discharge Summary & Clinical Letters" subtitle="Versioned clinical discharge documentation stored centrally." />
      <RequirePatient><DischargeForm /></RequirePatient>
    </>
  );
}

function DischargeForm() {
  const { can } = useAuth();
  const { patient } = usePatient();
  const toast = useToast();
  const { data, loading, error, post } = usePatientData<Discharge[]>("discharge");
  // The clinic letterhead set for prescriptions is used on the printed summary too.
  const { data: settings } = useFetch<PrescriptionSettings>(can("prescriptions.read") ? "/api/settings/prescription" : null);
  const print = (d: Discharge) => { if (!printDischarge(patient!, d, settings?.en)) toast("Allow pop-ups for this site to print"); };
  const [f, setF] = useState(blank);
  async function save() {
    if (await post(f, "Discharge summary signed and saved")) setF(blank);
  }
  return (
    <>
      {!can("discharge.write") && <ViewOnly what="discharge summaries" />}
      {can("discharge.write") && (
      <Card>
        {FIELDS.map(([k, label]) => <AreaField key={k} label={label} value={f[k]} onChange={v => setF(s => ({ ...s, [k]: v }))} />)}
        <Button variant="primary" onClick={save}>Sign &amp; Save Discharge Summary</Button>
      </Card>
      )}
      <Card title="Saved discharge summaries">
        <DataList items={data} loading={loading} error={error} empty="No discharge summaries." render={(x, i) => (
          <div key={x.id ?? i} className="flex items-start justify-between gap-3 border-b border-line py-3 last:border-0">
            <div className="min-w-0">
              <div className="font-semibold text-ink">{fmtDateEU(x.discharge_date ?? x.summary_date ?? x.created_at ?? null)}{x.author_name ? <span className="font-normal text-muted"> · {x.author_name}</span> : null}</div>
              {x.followup_plan && <div className="mt-0.5 text-sm text-ink-2">Follow-up: {x.followup_plan}</div>}
            </div>
            <Button onClick={() => print(x)}><Printer size={15} /> Print / PDF</Button>
          </div>
        )} />
      </Card>
    </>
  );
}
