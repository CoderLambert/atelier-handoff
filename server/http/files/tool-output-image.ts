/**
 * @file 把已记录的 Read 回执解码为可展示的图片。
 * @implementation 限定图片格式和体积，核对 base64 与签名，仅返回校验后的原图片字节。
 * @updated 2026-11-29T04:17:00+08:00
 */
import { z } from 'zod';
import { AppError, maxImageAttachmentBytes } from '../../../shared/types.js';

const maxEncodedImage = 4 * Math.ceil(maxImageAttachmentBytes / 3);
const receipt = z.object({
  type: z.literal('image'),
  file: z.object({
    type: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
    base64: z.string().min(1).max(maxEncodedImage),
  }),
});

function matchesImageType(bytes: Buffer, type: z.infer<typeof receipt>['file']['type']) {
  if (type === 'image/png')
    return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (type === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (type === 'image/gif') return ['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6));
  return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 14) === 'WEBPVP';
}

export function decodeToolOutputImage(text: string) {
  const unavailable = () => new AppError('OUTPUT_UNAVAILABLE', '此工具输出没有可展示的图片。', 404);
  if (text.length > maxEncodedImage + 8192) throw unavailable();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw unavailable();
  }
  const result = receipt.safeParse(value);
  if (!result.success) throw unavailable();
  const { base64, type } = result.data.file;
  const bytes = Buffer.from(base64, 'base64');
  if (
    bytes.length > maxImageAttachmentBytes ||
    bytes.toString('base64') !== base64 ||
    !matchesImageType(bytes, type)
  )
    throw unavailable();
  return { bytes, type };
}
