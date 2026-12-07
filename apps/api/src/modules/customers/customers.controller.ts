import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { VIEW } from '../../common/access';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { forbidden, notFound } from '../../common/errors';
import { zNonNeg, zUuid, ZodPipe } from '../../common/zod';

const customerSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  ownerName: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  taxNumber: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  regionId: zUuid.nullable().optional(),
  address: z.string().nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  priceListId: zUuid.nullable().optional(),
  creditLimit: zNonNeg.optional(),
  paymentTermsDays: z.number().int().min(0).optional(),
  assignedRepId: zUuid.nullable().optional(),
  visitDays: z.array(z.number().int().min(0).max(6)).optional(),
  isActive: z.boolean().optional(),
});

const FIELDS: Array<[keyof z.infer<typeof customerSchema>, string]> = [
  ['code', 'code'], ['name', 'name'], ['ownerName', 'owner_name'], ['phone', 'phone'], ['taxNumber', 'tax_number'],
  ['category', 'category'], ['regionId', 'region_id'], ['address', 'address'], ['lat', 'lat'], ['lng', 'lng'],
  ['priceListId', 'price_list_id'], ['creditLimit', 'credit_limit'], ['paymentTermsDays', 'payment_terms_days'],
  ['assignedRepId', 'assigned_rep_id'], ['visitDays', 'visit_days'], ['isActive', 'is_active'],
];

export const CUSTOMER_BALANCE_SQL = `(SELECT coalesce(sum(jl.debit - jl.credit), 0) FROM journal_lines jl
   JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR' WHERE jl.customer_id = c.id)`;

@Controller('customers')
@Roles(...VIEW.sales)
export class CustomersController {
  @Get()
  list(@Query('search') search?: string, @Query('regionId') regionId?: string, @Query('repId') repId?: string) {
    const c = ctx();
    return q(
      `SELECT c.id, c.code, c.name, c.owner_name, c.phone, c.category, c.address, c.lat, c.lng, c.credit_limit, c.payment_terms_days,
              c.visit_days, c.is_active, c.region_id, r.name AS region_name, c.assigned_rep_id, u.full_name AS rep_name,
              c.price_list_id, pl.name AS price_list_name, ${CUSTOMER_BALANCE_SQL} AS balance
         FROM customers c LEFT JOIN regions r ON r.id = c.region_id LEFT JOIN users u ON u.id = c.assigned_rep_id
         LEFT JOIN price_lists pl ON pl.id = c.price_list_id
        WHERE ($1::text IS NULL OR c.name ILIKE '%' || $1 || '%' OR c.code ILIKE $1 || '%' OR c.phone LIKE '%' || $1 || '%')
          AND ($2::uuid IS NULL OR c.region_id = $2)
          AND ($3::uuid IS NULL OR c.assigned_rep_id = $3)
          AND ($4 <> 'rep' OR c.assigned_rep_id = $5)
        ORDER BY c.name`,
      [search || null, regionId || null, repId || null, c.role, c.userId],
    );
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const c = await q1(
      `SELECT c.*, r.name AS region_name, u.full_name AS rep_name, pl.name AS price_list_name, ${CUSTOMER_BALANCE_SQL} AS balance
         FROM customers c LEFT JOIN regions r ON r.id = c.region_id LEFT JOIN users u ON u.id = c.assigned_rep_id
         LEFT JOIN price_lists pl ON pl.id = c.price_list_id WHERE c.id = $1`,
      [id],
    );
    if (!c) throw notFound('العميل');
    if (ctx().role === 'rep' && c.assigned_rep_id !== ctx().userId) throw forbidden();
    return c;
  }

  /** كشف حساب العميل من دفتر الأستاذ المساعد */
  @Get(':id/statement')
  async statement(@Param('id', ParseUUIDPipe) id: string, @Query('from') from?: string, @Query('to') to?: string) {
    const customer = await this.get(id);
    const rows = await q(
      `SELECT je.entry_date, je.number AS entry_number, je.description, je.source_type, je.source_id, jl.debit, jl.credit,
              sum(jl.debit - jl.credit) OVER (ORDER BY je.entry_date, je.number) AS running_balance
         FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         JOIN accounts a ON a.id = jl.account_id AND a.system_key = 'AR'
        WHERE jl.customer_id = $1
        ORDER BY je.entry_date, je.number`,
      [id],
    );
    const inRange = rows.filter((r: any) => (!from || r.entry_date >= new Date(from)) && (!to || r.entry_date < new Date(new Date(to).getTime() + 86400000)));
    const before = rows.filter((r: any) => from && r.entry_date < new Date(from));
    const opening = before.length ? before[before.length - 1].running_balance : '0.000';
    return { customer: { id: customer.id, code: customer.code, name: customer.name, balance: customer.balance }, opening, lines: inRange };
  }

  @Post()
  @Roles('sales_manager', 'supervisor')
  async create(@Body(new ZodPipe(customerSchema)) b: z.infer<typeof customerSchema>) {
    const cols = FIELDS.filter(([k]) => b[k] !== undefined);
    const r = await q1<{ id: string }>(
      `INSERT INTO customers(tenant_id, ${cols.map(([, c]) => c).join(', ')}) VALUES (app_tenant_id(), ${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      cols.map(([k]) => b[k]),
    );
    await audit('create', 'customer', r!.id, b);
    return this.get(r!.id);
  }

  @Patch(':id')
  @Roles('sales_manager', 'supervisor')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(customerSchema.partial())) b: Partial<z.infer<typeof customerSchema>>) {
    const cols = FIELDS.filter(([k]) => b[k] !== undefined);
    if (cols.length) {
      const r = await q(`UPDATE customers SET ${cols.map(([, c], i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`, [id, ...cols.map(([k]) => b[k])]);
      if (!r.length) throw notFound('العميل');
      await audit('update', 'customer', id, b);
    }
    return this.get(id);
  }
}
