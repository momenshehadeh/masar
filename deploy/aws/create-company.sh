#!/bin/bash
# إنشاء شركة حقيقية مع حساب المالك:
#   sudo ./create-company.sh <رمز الشركة> "<اسم الشركة>" <اسم مستخدم المالك> "<كلمة مرور 8 أحرف على الأقل>"
# مثال: sudo ./create-company.sh acme "شركة أكمي للتوزيع" admin "S3cure-Pass!"
# الشركة تبدأ بالنظام الأساسي؛ المزايا الإضافية تُفعّل بعدها بـ ./company.sh features
set -euo pipefail
cd "$(dirname "$0")"
CODE="${1:?رمز الشركة}"; NAME="${2:?اسم الشركة}"; OWNER="${3:?اسم المستخدم}"; PASS="${4:?كلمة المرور}"
docker compose exec -T -w /app/apps/api app node dist/modules/tenants/tenant-setup.js \
  --code "$CODE" --name "$NAME" --owner "$OWNER" --password "$PASS"
echo "✅ ادخل بالشركة: $CODE والمستخدم: $OWNER"
