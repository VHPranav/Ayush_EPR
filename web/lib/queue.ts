"use client";
// The day's waiting queue for this location, kept up to date for the reception queue page, the waiting-room display
// and the dashboard. Polls every 20 seconds and again when the window regains focus.
import { useEffect, useMemo, useState } from "react";
import type { QueueEntry } from "./types";
import { useFetch } from "./use-fetch";

const POLL_MS = 20_000;

/** Start and end of today in the browser's time zone, fixed after mount so the request path stays stable. */
export function useToday() {
  const [day, setDay] = useState<{ from: string; to: string; key: string } | null>(null);
  useEffect(() => {
    const set = () => {
      const s = new Date(); s.setHours(0, 0, 0, 0);
      const e = new Date(s); e.setDate(e.getDate() + 1);
      const key = s.toISOString();
      setDay(d => (d?.key === key ? d : { from: s.toISOString(), to: e.toISOString(), key }));
    };
    const t0 = setTimeout(set, 0);
    const t = setInterval(set, 60_000); // rolls over at midnight
    return () => { clearTimeout(t0); clearInterval(t); };
  }, []);
  return day;
}

/** Current time, ticking every 30 seconds (for "waiting 12 min"). Null until mounted. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t0 = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => { clearTimeout(t0); clearInterval(t); };
  }, [ms]);
  return now;
}

export function useQueue(enabled = true) {
  const day = useToday();
  const q = useFetch<{ serverTime: string; appointments: QueueEntry[] }>(enabled && day ? `/api/queue?from=${encodeURIComponent(day.from)}&to=${encodeURIComponent(day.to)}` : null);
  const { reload } = q;
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(reload, POLL_MS);
    window.addEventListener("focus", reload);
    return () => { clearInterval(t); window.removeEventListener("focus", reload); };
  }, [enabled, reload]);
  const groups = useMemo(() => groupQueue(q.data?.appointments ?? []), [q.data]);
  return { ...q, groups };
}

/** The day's entries by lane: Expected, Waiting (longest first), In consultation, and Finished (latest first). */
export function groupQueue(list: QueueEntry[]) {
  const by = (s: string) => list.filter(a => a.status === s);
  const at = (v: string | null) => (v ? new Date(v).getTime() : 0);
  return {
    expected: by("SCHEDULED"),
    waiting: by("CHECKED_IN").sort((a, b) => at(a.checked_in_at) - at(b.checked_in_at)),
    consulting: by("IN_CONSULTATION").sort((a, b) => at(a.consultation_started_at) - at(b.consultation_started_at)),
    done: list.filter(a => a.status === "COMPLETED" || a.status === "NO_SHOW").sort((a, b) => at(b.completed_at ?? b.appointment_at) - at(a.completed_at ?? a.appointment_at)),
    total: list.length,
  };
}

/** Whole minutes from `since` to `now`. */
export const minutesSince = (since: string | null, now: number | null) => (since && now ? Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000)) : null);
export const clock = (v: string | null) => (v ? new Date(v).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "—");
