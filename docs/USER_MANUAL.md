# Ayush EPR — User manual

For reception, doctors, therapists, nurses, pharmacy and finance staff. What you see depends on your role: if a menu
item is missing, you do not have that permission (ask the administrator). Everything you open or change is recorded
in the audit log under your name, so never share your login.

## 1. Signing in

1. Open the EPR address in the browser and sign in with your own username and password.
2. If you work at more than one clinic (e.g. Montenegro and London), choose the location. Appointments, stock, prices
   and invoices you see are those of that location. Change it later from the location button at the top.
3. Sign out when you leave the computer. A session ends by itself after a period of inactivity.
4. Each browser tab signs in on its own. A link or typed address opened in a tab that is not signed in shows "Sign in
   to open this page…", then the sign-in page; after signing in (and choosing the location) you are taken to that page.
   After **Log out** the next person starts on their own Dashboard instead.
5. A mistyped or old address shows **Page not found** with **Go to Dashboard** and **Find a patient**; nothing is changed.
6. The menu on the left is grouped: **Front desk**, **Clinical**, **Pharmacy & catalogue**, **Finance** (Billing,
   Finance, Reports) and **Administration**. On screens 1600 px wide or more it opens with names; on smaller screens it
   is a row of icons that opens with names while the pointer (or keyboard focus) is on it. The pin button at its top
   keeps it open with names, or back to icons, and the browser remembers your choice. Click a group name to hide or
   show its items (the number shows how many are hidden); the browser remembers this too. The group of the page you are
   on always stays open, and the menu scrolls by itself so that page is always visible in it.
7. A patient page opened with no patient (a link, a bookmark, a new tab) says **Open a patient first** and offers a
   search box (name, phone or patient number), the patient you last closed in this tab (**Open … again**),
   **Today's patients** (today's appointments with their time and status: Expected, Waiting, With doctor, Done) and
   **Your recent patients · 14 days** (the patients you worked on, with your last change), as large cards. One click
   opens that patient on the same page. The EPR never opens a patient by itself. The Appointments **List** view shows
   the same choice, and the Room schedule's **Book a session** form has the search box.
8. **Keyboard and screen readers:** on any page the first **Tab** shows **Skip to main content** at the top left;
   **Enter** jumps past the menu, top bar and patient list to the page heading, and the next Tab goes to the page's
   first field. Every icon button and menu item has a name that screen readers read out (the same as its tooltip).
   Helper text (grey) and chart labels are at least 12 px and readable against their background (WCAG AA contrast).

## 2. Finding and opening a patient

- **Search** at the top (Ctrl+K): name, phone or patient number (e.g. `4080/2026`).
- **Patients** (Front desk) lists today's and recent patients; **New patient** registers one.
- An opened patient appears as a tab at the top; you can keep several open and switch between them. Each tab shows the
  name, patient number, age and sex (e.g. `4116/2026 · 46 y · F`) and a red dot when the patient has allergies; point at
  a tab to see them in full. When the tabs do not fit, **‹ ›** arrows scroll them and **N open** lists every open
  patient to pick from, so patients with similar names are not mixed up. The patient header
  above the pages shows the name, patient number, age, **red flags** and **allergies** (red bar). Always check them.
  On screens narrower than 1440 px, once you scroll down a long page the header shrinks to one line, leaving more room
  for the form: name, number, sex and age, a red **Allergies: …** chip (point at it for severity and reaction), a red
  **⚠ N red flags** chip (opens Red flags & privacy) and the page tabs on one line (scroll them sideways; the open page
  stays in view, **More** stays on the right). Scroll back to the top to see the full header and its banners again.
  When you press Tab or a save points you to a missing field, the field is never hidden under the header or the save bar.
- Patient pages: Record, Initial exam, Doctor, Prescription, Treatments, Dispensing, Billing, Discharge, Documents, Clinical history summary and, under **More**,
  Ayurveda assessment, Treatment plan, Progress & reviews, Red flags & privacy, Clinical modules, Timeline, Visits & corrections.
  Each page's heading is the same as its tab and menu name (only **Record** is short for **Patient record**).
- **Which pages show the patient:** pages about one patient (the tabs above, Appointments and Clinical notes) show the
  patient list on the left, the patient header and the patient's details on the right. Pages about the whole clinic
  (Dashboard, Waiting room, Pharmacy, Finance, Reports, admin pages and the left menu's **Billing**, which lists every
  invoice in the clinic) do not; the open patients stay as tabs at the top to go back to.
- If you leave a form unsaved and switch patient, the EPR asks first. Unsaved text is not kept.
- **Duplicate patients** (Front desk): if the same person was registered twice, open Duplicate patients. Possible
  duplicates (same phone, same email, or same name and date of birth) are listed; or pick the two records yourself.
  **Compare**, choose the record to keep, give the reason and **Request merge**. A second, senior person (medical director
  or manager) checks and **Approves** it. Everything on the duplicate — appointments, notes, prescriptions, invoices,
  documents — then moves to the kept record, and empty details are copied over. The duplicate is archived, never deleted:
  its old number still opens the kept record (shown as "Also 1234/2026" on the patient card). A merge cannot be undone in
  the EPR, so check carefully. Portal links sent for the duplicate stop working.

## 3. Front desk

