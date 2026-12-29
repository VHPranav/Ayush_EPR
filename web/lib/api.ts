/** Static demo build: no server. `NEXT_PUBLIC_DEMO` is inlined at build time, so real builds carry none of the demo code. */
export const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

const TOKEN_KEY = "AYUSH_TOKEN";
const USER_KEY = "AYUSH_USER";
export const PATIENT_KEY = "AYUSH_PATIENT";
/** Ids of the open patient tabs (see lib/patient.tsx). */
export const PATIENT_TABS_KEY = "AYUSH_PATIENT_TABS";
/** The patient last closed in this browser tab ({ id, name, uhid }), offered again on a page that needs a patient. */
export const LAST_CLOSED_KEY = "AYUSH_LAST_CLOSED";
/** Set when a session ends on its own (expiry, deactivation): holds the page the user was on, so login can explain and return there. */
export const EXPIRED_KEY = "AYUSH_EXPIRED";
/** Set when a page is opened in a tab that is not signed in (a typed URL, a link, a new tab): login returns there. */
export const RETURN_KEY = "AYUSH_RETURN";
/** A page inside the EPR that login may send the user back to (not login itself, not another site). */
export const safeReturn = (p: string | null | undefined) =>
  !!p && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") && p !== "/" && !/^\/login(\/|\?|$)/.test(p);

export class ApiError extends Error {
  constructor(message: string, public status: number, public data?: unknown) {
    super(message);
  }
}

function read(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

export const session = {
  getToken: () => read(TOKEN_KEY) ?? "",
  /** Raw stored user JSON (a stable string, so it can back useSyncExternalStore). Null when signed out. */
  getUserRaw: () => (read(TOKEN_KEY) ? read(USER_KEY) : null),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  save(token: string, user: unknown) {
    try {
      sessionStorage.removeItem(PATIENT_KEY); // a new sign-in must never inherit the previous user's open patients
      sessionStorage.removeItem(PATIENT_TABS_KEY);
      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {}
    emit();
  },
  /** Replaces the stored user (e.g. after switching location) without closing the open patients. */
  updateUser(user: unknown) {
    try { sessionStorage.setItem(USER_KEY, JSON.stringify(user)); } catch {}
    emit();
  },
  clear() {
    try { sessionStorage.clear(); } catch {}
    emit();
  },
};

// Fired on any 401 from an authenticated call so the app shell can send the user to /login.
export const UNAUTHORIZED_EVENT = "ayush:unauthorized";
/** Fired with the 403 body when a record from another location needs a reason before it opens. */
export const CROSS_LOCATION_EVENT = "ayush:cross-location";
/** Sent after any change saved through api() (not a read), with { path } as detail: lets the visit bar look again at where the visit stands and the open chart catch up. */
export const DATA_CHANGED_EVENT = "ayush:data-changed";

function authHeaders(): Record<string, string> {
  const t = session.getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function parse<T>(r: Response): Promise<T> {
  const currency = r.headers.get("X-Clinic-Currency");
  if (currency) sessionStorage.setItem("ayush.billingCurrency",currency);
  let data: unknown = {};
  try { data = await r.json(); } catch {}
  if (!r.ok) {
    if (r.status === 401 && session.getToken()) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    // A patient from another location whose record needs a reason first: the shell asks for it (CrossLocationGate).
    if (r.status === 403 && (data as { code?: string })?.code === "REASON_REQUIRED") window.dispatchEvent(new CustomEvent(CROSS_LOCATION_EVENT, { detail: data }));
    throw new ApiError((data as { error?: string })?.error || "Request failed", r.status, data);
  }
  return data as T;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  if (DEMO) {
    const { demoRequest } = await import("./demo/handler");
    try {
      return await demoRequest<T>(path, opts.method ?? (opts.body !== undefined ? "POST" : "GET"), opts.body);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && session.getToken()) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
      throw e;
    }
  }
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  const r = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const out = await parse<T>(r);
  if (method !== "GET" && !path.startsWith("/api/auth/") && !path.startsWith("/api/audit/")) window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { path } }));
  return out;
}

export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  if (DEMO) throw new ApiError("Demo mode: uploads are disabled in this read-only preview.", 400);
  const r = await fetch(path, { method: "POST", headers: authHeaders(), body: form });
  return parse<T>(r);
}

// Downloads need the Bearer token, so a plain <a href> cannot be used; fetch the blob instead.
export async function download(path: string, fileName: string) {
  if (DEMO) throw new ApiError("Demo mode: downloads are disabled in this read-only preview.", 400);
  const r = await fetch(path, { headers: authHeaders() });
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(r.status === 404 ? "File not found" : "Download failed", r.status);
  }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Fetches an authenticated file for on-screen viewing and returns an object URL (revoke it when done). */
export async function viewUrl(path: string): Promise<string> {
  if (DEMO) throw new ApiError("Demo mode: previews are disabled in this read-only preview.", 400);
  const r = await fetch(path, { headers: authHeaders() });
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(r.status === 404 ? "File not found" : "Could not open the file", r.status);
  }
  return URL.createObjectURL(await r.blob());
}

/** POSTs JSON to an endpoint that answers with a file (e.g. a generated PDF) and returns an object URL (revoke it when done). */
export async function postForFile(path: string, body: unknown): Promise<string> {
  if (DEMO) throw new ApiError("Demo mode: documents cannot be generated in this read-only preview.", 400);
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(body) });
  if (!r.ok) await parse(r); // throws with the server's message
  return URL.createObjectURL(await r.blob());
}

/** Server/database health for the login page. The static demo has no server, so it is always "up". */
export async function checkHealth(): Promise<"online" | "db-down" | "offline"> {
  if (DEMO) return "online";
  try {
    const d = await fetch("/api/health").then(r => r.json());
    return d.ok ? "online" : "db-down";
  } catch {
    return "offline";
  }
}
