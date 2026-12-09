import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { config } from '../config';

/** يطبّق ملفات SQL بالترتيب مرة واحدة، ثم يمنح دور التطبيق الصلاحيات اللازمة. */
export async function migrate(ownerUrl = config.ownerDatabaseUrl, appRole = config.appDbRole, log = true) {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const dir = join(__dirname, 'migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      if (log) console.log(`applying ${f}`);
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(join(dir, f), 'utf8'));
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
    // على قواعد البيانات المُدارة قد يكون دور التطبيق هو نفسه المالك؛ عندها FORCE RLS يحمي الجداول ولا حاجة للمنح
    const me = (await client.query('SELECT current_user AS u')).rows[0].u;
    if (me === appRole) return;
    const role = client.escapeIdentifier(appRole);
    await client.query(`
      GRANT USAGE ON SCHEMA public TO ${role};
      GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ${role};
      REVOKE ALL ON schema_migrations FROM ${role};
      GRANT DELETE ON price_list_items, product_units TO ${role};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role};
      -- الشركة تعدّل إعداداتها فقط؛ مزاياها ورمزها وحالتها تدار من المنصة باتصال المالك
      REVOKE INSERT, UPDATE ON tenants FROM ${role};
      GRANT UPDATE (name, tax_number, commercial_reg, address, phone, prices_include_tax, geofence_m, enforce_geofence,
                    return_auto_approve_limit) ON tenants TO ${role};
      GRANT EXECUTE ON FUNCTION resolve_tenant(text), active_tenant_ids(), app_tenant_id() TO ${role};
    `);
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  migrate().then(() => console.log('migrations done')).catch((e) => { console.error(e); process.exit(1); });
}
