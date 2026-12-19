# Deploying Asset Tracker

Two ways to run the app for real:

| | **A. AWS** (the project's chosen setup) | **B. Docker** (any server or lab machine) |
|---|---|---|
| Hosting | AWS Amplify (builds from GitHub on every push to `main`) | `docker compose` on one machine |
| Database | AWS RDS PostgreSQL | Postgres container with a volume |
| Photos | S3 bucket | optional (S3 if you set it, otherwise no photo uploads) |
| HTTPS | automatic (`*.amplifyapp.com`) | Caddy container: real certificate for a domain, self-signed for an IP |
| Time | about 45 minutes the first time | about 10 minutes |

**HTTPS is required either way.** The phone camera only works on HTTPS, and the login cookie is marked `Secure`, so browsers won't keep it on plain `http://` (except `localhost`).

---

## A. AWS: RDS + S3 + Amplify

**Before you start**
- An AWS account you can create resources in, and access to the GitHub repo `STEP-Projects/Aws-final`.
- Pick **one region** and use it for everything (the code defaults to `ap-southeast-1`, Singapore).
- Generate two secrets on your laptop and keep them somewhere safe:
  ```bash
  openssl rand -hex 16   # database password (letters and digits only, so it is safe inside a URL)
  openssl rand -hex 32   # AUTH_SECRET
  ```
- Costs: RDS and Amplify cost money once you're past the free tier. Delete them after the presentation if nobody needs them (see **Clean up** at the end).

### A1. Create the database (RDS)

1. AWS console → **RDS** → **Create database**.
2. **Standard create**, engine **PostgreSQL** (version 17 is fine).
3. **Templates**: **Free tier** if it's offered, otherwise **Dev/Test**.
4. **DB instance identifier**: `asset-tracker-db`. **Master username**: `postgres`. **Master password**: the 32-character hex password from above.
5. **Instance class**: the smallest burstable one (`db.t4g.micro` or `db.t3.micro`). **Storage**: 20 GiB.
6. **Connectivity**
   - **Public access: Yes.** Amplify's server code can't reach a database inside a private network, so RDS has to be reachable from the internet. The password and TLS protect it.
   - **VPC security group**: **Create new**, name it `asset-tracker-db-sg`.
7. **Additional configuration** → **Initial database name**: `assets`. Without this there's no `assets` database.
8. **Create database**, then wait until the status is **Available** (5–10 minutes). Copy the **Endpoint** from the **Connectivity & security** tab.
9. Open the security group `asset-tracker-db-sg` → **Inbound rules** → **Edit** → add a rule: type **PostgreSQL**, port **5432**, source **0.0.0.0/0**. Amplify has no fixed IP address, so a narrower rule won't work.

Your connection string is:
```
postgres://postgres:<password>@<endpoint>:5432/assets
```

**Create the tables and demo data** from your laptop (inside the repo, after `npm install`):
```bash
cat > .env.rds <<'EOF'
DATABASE_URL=postgres://postgres:<password>@<endpoint>:5432/assets
DATABASE_SSL=true
EOF
node --env-file=.env.rds scripts/setup-db.mjs
```
`.env.rds` matches `.env*` in `.gitignore`, so it never gets committed.

**Change the demo passwords right away.** The database is on the internet, and everyone knows `password123`:
```bash
node --env-file=.env.rds scripts/set-password.mjs admin@demo.com '<new password>'
node --env-file=.env.rds scripts/set-password.mjs manager@demo.com '<new password>'
node --env-file=.env.rds scripts/set-password.mjs employee@demo.com '<new password>'
node --env-file=.env.rds scripts/set-password.mjs management@demo.com '<new password>'
```

### A2. Create the photo bucket (S3)

1. AWS console → **S3** → **Create bucket**, in the **same region**.
2. **Bucket name**: something unique, such as `asset-tracker-photos-<your-team>`.
3. Leave **Block all public access** turned **on**. The app only hands out short-lived signed links.
4. **Create bucket**.
5. Open the bucket → **Permissions** → **Cross-origin resource sharing (CORS)** → **Edit**, and paste this. Put in the Amplify URL once you have it (step A4); until then keep only the localhost line.
   ```json
   [
     {
       "AllowedOrigins": ["https://main.<your-app-id>.amplifyapp.com", "http://localhost:3000"],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```
   The browser uploads the photo straight to S3 with a `PUT`. Showing photos uses plain `<img>` links, which need no CORS.

Photos are optional. If you skip S3, leave `S3_BUCKET` empty: everything else works, and adding an Item with a photo shows "S3_BUCKET not configured".

### A3. Give Amplify permission to use the bucket (IAM compute role)

The app's server code signs S3 links using this role. There are no access keys anywhere.

**Policy** (IAM console):
1. In the navigation pane, choose **Policies** → **Create policy** → **JSON**, and paste (replace the bucket name):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:GetObject"],
         "Resource": "arn:aws:s3:::asset-tracker-photos-<your-team>/items/*"
       }
     ]
   }
   ```
2. **Next** → **Policy name**: `asset-tracker-photos` → **Create policy**.

**Role** (IAM console):
1. Choose **Roles** → **Create role** → **Custom trust policy**, and paste:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": { "Service": ["amplify.amazonaws.com"] },
         "Action": "sts:AssumeRole"
       }
     ]
   }
   ```
