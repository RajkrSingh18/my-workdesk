# Testing report – what was verified and what was NOT

Environment used to build this release: Linux sandbox, Node 22, **no MySQL server, no internet, no Prisma engines**
(the uploaded `node_modules` were Windows builds). Therefore anything that needs MySQL, Prisma's runtime, Vite/esbuild
binaries, SMTP, ClamAV or a real browser **could not be executed here**.

## ✅ Executed and passing here
| Area | How | Result |
|---|---|---|
| Server unit/security tests | `cd server && npm test` (Node test runner, `--experimental-test-module-mocks`) | **42 / 42 pass** |
| Payroll maths (pure engine) | 15 tests: fixed-30 / calendar / working-days, half day, unpaid & paid leave, weekly offs, holidays, joining date, exit date, no deduction before joining, no double deduction, statutory rules (rate/cap/eligibility/slabs/disabled), deductions + adjustments, overtime, late policy, salary-revision selection, amount-in-words | pass |
| Authorization (real Express app, DB replaced by an in-memory fake) | 13 tests: 401 without/with expired/revoked/forged/stale sessions; role claim in the token ignored; employee → every HR/admin/security/audit/payroll API = **403**; HR without permission = 403, permissions don't leak between modules; HR cannot restore/create backups; **IDOR** (another employee's document/payslip); CSRF token + cross-site Origin; strict profile schema rejects `monthlySalary`; audit API has no write verbs; security headers | pass |
| Audit | actor taken from session not body; before/after values; secrets redacted; HMAC chain verifies and detects edit/delete/reorder/truncate/wrong key; source has no audit update/delete; migration contains the append-only triggers | pass |
| Crypto & auth primitives | AES-GCM round-trip + tamper; **TOTP RFC 6238 vectors**; password policy | pass |
| Files | extension+MIME+magic-byte agreement, exe-renamed-to-pdf rejected, path traversal blocked | pass |
| Backups (crypto layer) | encrypt→decrypt round trip, ciphertext has no plaintext, tampered file / wrong key / bad checksum all detected | pass |
| Payslip PDF | generated with PDFKit, rendered to PNG and inspected visually (₹ symbol, tables, net pay, amount in words); preview watermark; revised-version label | pass |
| Prisma query/schema consistency | script cross-checked **all 366 Prisma calls** (`where/data/select/include/orderBy` keys, compound unique keys) against `schema.prisma` | 0 real problems |
| Server module graph | the whole Express app (all 16 route modules) loads and serves requests | pass |
| Client static analysis | all 33 files parse; no undefined identifiers/components | pass |
| Client smoke render | every page module links (all named imports resolve); **35 page renders** across Employee/HR/Super Admin with a fake auth context; sidebar hides items the role lacks; employee redirected away from HR routes | pass |

## ❌ NOT executed here – you must run these
1. `npx prisma generate` and **`npm run migrate`** against a real MySQL 8 (the migration SQL was written by hand and syntax-reviewed only). Run it on a **copy** of your production DB first.
2. **`cd client && npm run build`** (Vite). The code was analysed and rendered via a different JSX transform, not built by Vite.
3. End-to-end flows with a database: login/refresh/lockout, check-in/out and duplicate prevention (relies on the `(user_id,date)` unique key), leave→attendance→payroll integration, payroll workflow & finalization, payments, payslip publish/ZIP, document upload/download, audit transactions, notifications, scheduled jobs.
4. `mysqldump`/`mysql` backup & restore against a real server (the encryption layer is tested; the spawning of the MySQL tools is not).
5. SMTP delivery, ClamAV scanning, two-factor enrolment in a real authenticator app, browser UI behaviour (forms, modals, downloads, dark mode), mobile layout.
6. `npm audit` / dependency vulnerability scan (no network).

## Optional DB-backed integration test
`server/tests/integration/api.test.js` is a **template that has never been run** (no database here). It is skipped unless `TEST_DATABASE_URL` points at a throw-away MySQL database:
```bash
cd server && TEST_DATABASE_URL="mysql://user:pass@localhost:3306/mywork_test" DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy && npm run test:integration
```
Expect to fix small issues in it on first run.

## Known limitations / not implemented
- Email-OTP login (TOTP is implemented); 2FA QR image (manual key entry only); profile photo upload.
- Malware scanning only if ClamAV is installed/configured.
- Dark mode covers the shared components and main layout; a few inline colours may look light in dark mode.
- Client bundle size / code-splitting not optimised.
- Employees' payslip PDF is generated on demand from the stored snapshot (not a stored file); the snapshot is immutable once the payroll is finalized.
- Mid-month salary revisions are not prorated (a revision applies from the first payroll month starting on/after its effective date).
