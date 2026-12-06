import { Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../../config';
import { ctx } from '../../common/db';
import { AppError } from '../../common/errors';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** نوع الصورة من أول بايتات الملف نفسه، لا من الاسم أو النوع الذي يرسله المتصفح */
export function sniffImage(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** رفع صور التوالف والأختام. الأسماء عشوائية غير قابلة للتخمين؛ في الإنتاج تُنقل إلى S3 بروابط موقّعة. */
@Controller('uploads')
export class UploadsController {
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new AppError('FILE_REQUIRED', 'الملف مطلوب');
    const ext = sniffImage(file.buffer);
    if (!ext || TYPES[file.mimetype] === undefined) throw new AppError('FILE_TYPE', 'الصور فقط (JPG, PNG, WEBP)');
    const dir = join(config.uploadDir, ctx().tenantId);
    mkdirSync(dir, { recursive: true });
    const name = `${randomUUID()}.${ext}`;
    writeFileSync(join(dir, name), file.buffer);
    return { url: `/uploads/${ctx().tenantId}/${name}` };
  }
}
