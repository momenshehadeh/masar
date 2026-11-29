import { HttpException, HttpStatus } from '@nestjs/common';

/** خطأ عمل برسالة عربية ورمز ثابت تستخدمه الواجهات */
export class AppError extends HttpException {
  constructor(code: string, message: string, status: number = HttpStatus.BAD_REQUEST, details?: unknown) {
    super({ code, message, details }, status);
  }
}

export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} غير موجود`, HttpStatus.NOT_FOUND);
export const forbidden = (message = 'ليس لديك صلاحية لهذه العملية') => new AppError('FORBIDDEN', message, HttpStatus.FORBIDDEN);
