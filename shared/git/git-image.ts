/**
 * @file 定义 Git 图片预览的格式、大小和错误契约。
 * @implementation 前后端共享可预览的光栅图片类型与容量限制，按字节或像素报告超限。
 * @updated 2026-12-31T22:31:00+08:00
 */
import { z } from 'zod';

export const gitImageMaxBytes = 20 * 1024 * 1024;
export const gitImageMaxPixels = 32_000_000;
export const gitImageMime = z.enum([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
]);
export const gitImageLimit = z.looseObject({
  unit: z.enum(['bytes', 'pixels']),
  actual: z.number().positive(),
  limit: z.number().positive(),
});

export function gitImageType(path: string) {
  const extension = /\.(png|jpe?g|gif|webp|avif)$/iu.exec(path)?.[1]?.toLowerCase();
  return extension === 'jpeg' ? 'jpg' : extension;
}
