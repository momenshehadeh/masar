import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';

/** يحوّل أخطاء قاعدة البيانات إلى رسائل مفهومة */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private log = new Logger('Errors');

  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (e instanceof HttpException) {
      const body = e.getResponse();
      const status = e.getStatus();
      if (typeof body === 'string') return res.status(status).json({ code: 'ERROR', message: body });
      const b = body as any;
      if (b.code) return res.status(status).json(b);
      return res.status(status).json({ code: status === 404 ? 'NOT_FOUND' : 'ERROR', message: Array.isArray(b.message) ? b.message.join(', ') : b.message });
    }
    const pg = e?.code as string | undefined;
    const msg: string = e?.message ?? '';
    if (pg === '23505') return res.status(409).json({ code: 'DUPLICATE', message: 'القيمة مستخدمة مسبقاً', details: e.detail });
    if (pg === '23503') return res.status(400).json({ code: 'INVALID_REFERENCE', message: 'مرجع غير صالح', details: e.detail });
    if (pg === '23514') return res.status(400).json({ code: 'CONSTRAINT', message: 'القيمة تخالف قواعد البيانات', details: e.constraint });
    if (pg === '22P02') return res.status(400).json({ code: 'VALIDATION', message: 'قيمة غير صالحة' });
    if (msg.startsWith('IMMUTABLE')) return res.status(409).json({ code: 'IMMUTABLE', message: 'لا يمكن تعديل أو حذف مستند معتمد؛ استخدم إشعاراً دائناً أو مديناً' });
    if (msg.startsWith('PERIOD_CLOSED')) return res.status(409).json({ code: 'PERIOD_CLOSED', message: 'هذا التاريخ داخل شهر مقفل؛ لا يمكن تسجيل حركات فيه' });
    if (msg.startsWith('JOURNAL_UNBALANCED')) {
      this.log.error(msg);
      return res.status(500).json({ code: 'JOURNAL_UNBALANCED', message: 'قيد غير متوازن — تم إلغاء العملية' });
    }
    this.log.error(e?.stack ?? e);
    return res.status(500).json({ code: 'INTERNAL', message: 'حدث خطأ غير متوقع' });
  }
}
