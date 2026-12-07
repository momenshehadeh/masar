#!/bin/bash
# تفعيل المساعد الذكي: sudo ./enable-ai.sh        إيقافه: sudo ./enable-ai.sh off
# قبله: دور IAM على الخادم فيه صلاحية bedrock-mantle:CreateInference (الدليل، القسم 6.7)
set -euo pipefail
cd "$(dirname "$0")"
setvar() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }

if [ "${1:-on}" = "off" ]; then
  setvar AI_ENABLED false
  docker compose up -d app
  echo "تم إيقاف المساعد الذكي"
  exit 0
fi

IMDS=http://169.254.169.254/latest
TOKEN=$(curl -sf -X PUT "$IMDS/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 60" || true)
ROLE=$(curl -sf -H "X-aws-ec2-metadata-token: $TOKEN" "$IMDS/meta-data/iam/security-credentials/" || true)
if [ -z "$ROLE" ]; then
  echo "❌ الخادم ليس عليه دور IAM. من EC2: Actions ← Security ← Modify IAM role، واختر الدور (الدليل، القسم 6.7)"
  exit 1
fi
REGION=$(curl -sf -H "X-aws-ec2-metadata-token: $TOKEN" "$IMDS/meta-data/placement/region")
setvar AI_ENABLED true
grep -q '^AI_AWS_REGION=.' .env || setvar AI_AWS_REGION "$REGION"
docker compose up -d app

echo "==> فحص الاتصال بالذكاء الاصطناعي (دور الخادم: $ROLE)..."
for _ in $(seq 1 30); do docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null && break; sleep 3; done
docker compose exec -T -w /app/apps/api app node -e "
const { AnthropicBedrockMantle } = require('@anthropic-ai/bedrock-sdk');
const c = new AnthropicBedrockMantle({ awsRegion: process.env.AI_AWS_REGION });
c.messages.create({ model: process.env.AI_MODEL || 'anthropic.claude-opus-5-5', max_tokens: 200, messages: [{ role: 'user', content: 'Reply with one word: OK' }] })
  .then(() => console.log('✅ المساعد الذكي يعمل. افتح الموقع ← المساعد الذكي'))
  .catch((e) => {
    console.error('❌ فشل الاتصال:', e.status ?? '', e.message);
    console.error('- رسالة فيها credentials: غيّر Metadata response hop limit إلى 2 (الدليل، القسم 6.7)');
    console.error('- رسالة فيها AccessDenied أو not authorized: أضف للدور صلاحية bedrock-mantle:CreateInference');
    console.error('- رسالة عن model access أو subscription: فعّل نموذج Claude من صفحة Amazon Bedrock');
    process.exit(1);
  });
"
