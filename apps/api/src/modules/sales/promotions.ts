import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { D, Decimal } from '../../common/money';
import { zDate, zUuid, ZodPipe } from '../../common/zod';

export interface PromoRow {
  id: string; name: string; kind: 'discount' | 'bonus'; product_id: string | null; category: string | null; min_qty: string;
  discount_pct: string | null; bonus_product_id: string | null; bonus_qty: string | null; starts_on: string; ends_on: string;
}
export interface PromoLineIn { productId: string; category: string | null; baseQty: Decimal.Value }
export interface PromoResult {
  lines: Array<{ promoPct: Decimal; promotionId: string | null }>;
  bonuses: Array<{ promotionId: string; productId: string; baseQty: Decimal; forLine: number }>;
}

/** العروض الفعّالة بتاريخ معيّن (YYYY-MM-DD بتوقيت الشركة) */
export async function activePromotions(day: string): Promise<PromoRow[]> {
  return q<PromoRow>(
    `SELECT id, name, kind, product_id, category, min_qty, discount_pct, bonus_product_id, bonus_qty, starts_on::text, ends_on::text
       FROM promotions WHERE is_active AND starts_on <= $1::date AND ends_on >= $1::date ORDER BY created_at`,
    [day],
  );
}

const matches = (p: PromoRow, l: PromoLineIn) =>
  (p.product_id ? p.product_id === l.productId : p.category ? p.category === l.category : true) && D(l.baseQty).gte(p.min_qty);

/**
 * نفس القاعدة في تطبيق المندوب (apps/web/src/lib/promotions.ts):
 * خصم: أعلى نسبة عرض تنطبق على السطر (يُضاف لخصم المندوب، والمجموع لا يتجاوز 100%).
 * بونص: لكل عرض ينطبق، كل min_qty من الصنف تعطي bonus_qty من صنف البونص (نفس الصنف إن لم يُحدد).
 */
export function applyPromotions(promos: PromoRow[], lines: PromoLineIn[]): PromoResult {
  const out: PromoResult = { lines: [], bonuses: [] };
  lines.forEach((l, i) => {
    let best: PromoRow | null = null;
    for (const p of promos) {
      if (p.kind !== 'discount' || !matches(p, l)) continue;
      if (!best || D(p.discount_pct!).gt(best.discount_pct!)) best = p;
    }
    out.lines.push({ promoPct: best ? D(best.discount_pct!) : new Decimal(0), promotionId: best?.id ?? null });
    for (const p of promos) {
      if (p.kind !== 'bonus' || !matches(p, l)) continue;
      const times = D(l.baseQty).div(p.min_qty).floor();
      if (times.lte(0)) continue;
      out.bonuses.push({ promotionId: p.id, productId: p.bonus_product_id ?? l.productId, baseQty: times.mul(p.bonus_qty!), forLine: i });
    }
  });
  return out;
}

const promoSchema = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(['discount', 'bonus']),
  productId: zUuid.nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  minQty: z.coerce.number().min(0).default(0),
  discountPct: z.coerce.number().gt(0).max(100).nullable().optional(),
  bonusProductId: zUuid.nullable().optional(),
  bonusQty: z.coerce.number().gt(0).nullable().optional(),
  startsOn: zDate,
  endsOn: zDate,
  notes: z.string().max(500).nullable().optional(),
}).superRefine((v, c) => {
  if (v.endsOn < v.startsOn) c.addIssue({ code: 'custom', path: ['endsOn'], message: 'تاريخ النهاية قبل البداية' });
  if (v.productId && v.category) c.addIssue({ code: 'custom', path: ['category'], message: 'اختر صنفاً أو فئة، مش الاثنين' });
  if (v.kind === 'discount' && !v.discountPct) c.addIssue({ code: 'custom', path: ['discountPct'], message: 'حدد نسبة الخصم' });
  if (v.kind === 'bonus' && (!v.bonusQty || !(v.minQty > 0))) c.addIssue({ code: 'custom', path: ['bonusQty'], message: 'حدد كمية الشراء وكمية البونص' });
});
const promoPatch = z.object({ isActive: z.boolean().optional(), endsOn: zDate.optional(), name: z.string().trim().min(2).max(120).optional(), notes: z.string().max(500).nullable().optional() });

