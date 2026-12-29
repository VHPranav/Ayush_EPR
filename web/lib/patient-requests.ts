/** Selection epochs also invalidate refreshes started by a chart that has since closed. */
export class PatientRequests {
  private epoch = 0;
  private refreshNumber = 0;
  private id: string | null = null;
  select(id: string | null) {
    this.id = id;
    this.refreshNumber++;
    const epoch = ++this.epoch;
    return () => epoch === this.epoch;
  }
  refresh(id: string) {
    const epoch = this.epoch;
    const number = ++this.refreshNumber;
    return () => this.id === id && epoch === this.epoch && number === this.refreshNumber;
  }
}

/**
 * Whether a save to this address changes what the open chart shows (Recent history, allergies, alerts). Only these load
 * the chart again: each load is written to the audit log as a view of the patient, so other saves must not cause one.
 */
export const changesChart = (path: string) =>
  /^\/api\/(appointments|prescriptions|alerts)\//.test(path) || /^\/api\/patients\/[^/]+\/(appointments|prescriptions|discharge|encounters|allergies|alerts)(\/|\?|$)/.test(path);
