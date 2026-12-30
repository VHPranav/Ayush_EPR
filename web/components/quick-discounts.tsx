"use client";
import { useState } from "react";
import { Button } from "@/components/ui";

/** What a discount can be given on, in the order shown; a line belongs to exactly one group. */
export const DISCOUNT_GROUPS = [
  { key: "ELIXIR", label: "Elixirs" },
  { key: "POWDER", label: "Powders" },
  { key: "PIECES", label: "Capsules and tablets" },
  { key: "OIL", label: "Oils" },
  { key: "HERBAL", label: "Malt and other herbal" },
  { key: "TREATMENT", label: "Treatments and other" },
] as const;
export type DiscountGroup = (typeof DISCOUNT_GROUPS)[number]["key"];

/** The group of an invoice line, from its herbal type (absent for lines typed by hand) and whether it is herbal. */
export function discountGroup(herbal: boolean, form: string | null | undefined): DiscountGroup {
  if (!herbal) return "TREATMENT";
  const f = (form ?? "").trim().toUpperCase().replace(/^HERBAL\s+/, "").replace(/S$/, "").replace(/[\s-]+/g, "_");
  if (f === "ELIXIR" || f === "POWDER" || f === "OIL") return f;
  if (f === "CAPSULE" || f === "TABLET" || f === "OIL_CAPSULE") return "PIECES";
  return "HERBAL";
}

/** The clinic's usual discounts; 100 % is free of charge. */
const STEPS = [10, 20, 25, 40, 100];

/** Sets the discount % of all lines of the chosen kinds in one click (elixirs and powders to begin with). */
export function QuickDiscounts({ present, onApply }: { present: DiscountGroup[]; onApply: (groups: DiscountGroup[], pct: number) => void }) {
  const [picked, setPicked] = useState<DiscountGroup[]>(["ELIXIR", "POWDER"]);
  const groups = DISCOUNT_GROUPS.filter(g => present.includes(g.key));
  const active = groups.filter(g => picked.includes(g.key)).map(g => g.key);
  if (!groups.length) return null;
  return (
    <div className="mt-3 rounded-xl bg-subtle p-3" role="group" aria-label="Quick discount">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
        <b className="text-ink">Quick discount on</b>
        {groups.map(g => (
          <label key={g.key} className="flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={picked.includes(g.key)} onChange={e => setPicked(p => (e.target.checked ? [...p, g.key] : p.filter(k => k !== g.key)))} />
            {g.label}
          </label>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {STEPS.map(p => <Button key={p} disabled={!active.length} onClick={() => onApply(active, p)}>{p === 100 ? "Free" : `${p} %`}</Button>)}
        <Button disabled={!active.length} onClick={() => onApply(active, 0)}>No discount</Button>
      </div>
      <p className="m-0 mt-2 text-xs text-muted">Changes only the ticked kinds; the other lines keep their discount. Each line can still be changed by hand.</p>
    </div>
  );
}
