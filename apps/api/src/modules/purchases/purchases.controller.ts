import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { VIEW } from '../../common/access';
import { Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { purchaseReturnSchema, receiptSchema, StockDocsService } from '../stock/stock-docs.service';
import { createSupplierSchema, PurchasesService, supplierPaymentSchema, supplierSchema } from './purchases.service';

/** المشتريات والموردين: الموردون وكشوفهم، فواتير الشراء ومرتجعاتها، سندات الصرف، أعمار ذمم الموردين */
@Controller()
@Roles(...VIEW.purchases)
export class PurchasesController {
  constructor(private svc: PurchasesService, private docs: StockDocsService) {}

  @Get('suppliers')
  list(@Query('search') search?: string, @Query('active') active?: string) {
    return this.svc.list({ search, active: active === undefined ? undefined : active === 'true' });
  }

  @Get('suppliers/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(id);
  }

  @Get('suppliers/:id/statement')
  statement(@Param('id', ParseUUIDPipe) id: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.statement(id, from, to);
  }

  @Get('suppliers/:id/open')
  async open(@Param('id', ParseUUIDPipe) id: string) {
    await this.svc.get(id);
    return (await this.svc.openDocs(id)).filter((d) => d.outstanding.gt(0))
      .map((d) => ({ ...d, total: d.total.toFixed(3), paid: d.paid.toFixed(3), outstanding: d.outstanding.toFixed(3) }));
  }

  @Post('suppliers')
  @Roles('accountant', 'storekeeper')
  create(@Body(new ZodPipe(createSupplierSchema)) b: z.infer<typeof createSupplierSchema>) {
    return this.svc.create(b);
  }

  @Patch('suppliers/:id')
  @Roles('accountant', 'storekeeper')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(supplierSchema.partial())) b: Partial<z.infer<typeof supplierSchema>>) {
    return this.svc.update(id, b);
  }

  @Get('purchases')
  purchases(@Query('supplierId') supplierId?: string, @Query('from') from?: string, @Query('to') to?: string, @Query('type') type?: string) {
    return this.svc.purchases({
      supplierId: supplierId || undefined, from: from || undefined, to: to || undefined,
      type: type === 'receipt' || type === 'purchase_return' ? type : undefined,
    });
  }

  @Get('purchases/:id')
  purchase(@Param('id', ParseUUIDPipe) id: string) {
    return this.docs.get(id);
  }

  /** فاتورة شراء = استلام بضاعة من مورد مسجّل */
  @Post('purchases')
  @Roles('storekeeper', 'accountant')
  createPurchase(@Body(new ZodPipe(receiptSchema)) b: z.infer<typeof receiptSchema>) {
    return this.docs.receipt(b);
  }

  @Post('purchase-returns')
  @Roles('storekeeper', 'accountant')
  createReturn(@Body(new ZodPipe(purchaseReturnSchema)) b: z.infer<typeof purchaseReturnSchema>) {
    return this.docs.purchaseReturn(b);
  }

  @Get('supplier-payments')
  payments(@Query('supplierId') supplierId?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.payments({ supplierId: supplierId || undefined, from: from || undefined, to: to || undefined });
  }

  @Get('supplier-payments/:id')
  payment(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.payment(id);
  }

  @Post('supplier-payments')
  @Roles('accountant')
  pay(@Body(new ZodPipe(supplierPaymentSchema)) b: z.infer<typeof supplierPaymentSchema>) {
    return this.svc.pay(b);
  }

  @Get('reports/ap-aging')
  aging() {
    return this.svc.aging();
  }
}
