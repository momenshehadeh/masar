import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.factory';
import { closePool } from '../src/common/db';
import { ALL_FEATURES, Feature } from '../src/common/features';
import { createTenant } from '../src/modules/tenants/tenant-setup';

export const uuid = () => randomUUID();

export async function bootApp() {
  return createApp({ logger: false }).then(async (app) => { await app.init(); return app; });
}

export async function shutdown(app: INestApplication) {
  await app.close();
  await closePool();
}

export class Api {
  constructor(public app: INestApplication, public token?: string) {}
  private h() { return this.token ? { Authorization: `Bearer ${this.token}` } : {}; }
  get(path: string) { return request(this.app.getHttpServer()).get(`/api${path}`).set(this.h()); }
  post(path: string, body?: unknown) { return request(this.app.getHttpServer()).post(`/api${path}`).set(this.h()).send(body as any); }
  patch(path: string, body?: unknown) { return request(this.app.getHttpServer()).patch(`/api${path}`).set(this.h()).send(body as any); }
  delete(path: string) { return request(this.app.getHttpServer()).delete(`/api${path}`).set(this.h()); }
  put(path: string, body?: unknown) { return request(this.app.getHttpServer()).put(`/api${path}`).set(this.h()).send(body as any); }

  async as(tenant: string, username: string, password: string): Promise<Api> {
    const r = await this.post('/auth/login', { tenant, username, password });
    if (r.status !== 201) throw new Error(`login failed ${r.status} ${JSON.stringify(r.body)}`);
    return new Api(this.app, r.body.token);
  }
}

/** ينشئ شركة بإعداد كامل للاختبار ويعيد واجهات لكل دور */
export async function setupTenant(app: INestApplication, code: string, features: Feature[] = ALL_FEATURES) {
  await createTenant({ code, name: `شركة ${code}`, taxNumber: '12345678', owner: { username: 'admin', fullName: 'المدير', password: 'admin-pass-1' }, features });
  const anon = new Api(app);
  const owner = await anon.as(code, 'admin', 'admin-pass-1');
  const mk = async (username: string, role: string, extra: object = {}) => {
    const r = await owner.post('/users', { username, fullName: username, password: 'password-123', role, ...extra });
    if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    return r.body.id as string;
  };
  const repId = await mk('rep1', 'rep', { maxDiscountPct: 5 });
  const rep2Id = await mk('rep2', 'rep');
  await mk('super', 'supervisor');
  await mk('acc', 'accountant');
  await mk('store', 'storekeeper');
  const whs = (await owner.get('/warehouses')).body;
  const main = whs.find((w: any) => w.type === 'main');
  const damaged = whs.find((w: any) => w.type === 'damaged');
  const van = (await owner.post('/warehouses', { code: 'VAN1', name: 'سيارة 1', type: 'van', vehiclePlate: '12-34567', repId })).body;
  const van2 = (await owner.post('/warehouses', { code: 'VAN2', name: 'سيارة 2', type: 'van', repId: rep2Id })).body;
  const tax = (await owner.get('/tax-categories')).body;
  const priceList = (await owner.get('/price-lists')).body[0];
  await owner.patch('/settings', { enforceGeofence: true, geofenceM: 150 });
  return {
    owner, main, damaged, van, van2, repId, rep2Id, priceList,
    gst16: tax.find((t: any) => t.code === 'GST16'), zero: tax.find((t: any) => t.code === 'ZERO'),
    rep: await anon.as(code, 'rep1', 'password-123'),
    rep2: await anon.as(code, 'rep2', 'password-123'),
    sup: await anon.as(code, 'super', 'password-123'),
    acc: await anon.as(code, 'acc', 'password-123'),
    store: await anon.as(code, 'store', 'password-123'),
  };
}
