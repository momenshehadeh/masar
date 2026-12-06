#!/bin/bash
# نسخة احتياطية لقاعدة البيانات والملفات المرفوعة. يحتفظ بآخر 14 نسخة.
set -euo pipefail
cd "$(dirname "$0")"
DEST=/opt/masar-backups
mkdir -p "$DEST" && chmod 700 "$DEST"
STAMP=$(date +%Y%m%d-%H%M%S)
docker compose exec -T db pg_dump -U postgres -d masar -Fc > "$DEST/db-$STAMP.dump"
docker compose exec -T app tar -C /data -cz uploads > "$DEST/uploads-$STAMP.tar.gz"
ls -1t "$DEST"/db-*.dump | tail -n +15 | xargs -r rm -f
ls -1t "$DEST"/uploads-*.tar.gz | tail -n +15 | xargs -r rm -f
echo "$(date -Is) نسخة احتياطية: $DEST/db-$STAMP.dump"
