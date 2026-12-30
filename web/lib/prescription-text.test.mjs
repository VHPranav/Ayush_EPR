import test from "node:test";
import assert from "node:assert/strict";
import { medicineSentence, MIX_ELIXIR, mixedLines, prescriptionItems, segText } from "./prescription-text.ts";
import { labelsFor } from "./labels.ts";

const med = (form, medicine_name, dose, more = {}) => ({ form, medicine_name, dose, timing: "3X", frequency: "3 times a day", duration: "30 days", instructions: null, anupana: null, ...more });
const elixir = med("ELIXIR", "3(1) + 27P(3) + 33", "30 ml");
const powder = (more = {}) => med("POWDER", "SD + Chandra(2) + DWNT", "1 gr", { anupana: MIX_ELIXIR.me, ...more });
const lines = (meds, lang) => mixedLines(meds).map(({ m, powders }) => medicineSentence(m, lang, powders));

test("a powder mixed with the elixir prints on the elixir's line, in both languages", () => {
  for (const meds of [[elixir, powder()], [powder(), elixir]]) {
    const me = lines(meds, "me");
    assert.equal(me.length, 1);
    assert.equal(me[0].heading, "Oralna upotreba biljnog praha/eliksira");
    assert.equal(me[0].text, "Uzeti 30 ml biljne tečnosti ( 3(1) + 27P(3) + 33 ) pomiješati sa 1 gr biljnog praha ( SD + Chandra(2) + DWNT ), 3 puta dnevno. Tokom 30 dana.");
    assert.equal(lines(meds, "en")[0].text, "Take 30 ml of herbal elixir ( 3(1) + 27P(3) + 33 ) and mix with 1 gr of herbal powder ( SD + Chandra(2) + DWNT ), 3 times a day. For 30 days.");
  }
});

test("morning and evening repeats both doses, and both instructions are kept", () => {
  const two = { timing: "2X", frequency: "am and pm" };
  const [l] = lines([{ ...elixir, ...two, instructions: "Shake." }, powder({ ...two, instructions: "Stir." })], "en");
  assert.match(l.text, /in the am and 30 ml \+ 1 gr in the pm\. For 30 days\. Shake\. Stir\.$/);
});

test("different times or length, or no mixing, keeps separate lines", () => {
  const other = lines([elixir, powder({ duration: "15 days" })], "en");
  assert.equal(other.length, 2);
  assert.match(other[1].text, /and mix with herbal elixir/);
  const alone = lines([elixir, powder({ anupana: null })], "en");
  assert.equal(alone.length, 2);
  assert.ok(!alone.some(l => /mix/.test(l.text)));
});

test("the printed list has one item for the mix, and the labels still have both", () => {
  const items = prescriptionItems({ medicines: [elixir, powder()] }, "me", "Duboko dišite 5 min.", "");
  assert.equal(items.filter(i => /Oralna/.test(i.heading ?? "")).length, 1);
  assert.match(segText(items[0].segs), /5 min\.$/);
  assert.equal(labelsFor([elixir, powder()], "Test").length, 2);
});
