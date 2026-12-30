import test from "node:test";
import assert from "node:assert/strict";
import { cleanMarks, fromSegments, segments, shiftMarks } from "./rich-text.ts";

test("segments and fromSegments are opposites, with overlapping styles", () => {
  const text = "Knee pain\nsince May", marks = [[0, 9, "b"], [5, 15, "l"]];
  const s = segments(text, marks);
  assert.deepEqual(s.map(x => [x.text, x.styles.join("")]), [["Knee ", "b"], ["pain", "bl"], ["\nsince", "l"], [" May", ""]]);
  assert.deepEqual(fromSegments(s), { text, marks });
});

test("bad or out-of-range marks are ignored", () => {
  assert.deepEqual(cleanMarks("abc", [[0, 99, "b"], [2, 1, "b"], [0, 2, "z"], ["0", 2, "b"], null]), [[0, 3, "b"]]);
  assert.deepEqual(cleanMarks("abc", "x"), []);
  assert.deepEqual(segments("", []), []);
});

test("marks stay on their words after an edit in a plain box", () => {
  assert.deepEqual(shiftMarks("old knee pain", "old left knee pain", [[4, 8, "b"], [9, 13, "u"]]), [[9, 13, "b"], [14, 18, "u"]]);
  assert.deepEqual(shiftMarks("a bold z", "a  z", [[2, 6, "b"]]), []);
});
