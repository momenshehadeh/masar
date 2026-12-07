#!/bin/sh
# تشغيل الحاوية الموحّدة: ترحيل قاعدة البيانات، البيانات التجريبية، ثم الخادم والواجهة.
set -e
: "${DATABASE_URL:?DATABASE_URL مطلوب}"
export OWNER_DATABASE_URL="${OWNER_DATABASE_URL:-$DATABASE_URL}"
if [ -z "$APP_DB_ROLE" ]; then
  APP_DB_ROLE=$(node -e 'console.log(decodeURIComponent(new URL(process.env.DATABASE_URL).username))')
  export APP_DB_ROLE
fi
if [ -z "$JWT_SECRET" ]; then
  echo "تحذير: JWT_SECRET غير مضبوط، سيُولَّد مفتاح مؤقت (تسجيلات الدخول تنتهي عند إعادة التشغيل)" >&2
  JWT_SECRET=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
  export JWT_SECRET
fi
WEB_PORT="${PORT:-3000}"

cd /app/apps/api
node dist/db/migrate.js
node dist/db/seed.js

PORT=4000 CORS_ORIGIN="${CORS_ORIGIN:-http://localhost:$WEB_PORT,https://localhost,capacitor://localhost}" node dist/main.js &
API_PID=$!

cd /app/apps/web
node_modules/.bin/next start -H 0.0.0.0 -p "$WEB_PORT" &
WEB_PID=$!

trap 'kill $API_PID $WEB_PID 2>/dev/null' TERM INT
# إذا توقف أحدهما نوقف الحاوية حتى تعيد المنصة تشغيلها
while kill -0 $API_PID 2>/dev/null && kill -0 $WEB_PID 2>/dev/null; do sleep 2; done
kill $API_PID $WEB_PID 2>/dev/null || true
exit 1
