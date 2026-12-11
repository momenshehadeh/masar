import { Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { ctx } from '../../common/db';
import { AppError } from '../../common/errors';
import { saveImage } from '../../common/storage';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** نوع الصورة من أول بايتات الملف نفسه، لا من الاسم أو النوع الذي يرسله المتصفح */
export function sniffImage(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** رفع صور التوالف والأختام. الأسماء عشوائية غير قابلة للتخمين؛ على Vercel تُحفظ في Vercel Blob. */
@Controller('uploads')
export class UploadsController {
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new AppError('FILE_REQUIRED', 'الملف مطلوب');
    const ext = sniffImage(file.buffer);
    if (!ext || TYPES[file.mimetype] === undefined) throw new AppError('FILE_TYPE', 'الصور فقط (JPG, PNG, WEBP)');
    return { url: await saveImage(ctx().tenantId, `${randomUUID()}.${ext}`, file.buffer) };
  }
}
