import { Controller, Get, Headers, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../../common/auth';
import { EInvoiceService } from './einvoice.service';

/**
 * على Vercel لا يوجد خادم دائم يشغّل المؤقت، فتستدعي Vercel Cron هذا الرابط
 * لإرسال الفواتير المعلّقة لكل الشركات. محمي بـ CRON_SECRET (ترسله Vercel تلقائياً).
 */
@Controller('cron')
export class EInvoiceCronController {
  constructor(private s: EInvoiceService) {}

  @Public()
  @Get('einvoice')
  async run(@Headers('authorization') auth?: string) {
    const secret = process.env.CRON_SECRET;
    const expected = Buffer.from(`Bearer ${secret ?? ''}`);
    const got = Buffer.from(auth ?? '');
    if (!secret || got.length !== expected.length || !timingSafeEqual(got, expected)) throw new UnauthorizedException();
    await this.s.processAll();
    return { ok: true };
  }
}
