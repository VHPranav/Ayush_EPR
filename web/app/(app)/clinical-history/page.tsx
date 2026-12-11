"use client";
import { ClinicalHistorySummary } from "@/components/clinical-history-summary";
import { PageHead, RequirePatient } from "@/components/ui";

export default function ClinicalHistoryPage() {
  return (
    <>
      <PageHead title="Clinical history summary" subtitle="Allergies, current medicines, vitals, the doctor's history, the Ayurveda assessment and the initial exams in one place." />
      <RequirePatient><ClinicalHistorySummary /></RequirePatient>
    </>
  );
}
