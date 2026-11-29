import { ctx, q } from './db';

export async function audit(action: string, entity: string, entityId: string | null, data?: unknown) {
  const c = ctx();
  await q(
    `INSERT INTO audit_logs(tenant_id, user_id, action, entity, entity_id, data, ip) VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6)`,
    [c.userId, action, entity, entityId, data === undefined ? null : JSON.stringify(data), c.ip ?? null],
  );
}
