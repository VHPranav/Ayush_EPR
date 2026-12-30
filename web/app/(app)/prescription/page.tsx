"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { errMsg, fmtDateTime } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { useFetch } from "@/lib/use-fetch";
import type { DispensingHistory, Medicine, Prescription as Rx, PrescriptionSettings, Programme, RxMedicine as RxLine, StockItem, TreatmentMaster } from "@/lib/types";
import { printPrescription } from "@/lib/print";
import { doseValue, FORMS, formOf, medicineSentence, MIX_ELIXIR, mixedLines, parseDose, TIMINGS, UNITS, type Lang } from "@/lib/prescription-text";
import { TherapyLabels } from "@/components/therapy-labels";
import { DispensingHistoryCard } from "@/components/dispensing-history";
import { AreaField, Button, Card, Empty, Field, Input, Modal, PageHead, Pill, RequirePatient, Select, TextField, ViewOnly } from "@/components/ui";
import { PrescriptionSettingsCard } from "@/components/prescription-settings-card";
import { askConfirm } from "@/components/confirm-dialog";

/** Larger boxes for the therapy lines: taller, with slightly larger text. */
const BOX = "h-12 text-[15px]";

const FREQ = ["Once daily", "Twice daily", "Thrice daily", "As required"];
const DURATION = ["1 day", "3 days", "7 days", "14 days", "21 days", "28 days"];
/** How long a medicine is taken: printed on the prescription and used for the quantity to dispense and to bill. Always in
 *  days: the clinic counts one medicine cycle as 30 days, never as a calendar month. (Older prescriptions may still say
 *  "1 month"; that is counted as 30 days too.) */
const MED_DURATION = [3, 5, 7, 10, 14, 15, 21, 28, 30, 45, 60, 90].map(n => `${n} days`);
const LANGS: [Lang, string][] = [["en", "English"], ["me", "Crnogorski (Montenegrin)"]];

interface TrRow { key: number; treatmentId: string; frequency: string; duration: string }
interface MedRow { key: number; form: string; name: string; amount: string; unit: string; timing: string; customTiming: string; mix: string; instructions: string; duration: string;
  /** A powder taken in the elixir; until the doctor ticks or unticks it, yes when both have the same times and length. */
  inElixir?: boolean }

let keySeq = 0;
/** The dose unit a new or re-formed therapy row starts with. */
const unitFor = (form: string) => (form === "ELIXIR" ? "ml" : form === "POWDER" ? "gr" : form.includes("CAPSULE") ? "capsule" : form === "TABLET" ? "tablet" : form === "OIL" ? "drop" : "ml");

export default function PrescriptionPage() {
  const { can } = useAuth();
  const canWriteHead = can("prescriptions.write");
  return (
    <>
      <PageHead title="Prescription" subtitle={canWriteHead ? "Write the therapy; it prints in the clinic's format in English or Montenegrin. Each save creates a new dated prescription." : "Prescriptions issued to this patient."} />
      <RequirePatient><Prescription /></RequirePatient>
      <PrescriptionSettingsCard />
    </>
  );
}

