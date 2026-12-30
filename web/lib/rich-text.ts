// Bold, italic, underline and letter size in the assessment boxes. The text itself is always saved as plain text, so
// reports, letters and searches read it as before; the formatting is saved next to it (payload.textStyle) as marks:
// [start, end, style], counted in characters. Nothing is stored as HTML.
export type MarkStyle = "b" | "i" | "u" | "l" | "x"; // bold, italic, underline, large, extra large
export type Mark = [start: number, end: number, style: MarkStyle];
/** Marks per payload field, e.g. { chiefComplaints: [[0, 9, "b"]] }. */
export type TextStyle = Record<string, Mark[]>;
export interface Segment { text: string; styles: MarkStyle[] }

const STYLES = "biulx";

/** Only well-formed marks that lie inside the text. */
export function cleanMarks(text: string, marks: unknown): Mark[] {
  if (!Array.isArray(marks)) return [];
  return (marks as Mark[])
    .filter(m => Array.isArray(m) && Number.isInteger(m[0]) && Number.isInteger(m[1]) && typeof m[2] === "string" && m[2].length === 1 && STYLES.includes(m[2]))
    .map(([s, e, k]): Mark => [Math.max(0, s), Math.min(text.length, e), k])
    .filter(([s, e]) => e > s);
}

/** The text cut into pieces that each have one set of styles. */
export function segments(text: string, marks: unknown): Segment[] {
  const list = cleanMarks(text, marks);
  const cuts = [...new Set([0, text.length, ...list.flatMap(([s, e]) => [s, e])])].sort((a, b) => a - b);
  return cuts.slice(1).map((end, i) => ({
    text: text.slice(cuts[i], end),
    styles: [...new Set(list.filter(([s, e]) => s <= cuts[i] && e >= end).map(m => m[2]))],
  }));
}

/** The opposite of `segments`: the whole text and its marks, neighbours with the same style joined. */
export function fromSegments(list: Segment[]): { text: string; marks: Mark[] } {
  let text = "";
  const marks: Mark[] = [];
  for (const s of list) {
    const start = text.length;
    text += s.text;
    if (!s.text) continue;
    for (const k of s.styles) {
      const last = marks.find(m => m[2] === k && m[1] === start);
      if (last) last[1] = text.length;
      else marks.push([start, text.length, k]);
    }
  }
  return { text, marks };
}

/** Keeps marks on the right words after the text was edited in a plain box (one changed stretch). */
export function shiftMarks(before: string, after: string, marks: unknown): Mark[] {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const oldEnd = before.length - tail, newEnd = after.length - tail;
  const move = (p: number, atEnd: boolean) => (atEnd && p <= head ? p : p >= oldEnd ? p + after.length - before.length : p <= head ? p : atEnd ? newEnd : head);
  return cleanMarks(after, cleanMarks(before, marks).map(([s, e, k]): Mark => [move(s, false), move(e, true), k]));
}
