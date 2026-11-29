import { Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../../config';
import { ctx } from '../../common/db';
import { AppError } from '../../common/errors';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** رفع صور التوالف والأختام. الأسماء عشوائية غير قابلة للتخمين؛ في الإنتاج تُنقل إلى S3 بروابط موقّعة. */
@Controller('uploads')
export class UploadsController {
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new AppError('FILE_REQUIRED', 'الملف مطلوب');
    const ext = TYPES[file.mimetype];
    if (!ext) throw new AppError('FILE_TYPE', 'الصور فقط (JPG, PNG, WEBP)');
    const dir = join(config.uploadDir, ctx().tenantId);
    mkdirSync(dir, { recursive: true });
    const name = `${randomUUID()}.${ext}`;
    writeFileSync(join(dir, name), file.buffer);
    return { url: `/uploads/${ctx().tenantId}/${name}` };
  }
}
