"use client";
// Waiting-room screen: a full-screen view of the queue for a TV in the waiting room, opened from Waiting room →
// Waiting-room screen on a signed-in reception computer. For privacy it shows only initials and the patient number,
// never full names, and nothing clinical.
import { useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { clock, useNow, useQueue } from "@/lib/queue";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(w => w[0]!.toUpperCase() + ".").slice(0, 3).join(" ");
const shortNumber = (uhid: string) => uhid.split("/")[0];

export default function QueueDisplayPage() {
  const { user, ready, can } = useAuth();
  const router = useRouter();
  const allowed = !!user && can("appointments.read");
  const { data, error, groups } = useQueue(allowed);
  const now = useNow(15_000);

  useEffect(() => {
    if (ready && !user) router.replace("/login");
  }, [ready, user, router]);

  if (!ready || !user) return null;
  if (!allowed) return <main className="grid min-h-screen place-items-center p-8 text-lg text-muted">This screen needs a reception or clinical account.</main>;

  return (
    <main className="flex min-h-screen flex-col bg-subtle p-8 text-ink">
      <header className="mb-8 flex items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <Image src="/logo.png" alt="" width={56} height={56} className="h-14 w-14 rounded-2xl object-contain" priority />
          <div>
            <div className="text-3xl font-semibold">{user.location?.name ?? "Ayush"}</div>
            <div className="text-lg text-muted">Waiting room</div>
          </div>
        </div>
        <div className="text-5xl font-semibold tabular-nums">{now ? clock(new Date(now).toISOString()) : ""}</div>
      </header>

      {error && !data ? <div className="text-xl text-danger">The queue cannot be loaded. Please ask at reception.</div> : (
        <div className="grid flex-1 grid-cols-1 gap-8 lg:grid-cols-2">
          <section className="rounded-3xl bg-white p-8 shadow-card">
            <h1 className="m-0 mb-6 text-3xl font-semibold text-brand">Now in consultation</h1>
            {groups.consulting.length ? (
              <ul className="m-0 list-none space-y-4 p-0">
                {groups.consulting.map(a => (
                  <li key={a.appointment_id} className="flex items-baseline justify-between gap-4 rounded-2xl bg-brand-soft px-6 py-5">
                    <span className="text-4xl font-semibold">{initials(a.name)} <span className="text-2xl font-medium text-muted">{shortNumber(a.uhid)}</span></span>
                    <span className="text-2xl text-ink-2">{a.provider_name ?? ""}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-2xl text-muted">—</p>}
          </section>
          <section className="rounded-3xl bg-white p-8 shadow-card">
            <h2 className="m-0 mb-6 text-3xl font-semibold">Please wait</h2>
            {groups.waiting.length ? (
              <ol className="m-0 list-none space-y-3 p-0">
                {groups.waiting.map((a, i) => (
                  <li key={a.appointment_id} className="flex items-baseline justify-between gap-4 border-b border-line pb-3 last:border-0">
                    <span className="text-3xl font-semibold"><span className="mr-3 text-muted">{i + 1}.</span>{initials(a.name)} <span className="text-xl font-medium text-muted">{shortNumber(a.uhid)}</span></span>
                    <span className="text-xl text-muted">{a.provider_name ?? ""}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-2xl text-muted">Nobody is waiting.</p>}
          </section>
        </div>
      )}
      <footer className="mt-6 text-center text-base text-muted">Updated every 20 seconds · Ask at reception if you have been waiting long</footer>
    </main>
  );
}
