"use client";
// Patient portal (no staff login). The private link is /portal#<token>: the part after # never reaches a server log or
// another site. The patient sees their appointments, prescriptions, allergies, invoices and planned reviews, and can
// change how the clinic may contact them.
import Image from "next/image";
import { useEffect, useState } from "react";
import { Lock, TriangleAlert } from "lucide-react";
import { fmtDate, fmtDateTime, money, setBillingCurrency } from "@/lib/format";
import { Button, Card, Empty, Pill } from "@/components/ui";

interface Prefs { contact_email: boolean; contact_sms: boolean; contact_phone: boolean; reminders: boolean; marketing: boolean; share_with_gp: boolean; research: boolean; photos: boolean; notes: string | null; updated_at: string | null; updated_via: string | null }
interface Medicine { medicine_name: string; form: string | null; dose: string | null; route: string | null; frequency: string | null; duration: string | null; timing: string | null; anupana: string | null; instructions: string | null }
interface Therapy { treatment_name: string; frequency: string | null; duration: string | null; instructions: string | null; precautions: string | null }
interface PortalData {
  expiresAt: string; currency: string;
  clinic: { name: string; address: string | null; country: string | null } | null;
  patient: { name: string; uhid: string; dob: string | null; phone: string | null; email: string | null };
  appointments: { upcoming: { appointment_at: string; duration_minutes: number; type: string | null; doctor: string | null; location: string | null }[]; past: { appointment_at: string; type: string | null; doctor: string | null }[] };
  prescriptions: { number: string; date: string; doctor: string | null; diet: string | null; medicines: Medicine[]; therapies: Therapy[] }[];
  allergies: { allergen: string; reaction: string | null; severity: string | null }[];
  invoices: { invoice_number: string; account_date: string; status: string; total: number; paid: number; balance: number }[];
  reviews: { label: string; due_date: string }[];
  privacy: Prefs;
}

const PREFS: [keyof Prefs, string, string][] = [
  ["contact_phone", "Phone calls", "About your appointments and care"],
  ["contact_sms", "SMS / WhatsApp", "About your appointments and care"],
  ["contact_email", "Email", "About your appointments and care"],
  ["reminders", "Appointment reminders", "A reminder before each visit"],
  ["share_with_gp", "Share with my GP / other doctors", "Letters and results sent to your own doctor"],
  ["marketing", "News and offers", "Retreats, events and newsletters"],
  ["research", "Anonymised research", "Your data without your name, for audits and studies"],
  ["photos", "Photos", "Clinical photos taken for your record"],
];

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", referrerPolicy: "no-referrer" });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data as { error?: string } | null)?.error || "The clinic's system could not be reached. Please try again later.");
  return data as T;
}

export default function PortalPage() {
  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const tok = window.location.hash.replace(/^#/, "");
      setToken(tok);
      if (!tok) { setError("Open the link the clinic sent you. It is private to you."); return; }
      post<PortalData>("/api/portal/view", { token: tok })
        .then(d => { setBillingCurrency(d.currency); setData(d); })
        .catch(e => setError(e instanceof Error ? e.message : "Something went wrong"));
    }, 0);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="min-h-screen bg-panel">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-5 py-4">
          <Image src="/logo.png" alt="" width={40} height={40} className="h-10 w-10 rounded-xl object-contain" priority />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-ink">{data?.clinic?.name ?? "Ayush Ayurveda & Yoga Therapy Centre"}</div>
            <div className="text-xs text-muted">Your clinic record</div>
          </div>
          <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex"><Lock size={14} aria-hidden /> Private link</span>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-6">
        {error ? (
          <Card><div className="flex items-start gap-3 py-2"><TriangleAlert className="mt-0.5 shrink-0 text-warn" size={20} aria-hidden /><div><div className="font-semibold text-ink">This page cannot be shown</div><p className="m-0 mt-1 text-sm text-ink-2">{error}</p></div></div></Card>
        ) : !data ? <Card><Empty>Loading your record…</Empty></Card> : <Portal d={data} token={token!} />}
        <p className="mt-6 text-center text-xs text-muted">Keep this link to yourself. If something here is wrong, please tell the clinic. This page is for information; follow your doctor&rsquo;s instructions.</p>
      </main>
    </div>
  );
}

