// Answers /api/* calls from the in-memory sample data when the app is built with NEXT_PUBLIC_DEMO=1.
// It mirrors the real API's shapes and permission checks, but every write is refused: the demo is view-only.
import { ApiError, session } from "../api";
import type { Perm, SessionUser } from "../types";
import { buildDemo, DEMO_USERS, type DemoDb } from "./data";
import rolePermissions from "./permissions.json";

export const DEMO_WRITE_MESSAGE = "Demo mode: this is a read-only preview, so changes aren't saved.";

let db: DemoDb | null = null;
const getDb = () => (db ??= buildDemo(Date.now()));

const permsForRoles = (roles: readonly string[]): Perm[] =>
  [...new Set(roles.flatMap(r => (rolePermissions as Record<string, string[]>)[r] ?? []))] as Perm[];

const currentUser = (): SessionUser | null => {
  const raw = session.getUserRaw();
  try { return raw ? (JSON.parse(raw) as SessionUser) : null; } catch { return null; }
};

/** Permission required for each readable endpoint (same keys as server/permissions.js). */
const READ_PERMS: [RegExp, Perm][] = [
  [/^\/api\/patients$/, "patients.view"],
  [/^\/api\/patients\/[^/]+$/, "patients.view"],
  [/^\/api\/patients\/[^/]+\/(timeline|problems|outcomes|investigations|referrals|care-plans|treatment-sessions|programmes|discharge|reviews|progress)$/, "clinical.read"],
  [/^\/api\/patients\/[^/]+\/(alerts|privacy|portal-links)$/, "patients.view"],
  [/^\/api\/alerts\/active$/, "clinical.read"],
  [/^\/api\/appointments\/[^/]+\/history$/, "appointments.read"],
  [/^\/api\/system\/health$/, "users.manage"],
  [/^\/api\/queue$/, "appointments.read"],
  [/^\/api\/calendar-blocks$/, "appointments.read"],
  [/^\/api\/document-templates$/, "clinical.read"],
  [/^\/api\/patient-merges(\/candidates|\/compare)?$/, "patients.merge"],
  [/^\/api\/patients\/[^/]+\/allergies$/, "allergies.read"],
  [/^\/api\/patients\/[^/]+\/medication-reconciliation$/, "medrec.read"],
  [/^\/api\/patients\/[^/]+\/billing$/, "billing.read"],
  [/^\/api\/patients\/[^/]+\/billable$/, "billing.write"],
  [/^\/api\/billing\/catalog$/, "billing.write"],
  [/^\/api\/patients\/[^/]+\/documents$/, "documents.read"],
  [/^\/api\/pharmacy\/stock$/, "pharmacy.read"],
  [/^\/api\/pharmacy\/adjustments$/, "pharmacy.read"],
  [/^\/api\/treatment-master$/, "treatments.read"],
  [/^\/api\/reception\/followups$/, "appointments.read"],
  [/^\/api\/audit$/, "audit.read"],
  [/^\/api\/stats\/patients$/, "patients.view"],
  [/^\/api\/billing\/invoices$/, "billing.read"],
  [/^\/api\/providers$/, "appointments.write"],
  [/^\/api\/(rooms|therapists|programmes)$/, "patients.view"],
  [/^\/api\/resource-blocks$/, "appointments.read"],
  [/^\/api\/locations$/, "patients.view"],
  [/^\/api\/therapy-schedule$/, "appointments.read"],
  [/^\/api\/appointments$/, "appointments.read"],
  [/^\/api\/pharmacy\/queue$/, "pharmacy.write"],
  [/^\/api\/users$/, "users.manage"],
  [/^\/api\/billing\/[^/]+\/receipts$/, "billing.read"],
  [/^\/api\/patients\/[^/]+\/deposits$/, "billing.read"],
  [/^\/api\/refund-requests$/, "billing.read"],
  [/^\/api\/finance\/daily$/, "billing.read"],
  [/^\/api\/finance\/summary$/, "reports.read"],
  [/^\/api\/finance\/ageing$/, "reports.read"],
  [/^\/api\/(assessment-scales|settings\/reviews)$/, "clinical.read"],
  [/^\/api\/reviews\/due$/, "appointments.read"],
  [/^\/api\/reports\/kpis$/, "reports.read"],
  [/^\/api\/(suppliers|purchases|purchase-orders|reports\/pharmacy)$/, "pharmacy.read"],
];

