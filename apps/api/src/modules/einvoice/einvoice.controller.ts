import { Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../../common/auth';
import { EInvoiceService } from './einvoice.service';

@Controller('einvoice')
@Roles('accountant')
export class EInvoiceController {
  constructor(private s: EInvoiceService) {}

  @Get('status')
  status() {
    return { provider: this.s.provider.name, counts: this.s.status() };
  }

  @Post('process')
  process() {
    return this.s.processTenant();
  }
}
