import 'reflect-metadata';
import { Pool } from 'pg';
import { config } from '../config';
import { closePool } from '../common/db';
import { createTenant } from '../modules/tenants/tenant-setup';

/**
 * إنشاء شركة حقيقية من متغيرات البيئة أثناء البناء (لمنصات بلا سطر أوامر مثل Vercel).
 *
 * COMPANY_CODE      رمز الشركة الذي يُكتب عند الدخول (أحرف إنجليزية صغيرة/أرقام/-)
 * COMPANY_NAME      اسم الشركة
 * COMPANY_OWNER     اسم مستخدم المالك (الافتراضي admin)
 * COMPANY_PASSWORD  كلمة مرور المالك، 8 أحرف على الأقل. احذفها من الإعدادات بعد أول دخول.
 *
 * إذا كانت الشركة موجودة لا يتغير شيء، ولا تُطبع كلمة المرور أبداً.
 * الشركة التجريبية demo لها متغير منفصل: SEED_DEMO=true (انظر seed.ts).
 */
async function main() {
  const clean = (v?: string) => (v ?? '').trim().replace(/^["']|["']$/g, '');
  const code = clean(process.env.COMPANY_CODE).toLowerCase();
  if (!code) return;
  const name = clean(process.env.COMPANY_NAME);
  const owner = clean(process.env.COMPANY_OWNER) || 'admin';
  const password = clean(process.env.COMPANY_PASSWORD);

  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(code)) throw new Error('COMPANY_CODE: أحرف إنجليزية صغيرة وأرقام و- فقط (2 إلى 31 حرفاً)');

  const pool = new Pool({ connectionString: config.ownerDatabaseUrl, max: 1 });
  const exists = (await pool.query('SELECT 1 FROM tenants WHERE code = $1', [code])).rowCount;
  await pool.end();
  if (exists) {
    console.log(`الشركة ${code} موجودة مسبقاً، لا تغيير. يمكنك حذف COMPANY_PASSWORD من الإعدادات.`);
    return;
  }

  if (!name) throw new Error('COMPANY_NAME مطلوب لإنشاء الشركة');
  if (password.length < 8) throw new Error('COMPANY_PASSWORD مطلوبة، 8 أحرف على الأقل');

  await createTenant({ code, name, owner: { username: owner, fullName: 'المدير العام', password } });
  console.log(`تم إنشاء الشركة ${code} (${name})، المالك: ${owner}`);
}

main().catch((e) => { console.error(e?.message ?? e); process.exitCode = 1; }).finally(() => closePool());
