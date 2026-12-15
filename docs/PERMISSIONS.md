# Permission matrix

_Generated 2026-12-12 from `server/permissions.js` by `server/gen-docs.mjs`. Do not edit by hand: change the source and regenerate._

Super Administrator has every permission. A user with several roles has the union of their permissions. The API enforces these on every request; the web app hides what a user may not use.

| Permission | SUPER ADMIN | MEDICAL DIRECTOR | DOCTOR | AYURVEDA PHYSICIAN | MODERN MEDICAL CONSULTANT | NURSE | PANCHAKARMA THERAPIST | YOGA THERAPIST | PHYSIOTHERAPIST | DIETITIAN | PHARMACIST | RECEPTION | FINANCE | MANAGER | AUDITOR |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `patients.view` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |
| `patients.register` | ● |  | ● | ● | ● |  |  |  |  |  |  | ● |  |  |  |
| `patients.merge` | ● | ● | ● | ● | ● |  |  |  |  |  |  | ● |  | ● |  |
| `patients.merge_approve` | ● | ● |  |  |  |  |  |  |  |  |  |  |  | ● |  |
| `clinical.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |  |  |  |  |
| `clinical.write` | ● |  | ● | ● | ● | ● | ● | ● | ● | ● |  |  |  |  |  |
| `chart.write` | ● |  | ● | ● | ● | ● |  |  |  |  |  |  |  |  |  |
| `investigations.review` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `outcomes.write` | ● |  | ● | ● | ● | ● | ● | ● | ● | ● |  |  |  |  |  |
| `sessions.write` | ● |  | ● | ● | ● | ● | ● | ● | ● |  |  |  |  |  |  |
| `allergies.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |  |  |
| `allergies.write` | ● |  | ● | ● | ● | ● |  |  |  |  |  | ● |  |  |  |
| `medrec.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |  |  |  |
| `prescriptions.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |  |  |  |
| `prescriptions.write` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `discharge.write` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `templates.write` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `documents.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  | ● |  |  |  |
| `documents.write` | ● |  | ● | ● | ● | ● |  |  |  |  |  | ● |  |  |  |
| `intake.write` | ● |  | ● | ● | ● | ● |  |  |  |  |  | ● |  |  |  |
| `appointments.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  | ● |  | ● |  |
| `appointments.write` | ● |  | ● | ● | ● |  |  |  |  |  |  | ● |  |  |  |
| `billing.read` | ● |  |  |  |  |  |  |  |  |  |  | ● | ● | ● |  |
| `billing.write` | ● |  |  |  |  |  |  |  |  |  |  | ● | ● | ● |  |
| `contacts.read` | ● |  | ● | ● | ● | ● |  |  |  |  |  | ● |  |  |  |
| `contacts.write` | ● |  | ● | ● | ● | ● |  |  |  |  |  | ● |  |  |  |
| `pharmacy.read` | ● | ● | ● | ● | ● |  |  |  |  |  | ● |  |  | ● |  |
| `pharmacy.write` | ● |  |  |  |  |  |  |  |  |  | ● |  |  |  |  |
| `treatments.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  | ● |  | ● |  |
| `treatments.write` | ● |  | ● | ● | ● |  |  |  |  |  |  |  |  |  |  |
| `treatments.delete` | ● |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `products.read` | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |  | ● |  |
| `products.write` | ● |  | ● | ● | ● |  |  |  |  |  | ● |  |  |  |  |
| `integration.manage` | ● |  |  |  |  |  |  |  |  |  |  |  |  | ● |  |
| `billing.refund` | ● |  |  |  |  |  |  |  |  |  |  |  | ● | ● |  |
| `reports.read` | ● | ● |  |  |  |  |  |  |  |  |  |  | ● | ● |  |
| `reports.manage` | ● | ● |  |  |  |  |  |  |  |  |  |  |  | ● |  |
| `users.manage` | ● |  |  |  |  |  |  |  |  |  |  |  |  |  |  |
| `audit.read` | ● | ● |  |  |  |  |  |  |  |  |  |  |  | ● | ● |

## By role

- **SUPER ADMIN**: `patients.view`, `patients.register`, `patients.merge`, `patients.merge_approve`, `clinical.read`, `clinical.write`, `chart.write`, `investigations.review`, `outcomes.write`, `sessions.write`, `allergies.read`, `allergies.write`, `medrec.read`, `prescriptions.read`, `prescriptions.write`, `discharge.write`, `templates.write`, `documents.read`, `documents.write`, `intake.write`, `appointments.read`, `appointments.write`, `billing.read`, `billing.write`, `contacts.read`, `contacts.write`, `pharmacy.read`, `pharmacy.write`, `treatments.read`, `treatments.write`, `treatments.delete`, `products.read`, `products.write`, `integration.manage`, `billing.refund`, `reports.read`, `reports.manage`, `users.manage`, `audit.read`
- **MEDICAL DIRECTOR**: `patients.view`, `patients.merge`, `patients.merge_approve`, `clinical.read`, `allergies.read`, `medrec.read`, `prescriptions.read`, `documents.read`, `appointments.read`, `pharmacy.read`, `treatments.read`, `products.read`, `reports.read`, `reports.manage`, `audit.read`
- **DOCTOR**: `patients.view`, `patients.register`, `patients.merge`, `clinical.read`, `clinical.write`, `chart.write`, `investigations.review`, `outcomes.write`, `sessions.write`, `allergies.read`, `allergies.write`, `medrec.read`, `prescriptions.read`, `prescriptions.write`, `discharge.write`, `templates.write`, `documents.read`, `documents.write`, `intake.write`, `appointments.read`, `appointments.write`, `contacts.read`, `contacts.write`, `pharmacy.read`, `treatments.read`, `treatments.write`, `products.read`, `products.write`
- **AYURVEDA PHYSICIAN**: `patients.view`, `patients.register`, `patients.merge`, `clinical.read`, `clinical.write`, `chart.write`, `investigations.review`, `outcomes.write`, `sessions.write`, `allergies.read`, `allergies.write`, `medrec.read`, `prescriptions.read`, `prescriptions.write`, `discharge.write`, `templates.write`, `documents.read`, `documents.write`, `intake.write`, `appointments.read`, `appointments.write`, `contacts.read`, `contacts.write`, `pharmacy.read`, `treatments.read`, `treatments.write`, `products.read`, `products.write`
- **MODERN MEDICAL CONSULTANT**: `patients.view`, `patients.register`, `patients.merge`, `clinical.read`, `clinical.write`, `chart.write`, `investigations.review`, `outcomes.write`, `sessions.write`, `allergies.read`, `allergies.write`, `medrec.read`, `prescriptions.read`, `prescriptions.write`, `discharge.write`, `templates.write`, `documents.read`, `documents.write`, `intake.write`, `appointments.read`, `appointments.write`, `contacts.read`, `contacts.write`, `pharmacy.read`, `treatments.read`, `treatments.write`, `products.read`, `products.write`
- **NURSE**: `patients.view`, `clinical.read`, `clinical.write`, `chart.write`, `outcomes.write`, `sessions.write`, `allergies.read`, `allergies.write`, `medrec.read`, `prescriptions.read`, `documents.read`, `documents.write`, `intake.write`, `appointments.read`, `contacts.read`, `contacts.write`, `treatments.read`, `products.read`
- **PANCHAKARMA THERAPIST**: `patients.view`, `clinical.read`, `clinical.write`, `outcomes.write`, `sessions.write`, `allergies.read`, `medrec.read`, `prescriptions.read`, `documents.read`, `appointments.read`, `treatments.read`, `products.read`
- **YOGA THERAPIST**: `patients.view`, `clinical.read`, `clinical.write`, `outcomes.write`, `sessions.write`, `allergies.read`, `medrec.read`, `prescriptions.read`, `documents.read`, `appointments.read`, `treatments.read`, `products.read`
- **PHYSIOTHERAPIST**: `patients.view`, `clinical.read`, `clinical.write`, `outcomes.write`, `sessions.write`, `allergies.read`, `medrec.read`, `prescriptions.read`, `documents.read`, `appointments.read`, `treatments.read`, `products.read`
- **DIETITIAN**: `patients.view`, `clinical.read`, `clinical.write`, `outcomes.write`, `allergies.read`, `medrec.read`, `prescriptions.read`, `documents.read`, `appointments.read`, `treatments.read`, `products.read`
- **PHARMACIST**: `patients.view`, `allergies.read`, `medrec.read`, `prescriptions.read`, `pharmacy.read`, `pharmacy.write`, `products.read`, `products.write`
- **RECEPTION**: `patients.view`, `patients.register`, `patients.merge`, `allergies.read`, `allergies.write`, `documents.read`, `documents.write`, `intake.write`, `appointments.read`, `appointments.write`, `billing.read`, `billing.write`, `contacts.read`, `contacts.write`, `treatments.read`
- **FINANCE**: `patients.view`, `billing.read`, `billing.write`, `billing.refund`, `reports.read`
- **MANAGER**: `patients.view`, `patients.merge`, `patients.merge_approve`, `appointments.read`, `billing.read`, `billing.write`, `pharmacy.read`, `treatments.read`, `products.read`, `integration.manage`, `billing.refund`, `reports.read`, `reports.manage`, `audit.read`
- **AUDITOR**: `audit.read`