**Registering**: New patient → fill in identity and contacts → Save. The patient number is given automatically.
Type the **Date of birth** as DD.MM.YYYY: the dots are added as you type (`12031985` becomes `12.03.1985`) and the age
shows next to the label. The date must exist, be from 1900 and not be in the future; the server checks the same on
registration, corrections and the intake tablet.
When the date of birth is not known, type the **Age** in years in the small box next to it instead (0 to 130): it is
saved as an estimated date of birth and shown as "about N years". With neither, an amber note above the button says the
age will not show; you can still save and ask at the next visit.
The patient list on the left, **Today**, shows today's appointments and, below them, **Registered today, not booked**:
new patients who have no appointment yet. **Book visit** in the Patient Directory (and **Book** after a visit is
completed in the Waiting room) opens the booking window at once for that patient at the next free half hour; choose the
type, doctor and time and press Book.
If something is missing or wrong (first or last name, an unfinished date of birth or one that does not
exist, a phone number wrong for its country code, an email without @ and domain), the message shows in red under that
field, the cursor goes to the first one and "Fix the N fields marked in red" stays next to the button until they are
fixed. If the server cannot save, "Not saved: …" stays above the button. Before saving, the EPR looks for a patient already registered with the same phone (in any format) or email, the same
name (with the same or no date of birth) or the same surname and date of birth, and asks first in a **Possible
duplicate** window (Cancel / Register anyway). Open the existing record
if it is the same person. A patient who registers themselves on the **Intake form (tablet)** is not asked (they must
not see other people's names): the same check runs when the form is saved, and if a match is found the new record shows
an amber **Possible duplicate** line in the patient header and appears under **Possible duplicate patients** on the
Dashboard. **Compare and merge** opens Duplicate patients with the two records side by side (the existing record kept);
**Not a duplicate** removes the warning. A merge also settles it.
The quickest way for an existing patient: open the patient and press **Intake form** (beside Appointments); the tablet
opens that patient's form straight away. The tablet never shows a list of patients: to pick an existing patient on the
intake screen, type at least 2 letters of the name, phone or UHID (phones show only their last 3 digits).
The **Intake form (tablet)** opens full screen so the patient can fill in their own details and history. When several
patients arrive together, use **Add to list** for each (new or existing patients), then **Hand over the tablet**: after
one patient submits, the thank-you screen offers **Next patient's form**. After the last form in the list (or a single
form) it still offers **Next patient's form**, a blank form for a new patient, so the tablet can go straight to the next
person, and shows what was saved (patient number and the PDF in Documents). **Back to the EPR** and **Staff: choose a
patient** need no password (the clinic's choice): take the tablet back from the patient before pressing them. On a form
that is half filled in, **Back to the EPR** asks first ("Leave the form?"), as those answers are not saved. The answers appear at the top of the Doctor page, in the patient's **Recent history** and on the
Timeline. When the patient has no initial exam yet, the **Initial exam** page opens already filled in from these answers
(diagnosis, symptoms, history, allergies, habits, sleep, bowels, medicines and supplements), with a note saying so: check
and change anything, then sign and save; nothing is recorded until then, and **Clear** empties the form. A form with no
answers is not used. Once an exam exists, **Fill from intake form** copies the answers in on request instead. The form checks the answers before going on: first and
last name (letters only), the full date of birth (not in the future) and the mobile number are required; the email (optional, for patients who have none), city,
weight (2 to 400 kg) and hours of sleep (0 to 24, or a range such as 6-7) must look right when given; answering Yes to allergies, smoking,
alcohol or drugs needs the details. Answering No to daily bowel movements opens an optional box for how often, e.g. "once every 7 days, with medicine";
it shows in the record, on the Doctor page tag, in the initial exam and on the signed PDF. A problem is shown in red under the question, in English and Montenegrin.

**Appointments** has a Calendar view and a List view.
- **Calendar**: click a day in Month view, or a free slot in Week or Day view, to book with a doctor or a therapist;
  click an appointment for details. Each card shows its time, patient, type, doctor and reason; where several share a
  time, **+N more** lists them all. **List** view books for the open patient. Week and Day views open at the current
  time. When a day (Week) or a doctor (Day) does not fit in the window, a button with its name at that edge (e.g.
  **Sun ›**) scrolls to it.
- **Book an appointment** (top of the calendar) opens the booking window on the next free time.
- **Room** (optional, in the booking window, when editing an appointment and on the patient's Appointments page): the
  consultation or treatment room. A room is never double-booked: if another appointment or a therapy session already
  uses it at that time you see "… is already booked 10:00–10:30" and must choose another room or time. A cancelled or
  no-show appointment frees its room. The appointment details show the room.
- Past days and times can be booked too, e.g. to record a visit that already took place: you are asked to confirm
  first, and the audit log marks it as backdated.
- **New patient** (in the booking window) registers a patient who is not yet in the EPR and books the slot in one step.
  Only the **Name** is required; add the **Mobile number**, **Age** and **Location** (town or city) if known. You are
  warned first if the name or number may already be registered. The mobile number is checked as you type (a
  Montenegrin mobile has 8 digits and starts with 6, e.g. 69 123 456; other countries 6 to 13 digits). When an age is
  given, the date of birth is marked *estimated* until the patient gives the real date on the tablet form or staff
  correct it.
- If the time is already taken (the doctor already has a patient then, the same patient is already booked then, or,
  with **Any available**, another patient is booked at that time), a warning names who is booked and asks **Book anyway?**

Types: New exam, Follow-up, Treatment, Consultation, and **Meeting** / **Lunch** for staff time (for one
person, or the whole clinic when no one is chosen; patients cannot then be booked into it without a warning, and online
booking does not offer it). Choose the **Length**; a 60-minute visit fills the whole hour. **Repeat** books every day or
every weekday, a number of times. In Week and Day view, **drag** an appointment to another time or day (in Day view, to
another doctor's column) and drag its **bottom edge** to make it longer or shorter; or open it and use **Edit / move**
(date, time, length, doctor, type, reason). **No-show** marks a patient who did not come (struck through in red).
**Cancelled** appointments stay for reference, in red: in Week and Day view in the **Cancelled** row at the bottom of the same day
(or doctor), in Month view under the day's other appointments. Their time is free to book again and they are not counted;
click one for its details.
**Delete** removes a booking made by mistake (with a repeated booking: only this one, or this and the following); a visit
that took place, has an invoice, or was booked online cannot be deleted — cancel it instead. In the list, **Complete**,
**No-show** and **Cancel** change status; **History** shows every change to the appointment — moves, change of doctor,
cancellations — with who made it and when ("Online booking sync" = changed by Waflo). A follow-up booked from a clinical
note now has a length and a doctor too.

**Waiting room** (Front desk): today's patients at your location in four columns — Expected, Waiting, In consultation
and Finished. When a patient arrives press **Check in** (they join the waiting list in arrival order, with the minutes
they have waited: amber after 20, red after 40). When the doctor is ready, **Call in**; after the visit, **Complete**.
**Check in** more than an hour before the booked time asks first (**Early check-in**). For a clinician, **Call in** also opens that patient: on the **Initial exam** for a *New exam* visit or a patient with no exam yet, otherwise on the Doctor page, so the right record is open. **Complete** shows
what is still to do before the patient leaves, each with a button to the page where it is done: a prescription waiting
at the pharmacy (**Open prescription**), no invoice for today or one not paid in full (**Create invoice** / **Take
payment**), and no next appointment (**Book**).
**Today's visit** (on every patient page, under the patient's name, when the patient has an appointment today): one
line with the steps of today's visit: **Check-in › Initial exam** (for a *New exam* visit or a patient never examined;
otherwise **Doctor**) **› Prescription › Dispense › Invoice › Discharge › Complete**. Green ✓ is done, amber ● is the
step to do now, a dashed step (Prescription, Discharge) is only needed for some visits, and – means nothing to do (no
medicines to dispense). **Next: …** on the right opens the page for the step to do now (Check-in and Complete open the
Waiting room); each step can also be clicked. When a step is done anywhere in the EPR the line updates by itself, a
message says what is next (for example "Initial exam done. Next: Invoice") and the Next button lights up for a moment.
When everything is done it shows **Visit complete**.
**Patient journey** (top of the patient's **Record** page): one line showing where the patient is: Registered, Booked,
Checked in, Exam, Assessment, Prescription, Plan, Sessions (given / booked), Dispensed (prescriptions with medicines),
Paid (invoices paid / made; only for staff who see billing) and Discharge. Green ✓ is done, amber … is part done, ✗ is
not yet and – is nothing to do. Each step opens the page where it is done.
The **Record** page also shows every tablet **intake form** as a dated entry with all the patient's answers (filter
**Intake forms**); the signed PDF is in Documents.
**No-show** records a patient who did not come; **Undo** and **Back to waiting** correct a mistake. Red flags show on the
card. Doctors can filter to **Only my patients**. The list refreshes itself every 20 seconds. A card moves to its new
column as soon as you press the button; the page scrolls to it and outlines it in green for a moment, and each column's
name and count stay at the top while you scroll it. If the change could not be saved the card goes back and the reason
is shown. **Waiting-room screen**
opens a full-screen view for a TV in the waiting room: it shows only initials and patient numbers, never full names.
If patients are still Expected more than 2 hours after their time, or In consultation for more than 3 hours, a yellow
banner offers **Mark N as no-show** or **Complete N** (each asks first). The Dashboard shows how many are waiting now
and how many were seen today. The same steps are available from an appointment in the calendar.

**Room schedule**: therapy rooms and therapists by day; book and move sessions. Appointments booked in a room show in
its column in blue ("Appointment · consultation"); click one to open the patient's appointments. The calendar cards, the
appointment details and the dashboard's upcoming appointments also show the room.

**Billing** (open patient): add treatments, medicines and programmes to an invoice, then issue it. When the patient
has a prescription not billed yet, opening Billing fills the new invoice in from it (**Add from this visit** adds
only what is not on the form yet): **Herbal therapy** first, each medicine for its whole course (dose × times a day × days, e.g. 30 ml 4 times a
day for 14 days = 1680 ml) in the dose's unit (ml, gr, or kom for capsules and tablets) at the pharmacy selling price,
or for what the pharmacy handed over, in the stock's unit, once it is dispensed. The selling price is per stock unit:
when the prescribed dose is in another unit (e.g. ml, but the stock is priced per tablet) or the stock has no unit, the
line gets no price and an amber note says what the pharmacy sells it by. Correct the unit and quantity and enter the
price. A formula mixed for one patient has no pharmacy price, so it takes the **price of its type**: herbal elixir 25 €
per litre (3600 ml shows as 3.6 l × 25.00), herbal powder 0.65 € per gram, capsules and tablets 0.40 € each and oil
126 € per litre. **Products with their own price** (Malt-CE, NEW malt and Malt India per jar, DA India, Shirisham syrup
and Bella oil per litre, Triphala ghee per kilogram) take that price whenever the prescription has their name; for a jar
the line starts at 1 with a note to enter how many. A Super Administrator changes both lists under **Billing** in the
menu > **Herbal prices**. A type without a
price, or a prescription without a number of days, still comes with price 0: enter it. Then **Treatments and other items**: each prescribed
treatment for the sessions prescribed (once daily for 3 days = 3), therapy sessions given without a prescription and
retreats at their price. A medicine of an earlier prescription dispensed after the last invoice is added for what was
handed over, unless an invoice after that prescription already has it. Check the lines before **Create invoice**. On screen every
label is in English with the Montenegrin fiscal term next to it in grey (for example **Price excl. VAT** · Cijena bez
PDV, **Total incl. VAT** · Ukupno sa PDV-om), so it matches the printed invoice, which stays in Montenegrin. With a patient
open, Billing shows only that patient: **New invoice** first, then their invoices, deposit and refunds. The list of
every invoice in the clinic is the left menu's **Billing** (or **All invoices in the clinic** at the bottom of a
patient's Billing).
- **Less common actions (⋯):** next to Details, Print and Take payment, the **⋯** button holds Fiscal codes, Request
  refund, Reopen and **Void…**. Voiding asks *why* (at least 5 characters); the reason is kept in the audit log with
  your name. An invoice on which money has been taken cannot be voided: the menu shows "Void… (refund the payment
  first)". Request the refund, then void it.
