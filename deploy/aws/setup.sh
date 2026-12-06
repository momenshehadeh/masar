#!/bin/bash
# تجهيز خادم Ubuntu 24.04 جديد وتشغيل مسار عليه. يُشغَّل كـ root، ويصلح لـ "User data" في EC2.
# آمن للتشغيل أكثر من مرة: لا يغيّر الأسرار الموجودة ولا يمسح البيانات.
#
# متغيرات اختيارية قبل التشغيل:
#   REPO_URL   مستودع الكود (الافتراضي أدناه)
#   BRANCH     الفرع (main)
#   DOMAIN     اسم النطاق إن وُجد، مثل masar.example.com (يفعّل HTTPS تلقائياً)
#   SEED_DEMO  true لتعبئة الشركة التجريبية demo (الافتراضي true للعرض)
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/momenshehadeh/masar.git}"
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/masar
DEPLOY_DIR="$APP_DIR/deploy/aws"
export DEBIAN_FRONTEND=noninteractive

echo "==> تثبيت Docker و Git"
apt-get update -y
apt-get install -y ca-certificates git openssl docker.io docker-compose-v2 docker-buildx
systemctl enable --now docker

# بناء الواجهة يحتاج ذاكرة؛ مساحة تبديل 2GB تحمي الخوادم الصغيرة (2GB RAM)
if ! swapon --show | grep -q .; then
  echo "==> إنشاء مساحة تبديل 2GB"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> تنزيل الكود"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$APP_DIR" checkout -B "$BRANCH" "origin/$BRANCH"
else
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

ENV_FILE="$DEPLOY_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "==> توليد الأسرار في $ENV_FILE"
  umask 077
  cat > "$ENV_FILE" <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
MASAR_OWNER_PASSWORD=$(openssl rand -hex 24)
MASAR_APP_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
SEED_DEMO=${SEED_DEMO:-true}
DOMAIN=${DOMAIN:-}
ENV
fi
chmod 600 "$ENV_FILE"

echo "==> بناء النظام وتشغيله (أول مرة تاخد 5-10 دقائق)"
cd "$DEPLOY_DIR"
docker compose up -d --build

echo "==> نسخ احتياطي يومي الساعة 2:30 فجراً"
cat > /etc/cron.d/masar-backup <<CRON
30 2 * * * root $DEPLOY_DIR/backup.sh >> /var/log/masar-backup.log 2>&1
CRON

echo "==> انتظار جاهزية النظام"
for _ in $(seq 1 90); do
  if docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    break
  fi
  sleep 5
done

ADDR=$(grep '^DOMAIN=' "$ENV_FILE" | cut -d= -f2)
if [ -z "$ADDR" ]; then
  ADDR="http://$(curl -s -m 3 https://checkip.amazonaws.com || hostname -I | awk '{print $1}')"
else
  ADDR="https://$ADDR"
fi
echo
echo "✅ مسار يعمل على: $ADDR"
echo "   الشركة التجريبية: demo — المستخدم admin — كلمة المرور admin12345 (إذا SEED_DEMO=true)"
