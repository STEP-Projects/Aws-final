# AWS Setup Checklist (Simple English)

> **Dec 21, 2026:** the live app was set up differently: Amplify with a **public** RDS database (the team's decision for the demo, see CONTEXT.md), using one script: [`docs/AWS_CLOUDSHELL.md`](AWS_CLOUDSHELL.md). This page is kept for the private-database option (future scope). The `management@demo.com` account below no longer exists (the role was removed); use `manager@demo.com`.

This guide explains what is ready, what still needs setting up, and the database network choice that must be made before deployment.

## Region

Use **Asia Pacific (Singapore), `ap-southeast-1`** for all project resources.

## Already set up

These resources are in the AWS account:

- A security group named `asset-tracker-db-sg`. It has **no inbound database rule yet**.
- A private S3 bucket for Item photos. Public access is blocked, encryption is on, and uploads from `http://localhost:3000` are allowed. Find the exact bucket name in the S3 console; use it for `S3_BUCKET`.
- An Amplify compute role named `asset-tracker-compute`. It can read and upload files only under the bucket's `items/` folder.
- A limited CLI role named `AssetTrackerProvisioner` for project setup.

**Not created yet:** the RDS database and the Amplify app.

## First decide how the app will reach the database

The project currently uses the classic Amplify Hosting setup from `amplify.yml`. AWS documents that classic Amplify Hosting cannot connect directly to private VPC resources. The existing deployment guide works around this by making PostgreSQL reachable from the internet, but that exposes the database port broadly. The automated AWS safety review blocked adding that rule.

**Safer setup:** use hosting that can connect to a private VPC, then keep RDS private and allow PostgreSQL traffic only from the app's security group. This requires changing the hosting setup; it is not just an RDS checkbox. See [AWS's comparison of Amplify Hosting and the newer Amplify service](https://docs.aws.amazon.com/amplify/latest/userguide/amplify-gen3-vs-amplify-hosting.html).

Do not make the database public or open port 5432 to every IP unless that exposure is deliberately approved. Until the hosting/network choice is made, the app cannot safely connect to a new database.

## RDS settings (after choosing private VPC-capable hosting)

Create an Amazon RDS PostgreSQL database in Singapore with these settings:

| Setting | Value |
|---|---|
| Engine | PostgreSQL 17.12 |
| Instance size | `db.t4g.micro` |
| Storage | 20 GiB, gp3 |
| Database name | `assets` |
| Master user | `postgres` |
| Public access | **No** |
| Encryption | On |
| Availability | Single-AZ for this demo |
| Security group | `asset-tracker-db-sg`; allow TCP 5432 only from the app's security group |

Generate a long random database password and keep it in a password manager. A hex password avoids characters that can break the connection URL. Never put it in this file or send it in chat.

## S3 photo bucket

The private bucket is already created. In the Amplify app's environment variables, set:

- `S3_BUCKET` = the exact bucket name shown in the S3 console
- `S3_REGION` = `ap-southeast-1`

After Amplify gives you the app's HTTPS URL, update the bucket's CORS rule. Replace the placeholder with that exact origin (no trailing slash):

```json
[
  {
    "AllowedOrigins": ["https://main.<app-id>.amplifyapp.com", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3000
  }
]
```

Keep all S3 Block Public Access settings on.

## Amplify app settings

After the database connection plan is settled:

1. In AWS Amplify, connect GitHub repository `STEP-Projects/Aws-final` and branch `main`. Approve the Amplify GitHub App access when GitHub asks.
2. Keep the repository's existing `amplify.yml` build settings.
3. Set the build image's Node.js version to **22**.
4. Add these server-side environment variables:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `postgres://postgres:<password>@<RDS-endpoint>:5432/assets` |
   | `DATABASE_SSL` | `true` |
   | `AUTH_SECRET` | A new 64-character secret; generate locally with `openssl rand -hex 32` |
   | `S3_BUCKET` | Exact bucket name from the S3 console |
   | `S3_REGION` | `ap-southeast-1` |

5. In the app, open **App settings > IAM roles > Compute role** and attach `asset-tracker-compute`.
6. Redeploy after saving the settings.

Keep the connection URL and `AUTH_SECRET` private. Do not commit them or paste them into chat.

## Set up the database tables

After RDS is reachable from your computer, install the project dependencies and create a local, ignored file named `.env.rds` containing:

```text
DATABASE_URL=postgres://postgres:<password>@<RDS-endpoint>:5432/assets
DATABASE_SSL=true
```

Replace the placeholders locally, then run:

```powershell
node --env-file=.env.rds scripts/setup-db.mjs
```

This creates the tables and demo records. Change all four demo passwords before using the deployed app. Run once for each account, using your own strong passwords:

```powershell
node --env-file=.env.rds scripts/set-password.mjs admin@demo.com "<new-password>"
node --env-file=.env.rds scripts/set-password.mjs manager@demo.com "<new-password>"
node --env-file=.env.rds scripts/set-password.mjs employee@demo.com "<new-password>"
node --env-file=.env.rds scripts/set-password.mjs management@demo.com "<new-password>"
```

## Final checks

- Open the Amplify HTTPS URL and sign in.
- Check out, Verify, and Return Items.
- Add an Item with a photo and confirm its thumbnail appears.
- Test scanning on a real phone.
- Check AWS billing and remove temporary demo resources when they are no longer needed.
