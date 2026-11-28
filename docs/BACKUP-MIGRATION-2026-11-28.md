# SPLARO Production Backup & USA VPS Migration Notes (2026-11-28)

## 1. Live Server Source (যে সার্ভার থেকে ব্যাকআপ নেওয়া হয়েছে)
- **Live Domain:** `splaro.co` (`admin.splaro.co`)
- **Live VPS IP:** `147.93.171.45` (SSH alias: `splaro-vps`, key: `~/.ssh/splaro_vps`)
- **Active App Path on VPS:** `/var/www/splaro`
- **Active Database:** VPS-এর নিজস্ব **PostgreSQL** (`127.0.0.1:5432/splaro_db`) — কোনো Supabase বা Neon কানেক্টেড নয়।
- **Redis:** `127.0.0.1:6379`
- **Persistent Uploads Path on VPS:** `/var/www/splaro-shared/uploads`

---

## 2. Backup Location on Mac (ম্যাকে ব্যাকআপ কোথায় রাখা হয়েছে)
সব ব্যাকআপ ফাইল আপনার ম্যাকের এই ফোল্ডারে সুরক্ষিতভাবে রাখা আছে:

`/Users/sourove/splaro-migration-backup-2026-11-28/`

| ফাইল | কী আছে | সাইজ / ভেরিফিকেশন |
|---|---|---|
| `splaro_db_20261128_103632.sql.gz` | পুরো PostgreSQL ডাটাবেজ (`splaro_db` — সব প্রোডাক্ট, অর্ডার, ইউজার, সেটিংস) | `354,322 bytes` (`346 KB`), `gzip -t` Verified (`DB_GZIP_OK`) |
| `uploads-2026-11-28.tar.gz` | `/var/www/splaro-shared/uploads` ফোল্ডারের সব আপলোডেড ছবি (`media`, `products-footwear`, `products-men`, `wholesale`) | `2,472,716 bytes` (`2.47 MB`), `52` টি ফাইল/ফোল্ডার এন্ট্রি |
| `.env.production` | `/var/www/splaro/.env` ফাইলের হুবহু কপি (সব API key, `ENCRYPTION_KEY`, `JWT_SECRET`, `ADMIN_SESSION_SECRET`) | `4,585 bytes`, `chmod 600` পারমিশন |
| `vps-configs-2026-11-28.tar.gz` | Nginx সাইট কনফিগ (`splaro-web`, `splaro-admin`, `splaro-api`, `splaro-lifestyle` ইত্যাদি), snippets (`splaro-uploads`, `splaro-r2-fallback`) এবং `crontab.txt` | `3,468 bytes` (`3.4 KB`), `tar -tzf` Verified |

*(নিরাপত্তার জন্য এই `.md` ফাইলে কোনো পাসওয়ার্ড বা সিক্রেট রাখা হয়নি; সব সিক্রেট কেবল `.env.production` ফাইলে সুরক্ষিত আছে।)*

---

## 3. কীভাবে ব্যাকআপ নেওয়া হয়েছে
1. পুরোনো VPS (`splaro-vps`)-এ `infrastructure/scripts/backup-db.sh` চালিয়ে `splaro_db` ডাম্প করা হয়েছে।
2. `/var/www/splaro-shared/uploads` ডিরেক্টরিটি `tar -czf` দিয়ে আর্কাইভ করা হয়েছে।
3. `scp` দিয়ে ডাটাবেজ ডাম্প, `uploads` আর্কাইভ এবং `/var/www/splaro/.env` ম্যাকে ডাউনলোড করে `gzip -t` ও `tar -tzf` দিয়ে চেক করা হয়েছে।

---

## 4. নতুন USA VPS-এ রিস্টোর করার ধাপ
1. **Stack Setup:** নতুন Ubuntu (USA) VPS-এ `infrastructure/vps/install-stack.sh` চালিয়ে Node.js, pnpm, PM2, PostgreSQL, Redis ও Nginx ইনস্টল করা।
2. **Code & `.env`:** GitHub (`sourove-a/SPLARO`, `main` branch) থেকে `/var/www/splaro`-তে কোড ক্লোন করে `.env.production` ফাইলটি `/var/www/splaro/.env` হিসেবে রাখা।
3. **Uploads Restore:** `/var/www/splaro-shared/`-এ `uploads-2026-11-28.tar.gz` এক্সট্র্যাক্ট করা:
   ```bash
   mkdir -p /var/www/splaro-shared
   tar -xzf uploads-2026-11-28.tar.gz -C /var/www/splaro-shared
   ```
4. **Database Restore:** নতুন VPS-এ `splaro_db` তৈরি করে ব্যাকআপ ইমপোর্ট করা:
   ```bash
   gunzip -c splaro_db_20261128_103632.sql.gz | psql -U splaro_user -d splaro_db
   ```
   *(DNS সুইচ করার ঠিক আগে পুরোনো VPS থেকে আরেকবার ফাইনাল DB ডাম্প নিয়ে ইমপোর্ট করলে মাঝের সময়ের কোনো অর্ডার/ডাটাও মিস হবে না।)*
5. **Build, Start & DNS:** `deploy.sh` রান করে সাইট ভেরিফাই করা, তারপর `splaro.co` ও `admin.splaro.co`-এর DNS `A` রেকর্ড নতুন USA VPS IP-তে পয়েন্ট করে SSL (Certbot) ও GitHub Secrets (`pnpm setup:github-deploy:sync`) আপডেট করা।
