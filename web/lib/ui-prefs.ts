// Sidebar pinned open, remembered per browser. Unpinned it is an icon rail that opens while the
// pointer is over it. Read through useSyncExternalStore so the server render and first client render agree.
const KEY = "AYUSH_SIDEBAR_PINNED";
const listeners = new Set<() => void>();

// U-02: until someone pins or unpins it on this browser, the sidebar opens with labels on wide screens and stays
// an icon rail on narrower ones (following the window as it is resized).
// 1600: below it, with the patient panel and the patient card open, the labelled menu leaves the form too narrow.
const WIDE = "(min-width: 1600px)";
const wide = () => { try { return window.matchMedia(WIDE).matches; } catch { return false; } };
export const sidebarPref = {
  subscribe(l: () => void) {
    listeners.add(l);
    let mq: MediaQueryList | null = null;
    try { mq = window.matchMedia(WIDE); mq.addEventListener("change", l); } catch {}
    return () => { listeners.delete(l); mq?.removeEventListener("change", l); };
  },
  get: () => {
    try {
      const v = localStorage.getItem(KEY);
      return v === null ? wide() : v === "1";
    } catch { return false; }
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

// Sidebar groups the user has closed (U-02), remembered per browser. The snapshot is the stored text, so it stays stable.
const NAV_KEY = "AYUSH_NAV_CLOSED";
const navListeners = new Set<() => void>();
export const navGroupsPref = {
  subscribe(l: () => void) {
    navListeners.add(l);
    return () => { navListeners.delete(l); };
  },
  get: () => {
    try { return localStorage.getItem(NAV_KEY) || "[]"; } catch { return "[]"; }
  },
  getServer: () => "[]",
  toggle(section: string) {
    let list: string[] = [];
    try { list = JSON.parse(navGroupsPref.get()); } catch {}
    list = list.includes(section) ? list.filter(x => x !== section) : [...list, section];
    try { localStorage.setItem(NAV_KEY, JSON.stringify(list)); } catch {}
    navListeners.forEach(l => l());
  },
};