function Prescription() {
  const { patient, refresh } = usePatient();
  const { can } = useAuth();
  const canWrite = can("prescriptions.write");
  const toast = useToast();
  const { data: masterData } = useFetch<TreatmentMaster[]>(canWrite ? "/api/treatment-master" : null);
  const master = (masterData ?? []).filter(t => t.offered_here !== false); // services this location offers
  const { data: stockData } = useFetch<StockItem[]>(can("pharmacy.read") ? "/api/pharmacy/stock" : null);
  const { data: settings } = useFetch<PrescriptionSettings>("/api/settings/prescription");
  // The medicine list first, then names only found in stock.
  const { data: medicineList } = useFetch<Medicine[]>(canWrite ? "/api/medicines" : null);
  const stockNames = [...new Set([...(medicineList ?? []).map(m => m.name), ...(stockData ?? []).map(s => s.medicine_name)])];
  /** The formulas offered for a form: those listed under it, then names with no form in the list (stock-only ones). */
  const namesFor = (form: string) => {
    if (form === "OTHER") return stockNames;
    const formOfName = new Map<string, Set<string>>();
    (medicineList ?? []).forEach(m => { if (m.form) formOfName.set(m.name.trim().toLowerCase(), (formOfName.get(m.name.trim().toLowerCase()) ?? new Set()).add(m.form)); });
    return stockNames.filter(n => { const f = formOfName.get(n.trim().toLowerCase()); return !f || f.has(form); });
  };
  /** The medicine list entry with this name (the one with the chosen formulation when there are several). */
  const listed = (name: string, form?: string) => {
    const same = (medicineList ?? []).filter(m => m.name.trim().toLowerCase() === name.trim().toLowerCase());
    return same.find(m => m.form === form) ?? same[0];
  };
  // The diagnosis and diet the doctor wrote in the initial exam start the prescription off.
  const exam = (patient!.clinicalRecords.find(r => r.section === "INITIAL_EXAM")?.payload ?? {}) as Record<string, unknown>;
  const [justSaved, setJustSaved] = useState<Rx | null>(null);
  const [treatments, setTreatments] = useState<TrRow[]>([]);
  const [medicines, setMedicines] = useState<MedRow[]>([]);
  const [language, setLanguage] = useState<Lang>("en");
  const [diagnosis, setDiagnosis] = useState(typeof exam.diagnosis === "string" ? exam.diagnosis : "");
  const [changes, setChanges] = useState("");
  const [diet, setDiet] = useState(typeof exam.diet === "string" ? exam.diet : "");
  const [notes, setNotes] = useState("");
  // A programme (retreat) the doctor prescribes; reception enrols the patient from the Treatments page.
  const { data: programmes } = useFetch<Programme[]>(canWrite ? "/api/programmes" : null);
  const canDispensing = can("prescriptions.read") || can("pharmacy.read") || can("clinical.read");
  const { data: dispensing, error: dispensingError } = useFetch<DispensingHistory>(canDispensing ? `/api/patients/${patient!.patient_id}/dispensing` : null);
  /** When and by whom each prescription was handed out (first dispensing of it). */
  const dispensedOf = (id: string) => { const its = dispensing?.items.filter(i => i.prescription_id === id) ?? []; return its.length ? its[its.length - 1] : null; };
  const [programme, setProgramme] = useState({ programmeId: "", startDate: "", notes: "" });
  const [shipping, setShipping] = useState<Rx | null>(null);
  const [labelsRx, setLabelsRx] = useState<Rx | null>(null);

  const addTreatment = () => {
    if (!master.length) return toast("Add treatments first in the Treatment master menu");
    setTreatments(r => [...r, { key: ++keySeq, treatmentId: master[0].treatment_id, frequency: "", duration: "" }]);
  };
  // Dose and timing start empty on purpose: a prescription must never carry a value the doctor did not pick.
  const addMedicine = (form = "ELIXIR") => setMedicines(r => [...r, { key: ++keySeq, form, name: "", amount: "", unit: unitFor(form), timing: "", customTiming: "", mix: "", instructions: "", duration: "" }]);
  const patchT = (key: number, p: Partial<TrRow>) => setTreatments(r => r.map(x => (x.key === key ? { ...x, ...p } : x)));
  const patchM = (key: number, p: Partial<MedRow>) => setMedicines(r => r.map(x => (x.key === key ? { ...x, ...p } : x)));
  // The form the doctor chose stays as chosen when a formula is picked; a formula listed under another form is
  // flagged under the row ("listed as …"). Changing the form sets its usual dose unit.
  const setMedName = (key: number, name: string) => patchM(key, { name });
  const setMedForm = (key: number, form: string) => patchM(key, { form, unit: unitFor(form) });

  const elixirs = medicines.filter(m => m.form === "ELIXIR");
  const sameCourse = (a: MedRow, b: MedRow) => a.timing === b.timing && a.duration === b.duration && (a.timing !== "CUSTOM" || a.customTiming.trim() === b.customTiming.trim());
  const inElixir = (m: MedRow) => m.form === "POWDER" && elixirs.length > 0 && (m.inElixir ?? (!m.mix.trim() && !!m.timing && elixirs.some(e => sameCourse(e, m))));

  const toLine = (m: MedRow) => ({
    name: m.name.trim(), form: m.form, dose: doseValue(m.amount, m.unit),
    frequency: m.timing === "CUSTOM" ? m.customTiming.trim() : TIMINGS.find(t => t.key === m.timing)?.text.en ?? "",
    timing: m.timing, anupana: inElixir(m) ? MIX_ELIXIR[language] : m.mix.trim(), route: formOf(m.form).oral ? "Oral" : "External", instructions: m.instructions.trim(), duration: m.duration,
  });

  async function save() {
    const meds = medicines.filter(m => m.name.trim());
    if (!treatments.length && !meds.length && !programme.programmeId) return toast("Add at least one therapy, treatment or programme");
    if (medicines.some(m => !m.name.trim())) return toast("Fill in or delete the empty therapy row");
    if (meds.some(m => !m.amount.trim() || !m.timing || (m.timing === "CUSTOM" && !m.customTiming.trim()))) return toast("Enter the dose and choose when to take it for every therapy");
    if (treatments.some(t => !t.frequency || !t.duration)) return toast("Choose a frequency and duration for every treatment");
    try {
      await api(`/api/patients/${patient!.patient_id}/prescriptions`, {
        body: {
          encounterId: patient!.encounters?.find(e => e.status === "OPEN")?.encounter_id,
          treatments: treatments.map(t => ({ name: master.find(m => m.treatment_id === t.treatmentId)?.name ?? "", frequency: t.frequency, duration: t.duration })),
          medicines: meds.map(toLine),
          language, diagnosis, medicationChanges: changes, diet, notes,
          programme: programme.programmeId ? { programmeId: programme.programmeId, startDate: programme.startDate || null, notes: programme.notes } : null,
        },
      });
      const fresh = await api<{ prescriptions: Rx[] }>(`/api/patients/${patient!.patient_id}`);
      setJustSaved(fresh.prescriptions[0] ?? null);
      await refresh();
      setTreatments([]);
      setMedicines([]);
      setChanges("");
      setNotes("");
      setProgramme({ programmeId: "", startDate: "", notes: "" });
      toast("Prescription saved centrally");
    } catch (e) {
      toast(errMsg(e));
    }
  }

  const print = async (rx: Rx, lang?: Lang) => {
    if (!settings) return toast("Prescription settings are still loading");
    if (lang && lang !== (rx.language ?? "en") && !await askConfirm("The therapy sentences will be printed in the other language, but anything the doctor typed (instructions, diet, changes) stays as written. Continue?")) return;
    if (!printPrescription(patient!, rx, settings, lang)) toast("Allow pop-ups for this site to print");
  };

  // The therapy lines as they will print, with a powder that goes into the elixir on the elixir's line.
  const previewLines = medicines.map(m => ({ ...toLine(m), medicine_name: m.name || "…", dose: m.amount ? doseValue(m.amount, m.unit) : "…" }));
  const printed = mixedLines(previewLines);

  return (
    <>
      {!canWrite && <ViewOnly what="prescriptions" />}
      {justSaved && (
        <div role="status" className="mb-3 rounded-2xl bg-good-soft p-5 text-good">
          <div className="font-semibold">Prescription {justSaved.prescription_no} saved</div>
          <div className="mt-1 text-sm">{[...(justSaved.medicines ?? []).map(m => m.medicine_name), ...(justSaved.treatments ?? []).map(t => t.treatment_name), ...(justSaved.programme_name ? [justSaved.programme_name] : [])].join(", ")}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => print(justSaved)}>Print</Button>
            <Button onClick={() => setJustSaved(null)}>Write another</Button>
          </div>
        </div>
      )}
      {canWrite && (
      <>
      <Card title="Prescription">
        <div className="grid grid-cols-1 gap-x-4 md:grid-cols-[220px_1fr]">
          <Field label="Language of the printout">
            <Select value={language} onChange={e => setLanguage(e.target.value as Lang)}>{LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          </Field>
          <Field label="Diagnosis"><Input value={diagnosis} onChange={e => setDiagnosis(e.target.value)} placeholder="e.g. GENERAL HEALTH" /></Field>
        </div>
        <p className="mb-0 text-xs text-muted">Write the instructions, diet and medicine changes in the language you choose; the therapy sentences are generated in it.</p>
      </Card>

      <Card title="Herbal therapy">
        <div className="space-y-3">
          {medicines.map((m, i) => {
            const line = printed.find(x => x.m === previewLines[i]);
            const preview = line && medicineSentence(line.m, language, line.powders);
            const f = formOf(m.form);
            return (
              <div key={m.key} className="rounded-xl bg-subtle p-4">
                {/* Form and formula on the first row, so the formula box is wide; dose and timing below. */}
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[190px_1fr_auto]">
                  <Select aria-label="Form" className={BOX} value={m.form} onChange={e => setMedForm(m.key, e.target.value)}>
                    {FORMS.map(x => <option key={x.key} value={x.key}>{x.short}</option>)}
                  </Select>
                  <Input className={BOX} placeholder="Formula / name, e.g. 3(1) + 14(1) + 15(3)" aria-label="Formula or name" list={`stock-medicines-${m.form}`} value={m.name} onChange={e => setMedName(m.key, e.target.value)} />
                  <Button variant="danger" className="h-12" onClick={() => setMedicines(r => r.filter(x => x.key !== m.key))}>Delete</Button>
                </div>
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-[150px_130px_1fr]">
                  <Input className={BOX} placeholder="Dose" aria-label="Dose amount" inputMode="decimal" value={m.amount} onChange={e => patchM(m.key, { amount: e.target.value })} />
                  <Select aria-label="Unit" className={BOX} value={m.unit} onChange={e => patchM(m.key, { unit: e.target.value })}>{UNITS.map(u => <option key={u.key} value={u.key}>{u.en[1]}</option>)}</Select>
                  <Select aria-label="When" className={BOX} value={m.timing} onChange={e => patchM(m.key, { timing: e.target.value })}>
                    <option value="">When…</option>{TIMINGS.map(t => <option key={t.key} value={t.key}>{t.text.en}</option>)}
                  </Select>
                  <Select aria-label="For how long" className={BOX} value={m.duration} onChange={e => patchM(m.key, { duration: e.target.value })}>
                    <option value="">For how long…</option>{MED_DURATION.map(o => <option key={o}>{o}</option>)}
                  </Select>
                </div>
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {m.timing === "CUSTOM" && <Input className={BOX} placeholder={language === "me" ? "Kada, npr. svako veče u 20.00h" : "When, e.g. at 8pm every night"} aria-label="When (custom)" value={m.customTiming} onChange={e => patchM(m.key, { customTiming: e.target.value })} />}
                  {f.oral && f.key !== "CAPSULE" && f.key !== "OIL_CAPSULE" && f.key !== "TABLET" && !inElixir(m) && <Input className={BOX} placeholder={language === "me" ? "Pomiješati sa… (npr. eliksirom)" : "Mix with… (e.g. elixir)"} aria-label="Mix with" value={m.mix} onChange={e => patchM(m.key, { mix: e.target.value })} />}
                  <Input placeholder={language === "me" ? "Dodatna uputstva" : f.key === "OIL" ? "e.g. use on the vertex/crown of the head; wash or wipe in the morning" : "Extra instructions"} aria-label="Instructions" value={m.instructions} onChange={e => patchM(m.key, { instructions: e.target.value })} className={BOX} />
                </div>
                {f.key === "POWDER" && elixirs.length > 0 && (
                  <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-sm text-ink-2">
                    <input type="checkbox" checked={inElixir(m)} onChange={e => patchM(m.key, { inElixir: e.target.checked })} className="h-4 w-4 accent-brand" />
                    Mix this powder with the elixir (printed as one line)
                  </label>
                )}
                {inElixir(m) && preview && <p className="mb-0 mt-2 text-sm text-warn">To print them as one line, choose the same time and length for the powder and the elixir.</p>}
                {(() => {
                  const l = listed(m.name, m.form);
                  return l ? (
                    <p className="mb-0 mt-2 text-sm text-muted">
                      Medicine list: {[formOf(l.form).short, l.strength, l.unit].filter(Boolean).join(" · ")}
                      {l.form && l.form !== m.form ? <span className="text-warn"> (listed as {formOf(l.form).short})</span> : null}
                      {l.ingredients ? <> · Ingredients: {l.ingredients}</> : " · no ingredients entered"}
                    </p>
                  ) : null;
                })()}
                <p className="mb-0 mt-3 text-[15px] text-ink-2">{preview ? <><b>{preview.heading}:</b> {preview.text}</> : "Printed on the elixir's line, as mixed with it."}</p>
              </div>
            );
          })}
        </div>
        {FORMS.map(f => <datalist key={f.key} id={`stock-medicines-${f.key}`}>{namesFor(f.key).map(n => <option key={n} value={n} />)}</datalist>)}
        <div className="mt-3 flex flex-wrap gap-2">
          {FORMS.filter(x => x.key !== "OTHER").map(x => <Button key={x.key} onClick={() => addMedicine(x.key)}>+ {x.short}</Button>)}
          <Button onClick={() => addMedicine("OTHER")}>+ Other</Button>
        </div>
      </Card>

      <Card title="Treatments">
        {treatments.map(t => (
          <div key={t.key} className="mb-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-[2fr_1fr_1fr_auto]">
            <Select aria-label="Treatment" className={BOX} value={t.treatmentId} onChange={e => patchT(t.key, { treatmentId: e.target.value })}>
              {master.map(m => <option key={m.treatment_id} value={m.treatment_id}>{m.name}</option>)}
            </Select>
            <Select aria-label="Frequency" className={BOX} value={t.frequency} onChange={e => patchT(t.key, { frequency: e.target.value })}><option value="">Frequency…</option>{FREQ.map(o => <option key={o}>{o}</option>)}</Select>
            <Select aria-label="Duration" className={BOX} value={t.duration} onChange={e => patchT(t.key, { duration: e.target.value })}><option value="">Duration…</option>{DURATION.map(o => <option key={o}>{o}</option>)}</Select>
            <Button variant="danger" className="h-12" onClick={() => setTreatments(r => r.filter(x => x.key !== t.key))}>Delete</Button>
          </div>
        ))}
        <Button onClick={addTreatment}>+ Add treatment</Button>
        {!master.length && <span className="ml-3 text-xs text-muted">No treatments yet — add some in <Link href="/treatment-master" className="underline">Treatment master</Link>.</span>}
      </Card>

      <Card title="Programme">
        <div className="grid grid-cols-1 gap-x-4 md:grid-cols-[2fr_1fr_2fr]">
          <Field label="Programme (optional)">
            <Select aria-label="Programme" value={programme.programmeId} onChange={e => setProgramme(p => ({ ...p, programmeId: e.target.value }))}>
              <option value="">No programme</option>
              {(programmes ?? []).map(p => <option key={p.programme_id} value={p.programme_id}>{p.name} ({p.days} {p.days === 1 ? "day" : "days"})</option>)}
            </Select>
          </Field>
          <TextField label="Start date (optional)" type="date" value={programme.startDate} onChange={v => setProgramme(p => ({ ...p, startDate: v }))} />
          <TextField label="Notes for the programme" value={programme.notes} onChange={v => setProgramme(p => ({ ...p, notes: v }))} placeholder="e.g. start after the blood test" />
        </div>
        <p className="m-0 text-xs text-muted">
          {programmes && !programmes.length ? <>No programmes yet: add them in <Link href="/programmes" className="underline">Retreats &amp; programmes</Link>.</> : "Printed on the prescription. Reception or the therapist enrols the patient from the Treatments page, which books its sessions."}
        </p>
      </Card>

      <Card>
        <div className="grid grid-cols-1 gap-x-4 md:grid-cols-2">
          <AreaField label={language === "me" ? "Promjene u postojećim ljekovima (prazno = Nema)" : "Changes to existing medications (empty = None)"} value={changes} onChange={setChanges} />
          <AreaField label={language === "me" ? "Preporuka za ishranu (prazno = Nema)" : "Dietary recommendations (empty = None)"} value={diet} onChange={setDiet} />
        </div>
        <AreaField label="Internal notes (not printed)" value={notes} onChange={setNotes} />
        <Button variant="primary" onClick={save}>Save prescription</Button>
      </Card>
      </>
      )}

      <Card title="Prescription history">
        {patient!.prescriptions.length ? patient!.prescriptions.map(x => (
          <div key={x.prescription_id} className="border-b border-line py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2">
              <b>{x.prescription_no}</b><span className="text-sm text-muted">{fmtDateTime(x.prescribed_at)}</span>
              <Pill tone={x.status === "DISPENSED" ? "gray" : "green"}>{x.status === "DISPENSED" ? "Dispensed" : "Issued"}</Pill>
              {x.status === "DISPENSED" && dispensedOf(x.prescription_id) && <span className="text-sm text-muted">{fmtDateTime(dispensedOf(x.prescription_id)!.dispensed_at)}{dispensedOf(x.prescription_id)!.dispensed_by_name ? ` by ${dispensedOf(x.prescription_id)!.dispensed_by_name}` : ""}</span>}
              <Pill tone="sky">{x.language === "me" ? "Crnogorski" : "English"}</Pill>
              {x.diagnosis && <span className="text-sm text-ink-2">{x.diagnosis}</span>}
              <span className="ml-auto flex gap-1.5">
                {!!x.medicines?.length && <Button onClick={() => setLabelsRx(x)}>Labels</Button>}
                {can("products.read") && can("documents.write") && !!x.medicines?.length && <Button onClick={() => setShipping(x)}>DHL documents</Button>}
                <Button variant="primary" onClick={() => print(x)}>Print</Button>
                <Button onClick={() => print(x, x.language === "me" ? "en" : "me")}>{x.language === "me" ? "Print in English" : "Print in Montenegrin"}</Button>
              </span>
            </div>
            {x.medicines?.length ? (
              <ol className="m-0 mt-2 pl-5 text-sm text-ink-2">
                {mixedLines(x.medicines).map(({ m, powders }, i) => { const s = medicineSentence(m, x.language ?? "en", powders); return <li key={i} className="py-0.5"><b className="text-ink">{s.heading}:</b> {s.text}</li>; })}
              </ol>
            ) : null}
            {x.treatments?.length ? (
              <div className="mt-2">
                <div className="text-xs font-medium uppercase tracking-wider text-muted">Treatments</div>
                <ul className="m-0 mt-1 list-none p-0 text-sm text-ink-2">
                  {x.treatments.map((t, i) => <li key={i} className="py-0.5"><b className="text-ink">{t.treatment_name}</b>{[t.frequency, t.duration].filter(Boolean).map(v => ` · ${v}`)}</li>)}
                </ul>
              </div>
            ) : null}
            {x.programme_name ? (
              <div className="mt-2 text-sm text-ink-2">
                <span className="text-xs font-medium uppercase tracking-wider text-muted">Programme</span>{" "}
                <b className="text-ink">{x.programme_name}</b>{x.programme_days ? ` · ${x.programme_days} days` : ""}{x.programme_start ? ` · from ${x.programme_start.split("-").reverse().join("/")}` : ""}{x.programme_notes ? ` · ${x.programme_notes}` : ""}{" "}
                <Pill tone={x.programme_enrolment_id ? "green" : "amber"}>{x.programme_enrolment_id ? "Enrolled" : "To enrol"}</Pill>
              </div>
            ) : null}
            {x.notes ? <p className="mb-0 mt-2 text-sm text-ink-2">Notes: {x.notes}</p> : null}
          </div>
        )) : <Empty>No prescriptions.</Empty>}
      </Card>
      {canDispensing && <DispensingHistoryCard data={dispensing} error={dispensingError} />}
      <Modal open={labelsRx !== null} onClose={() => setLabelsRx(null)} title="Labels for making the therapy" width="max-w-3xl"
        description="For the label maker: the elixir and the powder with their totals and the amount of each part.">
        {labelsRx && <TherapyLabels key={labelsRx.prescription_id} rx={labelsRx} patientName={patient!.name} onDone={() => setLabelsRx(null)} />}
      </Modal>
      <Modal open={shipping !== null} onClose={() => setShipping(null)} title="DHL documents" width="max-w-3xl"
        description="Product declaration, an MSDS per product and the product info sheets, as one PDF saved to this patient's Documents.">
        {shipping && <ShippingForm key={shipping.prescription_id} rx={shipping} onDone={() => setShipping(null)} />}
      </Modal>
    </>
  );
}

