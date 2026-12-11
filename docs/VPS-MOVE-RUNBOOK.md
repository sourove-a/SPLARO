# SPLARO — VPS backup + move runbook

Ek page. Shob command Mac theke, project folder e (`~/Desktop/Website/SPLARO-BRAND`).

## Ki ki automatic chole (kono kaj nai)

| Ki | Kokhon | Kothay |
|----|--------|--------|
| Database backup + Neon e copy + row-by-row milano — VPS e rakha dump tomar SSH key diye encrypt (`.dump.age`) | proti ghontay (:17) | VPS `/var/backups/splaro/hourly` (48 h), `daily` (30 din), Neon |
| Server kit (`.env`, SSL cert, nginx) — tomar SSH key diye encrypt | protidin 03:47 + kichu bodlale | VPS `/var/backups/splaro/kit` + Neon |
| Upload image → Cloudflare R2 | proti ghontay (:37) | R2 bucket `uploads/…` |
| Restore drill (Neon theke ashol restore kore dekhe) | proti Robibar 04:30 | Telegram e result |
| Watchdog (app/nginx/postgres/redis bondho hole chalu kore) | proti 5 min + reboot | — |
| File watch: `.env`, backup, Neon URL keu porle ba SSH key/sshd/audit bodlale Telegram alert (cron + GitHub deploy bade) | shob shomoy (auditd) | `/var/log/splaro/file-watch.log` |
| Auto-deploy | `main` e push → CI green → Deploy VPS | GitHub Actions |

Kono kichu fail korle **Telegram e lal alert** ashe (prothombar, tarpor proti 6 ghontay, thik hole shobuj).
Protidin shokal 10 tar por ekta "backup ok" heartbeat ashe — **heartbeat na ashle kichu ekta bondho**.

**Dui server kokhono ek sathe Neon e likhte parbe na.** Neon mone rakhe kon server "primary"; onno server
(move er majhe old box, ba mara VPS abar chalu hole) Neon overwrite korte gele thame + Telegram alert dey.
Move er shomoy `vps:move` nijei notun box ke primary kore. `--cutover` er por old box e `/etc/splaro-retired`
thake — tokhon oi box e deploy, backup, watchdog kichui chole na.

**Encrypted backup kholar niyom (Mac e):** VPS root o egula porte pare na — chabi shudhu `~/.ssh/splaro_vps` e.

```bash
scp -i ~/.ssh/splaro_vps root@13.140.236.7:/var/backups/splaro/hourly/splaro_db-YYYY-MM-DD-HHMM.dump.age .
age -d -i ~/.ssh/splaro_vps splaro_db-YYYY-MM-DD-HHMM.dump.age > db.dump
```

`~/.ssh/splaro_vps` harale purono encrypted backup ar khola jabe na — key ta Mac er baire ekta nirapod jaygay (password manager / USB) copy rekho.

Shob script git e (`infrastructure/vps/`). Proti deploy e `install-ops.sh` chole, tai server shob shomoy git er moto thake.

## Ekbar kora (setup)

### 1. Neon connect (database er off-site copy)

1. <https://neon.tech> → Google diye sign up.
2. **New project**: name `splaro-mirror`, **Postgres version 16**, region **AWS US East (N. Virginia)**.
3. Dashboard → **Connect** → *Connection pooling* **OFF** → connection string copy.
4. Mac e:
   ```bash
   pnpm vps:mirror
   ```
   Paste koro (screen e dekhabe na) → Enter. Script nije check kore, VPS + Mac e save kore, prothom backup chalay.

Connection string chat e / kothao paste korbe na — shudhu ei command e.

### 2. Mac e `age` (kit kholar jonno, ekbar)

```bash
brew install age
```

### 3. Shob thik ache kina dekho (jekono shomoy)

```bash
pnpm vps:check
```

Shob ✔ hole: VPS hariye geleo data, secret, image kichui harabe na.

## Notun VPS e jabo (old VPS chalu ache)

1. Contabo te notun VPS order: **Ubuntu 24.04**, SSH key = `infrastructure/vps/authorized-keys/splaro-mac.pub` er lekha.
   (Key dite bhule gele: Contabo web console e login kore `/root/.ssh/authorized_keys` e oi line paste.)
2. Build (old site cholte thake, kono downtime nai):
   ```bash
   pnpm vps:move -- --to NOTUN_IP
   ```
   Code, secret, SSL, database, image, build, start — shob kore, tarpor notun IP te site/admin/API/image/integration key check kore.
3. Final switch (2–3 min order nebe na, tarpor old box notun box e forward kore):
   ```bash
   pnpm vps:move -- --to NOTUN_IP --cutover
   ```
4. Cloudflare/DNS e `splaro.co`, `www`, `admin`, `api` er A record → `NOTUN_IP`.
5. DNS change hole:
   ```bash
   pnpm vps:move -- --to NOTUN_IP --finish
   ```
   GitHub auto-deploy notun box e shift kore, SSL renew test kore, prothom backup chalay.
6. Kichu din por Contabo te old VPS cancel.

## Old VPS mara gese (rescue)

Same command — script nije bujhe old box e SSH hoy na, tokhon:
database **Neon** theke, image **R2** theke, secret + SSL **encrypted kit** theke (Mac e tomar key diye khole).

```bash
pnpm vps:move -- --to NOTUN_IP
```

Tarpor DNS → `NOTUN_IP`, tarpor `--finish`. Nirdishto diner data lagle: `--snapshot 2026-12-01` (30 din porjonto).
Neon nije o 6 ghontar moddhe jekono muhurte fire jete pare (Neon dashboard → Restore).

## Kichu bhul hole

| Dekhcho | Koro |
|---------|------|
| Telegram: backup FAILED | `pnpm vps:check` → kon line lal dekho; VPS e `/var/log/splaro/db-backup.log` |
| Telegram: uploads missing in R2 | R2 key bodleche? `.env` er `CLOUDFLARE_R2_*` thik koro |
| Heartbeat ashe nai | VPS bondho / cron bondho — `pnpm vps:check` |
| Deploy hoy nai | GitHub → Actions → CI lal? fix kore abar push. Deploy fail hole site nije ager version e fire jay |
| `vps:move` majhe theme gese | Old box chalu e thake; shudhu abar same command chalao (idempotent) |
| Telegram: `not-primary` | Ei server ar primary na (move hoye gese). Old box hole Contabo te cancel. Notun box hole: `ssh root@NOTUN_IP SPLARO_MIRROR_TAKEOVER=1 /opt/splaro/ops/db-backup.sh` |
| `vps:move` bole "refuses SSH but still serves the shop" | Old box beche ache, shudhu SSH bondho (fail2ban?). Contabo console theke thik koro — rescue chalaba na |

## Kothay ki thake

| Jinish | Path |
|--------|------|
| Neon URL (VPS) | `/root/.splaro-mirrors` (root only) |
| Neon URL (Mac, rescue) | `~/.splaro/recovery.env` |
| Kit kholar key | Mac `~/.ssh/splaro_vps` (eta harale kit khola jabe na — 1Password e o rakho) |
| Backup status | VPS `/var/lib/splaro/*-status.json` |
| Logs | VPS `/var/log/splaro/` |
| Scripts | `infrastructure/vps/ops/`, `move-vps.sh`, `provision.sh`, `install-ops.sh`, `connect-mirror.sh` |
