# Deploying to AWS in one go (CloudShell)

The fast way to do [`DEPLOY.md`](DEPLOY.md) part A. Instead of clicking through RDS, EC2, S3, IAM and Amplify, you connect GitHub once in the browser and then paste **one command** into AWS CloudShell. It takes about 20 minutes, most of it waiting for the database.

**What the script does** (`scripts/aws-setup.sh`), in order:

| Step | What | If it already exists |
|---|---|---|
| 1 | Finds the Amplify app connected to this repo, asks for a new admin password | stops and tells you to do step 1 below if there is none |
| 2 | RDS PostgreSQL `asset-tracker-db` (db.t4g.micro, 20 GiB, encrypted, public, deletion protection, database `assets`) with a random password, in security group `asset-tracker-db-sg` with port 5432 open | reuses it (starts it if stopped); asks for its password only if Amplify doesn't have it yet. Stops if it is private, has no `assets` database, its master user isn't `postgres`, or it's in the shared `default` security group |
| 3 | Creates the tables, **no demo Items**; changes the admin password; gives the demo manager and employee random passwords while they still have `password123` | nothing is deleted; accounts whose password was already changed are left alone |
| 4 | Private S3 bucket for photos, `asset-tracker-photos-<account id>` | reuses it (or the bucket named in `S3_BUCKET`); stops if it's in another region or account; makes sure public access is blocked |
| 5 | IAM role `asset-tracker-compute`: read/upload `items/*` in that bucket only | reuses it, refreshes its permission |
| 6 | Amplify: the 5 environment variables, Node.js 22, the compute role; the bucket's CORS rule for the app URL | keeps the existing `AUTH_SECRET` and database password, so nobody is signed out. The CORS rules are replaced |
| 7 | Starts a deploy | |

**Secrets:** the script makes the database password and `AUTH_SECRET` itself and stores them only in Amplify's environment variables (Amplify console → Hosting → Environment variables). It prints neither. Anyone in the AWS account who can open the Amplify app can read them there, so keep the account to the team.

**Region:** the script always uses **Asia Pacific (Singapore) `ap-southeast-1`**, whatever region the console shows. Do step 1 in Singapore too, or the script won't find the app.

---

## Step 1: Connect the repo to Amplify (browser, ~3 minutes)

This is the one step that needs a browser: GitHub has to approve Amplify.

1. AWS console, region **Asia Pacific (Singapore)** → search **Amplify** → **Create new app** (or **Deploy an app**).
2. Choose **GitHub** → **Next**. A GitHub window asks you to authorize AWS Amplify: approve it, and give it access to the **STEP-Projects/Aws-final** repository (an owner of the STEP-Projects organization may have to approve).
3. Repository **STEP-Projects/Aws-final**, branch **main** → **Next**.
4. **App settings**: leave the name and the detected build settings (`amplify.yml`) as they are. Don't add environment variables here; the script does that. → **Next** → **Save and deploy**.
5. The first build **fails** with "Set DATABASE_URL and AUTH_SECRET...". That's expected: the script fills them in and deploys again.

## Step 2: Run the script in CloudShell (~15 minutes, mostly waiting)

1. In the AWS console, click the **CloudShell** icon (`>_`) in the top bar, or **CloudShell** at the bottom left. Wait for the `$` prompt.
2. Paste this and press Enter:
   ```bash
   git clone -q --depth 1 https://github.com/STEP-Projects/Aws-final.git && bash Aws-final/scripts/aws-setup.sh
   ```
   Running it again later: `git -C Aws-final pull -q && bash Aws-final/scripts/aws-setup.sh`.
   To reuse a photo bucket that already exists under another name, put `S3_BUCKET=<its name>` in front of `bash`.
3. Answer the questions. Typing is hidden; that's normal.
   - **New password for admin@demo.com**: choose a strong one (12+ characters) and save it in your password manager. Enter keeps the current one, but only once it's no longer `password123`: otherwise the script asks again after creating the tables.
   - **Database master password**: only asked for a database that already existed (you made it in the console) and that Amplify doesn't know yet. Type the password you gave it.
