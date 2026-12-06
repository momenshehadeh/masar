import { describe, expect, it } from 'vitest';
import { assertLoginAllowed, clearLoginFailures, recordLoginFailure } from '../src/common/login-limit';

describe('حدّ محاولات الدخول', () => {
  it('يمنع الحساب بعد 10 محاولات فاشلة ثم يسمح بعد انتهاء النافذة', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 10; i++) recordLoginFailure('demo/limit-a', '10.0.0.1', t0);
    expect(() => assertLoginAllowed('demo/limit-a', '10.0.0.2', t0)).toThrow(/محاولات دخول كثيرة/);
    expect(() => assertLoginAllowed('demo/limit-a', '10.0.0.2', t0 + 16 * 60 * 1000)).not.toThrow();
  });

  it('الدخول الناجح يصفّر عدّاد الحساب', () => {
    const t0 = 2_000_000;
    for (let i = 0; i < 9; i++) recordLoginFailure('demo/limit-b', '10.0.0.3', t0);
    clearLoginFailures('demo/limit-b');
    recordLoginFailure('demo/limit-b', '10.0.0.3', t0);
    expect(() => assertLoginAllowed('demo/limit-b', '10.0.0.4', t0)).not.toThrow();
  });

  it('يمنع العنوان بعد 30 محاولة على حسابات مختلفة', () => {
    const t0 = 3_000_000;
    for (let i = 0; i < 30; i++) recordLoginFailure(`demo/user-${i}`, '10.0.0.9', t0);
    expect(() => assertLoginAllowed('demo/other', '10.0.0.9', t0)).toThrow();
  });
});
