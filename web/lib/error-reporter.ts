"use client";
// Sends unexpected browser errors to the server's error log (System health page), so problems staff hit are seen
// without them having to report each one. Only the message, stack and page path are sent: never form contents.
import { useEffect } from "react";
import { api, DEMO, session } from "./api";

const sent = new Set<string>();

export function reportClientError(message: string, stack?: string) {
  if (DEMO || !session.getToken()) return;
  const key = message.slice(0, 200);
  if (sent.has(key) || sent.size > 50) return; // once per message per page load
  sent.add(key);
  api("/api/client-errors", { body: { message: message.slice(0, 1000), stack: stack?.slice(0, 4000), page: window.location.pathname } }).catch(() => {});
}

export function useErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // Errors from browser extensions and cross-origin scripts carry no useful detail.
      if (!e.message || e.message === "Script error.") return;
      reportClientError(e.message, e.error instanceof Error ? e.error.stack : `${e.filename}:${e.lineno}:${e.colno}`);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      if (r?.name === "ApiError" || typeof r?.status === "number") return; // API errors are already logged by the server
      reportClientError(r instanceof Error ? r.message : String(r), r instanceof Error ? r.stack : undefined);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);
}
