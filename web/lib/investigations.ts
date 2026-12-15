// Investigation status labels, shared by Clinical modules, the dashboard, the history summary and the patient record.
import type { InvestigationStatus } from "@/lib/types";

export const INV_STATUS: Record<InvestigationStatus, { label: string; tone: "amber" | "sky" | "green" | "gray" }> = {
  REQUESTED: { label: "Requested", tone: "amber" }, RESULTED: { label: "Result received", tone: "sky" },
  REVIEWED: { label: "Reviewed", tone: "green" }, CANCELLED: { label: "Cancelled", tone: "gray" },
};
