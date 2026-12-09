"use client";
// Shown when a page fails to render. The error goes to the error log (System health) and the user can retry.
import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/lib/error-reporter";
import { Button, Card, PageHead } from "@/components/ui";

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { reportClientError(`Page failed to render: ${error.message}`, error.stack); }, [error]);
  return (
    <>
      <PageHead title="Something went wrong" subtitle="This page could not be shown. The problem has been recorded for the administrator." />
      <Card>
        <p className="m-0 mb-4 text-sm text-ink-2">Try again. If it keeps happening, note the time and what you were doing, and tell the administrator. Nothing you saved before has been lost.</p>
        <div className="flex gap-2">
          <Button variant="primary" onClick={reset}>Try again</Button>
          <Link href="/dashboard"><Button>Go to the dashboard</Button></Link>
        </div>
      </Card>
    </>
  );
}
