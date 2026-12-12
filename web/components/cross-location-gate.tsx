"use client";
import { useEffect, useState } from "react";
import { api, CROSS_LOCATION_EVENT } from "@/lib/api";
import { errMsg } from "@/lib/format";
import { usePatient } from "@/lib/patient";
import { useToast } from "@/lib/toast";
import { Button, Field, Modal, Select, TextField } from "./ui";

interface Needed { patientId: string; patientLocation: string; reasons: string[]; hours: number }

/**
 * Records of patients registered at another location, when the clinic asks for a reason (Locations page, "Records
 * from other locations"). Any request that the server refuses with REASON_REQUIRED opens this window; once the reason
 * is given the record stays open to the user for some hours and the patient is opened.
 */
export function CrossLocationGate() {
  const toast = useToast();
  const { open } = usePatient();
  const [need, setNeed] = useState<Needed | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Needed>).detail;
      // One window per patient, however many requests were refused at once.
      setNeed(cur => (cur && cur.patientId === d.patientId ? cur : d));
    };
    window.addEventListener(CROSS_LOCATION_EVENT, on);
    return () => window.removeEventListener(CROSS_LOCATION_EVENT, on);
  }, []);

  const close = () => { setNeed(null); setReason(""); setNote(""); };

  async function submit() {
    if (!need) return;
    if (!reason) return toast("Choose a reason");
    if (reason === "Other" && !note.trim()) return toast("Write the reason");
    setBusy(true);
    try {
      await api(`/api/cross-location-access/${need.patientId}`, { body: { reason, note } });
      const id = need.patientId;
      close();
      await open(id);
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!need} onClose={close} title="Record from another location"
      description={need ? `This patient is registered at ${need.patientLocation} and has not been booked or treated at your location. Give a reason to open the record; it is kept in the audit log and the record stays open to you for ${need.hours} hours.` : undefined}
      footer={<><Button onClick={close}>Cancel</Button><Button variant="primary" onClick={submit} disabled={busy}>Open the record</Button></>}>
      <Field label="Reason*">
        <Select value={reason} onChange={e => setReason(e.target.value)}>
          <option value="">Choose…</option>
          {need?.reasons.map(r => <option key={r} value={r}>{r}</option>)}
        </Select>
      </Field>
      <TextField label={reason === "Other" ? "Details*" : "Details"} value={note} onChange={setNote} maxLength={500} placeholder="e.g. patient visiting this location for a follow-up" />
    </Modal>
  );
}
