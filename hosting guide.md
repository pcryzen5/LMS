# LearnSphere Self-Hosting Guide (Single Ubuntu VPS)

This guide covers hosting the **entire LearnSphere stack** — **frontend, backend API, background worker, and PostgreSQL database** — on a single Ubuntu VPS using Docker Compose and Caddy (for automatic HTTPS).

Your repository already includes Docker and Nginx templates:
- [docker-compose.prod.example.yml](docker-compose.prod.example.yml)
- [deploy/backend.Dockerfile](deploy/backend.Dockerfile)
- [deploy/frontend.Dockerfile](deploy/frontend.Dockerfile)
- [deploy/nginx.conf](deploy/nginx.conf)

> **Important honesty note:** These Dockerfiles and Compose files have **not** been built or tested against a live Docker engine in the Windows authoring environment yet. Follow the verification checks carefully on your first build.

---

## 1. Minimum VPS Specs & Prerequisites

- **OS:** Ubuntu 22.04 LTS or Ubuntu 24.04 LTS
- **Size (recommended minimum):** `2 vCPU`, **`2 GB` RAM** (with `2 GB` swap enabled if small), **`25–40 GB` SSD** *(PostgreSQL + Node builds + Docker layers + uploaded documents need headroom)*
- **Domain name:** Point an `A` record (e.g., `lms.yourdomain.com`) to your VPS IP.
  - **Required for production login:** `NODE_ENV=production` sets session cookies as **`Secure`**, so browsers will **not** store login cookies over plain `http://<IP>`.

---

## 2. Prepare the VPS

SSH into your VPS as a sudo user and run:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y ca-certificates curl git ufw

# Install Docker Engine + Compose plugin (official convenience script)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker

# Lock down firewall (allow SSH, HTTP, HTTPS only — never expose 5432 or 5000 publicly)
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

*(Recommended on a 2 GB RAM VPS — add 2 GB swap so `npm ci` / `vite build` does not run out of memory):*

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## 3. Get Your Code onto the VPS

First, commit and push your latest local changes (never commit `.env` or `.env.production`). Then on the VPS:

```bash
sudo mkdir -p /opt/learnsphere && sudo chown "$USER:$USER" /opt/learnsphere
git clone <your-repo-url> /opt/learnsphere
cd /opt/learnsphere
```

---

## 4. Create `.env.production` & `docker-compose.prod.yml`

Generate strong random secrets:

```bash
openssl rand -hex 32   # use for SESSION_SECRET (64 chars)
openssl rand -hex 24   # use for POSTGRES_PASSWORD
```

Create `/opt/learnsphere/.env.production` (untracked — **never commit it**):

```env
NODE_ENV=production
PORT=5000
API_PREFIX=/api/v1

# Your HTTPS domain (must match exactly for CORS + cookies)
APP_URL=https://lms.yourdomain.com
CORS_ORIGIN=https://lms.yourdomain.com

# Local PostgreSQL inside Docker Compose
POSTGRES_USER=learnsphere
POSTGRES_PASSWORD=PASTE_STRONG_DB_PASSWORD
POSTGRES_DB=learning_platform
# Note: docker-compose.prod.example.yml builds DATABASE_URL from the 3 vars above

# Session security (>= 32 chars)
SESSION_SECRET=PASTE_64_CHAR_RANDOM_SECRET
SESSION_COOKIE_NAME=lp_sid

# Optional providers (safe defaults until configured)
EMAIL_PROVIDER=console
CODE_EXECUTION_ENABLED=false
CODE_EXECUTION_PROVIDER=disabled
QUEUE_DRIVER=local
PRIVATE_STORAGE_DIR=.private_storage
AI_PROVIDER=unconfigured
BILLING_PROVIDER=unconfigured
BILLING_DEFAULT_TRIAL_PLAN_SLUG=trial
BILLING_TRIAL_DAYS=14
BILLING_GRACE_DAYS=7
```

Copy the example Compose file:

```bash
cp docker-compose.prod.example.yml docker-compose.prod.yml
```

### Important edits to `docker-compose.prod.yml` for a single small VPS

1. Under `api:`, change `replicas: 2` to **`replicas: 1`** (saves ~512 MB RAM and avoids duplicate startup overhead).
2. Under `web:`, bind port `8080` to localhost only so Caddy terminates HTTPS cleanly:
   ```yaml
   ports:
     - "127.0.0.1:8080:80"
   ```
3. *(Optional, only if you want Class 5 demo media inside Docker):* mount the folder read-only on `api:`:
   ```yaml
   volumes:
     - privatestorage:/app/backend/.private_storage
     - ./media _content_5:/app/media _content_5:ro
   ```
   *(Because `deploy/backend.Dockerfile` only copies `backend/`, not `media _content_5/`.)*
4. **Redis:** Disabled by default. With `QUEUE_DRIVER=local`, PostgreSQL handles the outbox queue with zero extra container RAM.

---

## 5. Build & Start Everything

