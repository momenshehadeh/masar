import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../../common/audit';
import { Roles } from '../../common/auth';
import { ctx, q, q1 } from '../../common/db';
import { AppError, notFound } from '../../common/errors';
import { zNonNeg, zPos, zUuid, ZodPipe } from '../../common/zod';

const regionSchema = z.object({ name: z.string().min(1), governorate: z.string().min(1) });
const taxSchema = z.object({
  code: z.string().min(1), name: z.string().min(1), kind: z.enum(['standard', 'reduced', 'zero', 'exempt']), rate: zNonNeg,
});
const priceListSchema = z.object({ name: z.string().min(1), isDefault: z.boolean().optional() });
const unitSchema = z.object({ name: z.string().min(1), factor: zPos, barcode: z.string().optional().nullable() });
const priceSchema = z.object({ priceListId: zUuid, unitId: zUuid.optional(), unitName: z.string().optional(), price: zNonNeg });
const productSchema = z.object({
  sku: z.string().min(1),
  barcode: z.string().optional().nullable(),
  sapCode: z.string().trim().max(60).optional().nullable(),
  name: z.string().min(1),
  category: z.string().optional().nullable(),
  baseUnit: z.string().min(1).default('حبة'),
  taxCategoryId: zUuid,
  trackBatches: z.boolean().default(false),
  units: z.array(unitSchema).default([]),
  prices: z.array(priceSchema).default([]),
});
const productPatch = z.object({
  barcode: z.string().nullable().optional(), sapCode: z.string().trim().max(60).nullable().optional(), name: z.string().min(1).optional(), category: z.string().nullable().optional(),
  taxCategoryId: zUuid.optional(), isActive: z.boolean().optional(),
});

@Controller()
export class CatalogController {
  // ------------------------- regions -------------------------
  @Get('regions')
  regions() {
    return q(`SELECT * FROM regions ORDER BY governorate, name`);
  }

  @Post('regions')
  @Roles('sales_manager', 'supervisor')
  async createRegion(@Body(new ZodPipe(regionSchema)) b: z.infer<typeof regionSchema>) {
    return q1(`INSERT INTO regions(tenant_id, name, governorate) VALUES (app_tenant_id(), $1, $2) RETURNING *`, [b.name, b.governorate]);
  }

  // ------------------------- tax -------------------------
  @Get('tax-categories')
  taxCategories() {
    return q(`SELECT * FROM tax_categories ORDER BY rate DESC, code`);
  }

  @Post('tax-categories')
  @Roles('accountant')
  async createTax(@Body(new ZodPipe(taxSchema)) b: z.infer<typeof taxSchema>) {
    const r = await q1(`INSERT INTO tax_categories(tenant_id, code, name, kind, rate) VALUES (app_tenant_id(), $1, $2, $3, $4) RETURNING *`, [b.code, b.name, b.kind, b.rate]);
    await audit('create', 'tax_category', r.id, b);
    return r;
  }

