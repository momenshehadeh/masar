import { put } from '@vercel/blob';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config';

const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/**
 * يحفظ صورة مرفوعة ويعيد رابطها.
 * على Vercel (BLOB_READ_WRITE_TOKEN مضبوط): تخزين Vercel Blob برابط كامل غير قابل للتخمين.
 * غير ذلك: مجلد UPLOAD_DIR على القرص، ويُخدم من /uploads.
 */
export async function saveImage(tenantId: string, name: string, data: Buffer): Promise<string> {
  const ext = name.split('.').pop() ?? '';
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blob = await put(`uploads/${tenantId}/${name}`, data, {
      access: 'public', contentType: MIME[ext], addRandomSuffix: false, allowOverwrite: true,
    });
    return blob.url;
  }
  const dir = join(config.uploadDir, tenantId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), data);
  return `/uploads/${tenantId}/${name}`;
}
