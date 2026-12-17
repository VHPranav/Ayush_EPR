// Tablet lock: while the intake tablet is with a patient, the rest of the EPR stays locked on this browser (typed URLs,
// reloads and new tabs included) until a staff member enters their password. Kept in localStorage so it survives
// reloads and is shared by every tab of this browser.

const KEY = "AYUSH_TABLET_LOCK";
const EVENT = "ayush-tablet-lock";

function read(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

function write(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export const tabletLock = {
  get: read,
  getServer: () => false,
  lock: () => { if (!read()) write(true); },
  unlock: () => { if (read()) write(false); },
  subscribe(cb: () => void) {
    const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) cb(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener(EVENT, cb);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(EVENT, cb); };
  },
};
