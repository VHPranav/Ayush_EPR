# Ayush EPR documentation

| Document | For |
|---|---|
| [USER_MANUAL.md](USER_MANUAL.md) | Clinic staff: day-to-day use by role |
| [ADMIN_GUIDE.md](ADMIN_GUIDE.md) | EPR administrator: users, locations, settings, monitoring, backups |
| [../DEPLOYMENT.md](../DEPLOYMENT.md) | Hosting operator: Render (live) and own-server installs, updates, rollback, backups, restore, monitoring |
| [SECURITY_AND_DATA_PROTECTION.md](SECURITY_AND_DATA_PROTECTION.md) | Encryption, access control, GDPR, incidents |
| [TEST_PLAN.md](TEST_PLAN.md) | Automated checks, deployment smoke test, role and acceptance tests |
| [PERMISSIONS.md](PERMISSIONS.md) | Permission matrix (generated) |
| [API.md](API.md) | API reference (generated) |
| [DATA_DICTIONARY.md](DATA_DICTIONARY.md) | Every table and column (generated) |

Regenerate the last three with `npm --prefix server run docs:generate` after changing permissions, routes or migrations.
