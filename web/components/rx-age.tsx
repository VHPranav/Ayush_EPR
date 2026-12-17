"use client";
// How long a prescription has waited at the pharmacy (T-12): a flag from 3 days, red from 7.
import { Pill } from "./ui";

export const RX_AGE_WARN_DAYS = 3;
export const RX_AGE_LATE_DAYS = 7;

/** Whole days since the prescription was written. */
export const rxAgeDays = (iso: string, now: number) => Math.floor((now - new Date(iso).getTime()) / 86_400_000);

/** "Waiting 4 days" (amber) or "Waiting 9 days" (red); nothing for under 3 days or before the time is known. */
export function RxAgePill({ prescribedAt, now }: { prescribedAt: string; now: number | null }) {
  if (now === null) return null;
  const days = rxAgeDays(prescribedAt, now);
  if (days < RX_AGE_WARN_DAYS) return null;
  return <Pill tone={days >= RX_AGE_LATE_DAYS ? "red" : "amber"}>Waiting {days} days</Pill>;
}
