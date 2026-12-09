# Production deployment

Recommended layout: **one domain, one server**, nginx in front, Node API behind it, MySQL on the same host or a private network.
Same domain for web app and API means cookies are first-party (`SameSite=Lax`) and there is no CORS surface.
**Do not use serverless/ephemeral hosting** – uploads and backups need a persistent disk and the scheduler needs a long-running process.

## 1. Server preparation
```bash
sudo apt install -y nginx mysql-server mysql-client certbot python3-certbot-nginx
# Node 20 LTS via your preferred method, then:
sudo useradd --system --create-home --shell /usr/sbin/nologin mywork
sudo mkdir -p /srv/mywork-desk /var/lib/mywork-desk/{storage,backups} && sudo chown -R mywork: /srv/mywork-desk /var/lib/mywork-desk
sudo chmod 700 /var/lib/mywork-desk/{storage,backups}
```
Create the MySQL database and users as in README §3 (separate migration user and runtime user).

## 2. Application
```bash
# as the mywork user
cd /srv/mywork-desk && unzip MyWorkDesk_Complete_HRMS.zip && cd mywork-desk
cd server && npm install --omit=dev && cp .env.example .env && nano .env
```
Production `.env` essentials:
```
NODE_ENV=production
PORT=5000
CLIENT_ORIGIN=https://hr.example.com
APP_URL=https://hr.example.com
COOKIE_SECURE=true
TRUST_PROXY=1
STORAGE_DIR=/var/lib/mywork-desk/storage
BACKUP_DIR=/var/lib/mywork-desk/backups
SERVE_CLIENT=false
JWT_SECRET=…  ENCRYPTION_KEY=…  AUDIT_HMAC_KEY=…  BACKUP_KEY=…   (all different, 32+ random chars)
DATABASE_URL="mysql://mywork_app:…@127.0.0.1:3306/mywork_desk"
```
```bash
npx prisma generate && npm run migrate && npm run seed && npm run create-admin
chmod 600 .env
cd ../client && npm install && npm run build      # produces client/dist
```

## 3. Run the API (systemd)
`/etc/systemd/system/mywork-desk.service`
```ini
[Unit]
Description=MyWork Desk API
After=network.target mysql.service
[Service]
User=mywork
WorkingDirectory=/srv/mywork-desk/mywork-desk/server
ExecStart=/usr/bin/node src/server.js
Restart=always
Environment=NODE_ENV=production
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/var/lib/mywork-desk
[Install]
WantedBy=multi-user.target
```
`sudo systemctl enable --now mywork-desk` · logs: `journalctl -u mywork-desk -f`. (pm2 works equally well.)

## 4. nginx + HTTPS
```nginx
server {
  listen 80; server_name hr.example.com; return 301 https://$host$request_uri;
}
server {
  listen 443 ssl http2; server_name hr.example.com;
  # certbot --nginx -d hr.example.com fills in ssl_certificate lines
  client_max_body_size 12m;
  root /srv/mywork-desk/mywork-desk/client/dist;
  location /api/ {
    proxy_pass http://127.0.0.1:5000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
  }
  location / { try_files $uri /index.html; }
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
}
```
The API sets its own CSP/headers; if nginx serves `index.html` also add equivalent headers there (`X-Content-Type-Options`, `Referrer-Policy`, a CSP allowing `fonts.googleapis.com` / `fonts.gstatic.com`).
Alternative single-process mode: `SERVE_CLIENT=true` makes Express serve `client/dist` (still put nginx/TLS in front).

## 5. Hardening checklist
- [ ] HTTPS only, `COOKIE_SECURE=true`, `TRUST_PROXY=1`, `CLIENT_ORIGIN` = the real https origin (no localhost).
- [ ] Runtime DB user has only DML rights; migrations run with a separate user; MySQL listens on localhost/private network only.
- [ ] `.env` mode 600, owned by the service user; secrets generated randomly; keys backed up offline.
- [ ] Firewall: only 80/443 (and SSH) open; fail2ban for SSH.
- [ ] Super Admin has 2FA enabled; strong unique password.
- [ ] SMTP configured (password reset and alerts) – or tell users to ask the admin for resets.
- [ ] `BACKUP_DIR` copied off-server daily; `storage/documents` backed up; a restore was tested.
- [ ] ClamAV installed and `CLAMSCAN_PATH` set if employees upload files.
- [ ] `ENABLE_DEMO=false` on the production instance (use a separate instance/database for demos).
- [ ] OS and Node security updates scheduled; `npm audit` reviewed on each release (no blind `--force`).

## 6. Updating
```bash
# backup first (UI or mysqldump), then:
git pull / unzip new release; cd server && npm install --omit=dev && npx prisma generate && npm run migrate
cd ../client && npm install && npm run build && sudo systemctl restart mywork-desk
```
