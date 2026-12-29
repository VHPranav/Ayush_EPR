"use client";
// Open patients, like browser tabs: several charts can be open at once and one of them is active. Every patient
// page works on the active one (`patient`), exactly as before; the tab strip in the app shell switches between them.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, DATA_CHANGED_EVENT, LAST_CLOSED_KEY, PATIENT_KEY, PATIENT_TABS_KEY } from "./api";
import { changesChart, PatientRequests } from "./patient-requests";
import type { Patient } from "./types";

/** More open charts than this and the one opened longest ago is closed. */
const MAX_TABS = 8;

interface PatientState {
  /** The active patient: the one every patient page shows. */
  patient: Patient | null;
  /** All open patients, in the order they were opened. */
  tabs: Patient[];
  switching: boolean;
  /** Opens a patient in a new tab, or switches to their tab when already open. */
  open: (id: string) => Promise<Patient>;
  /** Re-fetches the active patient (clinical records, prescriptions, ...). */
  refresh: () => Promise<void>;
  /** Closes the active patient's tab. */
  close: () => void;
  closeTab: (id: string) => void;
  markDirty: () => void;
  /** After a successful save: nothing unsaved is left, so leaving the patient or the page does not warn. */
  markClean: () => void;
}

const PatientContext = createContext<PatientState | null>(null);

export function usePatient() {
  const ctx = useContext(PatientContext);
  if (!ctx) throw new Error("usePatient must be used inside <PatientProvider>");
  return ctx;
}

const readIds = (): { ids: string[]; active: string | null } => {
  try {
    const ids = JSON.parse(sessionStorage.getItem(PATIENT_TABS_KEY) ?? "[]");
    const active = sessionStorage.getItem(PATIENT_KEY);
    const list = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
    if (active && !list.includes(active)) list.push(active);
    return { ids: list.slice(-MAX_TABS), active };
  } catch {
    return { ids: [], active: null };
  }
};

