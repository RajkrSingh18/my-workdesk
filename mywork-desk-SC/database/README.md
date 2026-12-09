# database/

| File | Purpose |
|---|---|
| `full_install.sql` | Complete schema for a **new, empty** MySQL 8 database (baseline + HRMS upgrade). Optional – `npm run migrate` does the same. |
| `legacy_v1_schema.sql` | The old single-user schema, for reference only. |

The source of truth is `server/prisma/migrations/`. See `docs/MIGRATION.md` for upgrading an existing MyWork Desk database.
