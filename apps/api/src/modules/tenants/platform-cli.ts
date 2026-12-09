/**
 * إدارة الشركات من سطر الأوامر على الخادم (لصاحب المنصة فقط، باتصال المالك):
 *   list                        كل الشركات ومزاياها الإضافية
 *   catalog                     المزايا الإضافية المتاحة
 *   features <code> <+key|-key>...   تفعيل ميزة (+) أو إيقافها (-) لشركة
 *   disable | enable <code>     إيقاف الشركة كلياً أو إعادتها
 */
import { Client } from 'pg';
import { config } from '../../config';
import { FEATURES, isFeature } from '../../common/features';

const label = (fs: string[]) => (fs.length ? fs.map((f) => (isFeature(f) ? FEATURES[f] : f)).join('، ') : 'النظام الأساسي فقط');

export async function platform(args: string[], ownerUrl = config.ownerDatabaseUrl): Promise<string> {
  const [cmd, code, ...rest] = args;
  const c = new Client({ connectionString: ownerUrl });
  await c.connect();
  try {
    const show = (t: { code: string; name: string; features: string[]; is_active: boolean }) =>
      `${t.code} | ${t.name} | ${label(t.features)}${t.is_active ? '' : ' | موقوفة'}`;
    const ret = 'RETURNING code, name, features, is_active';
    const one = async (sql: string, params: unknown[]) => {
      const r = await c.query(sql, params as any[]);
      if (!r.rowCount) throw new Error(`لا توجد شركة بالرمز ${code}`);
      return show(r.rows[0]);
    };
    switch (cmd) {
      case 'list': {
        const { rows } = await c.query(`SELECT code, name, features, is_active FROM tenants ORDER BY created_at`);
        return rows.length ? rows.map(show).join('\n') : 'لا توجد شركات';
      }
      case 'catalog':
        return Object.entries(FEATURES).map(([k, v]) => `${k} — ${v}`).join('\n');
      case 'features': {
        if (!code || !rest.length || rest.some((a) => !/^[+-]/.test(a))) {
          throw new Error('الاستخدام: features <code> +ai_assistant   (أو -ai_assistant للإيقاف)');
        }
        const add = rest.filter((a) => a.startsWith('+')).map((a) => a.slice(1));
        const remove = rest.filter((a) => a.startsWith('-')).map((a) => a.slice(1));
        const unknown = [...add, ...remove].filter((k) => !isFeature(k));
        if (unknown.length) throw new Error(`ميزة غير معروفة: ${unknown.join(', ')}. شوف القائمة: catalog`);
        return await one(
          `UPDATE tenants SET features = ARRAY(SELECT DISTINCT f FROM unnest(features || $2::text[]) f WHERE f <> ALL($3::text[]) ORDER BY f)
            WHERE code = lower($1) ${ret}`, [code, add, remove]);
      }
      case 'disable':
      case 'enable':
        if (!code) throw new Error(`الاستخدام: ${cmd} <code>`);
        return await one(`UPDATE tenants SET is_active = $2 WHERE code = lower($1) ${ret}`, [code, cmd === 'enable']);
      default:
        throw new Error('الأوامر: list | catalog | features | disable | enable');
    }
  } finally {
    await c.end();
  }
}

if (require.main === module) {
  platform(process.argv.slice(2)).then((out) => console.log(out)).catch((e) => { console.error(`❌ ${e.message}`); process.exit(1); });
}