2. **Next** → search for `asset-tracker-photos`, tick it → **Next**.
3. **Role name**: `asset-tracker-compute` → **Create role**.

You attach this role to the app in step A4.

### A4. Create the Amplify app

1. AWS console → **Amplify** → create a new app → **GitHub** → authorize, then pick the repository **STEP-Projects/Aws-final** and branch **main**.
2. Amplify finds [`amplify.yml`](../amplify.yml) in the repo and uses it as the build settings. Don't replace it.
3. Under **Advanced settings → Environment variables**, add:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `postgres://postgres:<password>@<endpoint>:5432/assets` |
   | `DATABASE_SSL` | `true` |
   | `AUTH_SECRET` | the 64-character hex secret |
   | `S3_BUCKET` | the bucket name (or leave it out) |
   | `S3_REGION` | your region, e.g. `ap-southeast-1` |

   Amplify refuses any name starting with `AWS_`, which is why the app reads `S3_REGION`. The build stops with "Set DATABASE_URL and AUTH_SECRET..." if either is missing.
4. **Save and deploy**.
5. **Use Node.js 22.** Next.js 16 needs Node 20.9 or newer, and the build log prints the version on its first line (`node --version`). Go to **Hosting** → **Build settings** → **Build image settings** → **Edit** → **Live package updates** → **Add new** → package **Node.js version**, version `22` → **Save**. Type an exact number: AWS warns that `latest` makes builds fail.
6. **Attach the role**: **App settings** → **IAM roles** → **Compute role** → **Edit** → pick `asset-tracker-compute` as the **Default role** → **Save**.
7. **Redeploy** (open the branch → **Redeploy this version**) so steps 5 and 6 take effect.
8. Copy the app URL (`https://main.<id>.amplifyapp.com`) and put it into the S3 CORS rule (A2 step 5).

From now on every push to `main` deploys automatically.

### A5. Check that it works

Do this on a phone, on the Amplify URL:

- [ ] Sign in as the employee (with the new password).
- [ ] **Check out**: scan or type two barcodes, enter a destination and due date → "2 items checked out".
- [ ] **Verify**: scan one of them → "MISSING 1: ...".
- [ ] Sign in as the admin on a laptop: the dashboard shows 1 missing and 1 out.
- [ ] **Return** both on the phone → the Trip is gone from Verify.
- [ ] **Items** → add an Item **with a photo** → the thumbnail shows in the table.
- [ ] On the phone: **Add to Home screen**, open it from the icon, scan a printed label from **Print barcode labels**.

### A6. When something breaks

Server errors are in the Amplify console under **Monitoring** (hosting compute logs in CloudWatch).

| What you see | Likely cause | Fix |
|---|---|---|
| Build stops: "Set DATABASE_URL and AUTH_SECRET..." | variables missing | A4 step 3, then redeploy |
| Build fails on a Node version or syntax error | old Node | A4 step 5 |
| Sign-in gives "Error 500"; log says `ETIMEDOUT` or `ECONNREFUSED` | RDS not reachable | RDS **Public access = Yes**; inbound rule 5432 from 0.0.0.0/0 (A1 step 9) |
| Log says `no pg_hba.conf entry ... no encryption` | SSL off | `DATABASE_SSL=true` |
| Log says `password authentication failed` | wrong password in the URL | re-check `DATABASE_URL`; a password with `@ : / ?` breaks the URL, so use the hex one |
| Log says `database "assets" does not exist` | no initial database | A1 step 7 was skipped: with `psql` installed, run `psql "postgres://postgres:<password>@<endpoint>:5432/postgres" -c 'CREATE DATABASE assets'`, then `setup-db.mjs` |
| Signed in, but every page sends you back to login | `AUTH_SECRET` changed between builds, or the site isn't on HTTPS | keep one `AUTH_SECRET`; always use the `https://` URL |
| Photo upload: CORS error in the browser console | origin not in the CORS rule | A2 step 5 with the exact Amplify URL (no trailing `/`) |
| Photo upload: `AccessDenied` / 403 from S3 | role missing or wrong bucket in the policy | A3, A4 step 6, redeploy |
| "S3_BUCKET not configured" | variable missing | set `S3_BUCKET`, redeploy |
| API works but pages give 500 | possibly `cacheComponents` (in `next.config.ts`) on Amplify; not yet tested there | check the log, tell the team before changing `next.config.ts` |

