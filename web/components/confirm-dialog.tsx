"use client";
// In-page confirmation in place of the browser's own pop-up (window.confirm): askConfirm() can be called from any code,
// such as an API helper, and resolves true when staff press the confirm button. <ConfirmHost /> is mounted once.
import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/ui";

interface Ask { title: string; message: string; confirmLabel: string; resolve: (ok: boolean) => void }
let show: ((a: Ask) => void) | null = null;

export function askConfirm(message: string, opts: { title?: string; confirmLabel?: string } = {}): Promise<boolean> {
  // Before the host is mounted (should not happen) fall back to the browser's pop-up.
  if (!show) return Promise.resolve(window.confirm(message));
  const open = show;
  return new Promise(resolve => open({ title: opts.title ?? "Please confirm", message, confirmLabel: opts.confirmLabel ?? "Continue", resolve }));
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    show = setAsk;
    return () => { show = null; };
  }, []);
  const answer = (ok: boolean) => { ask?.resolve(ok); setAsk(null); };
  return (
    <Modal open={!!ask} onClose={() => answer(false)} title={ask?.title ?? ""} footer={<>
      <Button onClick={() => answer(false)}>Cancel</Button>
      <Button variant="primary" onClick={() => answer(true)}>{ask?.confirmLabel}</Button>
    </>}>
      <p className="m-0 whitespace-pre-line text-sm text-ink-2">{ask?.message}</p>
    </Modal>
  );
}
