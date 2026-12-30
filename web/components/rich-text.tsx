"use client";
// A text box with a small formatting bar (bold, italic, underline, three letter sizes), and the read-only view of
// what was written in it. See lib/rich-text.ts for how the formatting is saved.
import { useEffect, useId, useRef, useState } from "react";
import { Bold, Italic, Underline } from "lucide-react";
import { fromSegments, segments, type Mark, type MarkStyle, type Segment } from "@/lib/rich-text";

const SIZES = [["3", "Normal letters", "text-xs"], ["5", "Large letters", "text-base"], ["6", "Extra large letters", "text-xl"]] as const;
const TAG: Partial<Record<MarkStyle, string>> = { b: "b", i: "i", u: "u" };

/** Text with its formatting, for the record pages. Keeps line breaks; ends are trimmed. */
export function StyledText({ text, marks }: { text: string; marks?: Mark[] }) {
  const lead = text.length - text.trimStart().length, body = text.trim();
  const list = marks?.length ? segments(body, marks.map(([s, e, k]) => [s - lead, e - lead, k])) : [];
  if (!list.length) return <>{body}</>;
  return <>{list.map((s, i) => {
    const has = (k: MarkStyle) => s.styles.includes(k);
    const cls = [has("b") && "font-bold text-ink", has("i") && "italic", has("u") && "underline", has("x") ? "text-[1.7em] leading-tight" : has("l") && "text-[1.3em] leading-snug"].filter(Boolean).join(" ");
    return cls ? <span key={i} className={cls}>{s.text}</span> : s.text;
  })}</>;
}

/** Writes the text into the box. A text that ends with a new line needs one more, or that last line is not shown. */
function fill(el: HTMLElement, text: string, marks: Mark[]) {
  el.replaceChildren(...segments(text, marks).map(s => {
    let node: Node = document.createTextNode(s.text);
    const wrap = (tag: string) => { const w = document.createElement(tag); w.append(node); node = w; return w; };
    for (const k of s.styles) if (TAG[k]) wrap(TAG[k]);
    if (s.styles.includes("x")) wrap("font").setAttribute("size", "6");
    else if (s.styles.includes("l")) wrap("font").setAttribute("size", "5");
    return node;
  }));
  if (text.endsWith("\n")) el.append(document.createElement("br"));
}

/** Reads the box back as plain text and marks, whatever tags the browser used. */
function read(el: HTMLElement) {
  const out: Segment[] = [];
  const newline = () => out.push({ text: "\n", styles: [] });
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const styles: MarkStyle[] = [];
      const p = node.parentElement!, css = getComputedStyle(p);
      if (Number(css.fontWeight) >= 600) styles.push("b");
      if (css.fontStyle === "italic") styles.push("i");
      for (let a: HTMLElement | null = p; a && a !== el; a = a.parentElement) if (getComputedStyle(a).textDecorationLine.includes("underline")) { styles.push("u"); break; }
      const size = Number(p.closest("font[size]")?.getAttribute("size") ?? 3);
      if (size >= 6) styles.push("x"); else if (size >= 4) styles.push("l");
      out.push({ text: (node as Text).data.replace(/\u00a0/g, " "), styles });
    } else if (node.nodeName === "BR") newline();
    else {
      const block = node !== el && /^(DIV|P|LI)$/.test(node.nodeName);
      if (block && out.length) newline();
      node.childNodes.forEach(walk);
      if (block && node.lastChild?.nodeName === "BR") out.pop(); // only holds the empty line open
    }
  };
  walk(el);
  const last = out.at(-1);
  if (last?.text.endsWith("\n")) last.text = last.text.slice(0, -1);
  return fromSegments(out);
}

