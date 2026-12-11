import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { cancelInvoiceSchema, InvoiceAdminService, ManualInvoiceInput, manualInvoiceSchema, replaceInvoiceSchema } from './invoice-admin.service';

/** الفاتورة اليدوية والإلغاء والتعديل: للمحاسب (والمالك) فقط */
@Controller('invoices')
@Roles('accountant')
export class InvoiceAdminController {
  constructor(private s: InvoiceAdminService) {}

  @Post('manual')
  manual(@Body(new ZodPipe(manualInvoiceSchema)) b: ManualInvoiceInput) {
    return this.s.createManual(b);
  }

  @Post(':id/cancel')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelInvoiceSchema)) b: z.infer<typeof cancelInvoiceSchema>) {
    const r = await this.s.cancel(id, b.reason);
    return { invoiceId: r.invoiceId, returnId: r.returnId, creditNote: r.creditNote };
  }

  @Post(':id/replace')
  replace(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(replaceInvoiceSchema)) b: z.infer<typeof replaceInvoiceSchema>) {
    return this.s.replace(id, b);
  }
}
