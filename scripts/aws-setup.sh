#!/usr/bin/env bash
# One-shot AWS setup, run in AWS CloudShell (see docs/AWS_CLOUDSHELL.md). Safe to re-run: it reuses
# whatever already exists (database, security group, bucket, role, Amplify settings) and creates the rest.
# Needs: the Amplify app already connected to GitHub in the console (that step needs a browser).
set -euo pipefail

export AWS_REGION=ap-southeast-1 AWS_DEFAULT_REGION=ap-southeast-1   # CloudShell sets the console's region; we always want Singapore
REPO_URL="https://github.com/STEP-Projects/Aws-final"
DB_ID="asset-tracker-db"
SG_NAME="asset-tracker-db-sg"
ROLE_NAME="asset-tracker-compute"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }
enc() { jq -rn --arg p "$1" '$p|@uri'; }   # a typed password may contain URL characters (# ? % :)
for c in aws jq node npm openssl; do command -v "$c" >/dev/null || die "'$c' is missing (run this in AWS CloudShell)"; done
[ -t 0 ] || die "run this in an interactive CloudShell tab (it asks for passwords)"
ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"

say "1/7 Amplify app (connected to $REPO_URL)"
APPS="$(aws amplify list-apps --query "apps[?repository=='$REPO_URL'].appId" --output text)"
[ -n "$APPS" ] || die "No Amplify app for this repo in Singapore yet. Do step 1 of docs/AWS_CLOUDSHELL.md (connect GitHub in the Amplify console), then run this again."
[ "$(wc -w <<<"$APPS")" -eq 1 ] || die "Several Amplify apps use this repo ($APPS): delete the extra ones, then run this again."
APP_ID="$APPS"
ENV="$(aws amplify get-app --app-id "$APP_ID" --query 'app.environmentVariables' --output json)"
[ "$ENV" != "null" ] || ENV='{}'
get() { jq -r --arg k "$1" '.[$k] // empty' <<<"$ENV"; }
# Amplify's environment variables are the one place the secrets are kept, so save them as soon as they exist.
put_env() { ENV="$(jq -c --argjson add "$1" '. + $add' <<<"$ENV")"; aws amplify update-app --app-id "$APP_ID" --environment-variables "$ENV" >/dev/null; }
echo "App: $APP_ID"
read -rsp "New password for admin@demo.com (12+ chars; Enter = keep the current one): " ADMIN_PW; echo
[ -z "$ADMIN_PW" ] || [ ${#ADMIN_PW} -ge 12 ] || die "Admin password too short; run this again."

say "2/7 Database ($DB_ID) and its security group"
if ERR="$(aws rds describe-db-instances --db-instance-identifier "$DB_ID" --output json 2>&1)"; then
  DB_JSON="$ERR"
  [ "$(jq -r '.DBInstances[0].PubliclyAccessible' <<<"$DB_JSON")" = "true" ] \
    || die "$DB_ID has Public access = No, so Amplify can't reach it. RDS console > Modify > Public access: Yes > Apply immediately, then run this again."
  [ "$(jq -r '.DBInstances[0].MasterUsername' <<<"$DB_JSON")" = "postgres" ] || die "$DB_ID's master username must be 'postgres'."
  [ "$(jq -r '.DBInstances[0].DBName' <<<"$DB_JSON")" = "assets" ] \
    || die "$DB_ID has no 'assets' database (Initial database name was left empty). Create one: see docs/DEPLOY.md A6, then run this again."
  SG_ID="$(jq -r '.DBInstances[0].VpcSecurityGroups[0].VpcSecurityGroupId' <<<"$DB_JSON")"
  [ "$(aws ec2 describe-security-groups --group-ids "$SG_ID" --query 'SecurityGroups[0].GroupName' --output text)" != "default" ] \
    || die "$DB_ID uses the shared 'default' security group; opening 5432 there would expose everything else in it. RDS > Modify > security group: a dedicated one ($SG_NAME), then run this again."
  [ "$(jq -r '.DBInstances[0].DBInstanceStatus' <<<"$DB_JSON")" != "stopped" ] || aws rds start-db-instance --db-instance-identifier "$DB_ID" >/dev/null
  PW_ENC="$(get DATABASE_URL | sed -n 's#^postgres://postgres:\([^@]*\)@.*#\1#p')"
  if [ -z "$PW_ENC" ]; then read -rsp "Database master password (hidden): " P; echo; PW_ENC="$(enc "$P")"; fi
  echo "Already exists"
else
  grep -q DBInstanceNotFound <<<"$ERR" || die "$ERR"
  VPC_ID="$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)"
  [ "$VPC_ID" != "None" ] || die "No default VPC in $AWS_REGION."
  SG_ID="$(aws ec2 describe-security-groups --filters "Name=group-name,Values=$SG_NAME" "Name=vpc-id,Values=$VPC_ID" --query 'SecurityGroups[0].GroupId' --output text)"
  [ "$SG_ID" != "None" ] || SG_ID="$(aws ec2 create-security-group --group-name "$SG_NAME" --description "Asset Tracker PostgreSQL" --vpc-id "$VPC_ID" --query GroupId --output text)"
  P="$(openssl rand -hex 16)"; PW_ENC="$P"
  put_env "$(jq -nc --arg u "postgres://postgres:$PW_ENC@pending:5432/assets" '{DATABASE_URL:$u}')"
  aws rds create-db-instance --db-instance-identifier "$DB_ID" --engine postgres --db-instance-class db.t4g.micro \
    --allocated-storage 20 --storage-type gp3 --master-username postgres --master-user-password "$P" --db-name assets \
    --publicly-accessible --vpc-security-group-ids "$SG_ID" --storage-encrypted --backup-retention-period 1 \
    --deletion-protection --no-multi-az >/dev/null
  echo "Creating (5-10 minutes); its password is already saved in Amplify"
fi
unset P
# Amplify has no fixed IP, so PostgreSQL is open to the internet; the long random password protects it.
if ERR="$(aws ec2 authorize-security-group-ingress --group-id "$SG_ID" \
  --ip-permissions 'IpProtocol=tcp,FromPort=5432,ToPort=5432,IpRanges=[{CidrIp=0.0.0.0/0,Description="Amplify (no fixed IP)"}]' 2>&1)"; then
  echo "Port 5432 opened on $SG_ID"
else
  grep -q InvalidPermission.Duplicate <<<"$ERR" || die "$ERR"; echo "Port 5432 already open on $SG_ID"
fi
echo "Waiting until the database is Available..."
aws rds wait db-instance-available --db-instance-identifier "$DB_ID"
ENDPOINT="$(aws rds describe-db-instances --db-instance-identifier "$DB_ID" --query 'DBInstances[0].Endpoint.Address' --output text)"
echo "Endpoint: $ENDPOINT"

say "3/7 Tables and accounts (no demo Items)"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
cp -r "$ROOT/scripts" "$ROOT/db" "$WORK/"
LOCK="$ROOT/package-lock.json"
(cd "$WORK" && npm init -y >/dev/null && npm i --silent --no-audit --no-fund --ignore-scripts \
  "pg@$(jq -r '.packages["node_modules/pg"].version' "$LOCK")" "bcryptjs@$(jq -r '.packages["node_modules/bcryptjs"].version' "$LOCK")")
db() { (cd "$WORK" && DATABASE_URL="postgres://postgres:$PW_ENC@$ENDPOINT:5432/assets" DATABASE_SSL=true node "$@"); }
until db scripts/setup-db.mjs --no-demo-items >/dev/null; do
  read -rsp "Couldn't set up the tables (error above). Database master password (hidden; Enter = retry the same; Ctrl-C to stop): " P; echo
  [ -z "$P" ] || PW_ENC="$(enc "$P")"; unset P
done
echo "Tables ready"
# Demo accounts whose password is still the public "password123"
DEFAULT="$(db --input-type=module -e '
import pg from "pg"; import bcrypt from "bcryptjs";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const { rows } = await c.query("SELECT email, password_hash FROM users WHERE email LIKE $1", ["%@demo.com"]);
for (const r of rows) if (await bcrypt.compare("password123", r.password_hash)) console.log(r.email);
await c.end();')"
while [ -z "$ADMIN_PW" ] && grep -qx admin@demo.com <<<"$DEFAULT"; do
  read -rsp "admin@demo.com still has the public password: choose a new one (12+ chars): " ADMIN_PW; echo
  [ ${#ADMIN_PW} -ge 12 ] || ADMIN_PW=""
done
[ -z "$ADMIN_PW" ] || db scripts/set-password.mjs admin@demo.com "$ADMIN_PW"
for u in manager@demo.com employee@demo.com; do
  if grep -qx "$u" <<<"$DEFAULT"; then
    db scripts/set-password.mjs "$u" "$(openssl rand -hex 24)" >/dev/null
    echo "$u given a random password (deactivate it in Admin > People)"
  fi
done
unset ADMIN_PW

say "4/7 Photo bucket"
BUCKET="${S3_BUCKET:-$(get S3_BUCKET)}"; BUCKET="${BUCKET:-asset-tracker-photos-$ACCOUNT}"
if ERR="$(aws s3api head-bucket --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" 2>&1)"; then
  [ "$(aws s3api get-bucket-location --bucket "$BUCKET" --query LocationConstraint --output text)" = "$AWS_REGION" ] \
    || die "Bucket $BUCKET is not in $AWS_REGION."
  echo "Using $BUCKET"
else
  grep -qE '404|Not Found' <<<"$ERR" || die "Bucket $BUCKET: $ERR"
  aws s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration "LocationConstraint=$AWS_REGION" >/dev/null
  echo "Created $BUCKET"
fi
aws s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
echo "Public access blocked"

say "5/7 Compute role ($ROLE_NAME)"
if ! ERR="$(aws iam get-role --role-name "$ROLE_NAME" 2>&1)"; then
  grep -q NoSuchEntity <<<"$ERR" || die "$ERR"
  aws iam create-role --role-name "$ROLE_NAME" --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"amplify.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  echo "Created"
fi
aws iam put-role-policy --role-name "$ROLE_NAME" --policy-name asset-tracker-photos --policy-document "$(jq -nc --arg r "arn:aws:s3:::$BUCKET/items/*" \
  '{Version:"2012-10-17",Statement:[{Effect:"Allow",Action:["s3:PutObject","s3:GetObject"],Resource:$r}]}')"
ROLE_ARN="$(aws iam get-role --role-name "$ROLE_NAME" --query Role.Arn --output text)"
echo "Can read/upload $BUCKET/items/* only"

say "6/7 Amplify settings and Node 22"
AUTH_SECRET="$(get AUTH_SECRET)"; AUTH_SECRET="${AUTH_SECRET:-$(openssl rand -hex 32)}"   # kept on re-runs, so nobody is signed out
put_env "$(jq -nc --arg db "postgres://postgres:$PW_ENC@$ENDPOINT:5432/assets" --arg auth "$AUTH_SECRET" --arg b "$BUCKET" --arg r "$AWS_REGION" \
  '{DATABASE_URL:$db, DATABASE_SSL:"true", AUTH_SECRET:$auth, S3_BUCKET:$b, S3_REGION:$r,
    _LIVE_UPDATES:"[{\"name\":\"Node.js version\",\"pkg\":\"node\",\"type\":\"nvm\",\"version\":\"22\"}]"}')"
# A role created seconds ago isn't usable by Amplify yet ("cannot be assumed"): retry for up to a minute.
for i in 1 2 3 4 5 6 7; do
  ERR="$(aws amplify update-app --app-id "$APP_ID" --compute-role-arn "$ROLE_ARN" 2>&1 >/dev/null)" && break
  grep -q "cannot be assumed" <<<"$ERR" && [ "$i" -lt 7 ] || die "$ERR"
  echo "Waiting for the new role to be usable..."; sleep 10
done
URL="https://main.$(aws amplify get-app --app-id "$APP_ID" --query app.defaultDomain --output text)"
# Replaces the bucket's CORS rules: the app URL, plus localhost for local development.
aws s3api put-bucket-cors --bucket "$BUCKET" --cors-configuration "$(jq -nc --arg u "$URL" \
  '{CORSRules:[{AllowedOrigins:[$u,"http://localhost:3000"],AllowedMethods:["PUT"],AllowedHeaders:["content-type"],MaxAgeSeconds:3000}]}')"
echo "Variables, role and CORS set"

say "7/7 Deploy"
if ! ERR="$(aws amplify start-job --app-id "$APP_ID" --branch-name main --job-type RELEASE 2>&1)"; then
  echo "Couldn't start a build: $ERR"
  echo "Start it by hand when the running one ends: Amplify console > main > Redeploy this version."
else
  echo "Build started"
fi

printf '\nDONE\n  App:      %s  (build takes ~5 min: Amplify console > main)\n  Database: %s\n  Photos:   %s\n' "$URL" "$ENDPOINT" "$BUCKET"