### A7. Know the limits (school project vs. real product)

- **Secrets in the build:** `amplify.yml` writes the variables into `.env.production` so the server can read them. AWS warns that anyone with access to the build artifacts can read those. For a real product, move `DATABASE_URL` and `AUTH_SECRET` to AWS Secrets Manager or SSM Parameter Store and read them through the compute role.
- **Public database:** RDS is reachable from the internet, guarded by the password and TLS. The TLS certificate isn't pinned yet (CONTEXT.md task 5).
- **No migrations:** schema changes need a hand-written `ALTER TABLE` run with `--env-file=.env.rds`.

### Clean up (after the presentation)

Amplify → delete the app. RDS → delete `asset-tracker-db` (take a final snapshot only if you need the data). S3 → empty the bucket, then delete it. IAM → delete the role `asset-tracker-compute` and the policy `asset-tracker-photos`.

---

## B. Docker: any server or lab machine

Runs three containers from [`docker-compose.yml`](../docker-compose.yml): **db** (Postgres 17, data kept in a volume), **app** (the [`Dockerfile`](../Dockerfile) image, `next start`), and **caddy** (HTTPS in front, using the [`Caddyfile`](../Caddyfile)). Only Caddy is exposed, on ports 80 and 443.

**Needs:** Docker with Compose v2 (`docker compose version`), and ports 80 and 443 free on the machine.

### B1. Start it

```bash
git clone https://github.com/STEP-Projects/Aws-final.git && cd Aws-final
cat > .env <<EOF
POSTGRES_PASSWORD=$(openssl rand -hex 16)
AUTH_SECRET=$(openssl rand -hex 32)
SITE_ADDRESS=192.168.1.50
DEFAULT_SNI=192.168.1.50
EOF
docker compose up -d --build                       # first build takes a few minutes
docker compose exec app node scripts/setup-db.mjs  # tables + demo users + demo items
docker compose exec app node scripts/set-password.mjs admin@demo.com '<new password>'
```

Then open `https://<SITE_ADDRESS>`. `.env` is git-ignored, so it never gets committed.

### B2. Choose `SITE_ADDRESS`

| `SITE_ADDRESS` | Certificate | Use it when |
|---|---|---|
| a domain, e.g. `assets.example.com` | real (Let's Encrypt), automatic | the domain's DNS points to this machine and ports 80/443 are open to the internet |
| the machine's LAN IP, e.g. `192.168.1.50` | self-signed (Caddy's own) | a lab or classroom network |
| `localhost` | self-signed | trying it on the machine itself |

Opening the site by IP? Also add `DEFAULT_SNI=<that IP>` to `.env`: browsers send no server name for an IP address, so Caddy needs to know which certificate to hand out (without it the connection fails with a TLS "internal error").

With a self-signed certificate, every browser shows a warning once. Accept it ("Advanced" → "Proceed"). If a phone's camera still won't start, install Caddy's root certificate on the phone so it trusts the site:
```bash
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
```
Send `caddy-root.crt` to the phone and install it. On Android it's under **Settings** → **Security** → **Encryption & credentials** → **Install a certificate**. On iPhone: open the file, install the profile in **Settings**, then turn on full trust in **General** → **About** → **Certificate Trust Settings**. The typed-barcode box under the camera always works, even without the camera.

Ports 80/443 already taken? Add `HTTP_PORT=8080` and `HTTPS_PORT=8443` to `.env` and open `https://<address>:8443`.

### B3. Day to day

```bash
docker compose logs -f app                 # see errors
git pull && docker compose up -d --build   # update to the latest main
docker compose exec db pg_dump -U postgres assets > backup.sql          # back up
docker compose exec -T db psql -U postgres assets < backup.sql          # restore into an empty database
docker compose down                        # stop; the data stays in the volume
docker compose down -v                     # stop AND DELETE all data
```

Photos: uploads need S3 plus AWS credentials, which this compose file doesn't pass to the app. On a lab server, leave `S3_BUCKET` out: Items can still be added, just without a photo.

**Tested (Dec 19, 2026):** the image builds; `setup-db.mjs` and `set-password.mjs` run in the container; the full browser flow (check out, verify with a missing Item, dashboard, history, return, 409 and 403 cases) passes over `https://localhost`; data survives `down` and `up`. **Not tested:** a real domain certificate, phones on a LAN with the self-signed certificate.
