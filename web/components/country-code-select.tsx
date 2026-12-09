"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { COUNTRY_CODES } from "@/lib/intake-form";

/** Country-code picker in the app's theme (a native <select> cannot be styled). Countries are listed A to Z. */
export function CountryCodeSelect({ value, onChange, size = "sm", ariaLabel = "Country code", className = "" }: {
  value: string; onChange: (code: string) => void; size?: "sm" | "lg"; ariaLabel?: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const sorted = useMemo(() => [...COUNTRY_CODES].sort((a, b) => a.en.localeCompare(b.en)), []);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().replace(/^\+/, "");
    if (!t) return sorted;
    return sorted.filter(c => c.en.toLowerCase().includes(t) || c.me.toLowerCase().includes(t) || c.iso.toLowerCase() === t || c.code.slice(1).startsWith(t));
  }, [q, sorted]);
  const current = COUNTRY_CODES.find(c => c.code === value);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: "nearest" }); }, [active]);

  const pick = (code: string) => { onChange(code); setOpen(false); setQ(""); };
  const lg = size === "lg";

  return (
    <div ref={box} className={`relative ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => { setActive(0); setOpen(o => !o); }}
        className={`flex w-full items-center justify-between gap-2 border border-line-strong bg-white text-ink transition-colors hover:bg-subtle focus:border-brand focus:outline-none ${lg ? "rounded-2xl px-4 py-4 text-lg focus:ring-4" : "rounded-xl px-2.5 py-2.5 text-sm focus:ring-2"} focus:ring-brand-ring ${open ? "border-brand" : ""}`}
      >
        <span className="truncate font-medium">{current ? <>{current.iso} <span className="text-ink-2">{current.code}</span></> : value}</span>
        <ChevronDown size={lg ? 20 : 16} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className={`absolute left-0 z-50 mt-2 overflow-hidden rounded-2xl border border-line bg-white shadow-pop ${lg ? "w-[min(22rem,90vw)]" : "w-72"}`}>
          <div className="relative border-b border-line p-2">
            <Search size={16} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              autoFocus
              value={q}
              onChange={e => { setQ(e.target.value); setActive(0); }}
              onKeyDown={e => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive(i => Math.min(i + 1, shown.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); if (shown[active]) pick(shown[active].code); }
                else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
              }}
              placeholder="Search country or code"
              aria-label="Search country"
              className="w-full rounded-xl border border-line-strong bg-white py-2 pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring"
            />
          </div>
          <ul ref={list} role="listbox" aria-label={ariaLabel} className="max-h-64 overflow-y-auto py-1">
            {shown.length === 0 && <li className="px-4 py-3 text-sm text-muted">No match</li>}
            {shown.map((c, i) => {
              const on = c.code === value;
              return (
                <li
                  key={c.code + c.en}
                  role="option"
                  aria-selected={on}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(c.code)}
                  className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm ${i === active ? "bg-hover" : ""} ${on ? "font-semibold text-brand" : "text-ink"}`}
                >
                  <span className="w-7 shrink-0 text-xs font-semibold text-muted">{c.iso}</span>
                  <span className="min-w-0 flex-1 truncate">{c.en}</span>
                  <span className="shrink-0 tabular-nums text-ink-2">{c.code}</span>
                  {on && <Check size={15} className="shrink-0 text-brand" aria-hidden="true" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
