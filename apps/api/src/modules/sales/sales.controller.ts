import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { offlineTime } from '../../common/offline';
import { VIEW } from '../../common/access';
import { Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { InvoiceInput, invoiceSchema, InvoicesService } from './invoices.service';
import { paymentSchema, PaymentsService, settlementSchema } from './payments.service';
import { RETURN_REASONS, ReturnInput, returnSchema, ReturnsService } from './returns.service';

const decisionSchema = z.object({ note: z.string().max(500).nullable().optional() });

@Controller()
export class SalesController {
  constructor(private invoices: InvoicesService, private returns: ReturnsService, private payments: PaymentsService) {}

  // ------------------------- invoices -------------------------
  @Get('invoices')
  @Roles(...VIEW.sales)
  listInvoices(@Query() f: any) {
    return this.invoices.list({ ...f, limit: f.limit ? Number(f.limit) : undefined, offset: f.offset ? Number(f.offset) : undefined });
  }

  @Get('invoices/:id')
  @Roles(...VIEW.sales)
  getInvoice(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.get(id);
  }

  @Post('invoices')
  @Roles('rep')
  createInvoice(@Body(new ZodPipe(invoiceSchema)) b: InvoiceInput) {
    return this.invoices.create(b, { issuedAt: offlineTime(b.occurredAt) });
  }

  // ------------------------- returns & damages -------------------------
  @Get('returns/reasons')
  @Roles(...VIEW.returns)
  reasons() {
    return RETURN_REASONS;
  }

  @Get('returns')
  @Roles(...VIEW.returns)
  listReturns(@Query() f: any) {
    return this.returns.list(f);
  }

  @Get('returns/:id')
  @Roles(...VIEW.returns)
  getReturn(@Param('id', ParseUUIDPipe) id: string) {
    return this.returns.get(id);
  }

  @Post('returns')
  @Roles('rep')
  createReturn(@Body(new ZodPipe(returnSchema)) b: ReturnInput) {
    return this.returns.create(b, { createdAt: offlineTime(b.occurredAt) });
  }

  @Post('returns/:id/approve')
  @Roles('supervisor', 'sales_manager')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: z.infer<typeof decisionSchema>) {
    return this.returns.decide(id, 'approve', b.note);
  }

  @Post('returns/:id/reject')
  @Roles('supervisor', 'sales_manager')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(decisionSchema)) b: z.infer<typeof decisionSchema>) {
    return this.returns.decide(id, 'reject', b.note);
  }

  // ------------------------- payments -------------------------
  @Get('payments')
  @Roles(...VIEW.sales)
  listPayments(@Query() f: any) {
    return this.payments.list(f);
  }

  @Get('payments/:id')
  @Roles(...VIEW.sales)
  getPayment(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.get(id);
  }

  @Post('payments')
  @Roles('rep', 'accountant')
  createPayment(@Body(new ZodPipe(paymentSchema)) b: z.infer<typeof paymentSchema>) {
    return this.payments.create(b, { receivedAt: offlineTime(b.occurredAt) });
  }

  // ------------------------- cash settlements -------------------------
  @Get('settlements')
  @Roles('accountant', 'supervisor', 'sales_manager')
  listSettlements(@Query('repId') repId?: string) {
    return this.payments.listSettlements(repId);
  }

  @Get('settlements/preview/:repId')
  @Roles('accountant', 'supervisor', 'sales_manager')
  preview(@Param('repId', ParseUUIDPipe) repId: string) {
    return this.payments.settlementPreview(repId);
  }

  @Post('settlements')
  @Roles('accountant', 'supervisor', 'sales_manager')
  settle(@Body(new ZodPipe(settlementSchema)) b: z.infer<typeof settlementSchema>) {
    return this.payments.settle(b);
  }
}
