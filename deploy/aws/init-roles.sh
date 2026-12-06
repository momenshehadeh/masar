#!/bin/sh
# يُشغَّل مرة واحدة عند إنشاء قاعدة البيانات أول مرة
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" \
  -v owner_pw="$MASAR_OWNER_PASSWORD" -v app_pw="$MASAR_APP_PASSWORD" <<'EOSQL'
CREATE ROLE masar_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE masar_app LOGIN PASSWORD :'app_pw';
CREATE DATABASE masar OWNER masar_owner;
EOSQL
