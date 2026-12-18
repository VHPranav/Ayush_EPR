"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/** An optional button in the toast, e.g. Undo after a removal (U-11). The toast then stays for 10 seconds. */
export type ToastAction = { label: string; run: () => void | Promise<void> };
type Show = (message: string, opts?: { action?: ToastAction }) => void;
const ToastContext = createContext<Show>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; action?: ToastAction } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback<Show>((m, opts) => {
    setToast({ message: m, action: opts?.action });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), opts?.action ? 10000 : 2500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-50 flex items-center gap-4 rounded-lg bg-ink px-4 py-3 text-sm text-white">
          {toast.message}
          {toast.action && (
            <button type="button" className="rounded-md px-2 py-0.5 font-semibold text-white underline underline-offset-2 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              onClick={() => { const a = toast.action!; clearTimeout(timer.current); setToast(null); void a.run(); }}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </ToastContext.Provider>
  );
}
