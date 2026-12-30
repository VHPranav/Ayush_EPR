import test from "node:test";
import assert from "node:assert/strict";
import { labelPages, labelRows, labelsFor, labelsHtml, rowsTotal, withUnit } from "./labels.ts";

const amounts = rows => rows.map(r => [r.code, r.amount]);
const med = (form, medicine_name, dose, duration = "30 days") => ({ form, medicine_name, dose, timing: "4X", duration, frequency: null, instructions: null });

test("a part taken four times is one row with four times the amount", () => {
  assert.deepEqual(amounts(labelRows("3 + 5 + 15 + 27P(4) + DRA", 250)), [["3", "31.3"], ["5", "31.3"], ["15", "31.3"], ["27P", "125"], ["DRA", "31.3"]]);
  assert.deepEqual(amounts(labelRows("RA + SD + RA", 90)), [["RA", "60"], ["SD", "30"]]);
  assert.deepEqual(amounts(labelRows("SD + RA(2)", 0)), [["SD", ""], ["RA", ""]]);
});

test("a typed number gets the unit, other text stays", () => {
  assert.deepEqual([withUnit("450", "ml"), withUnit(" 12,5 ", "gr"), withUnit("450ml", "ml"), withUnit("2 drops", "ml"), withUnit("", "ml")], ["450ml", "12,5gr", "450ml", "2 drops", ""]);
  assert.equal(rowsTotal([{ code: "3", amount: "450" }, { code: "27P", amount: "1800" }, { code: "", amount: "" }]), "2250");
  assert.equal(rowsTotal([{ code: "3", amount: "some" }]), null);
});

test("an elixir starts with the whole course, a powder with 80 gr", () => {
  const [e, p, drops] = labelsFor([med("ELIXIR", "3 + 5 + 15 + 27P(4) + DRA", "30 ml"), med("POWDER", "DWNT + RA + Ctone(2)", "1 gr"), med("OIL", "Oil", "5 drops")], "Test", "me");
  assert.deepEqual([e.total, e.unit, e.heading, amounts(e.rows)], ["3600", "ml", "Biljni eliksir", [["3", "450"], ["5", "450"], ["15", "450"], ["27P", "1800"], ["DRA", "450"]]]);
  assert.deepEqual([p.total, p.unit, p.heading, amounts(p.rows)], ["80", "gr", "Biljni prah", [["DWNT", "20"], ["RA", "20"], ["Ctone", "40"]]]);
  assert.equal(drops.total, "250");
});

test("elixir and powder print on one label in separate blocks, or on their own", () => {
  const two = labelsFor([med("ELIXIR", "3 + 27P(4)", "30 ml"), med("POWDER", "RA <b>", "1 gr")], "Test", "en");
  assert.equal(labelPages(two, true).length, 1);
  assert.equal(labelPages([two[0], { ...two[1], title: "Other" }], true).length, 2);
  const one = labelsHtml(two, { width: 62, height: 40 }, true);
  assert.equal(one.match(/<section /g).length, 1);
  assert.ok(one.indexOf("Herbal elixir") < one.indexOf("27P") && one.indexOf("27P") < one.indexOf("Herbal powder"));
  assert.ok(one.includes("2880ml") && one.includes("RA &lt;b&gt;"));
  assert.equal(labelsHtml(two, { width: 62, height: 40 }, false).match(/<section /g).length, 2);
});