const DEMO_LOCATION = { id: "demo-location", name: "Ayush Montenegro", code: "ME" };

const delay =(ms: number) => new Promise(r => setTimeout(r, ms));

export async function demoRequest<T>(path: string, method: string, body: unknown): Promise<T> {
  await delay(90); // a touch of latency so loading states look natural
  const url = new URL(path, "http://demo.local");
  const route = url.pathname;

  if (route === "/api/health") return { ok: true, database: "demo", serverTime: new Date().toISOString() } as T;

  if (route === "/api/auth/login" && method === "POST") {
    const { username } = (body ?? {}) as { username?: string };
    const u = DEMO_USERS.find(d => d.username === String(username ?? "").trim().toLowerCase());
    if (!u) throw new ApiError("Invalid credentials", 401);
    const user: SessionUser = { id: `demo-${u.username}`, username: u.username, name: u.name, roles: [...u.roles], permissions: permsForRoles(u.roles), location: DEMO_LOCATION, locations: [DEMO_LOCATION] };
    return { token: "demo-token", expiresAt: new Date(Date.now() + 8 * 3_600_000).toISOString(), user } as T;
  }
  if (route === "/api/auth/logout") return { ok: true } as T;

  const user = currentUser();
  if (!user || !session.getToken()) throw new ApiError("Authentication required", 401);
  if (route === "/api/me") return user as T;
  if (route === "/api/locations") return [{ location_id: DEMO_LOCATION.id, name: DEMO_LOCATION.name, code: DEMO_LOCATION.code, address: null, country: "Montenegro", is_default: true, active: true, staff: 0 }] as T;

  if (method !== "GET") throw new ApiError(DEMO_WRITE_MESSAGE, 400);

  const rule = READ_PERMS.find(([re]) => re.test(route));
  if (!rule) throw new ApiError("API route not found", 404);
  if (!user.permissions.includes(rule[1])) throw new ApiError("Insufficient permission", 403);

  const d = getDb();
  const can = (p: Perm) => user.permissions.includes(p);

  if (route === "/api/patients") {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    return d.summaries.filter(p => !q || [p.uhid, p.name, p.phone ?? ""].some(v => v.toLowerCase().includes(q))).slice(0, 100) as T;
  }
  if (["/api/providers", "/api/pharmacy/queue", "/api/pharmacy/adjustments", "/api/rooms", "/api/therapists", "/api/therapy-schedule", "/api/resource-blocks", "/api/programmes"].includes(route)) return [] as T;
  if (route === "/api/calendar-blocks") return [] as T;
  if (route === "/api/document-templates") return {} as T;
  if (route === "/api/departments") return [] as T;
  if (route === "/api/appointments") {
    const from = new Date(url.searchParams.get("from") ?? 0).getTime(), to = new Date(url.searchParams.get("to") ?? 0).getTime();
    return d.followups.filter(a => { const t = new Date(a.appointment_at).getTime(); return t >= from && t < to; })
      .map((a, i) => ({ ...a, appointment_id: a.appointment_id ?? `demo-${i}`, duration_minutes: 30, status: "SCHEDULED", provider_user: null, provider_name: null })) as T;
  }
  if (route === "/api/stats/patients") {
    const counts = new Map<string, number>();
    for (const p of d.summaries) {
      const k = new Date(p.registered_at);
      const key = `${k.getFullYear()}-${String(k.getMonth() + 1).padStart(2, "0")}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return { total: d.summaries.length, months: [...counts].sort().map(([month, n]) => ({ month, n })) } as T;
  }
  if (route === "/api/pharmacy/stock") return d.stock as T;
  if (route === "/api/treatment-master") return d.treatments as T;
  if (route === "/api/audit") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase(), act = url.searchParams.get("action") ?? "";
    return d.audit.filter(a => (!act || a.action === act) && (!q || `${a.action} ${a.table_name ?? ""} ${a.record_id ?? ""}`.toLowerCase().includes(q))) as T;
  }
  if (route === "/api/billing/invoices") {
    const status = url.searchParams.get("status") ?? "", q = (url.searchParams.get("q") ?? "").toLowerCase();
    const invoices = d.summaries.flatMap(p => (d.billing[p.patient_id] ?? []).map(b => ({ ...b, account_date: (b as { account_date?: string }).account_date ?? new Date().toISOString().slice(0, 10), payer_type: null, patient_id: p.patient_id, name: p.name, uhid: p.uhid })))
      .filter(i => (!status || i.status === status) && (!q || `${i.invoice_number} ${i.name} ${i.uhid}`.toLowerCase().includes(q)));
    const all = d.summaries.flatMap(p => d.billing[p.patient_id] ?? []);
    const open = all.filter(b => b.status === "OPEN");
    const sum = (xs: { total: number | string }[]) => xs.reduce((n, b) => n + Number(b.total), 0);
    return { summary: { open_count: open.length, open_total: sum(open), invoiced_month: sum(all.filter(b => b.status !== "VOID")), paid_month: sum(all.filter(b => b.status === "PAID")) }, invoices } as T;
  }
  if (route === "/api/users") return d.users as T;
  if (/^\/api\/billing\/[^/]+\/receipts$/.test(route) || route === "/api/refund-requests" || route === "/api/assessment-scales" || route === "/api/reviews/due") return [] as T;
  if (/^\/api\/patients\/[^/]+\/deposits$/.test(route)) return { balance: 0, pendingReturns: 0, entries: [] } as T;
  if (route === "/api/system/health") {
    return { checkedAt: new Date().toISOString(), api: { uptimeSeconds: 86400 * 3, node: "demo", memoryMb: 90, env: "demo" }, database: { version: "16", bytes: 14_000_000 },
      migrations: { count: 23, latest: "023_system_errors.sql", applied_at: null }, storage: { files: 0, bytes: 0 }, backups: null, sessions: { active: 1 },
      outbox: { pending: 0, dead: 0 }, errors: { day: 0, week: 0, web_day: 0, recent: [] } } as T;
  }
  if (route === "/api/alerts/active" || /^\/api\/appointments\/[^/]+\/history$/.test(route)) return [] as T;
  if (route === "/api/patients/possible-duplicates") return [] as T;
  if (route === "/api/queue") return { serverTime: new Date().toISOString(), appointments: [] } as T;
  if (route === "/api/patient-merges/candidates") return [] as T;
  if (route === "/api/patient-merges") return { requests: [], labels: {} } as T;
  if (route === "/api/patient-merges/compare") throw new ApiError(DEMO_WRITE_MESSAGE, 400);
  if (route === "/api/settings/reviews")return { weeks: [2, 4, 12] } as T;
  if (route === "/api/suppliers" || route === "/api/purchases" || route === "/api/purchase-orders") return [] as T;
  if (route === "/api/reports/pharmacy") {
    return {
      from: url.searchParams.get("from"), to: url.searchParams.get("to"),
      stock: { batches: d.stock.length, medicines: d.stock.length, cost_value: 0, sale_value: d.stock.reduce((n, s) => n + Number(s.quantity) * Number(s.sale_price ?? 0), 0), low: d.stock.filter(s => s.low_stock).length, expired: 0, expiring_90: 0, expired_value: 0 },
      purchases: { purchases: 0, total: 0, bySupplier: [] }, dispensed: { prescriptions: 0, units: 0, sale_value: 0, cost_value: 0, margin: 0 }, top: [], slow: [], expiring: [],
    } as T;
  }
  if (route === "/api/reports/kpis") {
    return {
      from: url.searchParams.get("from"), to: url.searchParams.get("to"), workingDays: 0, hoursPerDay: 8,
      appointments: { total: d.followups.length, attended: 0, noShow: 0, cancelled: 0, scheduled: d.followups.length, attendanceRate: null },
      sessions: { completed: 0, missed: 0, planned: 0, cancelled: 0, patients: 0 }, newPatients: d.summaries.length, days: [],
      revenue: { invoiced: 0, received: 0 },
      programmes: { sales: [], sold: 0, revenue: 0, running: 0, completed: 0, cancelled: 0, active: 0, sessionsDone: 0, sessionsMissed: 0, sessionsTotal: 0, attendanceRate: null },
      pharmacy: { prescriptions: 0, units: 0, value: 0, invoiced: 0 }, outstanding: { invoices: 0, owed: 0, overdue: 0 }, therapists: [], rooms: [], outcomes: [],
    } as T;
  }
  if (route === "/api/finance/daily") {
    const zero = { payments: 0, refunds: 0 };
    return { date: url.searchParams.get("date"), receipts: [], totals: { payments: 0, refunds: 0, net: 0, byMethod: { CASH: zero, CARD: zero, BANK: zero, OTHER: zero } } } as T;
  }
  if (route === "/api/finance/ageing") {
    const buckets = [["0-30", "0–30 days"], ["31-60", "31–60 days"], ["61-90", "61–90 days"], ["90+", "Over 90 days"]].map(([key, label]) => ({ key, label, count: 0, amount: 0 }));
    return { buckets, invoices: [], total: 0, overdue: 0 } as T;
  }
  if (route === "/api/finance/summary") {
    const all = d.summaries.flatMap(p => d.billing[p.patient_id] ?? []).filter(b => b.status !== "VOID");
    const sum = (xs: typeof all) => xs.reduce((n, b) => n + Number(b.total), 0);
    const invoiced = sum(all), received = sum(all.filter(b => b.status === "PAID"));
    return {
      from: url.searchParams.get("from"), to: url.searchParams.get("to"), invoices: all.length, invoiced, discounts: 0, tax: 0, received, refunded: 0, refund_count: 0, net: received,
      owed: { invoices: all.filter(b => b.status === "OPEN").length, owed: invoiced - received }, categories: [{ category: "Treatment", amount: invoiced, quantity: all.length }], months: [], methods: [],
    } as T;
  }
  if (route === "/api/billing/catalog") {
    return { treatments: d.treatments.map(t => ({ name: t.name, category: t.category, rate: t.rate ?? null })), medicines: d.stock.map(s => ({ name: s.medicine_name, rate: s.sale_price ?? null })) } as T;
  }
  if (route === "/api/reception/followups") {
    const days = Math.min(Number(url.searchParams.get("days") ?? 30), 365);
    const end = Date.now() + days * 86_400_000;
    return d.followups.filter(a => new Date(a.appointment_at).getTime() <= end) as T;
  }

  const m = /^\/api\/patients\/([^/]+)(?:\/([a-z-]+))?$/.exec(route)!;
  const id = m[1], sub = m[2];
  const patient = d.patients.find(p => p.patient_id === id || p.uhid === id);
  if (!patient) throw new ApiError("Patient not found", 404);
  const pid = patient.patient_id;

  switch (sub) {
    case undefined: // chart sections are filtered by permission, exactly like the real API
      return {
        ...patient,
        allergies: can("allergies.read") ? d.allergies[pid] : [],
        clinicalRecords: can("clinical.read") ? patient.clinicalRecords : [],
        prescriptions: can("prescriptions.read") ? patient.prescriptions : [],
        letters: can("clinical.read") ? patient.letters : [],
        discharges: can("clinical.read") ? patient.discharges : [],
        appointments: can("appointments.read") ? patient.appointments : [],
      } as T;
    case "timeline": return d.timeline[pid] as T;
    case "problems": return d.problems[pid] as T;
    case "allergies": return d.allergies[pid] as T;
    case "medication-reconciliation": return d.medrec[pid] as T;
    case "outcomes": return d.outcomes[pid] as T;
    case "investigations": return d.investigations[pid] as T;
    case "referrals": return d.referrals[pid] as T;
    case "care-plans": return d.carePlans[pid] as T;
    case "treatment-sessions": return d.sessions[pid] as T;
    case "programmes": case "reviews": case "progress": case "alerts": case "portal-links": return [] as T;
    case "privacy": return { patient_id: pid, contact_email: true, contact_sms: true, contact_phone: true, reminders: true, marketing: false, share_with_gp: false, research: false, photos: false, notes: null, updated_at: null, recorded: false } as T;
    case "documents": return d.documents[pid] as T;
    case "billing": {
      // One summary line per sample invoice, so Details and Print have something to show.
      const accounts = d.billing[pid] ?? [];
      return { accounts: accounts.map(a => ({ ...a, subtotal: a.total, discount: 0, tax: 0 })), items: accounts.map(a => ({ id: `${a.id}-i1`, account_id: a.id, description: "Consultation and therapy", category: "Treatment", quantity: 1, unit_price: a.total, amount: a.total })) } as T;
    }
    case "billable": {
      // Sample "since the last invoice": the patient's recorded therapy sessions and one dispensed medicine.
      const t = d.treatments.find(x => x.category === "Panchakarma");
      const m = d.stock[0];
      return { since: null, sessions: t ? [{ name: t.name, category: t.category, rate: t.rate ?? null, quantity: (d.sessions[pid] ?? []).length || 1 }] : [], medicines: m ? [{ name: m.medicine_name, rate: m.sale_price ?? null, quantity: 1 }] : [] } as T;
    }
    case "discharge": return d.discharge[pid] as T;
    default: throw new ApiError("API route not found", 404);
  }
}
