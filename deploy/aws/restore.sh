#!/bin/bash
# استرجاع نسخة احتياطية: sudo ./restore.sh /opt/masar-backups/db-YYYYMMDD-HHMMSS.dump
# يوقف النظام مؤقتاً، يستبدل قاعدة البيانات بالنسخة، ثم يعيد التشغيل.
set -euo pipefail
cd "$(dirname "$0")"
FILE="${1:?اكتب مسار ملف النسخة، مثلاً: /opt/masar-backups/db-20261206-023000.dump}"
[ -f "$FILE" ] || { echo "الملف غير موجود: $FILE"; exit 1; }
read -r -p "سيُستبدل كل محتوى قاعدة البيانات بالنسخة $FILE. اكتب نعم للمتابعة: " ok
[ "$ok" = "نعم" ] || { echo "أُلغي"; exit 1; }
docker compose stop app
docker compose exec -T db pg_restore -U postgres -d masar --clean --if-exists --no-owner --role=masar_owner < "$FILE"
UPLOADS="${FILE/db-/uploads-}"; UPLOADS="${UPLOADS%.dump}.tar.gz"
docker compose start app
if [ -f "$UPLOADS" ]; then docker compose exec -T app sh -c 'rm -rf /data/uploads/* && tar -C /data -xz' < "$UPLOADS"; fi
echo "✅ تم الاسترجاع"