- **Discounts**: a line can have its own discount %. **Discount on the whole invoice** takes a % or an amount (€) off
  the whole invoice; it is shared over the lines in proportion to their amount before PDV, so each line's PDV stays
  right, and the printed invoice shows each line's effective discount. Any discount needs a **Reason** (pick one or type
  your own, for example "Programme package"); the reason is kept on the invoice (Details) and in the audit log but is
  not printed.
- **Quick discount** (under the lines): tick the kinds (elixirs and powders are ticked to begin with), then press 10, 20,
  25, 40 % or **Free**. Only those lines change, so elixir and powder can have 25 % while malt, oil, capsules and tablets
  have none, or powder can be free while elixir is charged.
- **Final total**: choose **Final total** instead of % or € and type what the patient pays. The difference becomes a
  discount shared over the lines, so it also needs a reason. **Details** shows the final total and who set it. It cannot
  be higher than the lines add up to: to charge more, change the price of a line. With VAT the total can differ by a cent.
- **Take payment · 10.00 €** records a payment (cash, card, bank transfer…) and prints a receipt number (`R n/year`).
  The button shows what is still owed; **Pay from deposit** shows how much the deposit can cover, and **Request
  refund** in the ⋯ menu shows the most that can be paid back. In the receipts, **Ref:** is the reference typed with
  the payment (card slip, transfer number) and **Reason:** the reason given for a refund. In the list of all invoices,
  **Fiscal no.** says **Not issued** until the fiscal invoice's codes are added (⋯ › Fiscal codes); point at it for
  what to do.
- **Request refund** (anyone who bills) asks for money to be paid back. Nothing is paid yet: the request waits in
  **Refunds waiting for approval** until a second person (Finance or a Manager, never the one who asked) approves it.
  Approval records the refund (`RF n/year`); **Reject** needs a reason; the person who asked can **Withdraw** it.
- **Deposit** card: **Take deposit** records an advance payment (`DEP n/year`). **Pay from deposit** pays an open
  invoice from the money held. **Return deposit** asks to pay unused money back; it needs a second person's approval
  like a refund, and is numbered `DR n/year` when approved.
- Invoice numbers follow the location's series (`PR 12/2026` main clinic, e.g. `PR-LDN 3/2026` London).
- **Details** shows lines, payments and receipts; **Print** prints the invoice. Printing is recorded in the audit log.
  Once something is paid, the printed invoice also shows Paid, Refunded, Net paid and Balance due.
