import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, PoolClient, types } from 'pg';
import { config } from '../config';

// أرقام NUMERIC تُعاد كنص للحفاظ على الدقة (لا float أبداً)
types.setTypeParser(1700, (v) => v);
// bigint (count/sum على bigserial) كنص أيضاً
types.setTypeParser(20, (v) => v);
// DATE كنص YYYY-MM-DD بدون تحويل للتوقيت
types.setTypeParser(1082, (v) => v);

let pool: Pool | null = null;
export function getPool(): Pool {
  if (!pool) {
    // كل التواريخ "اليومية" (تقارير اليوم، خط سير اليوم) بتوقيت الأردن
    pool = new Pool({ connectionString: config.databaseUrl, max: 20, options: `-c TimeZone=${config.timezone}` });
  }
  return pool;
}
export async function closePool() {
  if (pool) await pool.end();
  pool = null;
}

export type Role = 'owner' | 'sales_manager' | 'supervisor' | 'accountant' | 'storekeeper' | 'rep';

export interface RequestContext {
  client: PoolClient;
  tenantId: string;
  userId: string | null;
  role: Role | null;
  ip?: string;
}

const als = new AsyncLocalStorage<RequestContext>();

export function ctx(): RequestContext {
  const c = als.getStore();
  if (!c) throw new Error('No request context (query outside a tenant transaction)');
  return c;
}

export function hasCtx() {
  return !!als.getStore();
}

/**
 * يشغّل fn داخل معاملة واحدة مضبوطة على شركة محددة.
 * كل الاستعلامات داخلها تخضع لسياسات RLS على app.tenant_id.
 */
export async function withTenant<T>(
  tenantId: string,
  user: { userId: string | null; role: Role | null; ip?: string },
  fn: () => Promise<T>,
  p: Pool = getPool(),
): Promise<T> {
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await als.run({ client, tenantId, ...user }, fn);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** استعلام داخل معاملة الطلب الحالي */
export async function q<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const r = await ctx().client.query(sql, params as any[]);
  return r.rows as T[];
}

export async function q1<T = any>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  const rows = await q<T>(sql, params);
  return rows[0];
}

/** نقطة حفظ داخل المعاملة — لتجربة عملية والتراجع عنها فقط إن فشلت */
export async function savepoint<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const c = ctx().client;
  await c.query(`SAVEPOINT ${name}`);
  try {
    const r = await fn();
    await c.query(`RELEASE SAVEPOINT ${name}`);
    return r;
  } catch (e) {
    await c.query(`ROLLBACK TO SAVEPOINT ${name}`);
    throw e;
  }
}