/** Parcel quantity suggested from the prescription: dose × doses a day × days (ml, gr, capsules; otherwise left to type). */
function suggestQuantity(m: RxLine, days: number) {
  const { amount, unit } = parseDose(m.dose);
  const perDay = { "4X": 4, "3X": 3, "2X": 2, "1X_AM": 1, NIGHT: 1 }[m.timing ?? ""] ?? 0;
  const n = Number(amount.replace(",", "."));
  if (!perDay || !n || !["ml", "gr", "capsule", "tablet"].includes(unit)) return "";
  const total = Math.round(n * perDay * days * 100) / 100;
  return `${total} ${unit === "capsule" ? "capsules" : unit === "tablet" ? "tablets" : unit}`;
}

function ShippingForm({ rx, onDone }: { rx: Rx; onDone: () => void }) {
  const { patient } = usePatient();
  const toast = useToast();
  const router = useRouter();
  const lines = rx.medicines ?? [];
  const [days, setDays] = useState("30");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [since, setSince] = useState(() => String(patient!.registered_at ? new Date(patient!.registered_at).getFullYear() : new Date().getFullYear()));
  const [distributor, setDistributor] = useState("Datha Ayuryoga International Health Institute d.o.o. Podgorica");
  const [items, setItems] = useState(() => lines.map(m => ({ lineId: m.row_id!, include: true, quantity: suggestQuantity(m, 30), touched: false, mfgDate: "", bestBefore: "" })));
  const [busy, setBusy] = useState(false);
  const patch = (i: number, p: Partial<(typeof items)[number]>) => setItems(s => s.map((x, j) => (j === i ? { ...x, ...p } : x)));
  // Untouched quantities follow the number of days.
  const changeDays = (v: string) => { setDays(v); setItems(s => s.map((x, i) => (x.touched ? x : { ...x, quantity: suggestQuantity(lines[i], Number(v) || 0) }))); };

  async function make() {
    const chosen = items.filter(x => x.include);
    if (!chosen.length) return toast("Choose at least one product for the parcel");
    if (chosen.some(x => !x.quantity.trim())) return toast("Enter the quantity in the parcel for every product");
    setBusy(true);
    try {
      const r = await api<{ fileName: string; pages: number }>(`/api/patients/${patient!.patient_id}/prescriptions/${rx.prescription_id}/shipping-documents`, {
        body: { days: Number(days), date, sinceYear: Number(since), distributor, items: chosen.map(({ lineId, quantity, mfgDate, bestBefore }) => ({ lineId, quantity, mfgDate, bestBefore })) },
      });
      toast(`${r.fileName} saved (${r.pages} pages). Opening Documents…`);
      onDone();
      router.push("/documents");
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-x-4 md:grid-cols-3">
        <Field label="Therapy period (days)"><Input type="number" min={1} max={730} value={days} onChange={e => changeDays(e.target.value)} /></Field>
        <Field label="Date on the documents"><Input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="In therapy with us since (year)"><Input type="number" min={2000} max={2100} value={since} onChange={e => setSince(e.target.value)} /></Field>
      </div>
      <div className="mt-2 space-y-2">
        {lines.map((m, i) => (
          <div key={m.row_id} className={`rounded-xl p-3 ${items[i].include ? "bg-subtle" : "bg-white opacity-60"}`}>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={items[i].include} onChange={e => patch(i, { include: e.target.checked })} />
              {formOf(m.form).label.en}: {m.medicine_name} <span className="font-normal text-muted">· {m.dose} · {m.frequency}</span>
            </label>
            {items[i].include && (
              <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
                <Input aria-label="Quantity in the parcel" placeholder="Quantity in parcel, e.g. 3600 ml" value={items[i].quantity} onChange={e => patch(i, { quantity: e.target.value, touched: true })} />
                <Input aria-label="Manufacture date" placeholder="Manufacture date (optional)" value={items[i].mfgDate} onChange={e => patch(i, { mfgDate: e.target.value })} />
                <Input aria-label="Best before" placeholder="Best before (optional)" value={items[i].bestBefore} onChange={e => patch(i, { bestBefore: e.target.value })} />
              </div>
            )}
          </div>
        ))}
      </div>
      <TextField label="Distributor for Montenegro (info sheet)" value={distributor} onChange={setDistributor} />
      <p className="text-xs text-muted">Ingredients, use and manufacturer come from <Link href="/products" className="underline">Herbal products</Link>. A product that is not there yet is named in the error, so it can be added.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onDone}>Cancel</Button>
        <Button variant="primary" onClick={make} disabled={busy}>{busy ? "Making documents…" : "Make DHL documents"}</Button>
      </div>
    </>
  );
}
