#!/bin/bash
# إدارة الشركات على الخادم:
#   sudo ./company.sh list                            كل الشركات ومزاياها الإضافية
#   sudo ./company.sh catalog                         المزايا الإضافية المتاحة
#   sudo ./company.sh features <رمز الشركة> +ai_assistant    تفعيل ميزة (- بدل + للإيقاف)
#   sudo ./company.sh disable <رمز الشركة>            إيقاف شركة (enable لإعادتها)
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T -w /app/apps/api app node dist/modules/tenants/platform-cli.js "$@"