4. The script waits until the database is **Available** (5–10 minutes when it's new). Leave the tab open.

**What a good run ends with:**
```
DONE
  App:      https://main.dxxxxxxxx.amplifyapp.com  (build takes ~5 min: Amplify console > main)
  Database: asset-tracker-db.xxxx.ap-southeast-1.rds.amazonaws.com
  Photos:   asset-tracker-photos-123456789012
```

## Step 3: Wait for the build, then check

1. Amplify console → your app → **main**: wait for **Deploy** to turn green (~5 minutes). The build log's first line should print `v22...`.
2. Open the app URL from the script's last lines and sign in as **admin@demo.com** with the password you chose.
3. Run the checks in [`DEPLOY.md`](DEPLOY.md) A5 (**Check out**, **Verify**, **Return**, add an Item with a photo, scan on a phone).

## Step 4: Put in the real data (in the app)

1. **Admin → People**: create the real managers and employees.
2. Same tab: **deactivate** `manager@demo.com` and `employee@demo.com` (their passwords are already random, so nobody can use them).
3. **Admin → Items**: add the real equipment (pick the Category, or **+ New category…**; take or choose a photo per unit), then **Print these labels** and stick each label on its unit.

The admin account stays `admin@demo.com` ("Ada Admin"). Admins are managed on the database, not in the app (a super admin is future scope): see the next section.

## Admin accounts (on the database)

In CloudShell, once (installs the two libraries the scripts need, outside the repo):

```bash
mkdir -p ~/dbtools && cd ~/dbtools && npm i -s pg@8 bcryptjs@3 && cp ~/Aws-final/scripts/set-password.mjs .
APP_ID=$(aws amplify list-apps --region ap-southeast-1 --query "apps[?repository=='https://github.com/STEP-Projects/Aws-final'].appId" --output text)
export DATABASE_URL=$(aws amplify get-app --region ap-southeast-1 --app-id "$APP_ID" --query 'app.environmentVariables.DATABASE_URL' --output text)
```

(`DATABASE_URL` holds the database password: don't paste it anywhere or screenshot it.)

**Reset an admin's password** (for example a forgotten one):

```bash
cd ~/dbtools && node set-password.mjs admin@demo.com 'a-new-strong-password'
```

**Add another admin:** create the person as a **manager** in Admin → People, then:

```bash
cd ~/dbtools && node -e 'const pg = require("pg"); const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
c.connect().then(() => c.query("UPDATE users SET role = $1 WHERE email = lower($2) AND deleted_at IS NULL", ["admin", process.argv[1]]))
  .then((r) => { console.log(r.rowCount ? "Now an admin" : "No such account"); return c.end(); })' new.admin@company.com
```

They sign in again to get the admin screens.

---

## When something goes wrong

The script stops at the first problem and says why (`STOP: ...`). Fix it and run it again: it skips what's already done.

| What you see | Why | Fix |
|---|---|---|
| `STOP: No Amplify app for this repo in Singapore yet` | step 1 not done, or done in another region | do step 1 in Singapore |
| `STOP: Several Amplify apps use this repo` | step 1 was done twice | Amplify → delete the extra app |
| `STOP: ... Public access = No` | the database was made private in the console | RDS → the database → **Modify** → **Public access: Yes** → **Apply immediately** |
| `STOP: ... uses the shared 'default' security group` | the database was made in the console with the `default` group | RDS → **Modify** → **Security group**: pick or create `asset-tracker-db-sg` → **Apply immediately** |
| `STOP: ... has no 'assets' database` | **Initial database name** was left empty in the console | create it as in [`DEPLOY.md`](DEPLOY.md) A6 (`database "assets" does not exist` row) |
| `STOP: ... master username must be 'postgres'` | another master user was chosen in the console | recreate the database with user `postgres`, or let the script create it (delete the console one first) |
| `Couldn't set up the tables (error above)` | the error just above says why: `password authentication failed` = wrong password; a timeout = the database isn't reachable yet | wrong password: type the right one. Forgot it: RDS → **Modify** → **New master password** → **Apply immediately**, wait a minute, type that one. Otherwise press Enter to retry |
| `STOP: Bucket ... not in ap-southeast-1`, or `403` | `S3_BUCKET` names a bucket in another region or another account | run again without `S3_BUCKET` (the script makes its own) |
| `AccessDenied` / `not authorized to perform` | your AWS login lacks a permission (RDS, EC2, IAM, S3 or Amplify) | the account owner runs it, or gives you that permission |
| `Couldn't start a build` | a build was still running | Amplify → **main** → **Redeploy this version** when it's done |
| Build fails, pages 500, or photos don't upload | app or settings problem | see the table in [`DEPLOY.md`](DEPLOY.md) A6 |

## What this setup does not do (yet)

- **The database is reachable from the internet** (port 5432 open to everyone; the long random password and TLS protect it). Amplify's servers have no fixed address and can't reach a private network; keeping the database private means moving the API into the VPC.
- **The app signs in to the database as the master user `postgres`.** A separate database user with fewer rights would limit what a leaked `DATABASE_URL` can do.
- **The RDS certificate isn't pinned** (task 5 in CONTEXT.md).

## Clean up after the course

1. RDS → the database → **Modify** → untick **Deletion protection** → **Apply immediately**, then **Actions → Delete**.
2. Amplify → the app → **App settings** → **Delete app**.
3. S3 → the photo bucket → **Empty**, then **Delete**.
4. IAM → **Roles** → delete `asset-tracker-compute`.
5. EC2 → **Security groups** → delete `asset-tracker-db-sg` (after the database is gone).
