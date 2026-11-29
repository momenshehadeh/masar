-- دوران: المالك (الترحيل وإنشاء الشركات) والتطبيق (يخضع لـ RLS)
CREATE ROLE masar_owner LOGIN PASSWORD 'masar_owner' CREATEDB;
CREATE ROLE masar_app LOGIN PASSWORD 'masar_app';
CREATE DATABASE masar OWNER masar_owner;
CREATE DATABASE masar_test OWNER masar_owner;