  /** تعديل نسبة الضريبة يؤثر على الفواتير الجديدة فقط؛ الفواتير السابقة تحتفظ بالنسبة وقت الإصدار */
  @Patch('tax-categories/:id')
  @Roles('accountant')
  async updateTax(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(taxSchema.partial())) b: Partial<z.infer<typeof taxSchema>>) {
    const r = await q1(
      `UPDATE tax_categories SET name = coalesce($2, name), kind = coalesce($3, kind), rate = coalesce($4, rate) WHERE id = $1 RETURNING *`,
      [id, b.name ?? null, b.kind ?? null, b.rate ?? null],
    );
    if (!r) throw notFound('الفئة الضريبية');
    await audit('update', 'tax_category', id, b);
    return r;
  }

  // ------------------------- price lists -------------------------
  @Get('price-lists')
  priceLists() {
    return q(`SELECT pl.*, (SELECT count(*) FROM price_list_items i WHERE i.price_list_id = pl.id) AS items FROM price_lists pl ORDER BY is_default DESC, name`);
  }

  @Post('price-lists')
  @Roles('sales_manager')
  async createPriceList(@Body(new ZodPipe(priceListSchema)) b: z.infer<typeof priceListSchema>) {
    if (b.isDefault) await q(`UPDATE price_lists SET is_default = false WHERE is_default`);
    return q1(`INSERT INTO price_lists(tenant_id, name, is_default) VALUES (app_tenant_id(), $1, $2) RETURNING *`, [b.name, !!b.isDefault]);
  }

  // ------------------------- products -------------------------
  @Get('products')
  products(@Query('search') search?: string, @Query('active') active?: string) {
    return q(
      `SELECT p.id, p.sku, p.barcode, p.sap_code, p.name, p.category, p.base_unit, p.track_batches, p.is_active,
              tc.id AS tax_category_id, tc.name AS tax_name, tc.rate AS tax_rate, CASE WHEN $3 = 'rep' THEN NULL ELSE pc.avg_cost END AS avg_cost,
              (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'factor', u.factor::text, 'isBase', u.is_base, 'barcode', u.barcode) ORDER BY u.factor)
                 FROM product_units u WHERE u.product_id = p.id) AS units,
              (SELECT json_agg(json_build_object('priceListId', i.price_list_id, 'unitId', i.unit_id, 'price', i.price::text))
                 FROM price_list_items i WHERE i.product_id = p.id) AS prices,
              (SELECT coalesce(sum(sb.qty), 0) FROM stock_balances sb JOIN warehouses w ON w.id = sb.warehouse_id
                WHERE sb.product_id = p.id AND w.type <> 'damaged') AS stock_qty
         FROM products p JOIN tax_categories tc ON tc.id = p.tax_category_id
         LEFT JOIN product_costs pc ON pc.product_id = p.id
        WHERE ($1::text IS NULL OR p.name ILIKE '%' || $1 || '%' OR p.sku ILIKE $1 || '%' OR p.barcode = $1 OR p.sap_code ILIKE $1 || '%'
               OR EXISTS (SELECT 1 FROM product_units bu WHERE bu.product_id = p.id AND bu.barcode = $1))
          AND ($2::boolean IS NULL OR p.is_active = $2)
        ORDER BY p.category NULLS LAST, p.name`,
      [search || null, active === undefined ? null : active === 'true', ctx().role],
    );
  }

  @Get('products/:id')
  @Roles('sales_manager', 'supervisor', 'accountant', 'storekeeper')
  async getProduct(@Param('id', ParseUUIDPipe) id: string) {
    return this.product(id);
  }

  async product(@Param('id', ParseUUIDPipe) id: string) {
    const [p] = await q(`SELECT p.*, pc.avg_cost, pc.valued_qty FROM products p LEFT JOIN product_costs pc ON pc.product_id = p.id WHERE p.id = $1`, [id]);
    if (!p) throw notFound('الصنف');
    const units = await q(`SELECT * FROM product_units WHERE product_id = $1 ORDER BY factor`, [id]);
    const prices = await q(
      `SELECT i.*, pl.name AS price_list_name, u.name AS unit_name FROM price_list_items i
         JOIN price_lists pl ON pl.id = i.price_list_id JOIN product_units u ON u.id = i.unit_id WHERE i.product_id = $1 ORDER BY pl.name, u.factor`,
      [id],
    );
    return { ...p, units, prices };
  }

  @Post('products')
  @Roles('sales_manager', 'storekeeper')
  async createProduct(@Body(new ZodPipe(productSchema)) b: z.infer<typeof productSchema>) {
    const p = await q1<{ id: string }>(
      `INSERT INTO products(tenant_id, sku, barcode, name, category, base_unit, tax_category_id, track_batches, sap_code)
       VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [b.sku, b.barcode ?? null, b.name, b.category ?? null, b.baseUnit, b.taxCategoryId, b.trackBatches, b.sapCode || null],
    );
    await q(`INSERT INTO product_units(tenant_id, product_id, name, factor, is_base, barcode) VALUES (app_tenant_id(), $1, $2, 1, true, $3)`, [p!.id, b.baseUnit, b.barcode ?? null]);
    for (const u of b.units) {
      if (u.name === b.baseUnit) continue;
      await q(`INSERT INTO product_units(tenant_id, product_id, name, factor, barcode) VALUES (app_tenant_id(), $1, $2, $3, $4)`, [p!.id, u.name, u.factor, u.barcode ?? null]);
    }
    await this.setPrices(p!.id, b.prices);
    await audit('create', 'product', p!.id, { sku: b.sku, name: b.name });
    return this.product(p!.id);
  }

  @Patch('products/:id')
  @Roles('sales_manager', 'storekeeper')
  async updateProduct(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(productPatch)) b: z.infer<typeof productPatch>) {
    const r = await q1(
      `UPDATE products SET barcode = CASE WHEN $2::boolean THEN $3 ELSE barcode END, name = coalesce($4, name),
              category = CASE WHEN $5::boolean THEN $6 ELSE category END, tax_category_id = coalesce($7, tax_category_id), is_active = coalesce($8, is_active),
              sap_code = CASE WHEN $9::boolean THEN $10 ELSE sap_code END
        WHERE id = $1 RETURNING id`,
      [id, b.barcode !== undefined, b.barcode ?? null, b.name ?? null, b.category !== undefined, b.category ?? null, b.taxCategoryId ?? null, b.isActive ?? null, b.sapCode !== undefined, b.sapCode || null],
    );
    if (!r) throw notFound('الصنف');
    await audit('update', 'product', id, b);
    return this.product(id);
  }

  @Post('products/:id/units')
  @Roles('sales_manager', 'storekeeper')
  async addUnit(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(unitSchema)) b: z.infer<typeof unitSchema>) {
    await q(`INSERT INTO product_units(tenant_id, product_id, name, factor, barcode) VALUES (app_tenant_id(), $1, $2, $3, $4)`, [id, b.name, b.factor, b.barcode ?? null]);
    return this.product(id);
  }

  @Put('products/:id/prices')
  @Roles('sales_manager')
  async putPrices(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.array(priceSchema))) b: z.infer<typeof priceSchema>[]) {
    await this.setPrices(id, b);
    await audit('update', 'product_prices', id, b);
    return this.product(id);
  }

  private async setPrices(productId: string, prices: z.infer<typeof priceSchema>[]) {
    for (const pr of prices) {
      const unit = await q1<{ id: string }>(
        `SELECT id FROM product_units WHERE product_id = $1 AND (CASE WHEN $2::uuid IS NOT NULL THEN id = $2 WHEN $3::text IS NOT NULL THEN name = $3 ELSE is_base END)`,
        [productId, pr.unitId ?? null, pr.unitName ?? null],
      );
      if (!unit) throw new AppError('UNIT_INVALID', `الوحدة ${pr.unitName ?? pr.unitId} غير موجودة للصنف`);
      await q(
        `INSERT INTO price_list_items(tenant_id, price_list_id, product_id, unit_id, price) VALUES (app_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT (price_list_id, unit_id) DO UPDATE SET price = EXCLUDED.price`,
        [pr.priceListId, productId, unit.id, pr.price],
      );
    }
  }
}
