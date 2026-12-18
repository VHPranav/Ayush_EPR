"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { afterRegister, BOOK_VISIT_HREF, patientHome } from "@/lib/permissions";
import { errMsg, fmtDate } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import type { Patient, PatientSummary } from "@/lib/types";
import { useFetch } from "@/lib/use-fetch";
import { RegistrationForm } from "@/components/registration-form";
import { Button, Card, Empty, PageHead, Pill, Table, TextField, Td } from "@/components/ui";

interface PatientNumbers { next: number; highestUsed: number; year: number }

// ── Page ─────────────────────────────────────────────────────────────────────

export default function ReceptionPage() {
  const router = useRouter();
  const toast = useToast();
  const { open } = usePatient();
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const [patients, setPatients] = useState<PatientSummary[] | null>(null);
  const { data: numbers, reload: reloadNumbers } = useFetch<PatientNumbers>("/api/settings/patient-number");

  const load = useCallback(async () => {
    try {
      setPatients(await api<PatientSummary[]>("/api/patients?q=" + encodeURIComponent(q)));
    } catch (e) {
      toast(errMsg(e));
    }
  }, [q, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce search-as-you-type
    return () => clearTimeout(t);
  }, [load]);

  /** After registering: the new patient opens in a tab and goes on to book a visit (or to their chart). */
  async function registered(p: Patient) {
    toast("Patient saved: " + p.uhid);
    reloadNumbers();
    await open(p.patient_id);
    router.push(afterRegister(can));
  }

  /** Opens the patient and continues to their chart, or to Appointments to book a visit. */
  async function openPatient(id: string, to: string) {
    try {
      const p = await open(id);
      toast("Opened " + p.name + " (" + p.uhid + ")");
      router.push(to);
    } catch (e) {
      toast(errMsg(e));
    }
  }

  return (
    <>
      <PageHead title="Patients" subtitle={can("patients.register") ? "Register a new patient, or search the directory and open an existing record." : "Search the directory and open a patient's record."} actions={can("patients.register") ? <Button variant="primary" onClick={() => document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" })}>New patient</Button> : undefined} />

      {can("patients.register") && (
        <Card title="Patient Registration" aside={<Pill>{numbers ? `Next patient number: ${numbers.next}/${numbers.year}` : "Patient number assigned on save"}</Pill>}>
          <RegistrationForm onSaved={registered} />
        </Card>
      )}

      {/* Patient directory */}
      <Card
        title="Patient Directory"
        aside={
          <input type="search" name="directory-search" autoComplete="off" value={q} onChange={e => setQ(e.target.value)}
            placeholder="Search UHID / name / phone" aria-label="Search the patient directory"
            className="w-full max-w-[300px] rounded-xl border border-line-strong bg-white px-3.5 py-2.5 text-sm placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring"
          />
        }
      >
        {patients === null ? <Empty>Loading…</Empty> : patients.length ? (
          <Table head={["UHID", "Name", "DOB", "Sex", "Phone", ""]}>
            {patients.map(p => (
              <tr key={p.patient_id}>
                <Td>{p.uhid}</Td><Td>{p.name}</Td><Td>{fmtDate(p.dob)}</Td><Td>{p.sex || "—"}</Td><Td>{p.phone || "—"}</Td>
                <Td>
                  <span className="flex justify-end gap-1.5">
                    <Button variant="primary" onClick={() => openPatient(p.patient_id, patientHome(can))}>Open</Button>
                    {can("appointments.write") && <Button onClick={() => openPatient(p.patient_id, BOOK_VISIT_HREF)}>Book visit</Button>}
                  </span>
                </Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No patients found.{can("patients.register") ? " Use the form above to register one." : ""}</Empty>}
      </Card>

      {can("users.manage") && numbers && <PatientNumberCard numbers={numbers} onSaved={reloadNumbers} />}
    </>
  );
}

/** Super Admin: where the running patient number continues (e.g. after the last number in the paper records). */
function PatientNumberCard({ numbers, onSaved }: { numbers: PatientNumbers; onSaved: () => void }) {
  const toast = useToast();
  const [next, setNext] = useState("");
  async function save() {
    try {
      const r = await api<PatientNumbers>("/api/settings/patient-number", { method: "PUT", body: { next: Number(next) } });
      toast(`The next patient will be ${r.next}/${r.year}`);
      setNext("");
      onSaved();
    } catch (e) {
      toast(errMsg(e));
    }
  }
  return (
    <Card title="Patient numbers">
      <p className="mt-0 text-sm text-ink-2">
        Patients are numbered <b>running number / year they started</b>: the next new patient gets <b>{numbers.next}/{numbers.year}</b>.
        The number keeps counting across years; only the year changes. {numbers.highestUsed ? `Highest number in use: ${numbers.highestUsed}.` : ""}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48"><TextField label="Continue from number" type="number" min={numbers.highestUsed + 1} value={next} onChange={setNext} placeholder={String(numbers.next)} /></div>
        <Button variant="primary" onClick={save} disabled={!next} className="mb-2">Set next number</Button>
      </div>
    </Card>
  );
}
