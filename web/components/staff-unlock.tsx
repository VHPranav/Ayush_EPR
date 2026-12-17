"use client";

import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { Button, Modal } from "@/components/ui";

/** Staff password gate: the signed-in user's password, checked by the API, before leaving patient (tablet) mode. */
export function StaffUnlock({ open, username, purpose, onClose, onUnlocked, children }: {
  open: boolean; username: string; purpose: string; onClose: () => void; onUnlocked: () => void; children?: ReactNode;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await api("/api/auth/verify-password", { body: { password } });
      setPassword("");
      onUnlocked();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => { setPassword(""); setError(""); onClose(); }}
      title="Staff only"
      description={purpose}
      footer={<>
        <Button onClick={() => { setPassword(""); setError(""); onClose(); }}>Cancel</Button>
        <Button variant="primary" onClick={confirm} disabled={busy || !password}>{busy ? "Checking…" : "Unlock"}</Button>
      </>}
    >
      {children}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-ink-2">Password for {username}</span>
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && password) confirm(); }}
          className="w-full rounded-xl border border-line-strong bg-white px-3.5 py-2.5 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring"
        />
      </label>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Modal>
  );
}
