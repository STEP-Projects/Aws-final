set -euo pipefail

pg=postgres://postgres@localhost:5432
db=aws_final_test
[ "$(psql "$pg/postgres" -Atc "SELECT count(*) FROM pg_database WHERE datname = '$db'")" = 1 ] ||
  psql "$pg/postgres" -qc "CREATE DATABASE $db"
export DATABASE_URL=$pg/$db DATABASE_SSL=false TEST_DATABASE_URL=$pg/$db

npx next typegen
npx tsc --noEmit
npx eslint src test --max-warnings 0
npm test
npm run build