export function RichField({ label, value, marks, onChange, disabled, placeholder, className = "" }: {
  label: string; value: string; marks?: Mark[]; onChange: (text: string, marks: Mark[]) => void;
  disabled?: boolean; placeholder?: string; className?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const [on, setOn] = useState({ b: false, i: false, u: false, size: "" });
  const key = JSON.stringify([value, marks ?? []]);

  // The browser owns the box while someone types; it is refilled only when the text comes from elsewhere (a draft).
  useEffect(() => {
    if (shown.current === key || !box.current) return;
    shown.current = key;
    fill(box.current, value, marks ?? []);
  }, [key, value, marks]);

  // Which buttons look pressed follows the cursor.
  useEffect(() => {
    const look = () => {
      const at = document.getSelection()?.anchorNode;
      const inside = !!at && !!box.current?.contains(at) && document.activeElement === box.current;
      const state = (c: string) => inside && document.queryCommandState(c);
      const size = Number(inside ? document.queryCommandValue("fontSize") || 3 : 0);
      const next = { b: state("bold"), i: state("italic"), u: state("underline"), size: !inside ? "" : size >= 6 ? "6" : size >= 4 ? "5" : "3" };
      setOn(o => (o.b === next.b && o.i === next.i && o.u === next.u && o.size === next.size ? o : next));
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);

  function emit() {
    const r = read(box.current!);
    shown.current = JSON.stringify([r.text, r.marks]);
    onChange(r.text, r.marks);
  }
  function run(command: string, arg?: string) {
    const el = box.current!;
    if (document.activeElement !== el) {
      // Not in the box yet: keep a selection that is already there, else go to the end of the text.
      const sel = document.getSelection();
      const range = sel?.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
      el.focus();
      if (range) { sel!.removeAllRanges(); sel!.addRange(range); }
      else { sel?.selectAllChildren(el); sel?.collapseToEnd(); }
    }
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand(command, false, arg);
    emit();
    document.dispatchEvent(new Event("selectionchange"));
  }
  const btn = (pressed: boolean) => `inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 font-semibold ${pressed ? "bg-brand text-white" : "text-ink-2 hover:bg-subtle"}`;
  const keep = (e: React.MouseEvent) => e.preventDefault(); // a click on the bar must not drop the selected text

  return (
    <div className="my-1.5 min-w-0">
      <div className="mb-1 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <span id={id} className="text-sm font-medium text-ink-2">{label}</span>
        {!disabled && (
          <span role="group" aria-label={`Formatting: ${label}`} className="flex items-center gap-0.5">
            <button type="button" title="Bold (Ctrl+B)" aria-label="Bold" aria-pressed={on.b} onMouseDown={keep} onClick={() => run("bold")} className={btn(on.b)}><Bold size={15} /></button>
            <button type="button" title="Italic (Ctrl+I)" aria-label="Italic" aria-pressed={on.i} onMouseDown={keep} onClick={() => run("italic")} className={btn(on.i)}><Italic size={15} /></button>
            <button type="button" title="Underline (Ctrl+U)" aria-label="Underline" aria-pressed={on.u} onMouseDown={keep} onClick={() => run("underline")} className={btn(on.u)}><Underline size={15} /></button>
            <span className="mx-1 h-5 w-px bg-line-strong" />
            {SIZES.map(([size, name, cls]) => (
              <button key={size} type="button" title={name} aria-label={name} aria-pressed={on.size === size} onMouseDown={keep} onClick={() => run("fontSize", size)} className={`${btn(on.size === size)} ${cls}`}>A</button>
            ))}
          </span>
        )}
      </div>
      <div
        ref={box}
        role="textbox" aria-multiline="true" aria-labelledby={id} aria-disabled={disabled || undefined}
        tabIndex={0}
        contentEditable={!disabled} suppressContentEditableWarning
        data-placeholder={value ? undefined : placeholder}
        onInput={emit}
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); document.execCommand("insertLineBreak"); } }}
        // Pasted text comes in plain: no colours, fonts or pictures from web pages and Word.
        onPaste={e => {
          e.preventDefault();
          e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
            if (i) document.execCommand("insertLineBreak");
            if (line) document.execCommand("insertText", false, line);
          });
        }}
        onDrop={e => e.preventDefault()}
        className={`rich-box w-full resize-y overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-line-strong px-3.5 py-2.5 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring ${disabled ? "cursor-not-allowed bg-subtle text-muted" : "bg-white text-ink"} ${className}`}
      />
    </div>
  );
}
