"use client";
// The patient's Dispensing tab: this patient's waiting prescriptions, then what was already handed out.
// The clinic's whole list is /dispensing.
import { DispensingHistoryCard } from "@/components/dispensing-history";
import { DispensingQueue } from "@/components/dispensing-queue";
import { PageHead, RequirePatient } from "@/components/ui";
import { usePatient } from "@/lib/patient";
import type { DispensingHistory } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";

export default function PatientDispensingPage() {
  return (
    <>
      <PageHead title="Dispensing" subtitle="This patient's medicines waiting to be handed over. Validate the prescription, choose the batch and quantity, then confirm dispensing. Next step: Billing." />
      <RequirePatient><PatientDispensing /></RequirePatient>
    </>
  );
}

function PatientDispensing() {
  const { patient, markClean } = usePatient();
  const id = patient!.patient_id;
  const { data, error, reload } = useFetch<DispensingHistory>(`/api/patients/${id}/dispensing`);
  return (
    <>
      <DispensingQueue patientId={id} onSaved={() => { markClean(); reload(); }} />
      <DispensingHistoryCard data={data} error={error} />
    </>
  );
}
