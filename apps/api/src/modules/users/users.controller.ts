import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { q, q1 } from '../../common/db';
import { notFound } from '../../common/errors';
import { ZodPipe } from '../../common/zod';

const roles = ['owner', 'sales_manager', 'supervisor', 'accountant', 'storekeeper', 'rep'] as const;
const userSchema = z.object({
  username: z.string().min(3).regex(/^[a-z0-9._-]+$/i, 'أحرف إنجليزية وأرقام فقط'),
  fullName: z.string().min(2),
  phone: z.string().nullable().optional(),
  password: z.string().min(8, 'كلمة المرور 8 أحرف على الأقل'),
  role: z.enum(roles),
  maxDiscountPct: z.number().min(0).max(100).optional(),
  /** للمندوب: van = كاش فان، credit = مندوب ذمم */
  repType: z.enum(['van', 'credit']).optional(),
});
const userPatch = userSchema.omit({ username: true }).partial().extend({ isActive: z.boolean().optional() });

@Controller('users')
export class UsersController {
  @Get()
  @Roles('sales_manager', 'supervisor', 'accountant', 'storekeeper')
  list() {
    return q(
      `SELECT u.id, u.username, u.full_name, u.phone, u.role, u.rep_type, u.max_discount_pct, u.is_active, w.id AS van_id, w.name AS van_name
         FROM users u LEFT JOIN warehouses w ON w.rep_id = u.id AND w.type = 'van' ORDER BY u.role, u.full_name`,
    );
  }

  @Post()
  @Roles()
  async create(@Body(new ZodPipe(userSchema)) b: z.infer<typeof userSchema>) {
    const r = await q1(
      `INSERT INTO users(tenant_id, username, full_name, phone, password_hash, role, max_discount_pct, rep_type)
       VALUES (app_tenant_id(), lower($1), $2, $3, $4, $5, $6, $7) RETURNING id, username, full_name, role, rep_type`,
      [b.username, b.fullName, b.phone ?? null, await bcrypt.hash(b.password, 10), b.role, b.maxDiscountPct ?? 0, b.repType ?? 'van'],
    );
    await audit('create', 'user', r.id, { username: b.username, role: b.role });
    return r;
  }

  @Patch(':id')
  @Roles()
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(userPatch)) b: z.infer<typeof userPatch>) {
    const r = await q1(
      `UPDATE users SET full_name = coalesce($2, full_name), phone = coalesce($3, phone), role = coalesce($4, role),
              max_discount_pct = coalesce($5, max_discount_pct), is_active = coalesce($6, is_active),
              password_hash = coalesce($7, password_hash), rep_type = coalesce($8, rep_type)
        WHERE id = $1 RETURNING id, username, full_name, role, rep_type, is_active`,
      [id, b.fullName ?? null, b.phone ?? null, b.role ?? null, b.maxDiscountPct ?? null, b.isActive ?? null, b.password ? await bcrypt.hash(b.password, 10) : null, b.repType ?? null],
    );
    if (!r) throw notFound('المستخدم');
    await audit('update', 'user', id, { ...b, password: b.password ? '***' : undefined });
    return r;
  }
}
