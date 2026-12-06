#!/bin/bash
# ربط اسم نطاق وتفعيل HTTPS: sudo ./set-domain.sh masar.example.com
# قبل التشغيل: سجل A في إعدادات النطاق يشير لعنوان الخادم (Elastic IP).
set -euo pipefail
cd "$(dirname "$0")"
DOMAIN="${1:?اكتب اسم النطاق، مثلاً: ./set-domain.sh masar.example.com}"
if grep -q '^DOMAIN=' .env; then sed -i "s/^DOMAIN=.*/DOMAIN=$DOMAIN/" .env; else echo "DOMAIN=$DOMAIN" >> .env; fi
docker compose up -d caddy
echo "✅ خلال دقيقة يفتح على https://$DOMAIN"
