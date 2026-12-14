-- رمز SAP: رمز الصنف بنظام SAP الخاص بالشركة، اختياري وفريد داخل الشركة
ALTER TABLE products ADD COLUMN sap_code text;
CREATE UNIQUE INDEX products_sap_code_uniq ON products(tenant_id, sap_code) WHERE sap_code IS NOT NULL;