- In **Details**, each payment and refund has **Print**: a receipt in Montenegrin and English ("Priznanica / Payment
  receipt" or "Povraćaj novca / Refund") with the number, date, patient, invoice, method, reason (refund), amount and
  signature lines. It is not a fiscal receipt.
- With two Super Administrators, one asks for the refund and the other approves it (the person who asked cannot).

**Finance**: Daily receipts (what was taken today, by method — for the till close) and the Financial summary (invoiced,
received, refunded, still owed) for a period. Both print. Deposits taken and returned count as cash in and out;
invoices paid from a deposit are shown as "From deposit" and do not count twice. Refunds and deposit returns waiting
for approval are listed at the top of Daily receipts. The Financial summary also shows **Income by service** (what each
treatment, medicine or programme brought in during the period, with its share). **Money owed** lists every open invoice
that is still not fully paid, oldest first, grouped by age (0–30, 31–60, 61–90 and over 90 days since the invoice
date); click a group to see only those invoices, click a patient to open their billing, and **Print** the list.
**Discounts** lists the invoices with a discount in a period: date, invoice, patient, amount before discount, the
discount and how it was given (per line, on the whole invoice), the reason and who made the invoice, with a total per
reason; **Print** it. Void invoices are left out.

## 4. Clinical work

- **Initial exam** and **Doctor**: assessments, diagnosis and plan. Saved records are signed and cannot be silently
  changed; corrections are made as amendments with a reason (Visits & corrections).
  - **Doctor page layout:** a row of buttons under the heading (**Intake · Assessment · Correlation · Documents ·
    Previous · Notes**) jumps straight to that part of the page; it stays under the patient header while you scroll and
    the part you are in is shown in green. Buttons only appear for parts the patient has (no intake form, no Intake button).
    The **Patient intake form** card shows the key answers (diagnosis, symptoms, allergies, medical history, present
    therapies, supplements) with amber tags for smoking, alcohol, drugs, interrupted sleep and no daily bowel movement.
    **Show all N answers** opens the rest; the browser remembers whether you keep it open.
  - **Automatic draft (Doctor page, Initial exam, Ayurveda assessment, Treatment plan and a new Clinical note):** while you type, the form is saved on the server as your **unsigned draft**
    about 2 seconds after each change. The bar at the bottom shows "Saving draft…", then "Draft saved 10:42 · not
    signed yet". If the tab closes, the connection drops or you continue on another computer, open the patient's
    Doctor page again: "Your unsigned draft from … was restored" and the text is back. A draft is only yours (other
    staff do not see it) and is **not** part of the record: press **Sign and save clinical record** to make it the
    signed record (the draft is then removed). **Discard draft** throws it away and shows the last signed record again.
    If the bar says "Draft not saved … Retrying", keep the page open until it says "Draft saved".
    A correction of an older note is not kept as a draft. The Dashboard card **Unsigned drafts** lists all your drafts
    (patient, which form, when last saved); click one to continue and sign it.
  - The **Clinical history summary** tab (next to Documents) shows the patient's active allergies, current medicines
    (the latest Initial exam's *Existing medicines* and the *Medication Reconciliation* list) and the latest vitals (from
    Clinical modules or a doctor's assessment, with date and who recorded them). Below that it shows the full history:
    **Complaint and medical history** (every doctor assessment: complaints, HPI, past and family history, diagnosis,
    findings, impression), **Initial exam history** (every initial exam with its medicines, diet and notes) and a
    **Vitals history** table. The newest entry is open; older ones open on click. It only shows; each part has a link
    to the page where it is edited.
  - **Bold and bigger letters (Doctor page):** every text box in **Clinical Assessment** and **Clinical Correlation** has a small
    bar above it: **B** bold, **I** italic, **U** underline, and three **A** buttons for normal, large and extra large
    letters. Select the words and press a button, or press it first and then type (Ctrl+B, Ctrl+I and Ctrl+U work too).
    The formatting is kept in the draft and the signed record, and shows in **Record**, **Clinical history summary** and the
    PDF reports. Text pasted from Word or a web page comes in plain. Letters, the discharge summary and the prescription
    use the words without the formatting.
  - The Doctor page has an optional **Differential diagnosis** box under **Diagnosis / assessment**. **Clinical
    Correlation** has one **Findings** box and an **Impression** box (modern and Ayurveda findings are not separated; older records that
    had two boxes open with both texts in it).
  - **Ayurveda assessment** (under **More**): the Ayurvedic assessment. Prakriti, Vikriti, Agni, Ama, **Koshta**, **Ojas**,
    **Nidra**, **Dhatu** and **Srotas**, and the **Ashtavidha Pariksha** as eight boxes (Nadi, Mutra, Mala, Jihwa,
    Shabda, Sparsha, Drik, Akriti) with **Examination notes** and an **Ayurvedic diagnosis / assessment**. Vikriti,
    Dhatu, Srotas and the eight boxes start one line high and grow as you write (up to about ten lines, then they
    scroll), so long text is never cut off; Enter starts a new line. The note boxes grow the same way. Press
    **Sign and save Ayurveda assessment**; each save is a new signed record and earlier ones are listed below. If the
    patient has no Ayurveda assessment yet, the form starts from the Ayurveda part of their latest doctor assessment.
    Saved assessments also show in the Patient record (filter **Ayurveda**) and in the Clinical history summary. The
    Doctor page itself no longer shows these fields (clinic's request).
- **Treatment plan** (under **More**): the plan made from the assessment. The top card shows the newest **Doctor's
  assessment** (diagnosis) and **Ayurveda assessment** (Prakriti, Vikriti, Ayurvedic diagnosis); the plan is linked to
  them when saved. Add therapies under **Panchakarma**, **Yoga**, **Physiotherapy**, **Speech therapy** and
  **Neuro-rehabilitation**: the therapy box suggests the
  Treatment master therapies of that category and fills in their usual frequency and duration (a name can also be
  typed). Then **Diet**, **Lifestyle**, **Goals**, a **Review date** and the **Status** (Active, On hold, Completed).
  Press **Sign and save treatment plan**; each save is a new signed version and earlier plans are listed below. Plans
  show in the Patient record (filter **Treatment plans**) and in the Clinical history summary. For therapies to be
  suggested, give them the category Panchakarma, Yoga, Physiotherapy, Speech therapy or Neuro-rehabilitation in the
  Treatment master. Every part is printed in the Treatment plan PDF (in Montenegrin: Logopedska terapija,
  Neurorehabilitacija).
  - **Doctor review:** once a plan is saved, the **Doctor review** card at the top shows the last review and the next
    review date (**Review due** when it has passed). Press **Review plan**, choose the patient's **progress** (Better /
    Same / Worse) and a **decision**, and write a note or reason:
    - **Continue**: choose the next review date and press **Sign review**. The plan is signed again unchanged, with the
      review on it.
    - **Modify**: press **Continue to edit the plan**, change the therapies, diet or goals below, then **Sign and save
      treatment plan**. The new version carries the review and its reason. **Cancel review** drops the review.
    - **Stop**: choose whether the plan becomes **Completed** or **On hold** and press **Sign review**.
    Each review is part of the signed plan version, so it shows in Earlier treatment plans, the Patient record and the
    Clinical history summary as "Doctor review".
  - **Running programme:** when the patient is in a programme, the Doctor review card shows it with its dates, the
    sessions done and its last programme review (decision and tolerance). **Review programme** opens Treatments, where
    the programme itself is reviewed (continue, modify or stop its sessions).
  - **What changed:** each plan version after the first lists its **Changes** from the version before: "+" a therapy
    added, "−" a therapy removed, "~" a therapy's frequency, duration or notes changed, diet, lifestyle, goals, status,
    next review or a newer linked assessment. A Continue review usually shows only "~ Next review". The
    current version's changes are under **Changes in the current version** in the Doctor review card; older versions
    show them in Earlier treatment plans, the Patient record and the Clinical history summary.
- **Clinical documents** (on the Doctor page and on Documents): make a **Consultation report**, a **Clinical assessment report** (history, current medicines, vitals,
  examination, findings, investigation results with review notes, diagnosis and impression; no medicines or plan) or a **Treatment
  plan** (the Ayurveda assessment report is not offered here at the clinic's request; it is printed with **Print report** on
  More > Ayurveda assessment, in English or Crnogorski, and can be saved to Documents from there) as a PDF on the clinic letterhead, in English or Montenegrin. The content comes
  from the patient's latest saved assessment, Ayurveda assessment, treatment plan, initial exam, vitals, allergies,
  prescription, programmes and next appointment, so save the assessment first. The Ayurveda diagnosis comes from the
  **Ayurveda assessment** page (older doctor assessments are used when there is none). When a **Treatment plan** has
  been saved, the Treatment plan PDF is made from it: the diagnosis and Prakriti it was based on, goals, Panchakarma,
  Yoga, Physiotherapy, medicines, diet, lifestyle and review date (without a saved plan it is made as before, from the
  prescription and exam). Add optional extra notes, press **Preview** to check it, then **Create and
  save to Documents**: it is filed under the patient's Documents as a REPORT with today's date and opens on screen.
  Empty sections are left out. Doctors can change the title, opening and closing text of each document under **Edit
  templates**; the letterhead is the one under Prescription settings. Therapists can preview but not save.
- **Other printable documents** (Documents > Clinical documents): a list of the patient's documents that print from
  their own pages (prescription, discharge summary, medical and treatment letters, investigation requests and reports,
  Ayurveda assessment report, invoices and receipts), each with where it prints and a link to that page; only those the
  user may open are listed.
- **Branding:** every generated PDF (consultation report, treatment plan, shipping documents) and every printout
  (prescription, invoice, receipt, letter, discharge summary, investigation request) carries the Ayush logo at the top.
  The PDFs put the letterhead text beside the logo, with a green rule under the letterhead and above the footer. The logo
  is `web/public/logo.png` (printouts) and `server/assets/ayush-logo.png` (PDFs); replace both files to change it.
- **Prescription**: medicines, herbal therapy (elixirs, powders, herbal capsules, herbal tablets, oil capsules and oils) and
  treatments. The pharmacy sees it for dispensing. **Print** in English or Montenegrin on the clinic letterhead.
  **Elixir with powder:** write them as two lines (each has its own formula, stock and price). When both have the same time and
  length, **Mix this powder with the elixir** is ticked and they print as one line: "Take 30 ml of herbal elixir ( … ) and mix
  with 1 gr of herbal powder ( … ), 4 times a day". Untick it when the powder is taken on its own; read the line shown
  under the row before saving. Prescriptions saved earlier keep their two separate lines.
  **Labels** (Prescription history) makes the label for mixing the therapy. Numbers in brackets are parts, and each name has
  one row with its whole amount: 27P(4) in 3 + 5 + 15 + 27P(4) + DRA for 3600 ml is one row of 1800ml. An elixir starts
  with the amount for the whole course (dose × times a day × days), a powder with 80 gr; change the total and the
  rows follow. Type only the number in a row: ml or gr is added, and the total at the top follows. The elixir and the
  powder print together on one label, each under its own heading with a line between them; untick **Print them together
  on one label** for separate labels. The print gets smaller when there are many rows: a higher label (mm) is easier to read.
- **Treatments to schedule** (Dashboard, for staff who can see clinical records): what doctors prescribed in the last
  180 days for patients of this location that nobody has booked yet, oldest first: treatment lines with sessions
  still to book ("3 of 6 to book"; "As required" when none is booked) and prescribed programmes not enrolled
  ("To enrol"). Clicking a row opens the patient's Treatments page to book or enrol. A line disappears once all its
  sessions are booked.
- **Prescribed programme:** on the **Prescription** page the doctor can choose a programme (retreat) in **Programme**,
  with an optional start date and a note; a prescription may hold only a programme. It is printed on the prescription
  ("Programme: 7-day Panchakarma retreat, 7 days, starting 18.01.2027.") and shows in Prescription history as
  **To enrol** or **Enrolled**. On **Treatments**, **Retreats & programmes** lists it under "Prescribed by the doctor,
  to enrol"; **Enrol** fills in the programme, start date and note, then **Enrol and book sessions** books its sessions
  and links the enrolment to the prescription. A prescribed programme can be enrolled only once.
- **Prescribed treatments** (top of **Treatments**): every treatment written in the patient's prescriptions, with how
  many sessions the doctor asked for (times a day × days: "Twice daily · 7 days" is 14; "As required" has no number),
  how many are upcoming (booked, not yet given), done and missed, and **N to schedule** (or **Nothing left to schedule**). **Book sessions** books the rest: choose the first day,
  the time (one per session of the day for twice or thrice daily), the minutes, how many sessions (all still to
  schedule by default; required for "As required"), and optionally a room and therapist. Sessions are booked day after
  day from the first day and linked to the prescription line, so they show on the Room schedule and the Dashboard's
  Today's treatments for therapists to record. A room or therapist that is not free at a time is left empty on that
  session and listed, to fix on the Room schedule.
- **Future sessions**: a session dated after today can only be booked (Planned) or cancelled. It shows **Upcoming**
  with **Change** and **Cancel**; **Record as done** and **Missed** appear from its day. Choosing a future date in the
  form turns the status to Planned. The server refuses a done or missed session with a future date.
- **Treatments** (formerly Therapy sessions): record each session given. Each session has a **Session type**: Panchakarma,
  Yoga, Physiotherapy, Speech therapy, Neuro-rehabilitation or Other. It is filled in from the therapy's Treatment
  Master category (a category containing "Speech" or "Neuro" picks those types) or the therapist's role, and can be
  changed. A **Speech therapy** session records the area worked on (speech / articulation, language, voice, fluency,
  swallowing, cognitive-communication), session goals, activities, performance / accuracy, swallowing safety and diet
  texture, and home practice. A **Neuro-rehabilitation** session records the condition, the **assistance level**
  (Independent, Supervision, Minimal, Moderate or Maximal assistance, Dependent), balance and gait, motor / upper limb
  function, techniques, functional progress and the home programme. A **Yoga** session also records asanas, pranayama, meditation / relaxation, modifications and home
  practice. A **Physiotherapy** session records body region, pain before and after (0–10), range of motion, techniques,
  exercises, home exercise programme and functional progress. Sessions saved before this have no type and keep all
  their notes. Above Previous sessions, buttons show only one type (All, Yoga, Physiotherapy…). A physiotherapy
  session's pain before and after also go to **Progress & reviews** as "Pain (NRS 0–10)" scores (before / after a
  session), so they appear on the pain chart. Completed sessions with their type and fields also show in the **Patient
  record** and in **Clinical history summary** ("Treatment sessions").
- **Retreats & programmes** (on Treatments): enrol the patient in a programme, which books all its sessions.
  **Start time** (optional; the label shows the programme's own time) moves the day's plan: the first therapy starts
  then and the others keep their gaps after it. As soon as a programme and start date are chosen, a line under the
  form says whether it fits: green "Free", amber when some sessions will go to another room, or red "Already booked
  on …" with what is booked (the button is then disabled). Change the date, time, therapist or room, or, if the
  other booking should go, cancel it first (Room schedule, or that patient's Treatments) and the line turns green.
  If a programme's room is taken at a session's time, another free room at the location is used (from the same
  department when the room has one); a blue line says how many sessions were "booked in another room". When no room is
  free, or the chosen therapist is busy, nothing is booked: one red line under the button says what is already booked
  and when, and whose session holds it ("by this patient's other session" or "by another patient", with the therapy,
  never the other patient's name). Choose another start date or therapist, or change the programme's time or room.
  The same patient cannot be enrolled twice in the same programme on overlapping dates; cancel the first
  enrolment, or choose dates after it.
  While it runs, the doctor presses **Doctor review**: the therapies still to come are listed; record the tolerance
  (good, fair, poor), the progress, and a decision — **Continue as planned**, **Modify the programme** (stop a therapy,
  replace it with another in the same slots, or add a therapy for chosen days; the programme can be extended by up to
  30 days) or **Stop the programme** (every session still to come is cancelled and the programme shows "Stopped by
  doctor"). Changes apply only to sessions from today on. Each review is kept with the day of the programme and what it
  changed, and cannot be edited; the last one shows on the programme.
- **Clinical modules** (under **More**): vitals, allergies / ADR, medication reconciliation, problems, outcomes,
  investigations, referrals and care plans.
- **No typing twice** (Clinical modules): allergies the patient wrote on the intake form that are not on the **Allergies /
  ADR** list yet are shown above it as buttons (**+ penicillin**, **Add all**); medicines and supplements from the latest
  Initial exam's *Existing medicines* are shown the same way above **Medication Reconciliation** (source "Initial exam
  date"). Check with the patient, then click to add; nothing is added on its own. Once all are on the list the box goes.
  Allergies on the list drive the allergy warning in the patient bar and on the prescription.
- **Investigations** (Clinical modules): **Request an investigation** with the test, type (e.g. Blood test, MRI), the
  clinical information / reason, **Routine** or **Urgent**, and the laboratory or imaging centre (optional). Each request
  shows **Requested**, **Result received**, **Reviewed** or **Cancelled**. **Print request** prints it on the clinic
  letterhead (English or Crnogorski, chosen above the list) with the patient's details and allergies, to hand to the lab
  or save as PDF. **Cancel request** (with a reason) while it is still waiting for its result.
  Once a result is in, **Print report** prints the **Investigation report** on the letterhead: the test, type, lab,
  request and result dates, the result (marked abnormal or within normal limits), the attached report's name, who
  entered it and the doctor's review. **Print all results** (above the list, with optional from / to dates) prints every
  result of the patient in one **Investigation results** report. Both print in the language chosen above the list and
  are recorded in the audit log.
  When the result comes back, **Add result**: the result date, a summary, **Abnormal result** if it is outside the
  normal range, and the report. The report must first be uploaded on the patient's **Documents** page; it then appears
  in the **Report (from Documents)** list. The request shows **Result received** and a link to open the report. Until a
  doctor has reviewed it, **Correct result** changes it. A doctor then presses **Mark reviewed**, with an optional note
  (e.g. "discussed with patient, repeat in 3 months"); it shows "Reviewed by … on …" and can no longer be changed.
  Nurses may enter results; only doctors mark them reviewed. Every investigation also shows in the **Clinical history
  summary** ("Investigations", with request, result, report and review) and in the **Patient record** (filter
  **Investigations**, on the day it was requested).
- **Progress & reviews**:
  - *Record scores* on the scales (pain 0–10, sleep, stress, WHO-5, weight, blood pressure…), choose the timepoint
    (baseline, during, end, follow-up) and whether the patient reported it.
  - *Review points*: plan reviews at the clinic's standard weeks (e.g. 2, 4 and 12 weeks after the start) or a single
    date. Mark them done or missed. Due reviews appear on the Dashboard.
  - The charts show each scale over time.
- **Discharge**: the form opens filled in from the record (latest diagnosis, and the latest prescription's medicines
  and treatments), marked as such; check and change them, or **Clear**. Saved summaries list the diagnosis and condition.
  Above **Sign & Save** a checklist shows what is still open: initial exam, prescription, medicines
  still at the pharmacy, invoice and payment, each with **Open** to go and do it. With a red item the summary is only
  signed with a **reason to discharge anyway**, kept in the audit log. When the patient is still checked in or in
  consultation in the Waiting room, **Also complete today's visit** (ticked) completes the visit when the summary is signed.
- **Discharge**: discharge summary for the patient and their doctor. **Print / PDF** prints a saved summary on the
  clinic letterhead (choose "Save as PDF" in the print dialog for a file); the print is recorded in the audit log.
  Choose **English** or **Crnogorski** above the saved summaries: headings and patient details print in that language.
  The title, opening text and closing text come from the **Discharge summary** template (Doctor > Clinical documents >
  **Edit templates**, in both languages); the letterhead is the one in Prescription settings.
- **Letter templates** (Doctor or Documents > Clinical documents > **Letter templates**, for doctors): the clinic's
  letters: Referral letter, Medical certificate, Sick leave / fitness for work, Treatment letter and To whom it may concern
  to start with. (The Treatment letter is also added to a list the clinic saved before it existed; once the list is
  saved again, it stays as the clinic left it.)
  Each has a name and a subject and text in English and Crnogorski (an empty Crnogorski text uses the English one).
  Words in braces are filled in from the record when a letter is written: {patient_name}, {dob}, {uhid}, {sex},
  {date}, {doctor}, {diagnosis}, {recipient}, and for treatment: {medicines} (latest prescription), {treatments} (the
  treatment plan's therapies and the prescription's treatments), {programme} (the running programme, else the one
  prescribed), {plan_goals} and {next_review} (from the treatment plan); one item per line, "—" when there is none.
  Add a template with **Add template**; remove one with **Remove this
  template** (letters already written are kept).
- **Letters** (Discharge page > **Write a letter**, for doctors): choose a letter template and English or Crnogorski;
  the subject and text are filled in from the patient's record (name, date of birth, patient number, latest diagnosis,
  your name). Add the recipient, change the text as needed and press **Sign & Save Letter**. Saved letters are listed
  under **Saved letters** with **Print / PDF**: the letter prints on the clinic letterhead in the language it was
  written in. Letters also appear on the Clinical history summary.
- **Timeline**: everything about the patient in date order. Click an entry (or press Enter on it) to see it in full:
  its details with people named (doctor, who entered, reviewed or dispensed it), its lines (medicines and treatments,
  dispensed batches, invoice items, payments and refunds), and its **History**: every step and change from the audit log
  with when and who (for an appointment: booked, moved, checked in, called in, completed; for an initial exam, every
  saved version). **Open page** goes to the page where it is worked on.

## 5. Red flags and privacy

Open the patient → More → **Red flags & privacy**.
- **Add red flag** for anything everyone must see before treating (e.g. "chest pain on exertion — refer before
  Panchakarma"). Critical flags are red. The flag shows on every screen of the patient and on the Dashboard until it is
  **Resolved** with a note saying how it was dealt with.
- **Privacy and contact preferences**: record how the patient may be contacted (phone, SMS/WhatsApp, email, reminders),
  whether letters may go to their GP, newsletters, anonymised research and photos. Respect these before contacting them.
- **Patient portal link**: choose how long it works (7–90 days) → **Create link** → **Copy link** and send it to the
  patient only (e.g. by SMS or email they confirmed). The link is shown once. With it the patient sees, on their phone and
  without an account, their upcoming appointments, prescriptions, allergies, invoices and planned reviews, and can change
  their contact preferences (shown here as "by the patient (portal)"). Notes and red flags are never shown. **Revoke** a
  link at once if it was sent to the wrong person; the list shows when each link was opened.
- **Data export (GDPR)** — administrators only: downloads everything held on the patient as one file for a subject access
  request. The export is logged.

## 6. Pharmacy

- **Medicines** (Pharmacy & catalogue): the medicine master list, one entry per medicine with its **name**,
  **formulation** (herbal elixir, powder, capsules, tablets, oil capsules, oil, other), **strength**, **unit**,
  **ingredients**, a category and notes. Linking an entry to its **Herbal product** copies the product's ingredients.
  The same name with the same formulation and strength can be in the list only once. **Archive** takes a medicine out
  of use; **Show archived** and **Restore** bring it back. **Import from stock and herbal products** adds an entry for
  every medicine name in stock and every herbal product not in the list yet, and links stock batches to it; check the
  new entries and fill in strength and ingredients. The list shows how many stock batches each medicine has.
  Doctors and pharmacists can change the list; everyone who sees products can read it.
- **Stock and prescriptions use the list.** In **Pharmacy → Stock → Add stock**, **From the medicine list** fills the
  name, formulation, strength and unit and links the batch to the medicine; its ingredients show under the medicine
  in the stock list. On the **Prescription** page the medicine name suggestions come from the list (then from stock);
  for a listed medicine the row shows its formulation, strength and ingredients. The suggestions are those listed
  under the row's form (plus names with no form); picking one keeps the form the doctor chose, and a name listed under
  another form is marked "listed as …". Changing the form sets its usual dose unit (elixir ml, powder gr).
- **Dispensing** is in two places: the sidebar page lists the whole clinic's waiting prescriptions; the patient's
  **Dispensing** tab (between Treatments and Billing, for users who may dispense) shows only that patient's, with what
  was already handed out below.
- **Dispensing**: only prescriptions with at least one medicine wait here. Each card shows **Waiting N days** from 3 days
  (red from 7). When another waiting prescription for the same patient was written within 2 hours, a yellow **Possible
  duplicate** box names it (number, minutes apart, prescriber): check with the prescriber before dispensing more than one.
  Each prescription first needs the pharmacist's review. Tick the checks (patient and allergies, doses,
  interactions, prescription complete) and press **Validate**, or write a note and press **Query prescriber** if
  something must be checked — a queried prescription stays in the list, marked Queried, until it is validated.
  The list is newest first; type a patient's name, UHID or the prescription number in the search box to find it.
  **Your own prescription** is marked "You wrote this prescription": another person should validate it. If nobody else
  can, write the reason; it is saved with the prescription ("Validated by the prescriber: …") and in the audit log.
  Then **Dispense**: pick the batches actually handed over for each prescription line. Stock is deducted at once.
  "For how long" is always in days (3 to 90, with 15, 30 and 45); one medicine cycle is 30 days. Older prescriptions
  that say "1 month" are counted as 30 days.
  When the doctor gave a duration ("For how long", for example 14 days), the quantity for the course is suggested
  (dose × times a day × days) with the batch that expires first and has enough stock; check and change it if needed.
  A formula mixed for one patient, such as 3(1) + 27P(3) + 33, is not in the pharmacy stock: choose **Mixed for this
  patient (not from stock)** (already chosen for formulas), check the quantity and confirm. No stock is deducted, and the
  history shows "mixed for this patient" instead of a batch. A medicine the pharmacy stocks always needs its batch.
  A batch whose formulation is written as its name (for example "Herbal powder") matches a prescription line of that
  formulation.
- **Dispensing history** (patient's Prescription page, under Prescription history): everything the pharmacy handed
  out to this patient, newest first: when, the prescription number, who dispensed it, the location, and for each
  medicine the quantity, batch and expiry date (an expired date is shown in red). Prescriptions with medicines still
  waiting at the pharmacy are listed first with their review state (To check, Checked to dispense, Queried). Prescription
  history shows the date and person next to **Dispensed**. The same dispensings appear in the Patient record
  (filter **Dispensing**) and in the Clinical history summary (**Medicines dispensed**).
- **Pharmacy → Dispensed**: every medicine line dispensed at this location, mixed formulas included, newest first: when, the patient
  and number, the prescription, the medicine, batch, expiry, quantity and who dispensed it. Search by patient, number,
  medicine or prescription number, and choose a date range. **Batch trace** (for a recall): type a batch number, or
  click a batch in the list, to see every patient who received that batch. **Export CSV** saves the lines shown.
  Click a patient to open their Prescription page. Opening the log is recorded in the audit log.
- **Pharmacy → Stock**: batches per location with expiry and quantity. "Storage place" is the shelf.
  **Adjust** writes stock off or corrects it with a reason: expired, damaged, lost, returned to supplier (remove);
  found in count, returned by patient (add); count correction or other (either way, with a note). Every adjustment,
  and every change of quantity made with **Edit**, is listed under **Adjustments** with who did it and the quantity
  before and after. Adjustments cannot be changed or deleted; correct a mistake with another adjustment.
- **Orders**: a purchase order to a supplier (number `PO n/year`): choose the supplier, the expected delivery date and the
  medicines with quantity and cost. **Add low-stock medicines** fills in every medicine at or below its reorder level,
  enough to reach twice that level. **Print** gives the order to send to the supplier. An order is *Ordered*, then
  *Partly received* or *Received* as deliveries come. **Close** a partly received order when the rest will not come, or
  **Cancel** one that nothing was received for (both need a reason). **Receive** opens Purchases with the order filled in.
- **Purchases**: record a delivery from a supplier (number `NAB n/year`); quantities are added to the batch, or a new
  batch is created. Choose **Against purchase order** to fill in what is still outstanding on an order; change the
  quantities to what actually arrived (never more than is outstanding — add any extra as a separate line).
- **Suppliers**: the supplier list. **Report**: stock value, expiring soon, low stock, purchases and dispensing.

## 7. Dashboard and reports

The **Dashboard** shows today's appointments, red flags, reviews due, open invoices and stock alerts for your role.
Administrators also see when the **last backup** was made (green when within the backup policy, 7 days unless changed;
details and the backup log in System health).
Every number tile at the top opens the page behind it (› at its top right): Patients, Waiting room, Billing, Finance,
Dispensing, Pharmacy, System health or the Audit log (Failed logins opens it filtered to failed sign-ins). A list
that has more entries than it shows ends with **Show N more**, which opens the rest in place (**Show fewer** closes it).
The **New patients** chart names the months it covers (e.g. Jul – Dec 2026) and says when the first months are empty
because nobody was registered then, or because the EPR's patient records start later.
**Reviews due · 14 days** lists review points and, for clinical staff, **Treatment plan review**: each active treatment
plan whose next review date has passed (Overdue) or falls in the next 14 days, for patients registered at your
location. Clicking a plan review opens the patient's Treatment plan, where **Review plan** records it.
**Today's treatments** (staff who see appointments): every treatment session booked today at your location, in time
order, with the patient, therapy, room, therapist, programme and status (Planned, Done, Missed; cancelled ones are
left out), and how many are done and still to come. Therapists with sessions today can tick **Only mine**. Click a
row to open the patient's Treatments page; **Open room schedule** shows the full day.
**Ongoing programmes** (staff who read clinical records): every programme running at your location: the patient, the
programme and its dates, **Day N of M**, sessions done of those booked (and missed), sessions today and the last doctor
review. A programme past its end date that is still open shows **Ended, not closed**: complete or stop it on the
patient's Treatments page. Click a row to open that page.
**Investigations** (doctors and nurses): investigations still open for patients registered at your location. Results
waiting for a doctor's review come first (**To review**, abnormal ones at the top), then requests still **Awaiting
result** (urgent first, then the oldest), with who requested it and how many days it has been waiting. **Only mine**
shows only those you requested. Click a row to open the patient's Clinical modules, where you add the result or mark
it reviewed. Reviewed and cancelled investigations leave the list.
**Prescriptions awaiting dispensing** (pharmacist and Super Administrator): the prescriptions with medicines still to be dispensed, newest first (your own that the pharmacist queried come first): the patient, the prescription number, the prescriber, how many medicines and how long it has been waiting. Prescriptions with treatments only are not listed: there is nothing to dispense, and their sessions are booked on Treatments. **Waiting N days** shows from 3 days (amber) and turns red from 7. **Yours** marks the prescriptions you wrote, so someone who both prescribes and dispenses sees one list, not two. **and N more** opens Dispensing. The label shows the pharmacist's review (Not reviewed, Validated, or Queried with the query note) and a red **Allergies** label when the patient has active allergies (hover to see them). Click a row or **Open dispensing** to dispense.
**Your prescriptions waiting** (doctors who do not dispense): your own prescriptions with medicines that the pharmacy has not dispensed yet, with the same **Waiting N days** label. Any the pharmacist has **Queried** come first, with who queried and the note, and the card shows how many are queried; click the row to open the patient's Prescription page, for example to write a corrected prescription, and let the pharmacist know. The card is hidden when nothing of yours is waiting.
**Refunds waiting for approval** (whoever can approve refunds): refunds and deposit returns that are waiting, with the patient, invoice, amount, reason, who asked and how long it has waited. **To approve** marks the ones you can approve; **Yours: another person approves** the ones you asked for. Click a row to open Finance, where you approve or reject. The card is hidden when nothing is waiting.
**Outstanding** and **Open invoices** (reception, finance, managers): Outstanding is what is still owed on open invoices at your location (invoice totals less payments, plus refunds), the same figure as on Billing. The Open invoices card starts with **Received today**: the money taken today after refunds, split by Cash, Card and Bank, with a link to the Finance page's daily receipts; its list shows each invoice's total and what is still owed on it.
**Recent activity** (Super Administrators, managers, the medical director and auditors): the latest entries of the audit log: when, who, what (for example Opened patient chart, Dispensed prescription, Signed in), the patient's number, the location and details. The header shows how many events and failed sign-ins there were in the last 24 hours. Use **Patient records**, **Changes** or **Sign-ins** to narrow it, and **Open audit log** for everything, with search and export. Looking at a screen with no patient (a list, a report, the dashboard itself) is recorded in the audit log but left out of this feed.
**Your recent activity** (everyone who can open patients): the patients you worked on in the last 14 days, most recent first: the last thing you changed for them (for example Wrote letter, Took payment, Booked appointment) or, if you only looked, the last screen you opened, and how many actions. Click a patient to pick up where you left off. It is built from your own audit entries only; nobody else's work shows here.
**Reports** (Super Administrators, managers, finance, medical director): appointments and attendance, sessions, new patients, revenue,
programme sales, therapist and room use, outcomes — for any period up to a year, printable.
**Clinician utilisation** shows each doctor: appointments booked with them (attended, no-show, cancelled, upcoming),
hours booked against the hours available (their weekly hours from the online booking set-up, else 8 h days Mon–Sat,
less all-day leave), and the assessments, Ayurveda assessments, initial exams, treatment plans and prescriptions they
wrote for this location's patients. Only clinical roles (doctor, Ayurveda physician, modern medical consultant, medical
director) are listed for records and prescriptions; an administrator who wrote one is not counted as a clinician.
**Therapist utilisation** also splits each therapist's completed sessions by
session type (Panchakarma, Yoga, Physio, Speech, Neuro-rehab, Other) and shows the average physiotherapy pain before → after.
Below the table, **Neuro-rehabilitation assistance level** counts the patients with two or more completed
neuro-rehabilitation sessions in the period that record the assistance level, comparing their first and last session:
improved (less assistance), unchanged, or needing more assistance. The printed report has the same figures.
**Programme completion** lists each programme running in the period: enrolments active, completed, stopped by the
doctor and cancelled; completion (completed out of those that ended, i.e. completed or stopped); sessions done of
those booked, missed sessions and attendance.
**Outcome summary** takes, for each scale, every patient with a baseline (first) score and a later score in the
period: how many improved, stayed the same or got worse (by the scale's direction), the average baseline → latest,
the same split by the kind of sessions the patient had (Panchakarma, Yoga, Physiotherapy, Other) and by programme,
and the list of patients (names only for staff who may read clinical records). On the same day a score "after a
session" counts as later than the one "before" it.
**KPI targets** (link at the top of Reports; managers, the medical director and Super Admin can change them):
switch each key figure on or off and give its target (appointment attendance, no-show rate, clinician, therapist and
room utilisation, programme completion and attendance, patients improved, new patients, money received). Below,
give each outcome scale a **meaningful change**: a patient counts as improved or worse only when their score moved by
at least that much (e.g. Pain 2), smaller changes count as unchanged. Empty means any change counts.
The switched-on KPIs show at the top of Reports for the chosen period: the actual value, the target and **Met**,
**Not met** or **No data** (with an icon), and how many are met; the print starts with the same table. Utilisation KPIs
are total hours booked over total hours available (clinicians: only those with appointments); patients improved
counts every scale that has a direction. Under each KPI, **Based on …** says what it was worked out from (e.g. "10 of
12 appointments due", "2 clinicians · 13.5 h of 240 h") and **Small sample** marks a percentage from fewer than 5 cases,
which one more case can change a lot; the print has the same in a **Based on** column. Test records count like any other:
remove them from the live system so they do not change the figures.

## 7a. Settings (administrators)

**Administration > Settings** shows all of the clinic's settings on one page with their current values and when they
were last changed; **Open** goes to the page where each is changed, **Edit here** changes it on the page.
**Print configuration** and **Export CSV** give the whole list on paper or as a file. See the admin guide.
A yellow box at the top, **N settings need attention**, names each setting with a problem, says what is wrong (for
example "No backup is recorded", or a timezone or country code that is not Montenegro's) and links to where it is fixed.

**Patient details to check** (System health, Super Administrators): patients whose phone or date of birth the EPR would
no longer accept, whose name is one word (no surname), or who have neither date of birth nor phone, with what to check.
Nothing is changed there: **Open** opens the patient on Visits & corrections to correct the details. Records from before
the checks or from an import show up here.

## 8. Locations and departments (administrators)

- **Locations & departments** (menu): add a location, its short code and invoice series; close one that is no longer
  used. Patient records are shared by every location.
- **Location overview** (same page, **View** on a location): the location at a glance: staff (with roles and
  departments; Super Administrators work at every location), rooms, every service with the clinic rate, the price at
  this location and whether it is offered here, and counts of patients registered there and upcoming appointments.
  It only shows; change staff on the Users page and services or location prices in Treatment master.
- **Records from other locations** (Locations & departments): choose whether staff may open the record of a patient
  registered at another location who has never been booked or treated at theirs. **Open** (default): yes, marked in
  the Audit log. **Ask for a reason**: a window asks for the reason (Continuing care, Emergency, Administration or
  Other with details); the record then opens and stays open to that person for 12 hours. **Super Administrator and
  Medical Director only**: others are refused with a message. With **Ask for a reason**, Super Administrators and the
  Medical Director give a reason too; with **Super Administrator and Medical Director only** they open them directly.
  The Dashboard card **Records from another location · 7 days** counts these openings and links to the Audit log. Patients from another location show its name in the patient search.
- **Records opened from another location** (Audit log): every entry shows the location the user was working in.
  When someone opens a patient registered at another location who was never booked or treated at their own, the entry
  is marked "Patient at {location}". Tick **Only records opened from another location** to list just those; the CSV
  export has the same columns.
- **Reading the Audit log**: each entry fits on one line, with the time as "17 Dec 2026, 14:58". Details are in words
  ("Provider", "Skip reason") and name the people, patients (with their number), rooms, programmes, departments and
  locations rather than showing their ids; an id with no name is shown as **record no. 3f9a2c1b…** (the start of its
  internal number, explained above the list), and pointing at the details shows it in full. Sign-in entries say
  **sign-in session**, not to be confused with therapy sessions. The newest 100 entries load first; **Load 100 more** adds the next older ones, as far
  back as the filters reach ("That is the oldest entry for these filters"). **Export CSV** takes up to 5,000 entries,
  with the names in "Record name" and "Details" and the full ids in "Details (ids)".
- **All locations** (Reports, last card): for someone who works at more than one location (a Super Administrator
  works at all of them): every location side by side for the same period: appointments, attendance, no-show rate, new
  patients, therapy sessions, clinician / therapist / room utilisation, programmes, patients improved, invoiced,
  received, outstanding and how many KPI targets were met. The other cards stay for the location you work in; it is
  also in the print.
- **Departments** (same page): add the clinic's departments, e.g. Consultation, Panchakarma, Yoga, Physiotherapy. They
  are the same at every location. The list shows how many staff, rooms at your location and services each has. A
  closed department can no longer be chosen; reopen it if needed.
- **Users**: tick where each person **works at** and the **departments** they belong to. The calendar, the "With" list
  and the therapist list only show staff who work at the location you are signed in to.
- **Treatment master, safety note**: each treatment has a *Safety note / precautions* field, shown under its name in
  the list. Changing the price or anything else keeps the note.
- **Treatment master**: give each service and each treatment room a department. With more than one location, each
  service shows whether it is **Offered** at your location; in the row's **⋯** menu press **Not offered here** to hide it there (it disappears
  from the invoice, prescription and programme pick lists at that location only) and **Offer here** to bring it back.
- **Removing things (Treatment master, rooms, stock, herbal products, programmes):** Remove sits in the row's **⋯**
  menu, not beside Edit. The app asks first (red button); afterwards the message at the bottom right has **Undo** for
  10 seconds, which brings the entry back as it was. Removing a stock line also asks why (it goes into the audit log);
  to correct a quantity use **Adjust** instead. Every "Are you sure?" question in the EPR is now a window inside the
  app, not the browser's own pop-up.
- **Retreats & programmes** (Pharmacy & catalogue): a programme has a name, number of days, price and one line per
  therapy (Therapy, From day, To day, Start time, Minutes, Room). On a wide form each therapy is one row under the
  column names; on a narrow window (or with the menu pinned open on a small laptop) each therapy is a small card with
  its own labels and a **Remove** button.

## 9. If something goes wrong

- A message at the bottom explains most problems (e.g. a missing field). Fix it and save again.
- "Something went wrong" page: press **Try again**. The error is recorded automatically for the administrator; tell them
  the time and what you were doing.
- If the EPR is unavailable, follow the clinic's paper downtime procedure and enter the records afterwards.