function Portal({ d, token }: { d: PortalData; token: string }) {
  return (
    <>
      <div className="mb-5">
        <h1 className="m-0 text-2xl font-semibold tracking-tight text-ink">Hello, {d.patient.name}</h1>
        <p className="m-0 mt-1 text-sm text-muted">Patient number {d.patient.uhid}{d.patient.dob ? ` · born ${fmtDate(d.patient.dob)}` : ""} · this link works until {fmtDateTime(d.expiresAt)}</p>
      </div>

      {!!d.allergies.length && (
        <div className="mb-5 rounded-2xl bg-danger-soft p-4 text-danger">
          <div className="font-semibold">Allergies recorded</div>
          <div className="mt-1 text-sm">{d.allergies.map(a => `${a.allergen}${a.reaction ? ` (${a.reaction})` : ""}`).join(" · ")}</div>
        </div>
      )}

      <Card title="Your appointments">
        {!d.appointments.upcoming.length ? <Empty>No upcoming appointments. Contact the clinic to book.</Empty> : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {d.appointments.upcoming.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                <span className="font-semibold text-ink">{fmtDateTime(a.appointment_at)}</span>
                <span className="text-sm text-ink-2">{(a.type ?? "Visit").toLowerCase()} · {a.duration_minutes} min{a.doctor ? ` · ${a.doctor}` : ""}{a.location ? ` · ${a.location}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
        {!!d.reviews.length && (
          <div className="mt-3 rounded-xl bg-subtle px-4 py-3 text-sm text-ink-2">
            <span className="font-medium text-ink">Planned progress reviews: </span>
            {d.reviews.map(r => `${r.label} (${fmtDate(r.due_date)})`).join(" · ")}
          </div>
        )}
        {!!d.appointments.past.length && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-ink-2">Past visits ({d.appointments.past.length})</summary>
            <ul className="m-0 mt-2 list-none p-0 text-ink-2">
              {d.appointments.past.map((a, i) => <li key={i} className="py-1">{fmtDateTime(a.appointment_at)} · {(a.type ?? "Visit").toLowerCase()}{a.doctor ? ` · ${a.doctor}` : ""}</li>)}
            </ul>
          </details>
        )}
      </Card>

      <Card title="Your prescriptions">
        {!d.prescriptions.length ? <Empty>No prescriptions yet.</Empty> : d.prescriptions.map(p => (
          <div key={p.number} className="mb-4 rounded-xl border border-line p-4 last:mb-0">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold text-ink">{fmtDate(p.date)}</span><span className="text-muted">{p.number}{p.doctor ? ` · ${p.doctor}` : ""}</span></div>
            {p.medicines.map((m, i) => (
              <div key={i} className="border-t border-line py-2 text-sm first:border-t-0">
                <div className="font-medium text-ink">{m.medicine_name}{m.form ? ` · ${m.form}` : ""}</div>
                <div className="text-ink-2">{[m.dose, m.frequency, m.timing, m.anupana ? `with ${m.anupana}` : null, m.duration ? `for ${m.duration}` : null].filter(Boolean).join(" · ")}</div>
                {m.instructions && <div className="text-xs text-muted">{m.instructions}</div>}
              </div>
            ))}
            {p.therapies.map((t, i) => (
              <div key={`t${i}`} className="border-t border-line py-2 text-sm">
                <div className="font-medium text-ink">{t.treatment_name} <Pill tone="lavender">Therapy</Pill></div>
                <div className="text-ink-2">{[t.frequency, t.duration].filter(Boolean).join(" · ")}</div>
                {(t.instructions || t.precautions) && <div className="text-xs text-muted">{[t.instructions, t.precautions].filter(Boolean).join(" · ")}</div>}
              </div>
            ))}
            {p.diet && <div className="mt-2 rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2"><span className="font-medium text-ink">Diet: </span>{p.diet}</div>}
          </div>
        ))}
      </Card>

      <Card title="Your invoices">
        {!d.invoices.length ? <Empty>No invoices.</Empty> : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {d.invoices.map(i => (
              <li key={i.invoice_number} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="min-w-28 font-medium text-ink">{i.invoice_number}</span>
                <span className="text-muted">{fmtDate(i.account_date)}</span>
                <span className="ml-auto font-medium text-ink">{money(i.total)}</span>
                <Pill tone={i.balance > 0 ? "amber" : i.status === "PAID" ? "green" : "gray"}>{i.balance > 0 ? `${money(i.balance)} to pay` : i.status === "PAID" ? "Paid" : i.status.toLowerCase()}</Pill>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <PrivacyForm initial={d.privacy} token={token} />
    </>
  );
}

function PrivacyForm({ initial, token }: { initial: Prefs; token: string }) {
  const [f, setF] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved" | string>("idle");
  async function save() {
    setState("saving");
    try {
      const r = await post<Prefs>("/api/portal/privacy", { token, privacy: {
        contactEmail: f.contact_email, contactSms: f.contact_sms, contactPhone: f.contact_phone, reminders: f.reminders, marketing: f.marketing,
        shareWithGp: f.share_with_gp, research: f.research, photos: f.photos, notes: f.notes ?? "" } });
      setF(r);
      setState("saved");
    } catch (e) {
      setState(e instanceof Error ? e.message : "Could not save");
    }
  }
  return (
    <Card title="How we may contact you and use your data">
      <p className="m-0 mb-3 text-sm text-ink-2">Choose what you agree to. You can change this at any time; the clinic sees your choices straight away.</p>
      <div className="mb-3 divide-y divide-line rounded-xl border border-line">
        {PREFS.map(([k, label, hint]) => (
          <label key={k} className="flex cursor-pointer items-center gap-3 px-3 py-3">
            <input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" checked={!!f[k]} onChange={e => { setF(s => ({ ...s, [k]: e.target.checked })); setState("idle"); }} />
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-ink">{label}</span><span className="block text-xs text-muted">{hint}</span></span>
            <Pill tone={f[k] ? "green" : "gray"}>{f[k] ? "Yes" : "No"}</Pill>
          </label>
        ))}
      </div>
      <label className="mb-3 block">
        <span className="mb-1.5 block text-sm font-medium text-ink-2">Anything else (e.g. call only after 17:00)</span>
        <textarea value={f.notes ?? ""} maxLength={1000} onChange={e => { setF(s => ({ ...s, notes: e.target.value })); setState("idle"); }}
          className="min-h-20 w-full rounded-xl border border-line-strong bg-white px-3.5 py-2.5 text-sm text-ink outline-none focus:border-brand" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={save} disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save my choices"}</Button>
        {state === "saved" ? <span className="text-sm text-good">Saved. Thank you.</span>
          : state !== "idle" && state !== "saving" ? <span className="text-sm text-danger">{state}</span>
          : f.updated_at ? <span className="text-xs text-muted">Last changed {fmtDateTime(f.updated_at)}</span> : null}
      </div>
    </Card>
  );
}
