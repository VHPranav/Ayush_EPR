// Sidebar pinned open, remembered per browser. Unpinned (the default) it is an icon rail that opens while the
// pointer is over it. Read through useSyncExternalStore so the server render and first client render agree.
const KEY = "AYUSH_SIDEBAR_PINNED";
const listeners = new Set<() => void>();

export const sidebarPref = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
  get: () => {
    try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
  },
  getServer: () => false,
  toggle() {
    try { localStorage.setItem(KEY, sidebarPref.get() ? "0" : "1"); } catch {}
    listeners.forEach(l => l());
  },
};

// Patient list panel (left of the content) hidden/shown, remembered per browser. Shown by default.
const PANEL_KEY = "AYUSH_PATIENT_PANEL_HIDDEN";
const panelListeners = new Set<() => void>();
export const patientPanelPref = {
  subscribe(l: () => void) {
    panelListeners.add(l);
    return () => { panelListeners.delete(l); };
  },
  /** True when the panel is hidden. */
  get: () => {
    try { return localStorage.getItem(PANEL_KEY) === "1"; } catch { return false; }
  },
  getServer: () => false,
  set(hidden: boolean) {
    try { localStorage.setItem(PANEL_KEY, hidden ? "1" : "0"); } catch {}
    panelListeners.forEach(l => l());
  },
};
