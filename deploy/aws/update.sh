#!/bin/bash
# تحديث مسار لآخر نسخة من الكود. البيانات والأسرار تبقى كما هي.
set -euo pipefail
cd "$(dirname "$0")"
"$(pwd)/backup.sh"
git -C ../.. pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
echo "✅ تم التحديث"
