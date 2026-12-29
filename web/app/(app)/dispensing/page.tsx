"use client";
import { DispensingQueue } from "@/components/dispensing-queue";
import { PageHead } from "@/components/ui";

export default function DispensingPage() {
  return (
    <>
      <PageHead title="Dispensing" subtitle="Prescriptions waiting to be dispensed, newest first. Review and validate each prescription, select the batches and quantities handed over, then confirm dispensing." />
      <DispensingQueue />
    </>
  );
}
