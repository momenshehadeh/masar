import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { config } from '../../config';
import { q, q1, withTenant } from '../../common/db';
import { Feature, isFeature } from '../../common/features';
import { DEFAULT_ACCOUNTS, EXPENSE_ACCOUNTS } from '../accounting/chart';

export interface NewTenant {
  code: string;
  name: string;
  taxNumber?: string;
  address?: string;
  phone?: string;
  owner: { username: string; fullName: string; password: string };
  /** المزايا الإضافية؛ الافتراضي النظام الأساسي فقط */
  features?: Feature[];
}

/**
 * إنشاء شركة جديدة مع إعداداتها الافتراضية: دليل الحسابات، الفئات الضريبية،
 * قائمة الأسعار الافتراضية، المستودع الرئيسي ومستودع التوالف، والمستخدم المالك.
 * يستخدم اتصال المالك (لأن جدول الشركات محمي عن دور التطبيق).
 */
export async function createTenant(t: NewTenant, ownerUrl = config.ownerDatabaseUrl): Promise<string> {
  const pool = new Pool({ connectionString: ownerUrl, max: 1 });
  try {
    const { rows } = await pool.query(
      `INSERT INTO tenants(code, name, tax_number, address, phone, features) VALUES (lower($1), $2, $3, $4, $5, $6) RETURNING id`,
      [t.code, t.name, t.taxNumber ?? null, t.address ?? null, t.phone ?? null, t.features ?? []],
    );
    const tenantId: string = rows[0].id;
    await withTenant(tenantId, { userId: null, role: null }, async () => {
      for (const a of DEFAULT_ACCOUNTS) {
        await q(`INSERT INTO accounts(tenant_id, code, name, type, system_key) VALUES (app_tenant_id(), $1, $2, $3, $4)`, [a.code, a.name, a.type, a.key]);
      }
      for (const a of EXPENSE_ACCOUNTS) {
        await q(`INSERT INTO accounts(tenant_id, code, name, type) VALUES (app_tenant_id(), $1, $2, 'expense')`, [a.code, a.name]);
      }
      await q(`INSERT INTO money_accounts(tenant_id, kind, name, account_id)
               SELECT app_tenant_id(), CASE system_key WHEN 'CASH_MAIN' THEN 'cash' ELSE 'bank' END,
                      CASE system_key WHEN 'CASH_MAIN' THEN 'الصندوق الرئيسي' ELSE 'البنك' END, id
                 FROM accounts WHERE system_key IN ('CASH_MAIN', 'BANK')`);
      // النسب قابلة للتعديل من الإعدادات — راجعها مع محاسبك قبل التشغيل
      await q(`INSERT INTO tax_categories(tenant_id, code, name, kind, rate) VALUES
                 (app_tenant_id(), 'GST16', 'ضريبة مبيعات عامة 16%', 'standard', 16),
                 (app_tenant_id(), 'ZERO', 'خاضع بنسبة صفر', 'zero', 0),
                 (app_tenant_id(), 'EXEMPT', 'معفى', 'exempt', 0)`);
      await q(`INSERT INTO price_lists(tenant_id, name, is_default) VALUES (app_tenant_id(), 'قائمة الجملة', true)`);
      await q(`INSERT INTO warehouses(tenant_id, code, name, type) VALUES (app_tenant_id(), 'MAIN', 'المستودع الرئيسي', 'main'),
                                                                     (app_tenant_id(), 'DMG', 'مستودع التوالف', 'damaged')`);
      await q1(
        `INSERT INTO users(tenant_id, username, full_name, password_hash, role) VALUES (app_tenant_id(), lower($1), $2, $3, 'owner')`,
        [t.owner.username, t.owner.fullName, await bcrypt.hash(t.owner.password, 10)],
      );
    }, pool);
    return tenantId;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const code = arg('code'); const name = arg('name'); const user = arg('owner') ?? 'admin'; const pass = arg('password');
  if (!code || !name || !pass) {
    console.error('usage: pnpm tenant:create --code acme --name "شركة" --owner admin --password <min 8 chars> [--features ai_assistant]');
    process.exit(1);
  }
  const features = (arg('features') ?? '').split(',').map((f) => f.trim()).filter(Boolean);
  const unknown = features.filter((f) => !isFeature(f));
  if (unknown.length) {
    console.error(`unknown features: ${unknown.join(', ')}`);
    process.exit(1);
  }
  createTenant({ code, name, taxNumber: arg('tax'), owner: { username: user, fullName: 'المدير العام', password: pass }, features: features as Feature[] })
    .then((id) => console.log(`tenant created: ${id}`)).catch((e) => { console.error(e.message); process.exit(1); });
}