export function PatientProvider({ children }: { children: ReactNode }) {
  const [tabs, setTabsState] = useState<Patient[]>([]);
  const [activeId, setActiveState] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  // Mirrors of the state for the callbacks, updated together with it (callbacks may run twice before a render).
  const tabsRef = useRef<Patient[]>([]);
  const activeRef = useRef<string | null>(null);
  const setTabs = useCallback((next: Patient[] | ((ts: Patient[]) => Patient[])) => {
    tabsRef.current = typeof next === "function" ? next(tabsRef.current) : next;
    setTabsState(tabsRef.current);
  }, []);
  const setActiveId = useCallback((id: string | null) => {
    activeRef.current = id;
    setActiveState(id);
  }, []);
  const restored = useRef(false);

  const requests = useRef(new PatientRequests());
  const dirty = useRef(false);
  const markDirty = useCallback(() => { dirty.current = true; }, []);
  const markClean = useCallback(() => { dirty.current = false; }, []);
  const allowLeave = useCallback(() => !dirty.current || window.confirm("Leave this patient? Unsaved entries will be discarded. Saved records are kept."), []);

  const putTab = useCallback((p: Patient) => {
    setTabs(ts => {
      const i = ts.findIndex(t => t.patient_id === p.patient_id);
      if (i >= 0) return ts.map((t, j) => (j === i ? p : t));
      const next = [...ts, p];
      return next.length > MAX_TABS ? next.slice(next.length - MAX_TABS) : next;
    });
  }, [setTabs]);

  const activate = useCallback((id: string | null) => {
    requests.current.select(id);
    dirty.current = false;
    setActiveId(id);
  }, [setActiveId]);

  const open = useCallback(async (id: string) => {
    if (id !== activeRef.current && !switching && !allowLeave()) throw new Error("Patient change cancelled");
    const existing = tabsRef.current.find(t => t.patient_id === id);
    if (existing) {
      // Already open: switch at once, then bring the chart up to date in the background.
      if (id !== activeRef.current) activate(id);
      const current = requests.current.refresh(id);
      api<Patient>(`/api/patients/${id}`).then(p => { if (current()) putTab(p); }).catch(() => {});
      return existing;
    }
    const current = requests.current.select(id);
    setSwitching(true);
    try {
      const p = await api<Patient>(`/api/patients/${id}`);
      if (!current()) throw new Error("Patient request superseded");
      putTab(p);
      activate(p.patient_id);
      setSwitching(false);
      return p;
    } catch (error) {
      if (current()) {
        requests.current.select(activeRef.current);
        setSwitching(false);
      }
      throw error;
    }
  }, [activate, allowLeave, putTab, switching]);

  // A catch-up of the open chart waiting to run or under way (see below); a full refresh replaces it.
  const catchUp = useRef<{ timer?: ReturnType<typeof setTimeout>; run: number }>({ run: 0 });

  const refresh = useCallback(async () => {
    const id = activeRef.current;
    if (!id) return;
    clearTimeout(catchUp.current.timer);
    catchUp.current.run++;
    const current = requests.current.refresh(id);
    const p = await api<Patient>(`/api/patients/${id}`);
    if (current()) putTab(p);
  }, [putTab]);

  // An appointment, prescription, dispensing or discharge saved on any page: bring the open chart up to date, so Recent
  // history does not show the old state. The clinical records are left as they were loaded: the clinical forms start
  // from them, and a new one would restart a form that is being filled in (the pages that save records call refresh).
  useEffect(() => {
    const state = catchUp.current;
    const onSaved = (event: Event) => {
      const path = (event as CustomEvent<{ path?: string } | null>).detail?.path;
      if (!path || !changesChart(path)) return;
      clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        const id = activeRef.current;
        if (!id) return;
        const run = ++state.run;
        api<Patient>(`/api/patients/${id}`).then(p => {
          const shown = tabsRef.current.find(t => t.patient_id === id);
          if (shown && run === state.run && activeRef.current === id) putTab({ ...p, clinicalRecords: shown.clinicalRecords });
        }).catch(() => {});
      }, 300);
    };
    window.addEventListener(DATA_CHANGED_EVENT, onSaved);
    return () => { clearTimeout(state.timer); window.removeEventListener(DATA_CHANGED_EVENT, onSaved); };
  }, [putTab]);

  const closeTab = useCallback((id: string) => {
    const isActive = id === activeRef.current;
    if (isActive && !allowLeave()) return;
    const ts = tabsRef.current;
    const i = ts.findIndex(t => t.patient_id === id);
    const rest = ts.filter(t => t.patient_id !== id);
    if (ts[i]) try { sessionStorage.setItem(LAST_CLOSED_KEY, JSON.stringify({ id, name: ts[i].name, uhid: ts[i].uhid })); } catch {}
    setTabs(rest);
    if (isActive) {
      setSwitching(false);
      activate((rest[i] ?? rest[i - 1] ?? null)?.patient_id ?? null);
    }
  }, [activate, allowLeave, setTabs]);

  const close = useCallback(() => { if (activeRef.current) closeTab(activeRef.current); }, [closeTab]);

  // Reopen the tabs of this browser tab after a reload (the intake tablet also hands over a patient this way).
  useEffect(() => {
    const { ids, active } = readIds();
    if (!ids.length) { restored.current = true; return; }
    const tracker = requests.current;
    const current = tracker.select(active ?? ids[ids.length - 1]);
    Promise.all(ids.map(id => api<Patient>(`/api/patients/${id}`).catch(() => null))).then(list => {
      if (!current()) return;
      const loaded = list.filter((p): p is Patient => !!p);
      setTabs(loaded);
      const pick = loaded.find(p => p.patient_id === active) ?? loaded[loaded.length - 1] ?? null;
      tracker.select(pick?.patient_id ?? null);
      setActiveId(pick?.patient_id ?? null);
    }).finally(() => { restored.current = true; });
    return () => { tracker.select(null); };
  }, [setActiveId, setTabs]);

  useEffect(() => {
    if (!restored.current) return;
    try {
      sessionStorage.setItem(PATIENT_TABS_KEY, JSON.stringify(tabs.map(t => t.patient_id)));
      if (activeId) sessionStorage.setItem(PATIENT_KEY, activeId);
      else sessionStorage.removeItem(PATIENT_KEY);
    } catch {}
  }, [tabs, activeId]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const patient = tabs.find(t => t.patient_id === activeId) ?? null;
  return <PatientContext.Provider value={{ patient, tabs, switching, open, refresh, close, closeTab, markDirty, markClean }}>{children}</PatientContext.Provider>;
}
