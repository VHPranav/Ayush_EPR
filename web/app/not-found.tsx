import Image from "next/image";
import Link from "next/link";

const linkBase = "inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors";

/** Any address that is not a page of the EPR (a mistyped or old link). */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-panel px-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-8 text-center shadow-xs">
        <Image src="/logo.png" alt="" width={56} height={56} className="mx-auto h-14 w-14 rounded-xl object-contain" />
        <h1 className="mt-4 text-xl font-semibold text-ink">Page not found</h1>
        <p className="mt-2 text-sm text-muted">
          There is no page at this address. The link may be mistyped or out of date. Nothing has been changed.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard" className={`${linkBase} border-brand bg-brand text-white shadow-xs hover:border-brand-hover hover:bg-brand-hover`}>Go to Dashboard</Link>
          <Link href="/reception" className={`${linkBase} border-line-strong bg-white text-ink hover:bg-subtle`}>Find a patient</Link>
        </div>
      </div>
    </main>
  );
}
