import { Body, Controller, Get, Ip, Patch, Post } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { AuthUser, CurrentUser, Public, Roles, signToken } from '../../common/auth';
import { getPool, q, q1, withTenant } from '../../common/db';
import { AppError } from '../../common/errors';
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from '../../common/login-limit';
import { zNonNeg, ZodPipe } from '../../common/zod';

const loginSchema = z.object({ tenant: z.string().min(2), username: z.string().min(1), password: z.string().min(1) });
const settingsSchema = z.object({
  name: z.string().min(1), taxNumber: z.string().nullable(), commercialReg: z.string().nullable(), address: z.string().nullable(),
  phone: z.string().nullable(), pricesIncludeTax: z.boolean(), geofenceM: z.number().int().positive(), enforceGeofence: z.boolean(),
  returnAutoApproveLimit: zNonNeg,
}).partial();

const ME_SQL = `SELECT u.id, u.username, u.full_name, u.role, u.max_discount_pct, w.id AS van_id, w.name AS van_name,
                       t.code AS tenant_code, t.name AS tenant_name, t.features
                  FROM users u JOIN tenants t ON t.id = u.tenant_id
                  LEFT JOIN warehouses w ON w.rep_id = u.id AND w.type = 'van' WHERE u.id = $1`;

@Controller()
export class AuthController {
  @Public()
  @Post('auth/login')
  async login(@Body(new ZodPipe(loginSchema)) b: z.infer<typeof loginSchema>, @Ip() ip: string) {
    const account = `${b.tenant.trim().toLowerCase()}/${b.username.trim().toLowerCase()}`;
    assertLoginAllowed(account, ip ?? '');
    const fail = () => {
      recordLoginFailure(account, ip ?? '');
      return new AppError('BAD_CREDENTIALS', 'بيانات الدخول غير صحيحة', 401);
    };
    const { rows } = await getPool().query(`SELECT resolve_tenant($1) AS id`, [b.tenant.trim()]);
    const tenantId: string | null = rows[0]?.id;
    if (!tenantId) throw fail();
    const result = await withTenant(tenantId, { userId: null, role: null }, async () => {
      const u = await q1<any>(`SELECT id, username, password_hash, role, is_active FROM users WHERE username = lower($1)`, [b.username.trim()]);
      if (!u || !u.is_active || !(await bcrypt.compare(b.password, u.password_hash))) throw fail();
      const user: AuthUser = { userId: u.id, tenantId, role: u.role, username: u.username };
      return { token: signToken(user), user: await q1(ME_SQL, [u.id]) };
    });
    clearLoginFailures(account);
    return result;
  }

  @Get('auth/me')
  me(@CurrentUser() u: AuthUser) {
    return q1(ME_SQL, [u.userId]);
  }

  @Get('settings')
  settings() {
    return q1(`SELECT * FROM tenants WHERE id = app_tenant_id()`);
  }

  @Patch('settings')
  @Roles()
  async updateSettings(@Body(new ZodPipe(settingsSchema)) b: z.infer<typeof settingsSchema>) {
    const map: Record<string, string> = {
      name: 'name', taxNumber: 'tax_number', commercialReg: 'commercial_reg', address: 'address', phone: 'phone',
      pricesIncludeTax: 'prices_include_tax', geofenceM: 'geofence_m', enforceGeofence: 'enforce_geofence', returnAutoApproveLimit: 'return_auto_approve_limit',
    };
    const keys = Object.keys(b).filter((k) => (b as any)[k] !== undefined && map[k]);
    if (keys.length) {
      await q(`UPDATE tenants SET ${keys.map((k, i) => `${map[k]} = $${i + 1}`).join(', ')} WHERE id = app_tenant_id()`, keys.map((k) => (b as any)[k]));
      await audit('update', 'settings', null, b);
    }
    return this.settings();
  }
}
