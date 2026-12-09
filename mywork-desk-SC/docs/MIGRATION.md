# Upgrading an existing MyWork Desk (v1) database

The upgrade is **non-destructive** (`server/prisma/migrations/20261118000000_hrms_upgrade`): it adds columns and tables, copies old data into the new
structure, and keeps the legacy tables (`salary_settings`, `salary_records`) as an archive. The only `DELETE` removes exact duplicate holiday rows.

## Steps
1. **Back up first** (this is mandatory):
   ```bash
   mysqldump -u root -p --single-transaction --routines mywork_desk > mywork_desk_before_hrms.sql
   ```
2. Install the new code (`npm install` in `server/` and `client/`), create `server/.env` from `.env.example`.
   (Your old `.env` contained credentials – use new secrets and **rotate the old DB password / JWT secret**.)
3. Tell Prisma the old schema is already applied, then upgrade:
   ```bash
   cd server
   npx prisma generate
   npx prisma migrate resolve --applied 20260101000000_init_legacy
   npm run migrate                # applies 20261118000000_hrms_upgrade
   npm run seed                   # reference data only
   npm run create-admin           # your first Super Admin
   ```
   If the DB was created from the old `database/schema.sql` (not `prisma db push`), constraint names differ – run the migration on a copy first and check for errors.
4. Log in as the new Super Admin and complete the data:
   - set each migrated employee's **joining date** (it is empty after migration, so old behaviour is unchanged until you fill it in),
   - assign departments/designations, review the migrated **salary revision** (one `BASIC` component equal to the old monthly salary),
   - create HR users and employees as needed.

## What the migration does to existing data
| Old data | Result |
|---|---|
| `users` | every user becomes role `EMPLOYEE`, `must_change_password = 1` (old passwords predate the new policy). Old demo user stays flagged `is_demo`. |
| `employee_profiles` | gets an `EMP-###` employee code; all other new columns are empty/default. |
| attendance, adjustments, leaves, work logs, documents, payments | kept unchanged (extra columns added). Old leave rows keep status/type text. |
| `holidays` | become company-wide; same-date duplicates (per scope) removed. |
| `salary_settings` / profile salary | copied into `salary_revisions` (effective-dated, approved). |
| `salary_records` (finalized months) | copied into `payroll_runs` (status PUBLISHED) + `payroll_items` + `payslips` so employees keep their history. Legacy tables stay in place. |
| uploaded document files | the old `server/storage/<file>` layout is **not** moved automatically. Old files must be moved to `storage/documents/<userId>/<storedName>`; stored names created before the upgrade are not UUID-based and are rejected by the new safe-path check. See "Moving old documents" below. |

### Moving old documents
Old stored names are random strings but not in the new `uuid.ext` format. Run once (adapt the old folder):
```bash
node -e "
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();
(async()=>{for(const d of await p.document.findMany()){
  const old=path.resolve('OLD_STORAGE_DIR',d.storedName); if(!fs.existsSync(old)) continue;
  const ext=path.extname(d.originalName).toLowerCase(); const name=crypto.randomUUID()+ext;
  const dir=path.resolve('storage/documents',String(d.userId)); fs.mkdirSync(dir,{recursive:true});
  fs.copyFileSync(old,path.join(dir,name)); await p.document.update({where:{id:d.id},data:{storedName:name}}); console.log('moved',d.id);
}await p.\$disconnect();})();"
```

## Rolling back
Restore `mywork_desk_before_hrms.sql` into the database (`mysql -u root -p mywork_desk < file.sql`) and run the old application version.
