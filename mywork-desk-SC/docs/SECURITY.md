# Security design

## Authentication & sessions
- Email + password, bcrypt (cost 12). Password policy: ≥10 chars, upper+lower+digit+symbol, not common, not containing the email name / person name.
- Login does constant-time work for unknown emails (no user enumeration by timing) and returns one generic error.
- **Lockout:** `MAX_FAILED_LOGINS` (default 5) wrong passwords → locked for `LOCKOUT_MINUTES` (15). Super Admin can unlock from the Security dashboard.
- **Cookies, not localStorage:** a short-lived access JWT (`mwd_at`, 15 min, HttpOnly, SameSite=Lax, Secure in production) and an opaque
  refresh token (`mwd_rt`, HttpOnly, path `/api/auth`, 7 days). Nothing sensitive is stored in the browser's JS-readable storage.
- **Refresh-token rotation + reuse detection:** every refresh issues a new token; presenting an old one revokes the whole session and logs `REFRESH_TOKEN_REUSE`.
- Every request re-checks the server-side session row, account status, `tokenVersion` and the role/permissions **from the database** (the role inside the JWT is ignored).
- Logout, "log out from all devices" (bumps `tokenVersion`), per-session revocation, admin session revocation, forced logout after password change/reset/deactivation/restore.
- Forgot/reset password: single-use SHA-256-hashed token, 30 min expiry, identical response for known/unknown emails. The link is e-mailed only if SMTP is configured; otherwise (development only) it is printed to the server console. **No email is ever claimed to be sent when it is not.**
- Optional **TOTP two-factor** (RFC 6238, verified against the RFC test vector). Secrets are AES-256-GCM encrypted at rest. *Email OTP is not implemented.*
- New device/network sign-ins create a `SUSPICIOUS_LOGIN` security event and an in-app notification.

## Authorization
- Server-side RBAC: `requireRole`, `requirePerm`, `requireAnyPerm` on every route; denials return **403** and write `UNAUTHORIZED_ACCESS` to the security log.
- **IDOR protection:** `resolveTarget()` is the single gate for employee-specific resources. Employees can only ever resolve themselves; self-service queries put the owner in the SQL `where` (`userId: req.user.id`), so another employee's id simply returns 404.
- HR can only act on EMPLOYEE accounts; Super Admin accounts and HR accounts cannot be modified by HR. HR cannot approve their own leave or their own salary change (maker/checker).
- Demo accounts are filtered by `is_demo` in every query and are blocked from backups, security logs, settings writes.

## Request protection
- Helmet (CSP, HSTS in production, nosniff, frame-ancestors), strict CORS allow-list with credentials, `x-powered-by` removed.
- **CSRF:** every state-changing request needs `X-CSRF-Token` = HMAC(session id) (double-submit bound to the session) **and** an allowed `Origin`.
- Rate limiting: global API limiter and stricter limiters on login / forgot / reset.
- Zod validation on request bodies and query strings; strict schemas where employees submit data (extra fields such as `monthlySalary` are rejected).
- Input sanitising of control characters; React escapes all output; SQL only through Prisma (parameterised).
- Errors: 500s return a reference id only; stack traces stay in the server log.

## Files
- Allow-list: PDF, JPG, PNG, DOC, DOCX, XLSX; **extension + declared MIME + magic bytes** must agree; 10 MB limit.
- Stored under `server/storage/documents/<userId>/<uuid>.<ext>` (random name, outside any public folder, mode 0600). Path traversal is blocked by `resolveInside()`.
- Download only through `GET /api/documents/:id/download` after the ownership/permission check; `Cache-Control: private, no-store`.
- Optional ClamAV scan (`CLAMSCAN_PATH`). Without it uploads are marked `NOT_SCANNED` – **malware scanning is only active if you install and configure ClamAV.**

## Data protection
- Bank account and PAN are AES-256-GCM encrypted in the database and shown only to users with `employee.view_sensitive` (employees see them masked).
- Backups are AES-256-GCM encrypted and integrity-checked; keys live only in the environment.
- `.env` is never committed or packaged; `.env.example` has placeholders only.

## Audit & security logs
- `audit_logs` is **append-only by three layers**: no update/delete code paths (a unit test greps the source), MySQL `BEFORE UPDATE/DELETE` triggers, and an **HMAC-SHA256 hash chain** (each entry commits to the previous hash; key = `AUDIT_HMAC_KEY`). *Super Admin → Audit → Verify integrity* re-computes the chain and detects edited, removed, reordered or truncated entries.
- Business change + audit entry run in **one DB transaction** (`audited()`); if the audit write fails the change rolls back. Entries are serialised through the `audit_head` row lock.
- The actor (id, name, role) comes only from the authenticated session; request bodies cannot set it. Passwords, tokens and secrets are redacted from logged values.
- Failed/unauthorised attempts, logins, lockouts, resets, restores, CSRF rejects go to `security_logs` (separate table, update-blocked trigger).
- Limits: a database administrator who can drop triggers *and* knows `AUDIT_HMAC_KEY` could rewrite history; keep the key off the DB host and restrict the `TRIGGER` privilege.

## Known limitations
- Email-OTP login is not implemented (TOTP is).
- The 2FA setup screen shows the secret key for manual entry (no QR code image).
- Demo data lives in the same database as production (flagged `is_demo`); restoring a backup restores demo rows too – re-run `npm run seed:demo` if needed.
- Profile photo upload is not implemented.
