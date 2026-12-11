import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { EInvoiceService, einvoiceSettingsSchema } from './einvoice.service';

@Controller('einvoice')
@Roles('accountant')
export class EInvoiceController {
  constructor(private s: EInvoiceService) {}

  @Get('status')
  status() {
    return this.s.status();
  }

  @Post('process')
  process() {
    return this.s.processTenant();
  }

  @Get('settings')
  settings() {
    return this.s.settings();
  }

  /** بيانات الربط تُدخل من المالك فقط */
  @Put('settings')
  @Roles()
  saveSettings(@Body(new ZodPipe(einvoiceSettingsSchema)) b: z.infer<typeof einvoiceSettingsSchema>) {
    return this.s.saveSettings(b);
  }

  @Get('xml/invoice/:id')
  invoiceXml(@Param('id', ParseUUIDPipe) id: string) {
    return this.s.previewXml('invoice', id);
  }

  @Get('xml/return/:id')
  returnXml(@Param('id', ParseUUIDPipe) id: string) {
    return this.s.previewXml('return', id);
  }
}
