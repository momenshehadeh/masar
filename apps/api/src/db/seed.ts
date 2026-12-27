/**
 * بيانات تجريبية: شركة توزيع بثلاثة مندوبين و90 يوماً من العمليات الكاملة
 * (استلام، تحميل، بيع، مرتجعات، توالف، تحصيل، تسوية، تفريغ) عبر نفس خدمات النظام،
 * فكل الأرقام والقيود متسقة تماماً كما في التشغيل الحقيقي.
 *
 *   pnpm seed            ينشئ الشركة demo إن لم تكن موجودة
 *   الدخول: demo / admin / admin12345   (المندوبون rep1..rep3 / rep12345)
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { config } from '../config';
import { closePool, getPool, q, q1, Role, withTenant } from '../common/db';
import { saveImage } from '../common/storage';
import { PostingService } from '../modules/accounting/posting.service';
import { InvoicesService } from '../modules/sales/invoices.service';
import { PaymentsService } from '../modules/sales/payments.service';
import { ReturnsService } from '../modules/sales/returns.service';
import { StockDocsService } from '../modules/stock/stock-docs.service';
import { StockService } from '../modules/stock/stock.service';
import { ALL_FEATURES } from '../common/features';
import { createTenant } from '../modules/tenants/tenant-setup';
import bcrypt from 'bcryptjs';

const DAYS = Number(process.env.SEED_DAYS ?? 90);
const TZ_OFFSET = '+03:00'; // الأردن

// ---------- deterministic random ----------
let seed = 20261129;
function rnd() {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p: number) => rnd() < p;

// ---------- master data ----------
const PRODUCTS = [
  // sku, name, category, carton name, factor, piece price, carton price, carton cost, tax, batches, popularity, seasonal(drinks)
  ['CH-SALT', 'شيبس بطاطا ملح 30غ', 'سناكات', 'كرتونة', 24, 0.25, 5.4, 4.2, 'GST16', true, 10, 0],
  ['CH-CHS', 'شيبس بطاطا جبنة 30غ', 'سناكات', 'كرتونة', 24, 0.25, 5.4, 4.25, 'GST16', true, 8, 0],
  ['CH-BBQ', 'شيبس باربكيو 70غ', 'سناكات', 'كرتونة', 12, 0.5, 5.6, 4.5, 'GST16', true, 5, 0],
  ['CRN-CHS', 'أصابع ذرة بالجبنة 25غ', 'سناكات', 'كرتونة', 30, 0.15, 4.2, 3.1, 'GST16', true, 7, 0],
  ['POP-BTR', 'بوشار بالزبدة 40غ', 'سناكات', 'كرتونة', 24, 0.3, 6.5, 5.6, 'GST16', true, 2, 0],
  ['NUT-MIX', 'مكسرات مشكلة 100غ', 'سناكات', 'كرتونة', 12, 1.25, 14.0, 12.4, 'GST16', true, 2, 0],
  ['BIS-CHO', 'بسكويت بالشوكولاتة 45غ', 'حلويات', 'كرتونة', 24, 0.2, 4.3, 3.4, 'GST16', true, 9, 0],
  ['WAF-HAZ', 'ويفر بالبندق 30غ', 'حلويات', 'كرتونة', 24, 0.15, 3.3, 2.4, 'GST16', true, 8, 0],
  ['CAK-VAN', 'كيك فانيلا ملفوف 50غ', 'حلويات', 'كرتونة', 24, 0.25, 5.4, 4.6, 'GST16', true, 4, 0],
  ['CHO-MLK', 'شوكولاتة بالحليب 40غ', 'حلويات', 'كرتونة', 24, 0.4, 8.8, 7.3, 'GST16', true, 6, -0.3],
  ['GUM-MNT', 'علكة نعناع 10 حبات', 'حلويات', 'علبة', 20, 0.1, 1.8, 1.25, 'GST16', false, 5, 0],
  ['COL-250', 'مشروب غازي كولا 250مل', 'مشروبات', 'كرتونة', 24, 0.25, 5.6, 4.3, 'GST16', true, 10, 0.4],
  ['COL-125', 'مشروب غازي كولا 1.25 لتر', 'مشروبات', 'شدّة', 6, 0.7, 3.9, 3.15, 'GST16', true, 6, 0.4],
  ['ORG-250', 'مشروب غازي برتقال 250مل', 'مشروبات', 'كرتونة', 24, 0.25, 5.6, 4.3, 'GST16', true, 5, 0.4],
  ['LMN-330', 'مشروب ليمون ونعناع 330مل', 'مشروبات', 'كرتونة', 24, 0.35, 7.9, 6.9, 'GST16', true, 3, 0.6],
  ['JUC-MNG', 'عصير مانجا 200مل', 'مشروبات', 'كرتونة', 27, 0.2, 4.95, 3.9, 'GST16', true, 6, 0.3],
  ['ENR-250', 'مشروب طاقة 250مل', 'مشروبات', 'كرتونة', 24, 0.75, 16.8, 13.2, 'GST16', true, 4, 0.2],
  ['WTR-500', 'مياه شرب 500مل', 'مياه', 'شدّة', 12, 0.12, 1.3, 0.95, 'ZERO', false, 9, 0.5],
  ['WTR-1500', 'مياه شرب 1.5 لتر', 'مياه', 'شدّة', 6, 0.3, 1.65, 1.32, 'ZERO', false, 6, 0.5],
  ['MLK-1L', 'حليب طويل الأجل 1 لتر', 'ألبان', 'كرتونة', 12, 0.95, 11.0, 9.6, 'ZERO', true, 5, 0],
] as const;

const REGIONS = [
  { name: 'خلدا وتلاع العلي', gov: 'العاصمة', lat: 31.9935, lng: 35.8370, rep: 0 },
  { name: 'صويلح والجبيهة', gov: 'العاصمة', lat: 32.0215, lng: 35.8440, rep: 0 },
  { name: 'ماركا وطارق', gov: 'العاصمة', lat: 31.9845, lng: 35.9935, rep: 1 },
  { name: 'الزرقاء الجديدة', gov: 'الزرقاء', lat: 32.0790, lng: 36.0880, rep: 1 },
  { name: 'إربد - شارع الجامعة', gov: 'إربد', lat: 32.5410, lng: 35.8590, rep: 2 },
  { name: 'إربد - الحصن', gov: 'إربد', lat: 32.4870, lng: 35.8800, rep: 2 },
];
const SHOP_PREFIX = ['بقالة', 'سوبرماركت', 'ميني ماركت', 'كافتيريا', 'محطة', 'مخبز', 'بقالة'];
const SHOP_NAME = ['النور', 'الريم', 'الأمل', 'السلام', 'الياسمين', 'الفجر', 'البركة', 'الهدى', 'الوفاء', 'الزيتونة', 'القدس', 'الصباح',
  'الرحمة', 'المدينة', 'الأقصى', 'الربيع', 'النخيل', 'الشام', 'الجامعة', 'الحي', 'السنابل', 'الندى', 'الواحة', 'الأصدقاء'];
const REPS = [
  { username: 'rep1', name: 'أحمد سالم', plate: '10-45123' },
  { username: 'rep2', name: 'محمود خالد', plate: '20-88341' },
  { username: 'rep3', name: 'يوسف عمر', plate: '30-12907' },
];

// صورة صغيرة كمثال لصور التوالف
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function main() {
  // SEED_DEMO=false يمنع البيانات التجريبية دائماً (البناء على Vercel لا يضبط NODE_ENV)
  // القيمة تُقرأ بتسامح (فراغات أو أحرف كبيرة من لوحة الاستضافة)، وسبب التخطي يُكتب في سجل البناء
  const seedFlag = (process.env.SEED_DEMO ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();
  if (seedFlag === 'false') { console.log('SEED_DEMO=false: لا بيانات تجريبية'); return; }
  if (process.env.NODE_ENV === 'production' && seedFlag !== 'true') {
    console.log(`تخطي البيانات التجريبية: SEED_DEMO=${JSON.stringify(process.env.SEED_DEMO ?? null)}`);
    return;
  }
  const owner = new Pool({ connectionString: config.ownerDatabaseUrl, max: 1 });
  const exists = (await owner.query(`SELECT id FROM tenants WHERE code = 'demo'`)).rows[0];
  await owner.end();
  if (exists) {
    console.log('الشركة demo موجودة مسبقاً — لإعادة الإنشاء احذف قاعدة البيانات وأعد الترحيل.');
    return;
  }
  const tenantId = await createTenant({
    code: 'demo', name: 'شركة رصّتنا التجريبية للتوزيع', taxNumber: '000000000', address: 'عمّان - الأردن', phone: '06-0000000',
    owner: { username: 'admin', fullName: 'المدير العام', password: 'admin12345' },
    features: ALL_FEATURES,
  });
  const posting = new PostingService();
  const stock = new StockService();
  const docs = new StockDocsService(stock, posting);
  const invoices = new InvoicesService(stock, posting);
  const returns = new ReturnsService(stock, posting);
  const payments = new PaymentsService(posting);

  const ids: Record<string, string> = {};
  const as = async <T>(userId: string | null, role: Role | null, at: string | null, fn: () => Promise<T>) =>
    withTenant(tenantId, { userId, role }, async () => {
      if (at) await q(`SELECT set_config('app.doc_time', $1, true)`, [at]);
      return fn();
    });

  // ---------- setup ----------
  const hash = await bcrypt.hash('pass12345', 10);
  const repHash = await bcrypt.hash('rep12345', 10);
  const setup = await as(null, null, null, async () => {
    await q(`UPDATE tenants SET enforce_geofence = false, return_auto_approve_limit = 5 WHERE id = app_tenant_id()`);
    const admin = (await q1<{ id: string }>(`SELECT id FROM users WHERE username = 'admin'`))!.id;
    const mk = async (u: string, name: string, role: string, h = hash, disc = 0) =>
      (await q1<{ id: string }>(`INSERT INTO users(tenant_id, username, full_name, password_hash, role, max_discount_pct) VALUES (app_tenant_id(), $1, $2, $3, $4, $5) RETURNING id`, [u, name, h, role, disc]))!.id;
    const manager = await mk('manager', 'سامر الحسن', 'sales_manager');
    const sup = await mk('super', 'رامي يوسف', 'supervisor');
    const acc = await mk('acc', 'ليلى إبراهيم', 'accountant');
    const store = await mk('store', 'خالد ناصر', 'storekeeper');
    const reps: Array<{ id: string; van: string; name: string }> = [];
    for (const [i, r] of REPS.entries()) {
      const id = await mk(r.username, r.name, 'rep', repHash, 5);
      const van = (await q1<{ id: string }>(`INSERT INTO warehouses(tenant_id, code, name, type, vehicle_plate, rep_id) VALUES (app_tenant_id(), $1, $2, 'van', $3, $4) RETURNING id`,
        [`VAN${i + 1}`, `سيارة ${i + 1} — ${r.name}`, r.plate, id]))!.id;
      reps.push({ id, van, name: r.name });
    }
    const main = (await q1<{ id: string }>(`SELECT id FROM warehouses WHERE code = 'MAIN'`))!.id;
    const defaultList = (await q1<{ id: string }>(`SELECT id FROM price_lists WHERE is_default`))!.id;
    const marketList = (await q1<{ id: string }>(`INSERT INTO price_lists(tenant_id, name) VALUES (app_tenant_id(), 'سوبرماركت وسلاسل') RETURNING id`))!.id;
    const tax: Record<string, string> = {};
    for (const t of await q<{ id: string; code: string }>(`SELECT id, code FROM tax_categories`)) tax[t.code] = t.id;

    const products: any[] = [];
    for (const p of PRODUCTS) {
      const [sku, name, category, cartonName, factor, piece, cartonPrice, cost, taxCode, batches, pop, seasonal] = p;
      const pid = (await q1<{ id: string }>(`INSERT INTO products(tenant_id, sku, name, category, base_unit, tax_category_id, track_batches) VALUES (app_tenant_id(), $1, $2, $3, 'حبة', $4, $5) RETURNING id`,
        [sku, name, category, tax[taxCode], batches]))!.id;
      const base = (await q1<{ id: string }>(`INSERT INTO product_units(tenant_id, product_id, name, factor, is_base) VALUES (app_tenant_id(), $1, 'حبة', 1, true) RETURNING id`, [pid]))!.id;
      const cart = (await q1<{ id: string }>(`INSERT INTO product_units(tenant_id, product_id, name, factor) VALUES (app_tenant_id(), $1, $2, $3) RETURNING id`, [pid, cartonName, factor]))!.id;
      for (const [list, mult] of [[defaultList, 1], [marketList, 0.97]] as const) {
        await q(`INSERT INTO price_list_items(tenant_id, price_list_id, product_id, unit_id, price) VALUES (app_tenant_id(), $1, $2, $3, $4), (app_tenant_id(), $1, $2, $5, $6)`,
          [list, pid, base, (piece * mult).toFixed(3), cart, (cartonPrice * mult).toFixed(3)]);
      }
      products.push({ id: pid, sku, name, factor, cart, base, cost, batches, pop, seasonal });
    }

    const regionIds: string[] = [];
    for (const r of REGIONS) regionIds.push((await q1<{ id: string }>(`INSERT INTO regions(tenant_id, name, governorate) VALUES (app_tenant_id(), $1, $2) RETURNING id`, [r.name, r.gov]))!.id);

    const customers: any[] = [];
    let n = 1;
    const workDays = [6, 0, 1, 2, 3, 4]; // السبت..الخميس (الجمعة عطلة)
    for (const [ri, r] of REGIONS.entries()) {
      for (let k = 0; k < 8; k++) {
        const prefix = pick(SHOP_PREFIX);
        const big = prefix === 'سوبرماركت' || chance(0.15);
        const name = `${prefix} ${pick(SHOP_NAME)}${chance(0.3) ? ' ' + pick(['الجديد', 'الكبير', '2', 'للتموين']) : ''}`;
        const d1 = pick(workDays); const d2 = workDays[(workDays.indexOf(d1) + 3) % 6];
        const credit = big ? between(200, 600) : chance(0.35) ? between(50, 150) : 0;
        const c = await q1<{ id: string }>(
          `INSERT INTO customers(tenant_id, code, name, owner_name, phone, category, region_id, address, lat, lng, price_list_id, credit_limit, payment_terms_days, assigned_rep_id, visit_days)
           VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
          [`C${String(n++).padStart(4, '0')}`, name, pick(['أبو محمد', 'أبو أحمد', 'أبو خالد', 'أبو علي', 'أم سامي', 'أبو يزن']), `07${between(7, 9)}${between(1000000, 9999999)}`,
            big ? 'سوبرماركت' : prefix, regionIds[ri], `${r.name} — شارع ${between(1, 40)}`, (r.lat + (rnd() - 0.5) * 0.02).toFixed(6), (r.lng + (rnd() - 0.5) * 0.02).toFixed(6),
            big ? marketList : null, credit, credit ? pick([15, 30]) : 0, reps[r.rep].id, [d1, d2]],
        );
        customers.push({ id: c!.id, rep: r.rep, size: big ? 2.2 : 0.6 + rnd() * 0.9, credit, days: [d1, d2] });
      }
    }
    return { admin, manager, sup, acc, store, reps, main, products, customers };
  });
  Object.assign(ids, { admin: setup.admin });

  const photoUrl = await saveImage(tenantId, 'sample-damage.png', PNG);

  // ---------- simulation ----------
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Amman' }));
  const dayStr = (offset: number) => { const d = new Date(today); d.setDate(d.getDate() - offset); return d.toISOString().slice(0, 10); };
  const ts = (date: string, h: number, m: number) => `${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00${TZ_OFFSET}`;
  const nowHour = today.getHours();
  let batchSeq = 1;
  const stats = { invoices: 0, returns: 0, damages: 0, payments: 0, noSale: 0, skipped: 0 };

  const receipt = async (date: string, cartons: (p: any) => number) => {
    await as(setup.store, 'storekeeper', ts(date, 7, 0), async () => {
      const expiry = new Date(date); expiry.setDate(expiry.getDate() + between(70, 200));
      await docs.receipt({
        warehouseId: setup.main, supplierName: pick(['المصنع - خط السناكات', 'مصنع المشروبات', 'المستورد الرئيسي']), docDate: ts(date, 7, 0),
        inputTax: '0', lines: setup.products.map((p: any) => ({
          productId: p.id, unitId: p.cart, qty: String(cartons(p)), unitCost: String((p.cost * (0.98 + rnd() * 0.05)).toFixed(3)),
          batchNo: p.batches ? `L${date.replace(/-/g, '')}-${batchSeq++}` : undefined, expiryDate: p.batches ? expiry.toISOString().slice(0, 10) : undefined,
        })),
      } as any);
    });
  };

  /** أسبوعياً: إيداع الصندوق والشيكات في البنك ودفع جزء من مستحقات الموردين */
  const weeklyBanking = async (date: string) => {
    await as(setup.acc, 'accountant', null, async () => {
      const at = ts(date, 9, 0);
      const cash = await posting.balance('CASH_MAIN'); const cheques = await posting.balance('CHEQUES');
      await posting.post({ date: at, description: 'إيداع الصندوق والشيكات في البنك', sourceType: 'manual', lines: [
        { account: 'BANK', debit: cash.add(cheques) }, { account: 'CASH_MAIN', credit: cash }, { account: 'CHEQUES', credit: cheques }] });
      const ap = (await posting.balance('AP')).neg(); const bank = await posting.balance('BANK');
      const pay = ap.lt(bank.mul(0.9)) ? ap : bank.mul(0.9).toDecimalPlaces(0);
      if (pay.gt(0)) await posting.post({ date: at, description: 'دفعة للموردين بحوالة بنكية', sourceType: 'manual', lines: [{ account: 'AP', debit: pay }, { account: 'BANK', credit: pay }] });
    });
  };

  await receipt(dayStr(DAYS + 1), (p) => p.pop * 12);
  // رأس المال المدفوع
  await as(setup.acc, 'accountant', null, () => posting.post({ date: ts(dayStr(DAYS + 1), 8, 0), description: 'رأس المال المدفوع', sourceType: 'manual',
    lines: [{ account: 'BANK', debit: '25000.000' }, { account: 'CAPITAL', credit: '25000.000' }] }));

  for (let off = DAYS; off >= 0; off--) {
    const date = dayStr(off);
    const dow = new Date(`${date}T12:00:00${TZ_OFFSET}`).getUTCDay();
    if (dow === 5) continue; // الجمعة
    const isToday = off === 0;
    const progress = (DAYS - off) / DAYS;
    const season = (p: any) => 1 + p.seasonal * (0.5 - progress); // المشروبات أعلى في أيلول وتنخفض نحو الشتاء
    const growth = 1 + progress * 0.12;
    const weekday = dow === 4 ? 1.25 : dow === 6 ? 0.9 : 1;
    if (dow === 0 && off !== DAYS) {
      await receipt(date, (p) => Math.round(p.pop * 3.2 * season(p) * growth));
      await weeklyBanking(date);
    }

    for (const [ri, rep] of setup.reps.entries()) {
      const todays = setup.customers.filter((c: any) => c.rep === ri && c.days.includes(dow));
      if (!todays.length) continue;
      // تحميل الصباح
      await as(setup.store, 'storekeeper', ts(date, 7, 30), async () => {
        const lines = [];
        for (const p of setup.products) {
          const want = Math.ceil((p.pop * todays.length * 0.35 * season(p) * growth * weekday) / 3) + 1;
          const avail = await q1<{ q: string }>(`SELECT coalesce(sum(qty), 0) AS q FROM stock_balances WHERE warehouse_id = $1 AND product_id = $2`, [setup.main, p.id]);
          const cartons = Math.min(want, Math.floor(Number(avail!.q) / p.factor));
          if (cartons > 0) lines.push({ productId: p.id, unitId: p.cart, qty: String(cartons) });
        }
        if (lines.length) await docs.transfer({ type: 'load', fromWarehouseId: setup.main, toWarehouseId: rep.van, docDate: ts(date, 7, 30), lines } as any);
      });

      let minute = 8 * 60 + between(0, 30);
      const recentInvoices: Record<string, string> = {};
      for (const c of todays) {
        minute += between(20, 45);
        const h = Math.floor(minute / 60); const m = minute % 60;
        if (isToday && h >= nowHour) break;
        const at = ts(date, h, m);
        if (chance(0.12)) {
          await as(rep.id, 'rep', at, () => q(`INSERT INTO visits(tenant_id, client_uuid, rep_id, customer_id, outcome, no_sale_reason, visited_at) VALUES (app_tenant_id(), $1, $2, $3, 'no_sale', $4, $5)`,
            [randomUUID(), rep.id, c.id, pick(['closed', 'has_stock', 'no_cash', 'owner_absent']), at]));
          stats.noSale++;
          continue;
        }
        // الفاتورة
        const nLines = between(2, Math.round(3 + c.size * 2));
        const chosen = new Set<any>();
        while (chosen.size < nLines) {
          const total = setup.products.reduce((a: number, p: any) => a + p.pop * season(p), 0);
          let r = rnd() * total;
          for (const p of setup.products) { r -= p.pop * season(p); if (r <= 0) { chosen.add(p); break; } }
        }
        const lines = [...chosen].map((p: any) => {
          const cartons = c.size > 1.5 || chance(0.5);
          const qty = cartons ? Math.max(1, Math.round(c.size * (0.6 + rnd()) * p.pop / 6)) : between(3, 12);
          return { productId: p.id, unitId: cartons ? p.cart : p.base, qty: String(qty), discountPct: c.size > 1.5 && chance(0.3) ? 2.5 : undefined };
        });
        const credit = c.credit > 0 && chance(0.55);
        const tryInvoice = async (payment: 'cash' | 'credit', ls: any[]): Promise<any> => as(rep.id, 'rep', at, () =>
          invoices.create({ clientUuid: randomUUID(), customerId: c.id, paymentType: payment, lines: ls } as any, { issuedAt: new Date(at) }));
        let inv: any = null;
        for (let attempt = 0; attempt < 4 && !inv; attempt++) {
          try {
            inv = await tryInvoice(credit && attempt < 2 ? 'credit' : 'cash', lines);
          } catch (e: any) {
            const code = e?.response?.code;
            if (code === 'STOCK_INSUFFICIENT') {
              const pid = e.response.details.productId;
              const idx = lines.findIndex((l) => l.productId === pid);
              if (idx >= 0) lines.splice(idx, 1);
              if (!lines.length) break;
            } else if (code !== 'CREDIT_LIMIT') throw e;
          }
        }
        if (!inv) { stats.skipped++; continue; }
        stats.invoices++;
        recentInvoices[c.id] = inv.id;

        // تحصيل من العملاء الآجلين
        if (c.credit > 0) {
          const bal = await as(rep.id, 'rep', at, () => posting.balance('AR', { customerId: c.id }));
          if (bal.gt(0) && chance(0.45)) {
            const amount = chance(0.6) ? bal : bal.mul(0.5 + rnd() * 0.4).toDecimalPlaces(0);
            if (amount.gt(0)) {
              const method = chance(0.75) ? 'cash' : 'cheque';
              const due = new Date(at); due.setDate(due.getDate() + 30);
              await as(rep.id, 'rep', at, () => payments.create({
                clientUuid: randomUUID(), customerId: c.id, method, amount: amount.toFixed(3),
                chequeNo: method === 'cheque' ? String(between(100000, 999999)) : null, chequeDueDate: method === 'cheque' ? due.toISOString().slice(0, 10) : null,
                bankName: method === 'cheque' ? pick(['البنك العربي', 'بنك الإسكان', 'البنك الأهلي']) : null,
              } as any, { receivedAt: new Date(at) }));
              stats.payments++;
            }
          }
        }

        // مرتجعات وتوالف أحياناً
        const keepPending = isToday || off <= 1;
        if (chance(0.06)) {
          const l = pick(lines);
          const kind = chance(0.45) ? 'damage' : 'return';
          const r = await as(rep.id, 'rep', at, () => returns.create({
            clientUuid: randomUUID(), kind, customerId: c.id, refundMethod: c.credit > 0 ? 'credit' : 'cash', originalInvoiceId: inv.id,
            lines: [{ productId: l.productId, unitId: l.unitId, qty: l.unitId === setup.products.find((p: any) => p.id === l.productId).base ? String(Math.min(Number(l.qty), between(1, 3))) : '1',
              reasonCode: kind === 'damage' ? pick(['expired', 'broken', 'swollen', 'bad_storage']) : pick(['overstock', 'slow_moving', 'wrong_order']),
              photoUrl: kind === 'damage' ? photoUrl : null }],
          } as any, { createdAt: new Date(at) }));
          kind === 'damage' ? stats.damages++ : stats.returns++;
          if (r.status === 'pending' && !keepPending) {
            const decideAt = ts(date, 17, 0);
            await as(setup.sup, 'supervisor', decideAt, () => chance(0.9)
              ? returns.decide(r.id, 'approve', 'تم الفحص', { at: new Date(decideAt) })
              : returns.decide(r.id, 'reject', 'البضاعة سليمة ولا تستوجب الإرجاع', { at: new Date(decideAt) }));
          }
        }
      }

      if (isToday) continue; // اليوم لم ينتهِ بعد: لا تسوية ولا تفريغ
      // تسوية آخر اليوم
      const settleAt = ts(date, 17, 30);
      await as(setup.acc, 'accountant', settleAt, async () => {
        const pre = await payments.settlementPreview(rep.id);
        const expected = Number(pre.expectedCash);
        if (expected <= 0) return;
        const short = chance(0.08) ? Number((rnd() * 2).toFixed(3)) : 0;
        await payments.settle({ repId: rep.id, countedCash: (expected - short).toFixed(3), notes: short ? 'عجز بسيط — فكّة' : null } as any, { at: new Date(settleAt) });
      });
      // تفريغ المتبقي
      await as(setup.store, 'storekeeper', ts(date, 18, 0), async () => {
        const left = await q<{ product_id: string; qty: string }>(`SELECT product_id, sum(qty) AS qty FROM stock_balances WHERE warehouse_id = $1 AND qty > 0 GROUP BY product_id`, [rep.van]);
        if (left.length) await docs.transfer({ type: 'unload', fromWarehouseId: rep.van, toWarehouseId: setup.main, docDate: ts(date, 18, 0), lines: left.map((l) => ({ productId: l.product_id, qty: l.qty })) } as any);
      });
    }
    if (off % 10 === 0) console.log(`  ${date}: ${stats.invoices} فاتورة حتى الآن`);
  }

  // مصاريف تشغيلية شهرية (قيود يدوية) لتظهر في قائمة الدخل
  await as(setup.acc, 'accountant', null, async () => {
    const opex = (await q1<{ id: string }>(`SELECT id FROM accounts WHERE system_key = 'OPEX'`))!.id;
    const cash = (await q1<{ id: string }>(`SELECT id FROM accounts WHERE system_key = 'BANK'`))!.id;
    for (let m = 3; m >= 1; m--) {
      const d = new Date(today); d.setMonth(d.getMonth() - m + 1, 1);
      await posting.post({ date: d, description: 'رواتب ووقود وصيانة السيارات', sourceType: 'manual', lines: [{ account: { id: opex }, debit: '1150.000' }, { account: { id: cash }, credit: '1150.000' }] });
    }
  });

  console.log('تم إنشاء البيانات التجريبية:', stats);
  console.log('الدخول: الشركة demo — admin / admin12345 — المندوبون rep1, rep2, rep3 / rep12345 — manager, super, acc, store / pass12345');
}

main().catch((e) => { console.error(e?.response ?? e); process.exitCode = 1; }).finally(() => closePool());
void getPool;