```bash
cd /opt/learnsphere
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

This automatically:
1. Starts **PostgreSQL 16** (persistent volume `pgdata`).
2. Runs the one-shot **`migrate`** container (`npx prisma migrate deploy`).
3. Starts **`api`** (Express on internal port `5000`, persistent volume `privatestorage`).
4. Starts **`worker`** (background outbox job processor).
5. Starts **`web`** (Nginx serving the code-split Vite bundle with gzip + `/api/` reverse proxy).

Verify health and readiness:

```bash
docker compose -f docker-compose.prod.yml ps
curl -i http://127.0.0.1:8080/api/v1/health
curl -i http://127.0.0.1:8080/api/v1/ready
```

Both should return **`200 OK`**. If anything fails, check logs:

```bash
docker compose -f docker-compose.prod.yml logs --tail=80 api migrate postgres
```

---

## 6. Database Data: Choose Option A or Option B

### Option A — Fresh Production Database *(Recommended for real schools)*

Do **not** run `backend/prisma/seed.ts` in production (it creates weak demo passwords like `Student1234!`, `Admin1234!`, and test fixture schools). Instead, insert **only** your billing plans (`trial`, `enterprise-starter`) and a single **strong** Platform Admin user (`isPlatformAdmin: true`) directly inside the `api` container using `bcrypt` cost `12`.

### Option B — Migrate Existing Data from Neon to the VPS

Using a machine with Docker (or `pg_dump`/`pg_restore` installed):

```bash
# 1. Dump from Neon using the UNPOOLED URL (remove '-pooler.' from the hostname!)
docker run --rm postgres:16-alpine \
  pg_dump --format=custom --no-owner --no-privileges \
  "postgresql://NEON_USER:NEON_PASS@NEON_UNPOOLED_HOST/neondb?sslmode=require" \
  > neon_backup.dump

# 2. Copy neon_backup.dump to the VPS (if dumped locally), then restore into the VPS postgres container:
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_restore --clean --if-exists --no-owner --no-privileges \
  -U learnsphere -d learning_platform < neon_backup.dump
```

Also copy any existing uploaded files from local `backend/.private_storage/` into the Docker `privatestorage` volume if you want previously uploaded PDFs/DOCX files to remain accessible.

After restoring, **immediately**:
- Rotate all weak/demo passwords (`Admin1234!`, `test 2`, `Owner1234!`, `SchoolAdmin1234!`, `Teacher1234!`, `Student1234!`, `Parent1234!`).
- Remove test fixture tenants (`qms-fixture-*`, `ta-school-*`, `p6-*`, `isolated-p5-*`).

---

## 7. Enable Free Automatic HTTPS with Caddy

Caddy automatically obtains and renews Let's Encrypt TLS certificates:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

Edit `/etc/caddy/Caddyfile`:

```caddyfile
lms.yourdomain.com {
    reverse_proxy 127.0.0.1:8080
}
```

Reload Caddy:

```bash
sudo systemctl reload caddy
```

Visit **`https://lms.yourdomain.com`** — HTTPS, gzip compression, code-split frontend, Express API, worker, and self-hosted PostgreSQL are now live.

---

## 8. Backups & Low-Storage Maintenance

Since both the **database** and **uploaded documents** live on the VPS disk, configure automated off-VPS backups and prune old Docker images regularly:

```bash
# Create backup directory
sudo mkdir -p /opt/backups && sudo chown "$USER:$USER" /opt/backups
```

Add a daily PostgreSQL backup job (`crontab -e`):

```cron
0 2 * * * docker compose -f /opt/learnsphere/docker-compose.prod.yml exec -T postgres pg_dump --format=custom --no-owner --no-privileges -U learnsphere learning_platform > /opt/backups/learnsphere_$(date -u +\%Y\%m\%d).dump && find /opt/backups -name "*.dump" -mtime +7 -delete
```

- Back up the **`privatestorage`** Docker volume regularly as well.
- Copy backups **off the VPS** (e.g., to Cloudflare R2, S3, or another machine) and **test restoring** periodically (see [docs/operations-and-recovery.md](docs/operations-and-recovery.md)).
- Keep disk usage clean after redeploys:
  ```bash
  docker image prune -f
  ```

---

## 9. Deploying Future Updates

```bash
cd /opt/learnsphere
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker image prune -f
```

*(Database migrations run automatically via the `migrate` container before `api` and `worker` start.)*

---

## 10. Quick Notes for Production Readiness

- **Document storage on a small VPS:** Currently saves to the `privatestorage` Docker volume (`backend/.private_storage/`). Swap `PrivateStorageProvider` to **Cloudflare R2** / S3 when school uploads grow.
- **Video delivery:** Currently uses **external video links** (YouTube, Google Drive, Vimeo, Loom, direct `.mp4` URLs) — zero VPS disk/bandwidth. Add **Cloudflare Stream** credentials later if you want private signed video hosting.
- **Coding Labs:** Python runs safely in the student's browser via **Pyodide (WebAssembly)** — zero VPS load.
- **Email & Billing:** Default to safe unconfigured/local modes (`EMAIL_PROVIDER=console`, `BILLING_PROVIDER=unconfigured`) until you wire real SMTP/email and payment provider credentials.
