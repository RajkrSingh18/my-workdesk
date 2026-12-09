# Backup & restore

## What is backed up
The whole MySQL database via `mysqldump --single-transaction --routines --triggers`, compressed and encrypted (AES-256-GCM, format `MWDB1 | iv | ciphertext | tag`).
**Uploaded documents live on disk, not in MySQL** – back up `server/storage/documents` separately (e.g. `rsync` / snapshot). Company logo: `server/storage/branding`.

## Creating backups
- UI: *Admin → Backups → Create backup now* (Super Admin or HR with `backup.manage`).
- Automatic: `BACKUP_CRON` (default `0 2 * * *`, Asia/Kolkata). Retention `BACKUP_RETENTION_DAYS` (default 30; the 3 newest are always kept).
- Each backup is re-read and verified (checksum + full decryption) before it is marked SUCCESS. Failures are recorded and all Super Admins get a notification.
- Files are in `server/backups/` (or `BACKUP_DIR`). Copy them off the server regularly.

## Key management
Backups are encrypted with `BACKUP_KEY` (falls back to `ENCRYPTION_KEY`). **Store this key separately from the backups.** Without it a backup is unreadable. Changing the key makes older backups unreadable by the new key.

## Restore from the UI (Super Admin only)
1. *Admin → Backups → Restore* on the chosen file.
2. Type the exact confirmation text, enter your password (and 2FA code if enabled).
3. The server verifies integrity, takes an automatic **pre-restore backup**, restores, and ends every session. Sign in again.
Failed integrity check ⇒ nothing is restored.

## Restore manually (disaster recovery, server only)
```bash
cd server
node -e "
import('./src/lib/backupCrypto.js').then(async m => {
  const fs=require('fs'); const key=m.keyFrom(process.env.BACKUP_KEY||process.env.ENCRYPTION_KEY);
  const out=fs.createWriteStream('restore.sql'); for await (const c of m.decryptFileStream(process.argv[1], key)) out.write(c); out.end();
});" backups/backup-XXXX.sql.gz.enc     # run with the .env variables exported
mysql -u root -p mywork_desk < restore.sql && shred -u restore.sql
```
Then restore the documents folder, start the app, and (if used) run `npm run seed:demo` to rebuild the demo workspace.

## Demo vs real data
Demo rows are flagged `is_demo = 1` in the same database; a restore replaces the *whole* database, so demo and real data are never mixed – they simply come back in the state they had at backup time.

## Test your backups
Restore a recent backup into a **separate** empty database at least quarterly and log in to confirm it works.
