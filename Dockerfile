# syntax=docker/dockerfile:1
# صورة موحّدة لمسار: الخادم (NestJS) + الواجهة (Next.js) في حاوية واحدة.
# تحتاج فقط متغير DATABASE_URL لقاعدة PostgreSQL، والمنفذ من PORT (افتراضي 3000).
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    corepack enable && corepack prepare pnpm@10.0.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/rep/package.json apps/rep/
# شهادة اختيارية لبيئات خلف بروكسي (لا تؤثر على البناء العادي)
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @masar/api build
ENV NEXT_PUBLIC_API_URL=/api \
    API_INTERNAL_URL=http://127.0.0.1:4000 \
    NEXT_TELEMETRY_DISABLED=1
# تطبيق المندوب (يعمل بدون إنترنت) يُخدم من الواجهة على /app
RUN REP_BASE=/app/ REP_OUT=../web/public/app pnpm --filter @masar/rep build
RUN pnpm --filter @masar/web build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ_NAME=Asia/Amman \
    UPLOAD_DIR=/data/uploads \
    SEED_DEMO=true \
    PORT=3000
COPY --from=build /app /app
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 3000
CMD ["sh", "/app/infra/start.sh"]
