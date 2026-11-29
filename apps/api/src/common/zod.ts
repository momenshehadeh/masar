import { PipeTransform } from '@nestjs/common';
import { z, ZodTypeAny } from 'zod';
import { AppError } from './errors';

export class ZodPipe<T extends ZodTypeAny> implements PipeTransform {
  constructor(private schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      throw new AppError('VALIDATION', 'البيانات المرسلة غير صحيحة', 400, r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    }
    return r.data;
  }
}

/** مبلغ أو كمية كنص أو رقم، يُحفظ كنص بدقة كاملة */
export const zNum = z.union([z.string(), z.number()]).transform((v) => String(v)).refine((v) => /^-?\d+(\.\d+)?$/.test(v), 'رقم غير صالح');
export const zPos = zNum.refine((v) => Number(v) > 0, 'يجب أن يكون أكبر من صفر');
export const zNonNeg = zNum.refine((v) => Number(v) >= 0, 'لا يمكن أن يكون سالباً');
export const zUuid = z.string().uuid();
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'التاريخ بصيغة YYYY-MM-DD');
