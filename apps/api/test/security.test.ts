import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sniffImage } from '../src/modules/uploads/uploads.controller';
import { bootApp, setupTenant, shutdown } from './helpers';

describe('الأمان', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'secure');
  });
  afterAll(async () => { await shutdown(app); });

  it('المندوب لا يرى التكلفة ولا قيمة المخزون في أرصدة سيارته', async () => {
    const p = await t.owner.post('/products', {
      sku: 'S-1', name: 'صنف', taxCategoryId: t.gst16.id, prices: [{ priceListId: t.priceList.id, price: '1.000' }],
    });
    expect((await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 's', lines: [{ productId: p.body.id, qty: 10, unitCost: '0.500' }] })).status).toBe(201);
    expect((await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: p.body.id, qty: 4 }] })).status).toBe(201);
    const rep = await t.rep.get('/stock/balances');
    expect(rep.status).toBe(200);
    expect(Number(rep.body[0].qty)).toBe(4);
    expect(rep.body[0].avg_cost).toBeNull();
    expect(rep.body[0].value).toBeNull();
    const owner = await t.owner.get(`/stock/balances?warehouseId=${t.van.id}`);
    expect(owner.body[0].avg_cost).not.toBeNull();
  });

  it('المندوب يرى قريب الانتهاء في سيارته فقط', async () => {
    const r = await t.rep.get('/stock/expiring?days=36500');
    expect(r.status).toBe(200);
    for (const row of r.body) expect(row.warehouse_name).toBe('سيارة 1');
  });

  it('إيقاف الحساب يُنهي جلسته فوراً', async () => {
    expect((await t.rep2.get('/auth/me')).status).toBe(200);
    expect((await t.owner.patch(`/users/${t.rep2Id}`, { isActive: false })).status).toBe(200);
    expect((await t.rep2.get('/auth/me')).status).toBe(401);
  });

  it('تغيير الدور يُنهي الجلسة القديمة', async () => {
    const accId = (await t.owner.get('/users')).body.find((u: any) => u.username === 'acc').id;
    expect((await t.acc.get('/accounting/accounts')).status).toBe(200);
    expect((await t.owner.patch(`/users/${accId}`, { role: 'storekeeper' })).status).toBe(200);
    expect((await t.acc.get('/accounting/accounts')).status).toBe(401);
  });

  it('توكن موقّع بخوارزمية none مرفوض', async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const forged = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: t.repId, tid: 'x', role: 'owner', usr: 'admin' })}.`;
    const r = await t.rep.get('/auth/me').set('Authorization', `Bearer ${forged}`);
    expect(r.status).toBe(401);
  });

  it('groupBy بمفتاح غير مدعوم يرجع خطأ تحقق لا خطأ خادم', async () => {
    for (const g of ['constructor', '__proto__', 'toString']) {
      expect((await t.owner.get(`/reports/sales?groupBy=${g}`)).status).toBe(400);
    }
  });

  it('رفع ملف بنوع مزيّف (HTML باسم صورة) مرفوض', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const r = await t.rep.post('/uploads').attach('file', html, { filename: 'x.png', contentType: 'image/png' });
    expect(r.status).toBe(400);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const ok = await t.rep.post('/uploads').attach('file', png, { filename: 'x.png', contentType: 'image/png' });
    expect(ok.status).toBe(201);
  });

  it('فحص نوع الصورة من محتواها', () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(sniffImage(Buffer.from('RIFF0000WEBPVP8 ', 'ascii'))).toBe('webp');
    expect(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });
});
