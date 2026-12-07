import {
  CallHandler, CanActivate, createParamDecorator, ExecutionContext, Injectable, NestInterceptor, SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { from, lastValueFrom, Observable } from 'rxjs';
import { config } from '../config';
import { q1, Role, withTenant } from './db';
import { AppError, forbidden } from './errors';

export interface AuthUser {
  userId: string;
  tenantId: string;
  role: Role;
  username: string;
}

const PUBLIC = 'masar:public';
const ROLES = 'masar:roles';
const OWN_TX = 'masar:own-tx';

export const Public = () => SetMetadata(PUBLIC, true);
/** الأدوار المسموح لها. المالك owner مسموح له دائماً. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
/** المسار يفتح معاملاته بنفسه (طلبات طويلة لا يجوز أن تمسك اتصالاً بقاعدة البيانات طوال مدتها) */
export const OwnTransactions = () => SetMetadata(OWN_TX, true);

export const CurrentUser = createParamDecorator((_: unknown, c: ExecutionContext): AuthUser => c.switchToHttp().getRequest().user);

export function signToken(u: AuthUser): string {
  return jwt.sign({ sub: u.userId, tid: u.tenantId, role: u.role, usr: u.username }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: config.jwtTtl as jwt.SignOptions['expiresIn'],
  });
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(c: ExecutionContext): boolean {
    const targets = [c.getHandler(), c.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    const req = c.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new AppError('UNAUTHENTICATED', 'يجب تسجيل الدخول', 401);
    try {
      const p = jwt.verify(header.slice(7), config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      req.user = { userId: p.sub as string, tenantId: p.tid, role: p.role, username: p.usr } satisfies AuthUser;
    } catch {
      throw new AppError('UNAUTHENTICATED', 'انتهت الجلسة، سجّل الدخول من جديد', 401);
    }
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (roles && req.user.role !== 'owner' && !roles.includes(req.user.role)) throw forbidden();
    return true;
  }
}

/** كل طلب مصادَق عليه يعمل داخل معاملة واحدة مقيّدة بشركته (RLS). */
@Injectable()
export class TenantTransactionInterceptor implements NestInterceptor {
  constructor(private reflector: Reflector) {}

  intercept(c: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = c.switchToHttp().getRequest();
    const u: AuthUser | undefined = req.user;
    if (!u) return next.handle();
    const scope = { userId: u.userId, role: u.role, ip: req.ip };
    if (this.reflector.getAllAndOverride<boolean>(OWN_TX, [c.getHandler(), c.getClass()])) {
      return from(withTenant(u.tenantId, scope, () => assertActive(u)).then(() => lastValueFrom(next.handle(), { defaultValue: undefined })));
    }
    return from(withTenant(u.tenantId, scope, async () => {
      await assertActive(u);
      return lastValueFrom(next.handle(), { defaultValue: undefined });
    }));
  }
}

/** الحساب الموقوف أو الذي تغيّر دوره يفقد جلسته فوراً، لا عند انتهاء صلاحية التوكن */
async function assertActive(u: AuthUser) {
  const acc = await q1<{ role: Role; active: boolean }>(
    `SELECT u.role, (u.is_active AND t.is_active) AS active FROM users u JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`, [u.userId]);
  if (!acc || !acc.active || acc.role !== u.role) throw new AppError('UNAUTHENTICATED', 'انتهت الجلسة، سجّل الدخول من جديد', 401);
}