@Controller('promotions')
@Roles('sales_manager', 'accountant', 'supervisor')
export class PromotionsController {
  @Get()
  list(@Query('status') status?: string) {
    return q(
      `SELECT pr.*, p.name AS product_name, bp.name AS bonus_product_name, bp.base_unit AS bonus_unit, p.base_unit AS product_unit,
              u.full_name AS created_by_name,
              CASE WHEN NOT pr.is_active THEN 'stopped' WHEN pr.starts_on > current_date THEN 'upcoming'
                   WHEN pr.ends_on < current_date THEN 'ended' ELSE 'active' END AS state,
              (SELECT count(DISTINCT il.invoice_id) FROM invoice_lines il WHERE il.promotion_id = pr.id) AS invoices,
              (SELECT round(coalesce(sum(il.discount_amount * pr2.share), 0), 3) FROM invoice_lines il
                 CROSS JOIN LATERAL (SELECT CASE WHEN il.discount_pct > 0 THEN il.promo_discount_pct / il.discount_pct ELSE 0 END AS share) pr2
                WHERE il.promotion_id = pr.id) AS cost
         FROM promotions pr LEFT JOIN products p ON p.id = pr.product_id LEFT JOIN products bp ON bp.id = coalesce(pr.bonus_product_id, pr.product_id)
         LEFT JOIN users u ON u.id = pr.created_by
        WHERE ($1::text IS NULL OR $1 = 'all'
           OR ($1 = 'active' AND pr.is_active AND pr.ends_on >= current_date))
        ORDER BY pr.is_active DESC, pr.ends_on DESC, pr.created_at DESC`,
      [status ?? null],
    );
  }

  @Post()
  @Roles('sales_manager', 'accountant')
  async create(@Body(new ZodPipe(promoSchema)) b: z.infer<typeof promoSchema>) {
    for (const id of [b.productId, b.bonusProductId].filter(Boolean)) {
      if (!(await q1(`SELECT 1 FROM products WHERE id = $1`, [id]))) throw notFound('الصنف');
    }
    if (b.kind === 'bonus' && !b.productId && !b.bonusProductId) {
      throw new AppError('BONUS_PRODUCT_REQUIRED', 'عرض البونص على فئة أو كل الأصناف يحتاج تحديد صنف البونص');
    }
    const r = await q1(
      `INSERT INTO promotions(tenant_id, name, kind, product_id, category, min_qty, discount_pct, bonus_product_id, bonus_qty, starts_on, ends_on, notes, created_by)
       VALUES (app_tenant_id(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [b.name, b.kind, b.productId ?? null, b.category || null, b.minQty, b.kind === 'discount' ? b.discountPct : null,
        b.kind === 'bonus' ? b.bonusProductId ?? null : null, b.kind === 'bonus' ? b.bonusQty : null, b.startsOn, b.endsOn, b.notes ?? null, ctx().userId],
    );
    await audit('create', 'promotion', r.id, { name: b.name, kind: b.kind });
    return r;
  }

  @Patch(':id')
  @Roles('sales_manager', 'accountant')
  async update(@Param('id') id: string, @Body(new ZodPipe(promoPatch)) b: z.infer<typeof promoPatch>) {
    const cur = await q1<any>(`SELECT * FROM promotions WHERE id = $1`, [id]);
    if (!cur) throw notFound('العرض');
    if (b.endsOn && b.endsOn < cur.starts_on.toString().slice(0, 10)) throw new AppError('VALIDATION', 'تاريخ النهاية قبل البداية', 400);
    const r = await q1(
      `UPDATE promotions SET is_active = coalesce($2, is_active), ends_on = coalesce($3::date, ends_on), name = coalesce($4, name),
              notes = CASE WHEN $5 THEN $6 ELSE notes END WHERE id = $1 RETURNING *`,
      [id, b.isActive ?? null, b.endsOn ?? null, b.name ?? null, b.notes !== undefined, b.notes ?? null],
    );
    await audit('update', 'promotion', id, b);
    return r;
  }

  @Get('categories')
  categories() {
    return q(`SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND is_active ORDER BY category`);
  }
}
