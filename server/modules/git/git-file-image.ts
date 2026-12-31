/**
 * @file 读取 Git 变动面板的单个图片版本。
 * @implementation 复用安全工作树与 Git blob 读取，检查实际图片格式、字节及元数据尺寸后返回原始字节。
 * @updated 2026-12-31T22:31:00+08:00
 */
import { imageSize } from 'image-size';
import { AppError } from '#shared/errors.js';
import {
  gitImageMaxBytes,
  gitImageMaxPixels,
  gitImageMime,
  gitImageType,
} from '#shared/git/git-image.js';
import type { GitWorkingFileSource } from '#shared/git/git-workbench.js';
import { readProjectBytes } from '#server/infra/attachments/project-read.js';
import type { LocalGit } from './git-cli.js';
import { readGitBlob } from './git-file-content.js';

function invalidImage() {
  return new AppError('GIT_IMAGE_INVALID', '图片内容无效或格式不匹配。', 415);
}

function tooLarge(unit: 'bytes' | 'pixels', actual: number, limit: number) {
  return new AppError('GIT_IMAGE_TOO_LARGE', '图片超出预览限制。', 413, false, {
    unit,
    actual,
    limit,
  });
}

export async function readGitFileImage(
  git: LocalGit,
  path: string,
  source: GitWorkingFileSource,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const type = gitImageType(path);
  if (!type) throw invalidImage();
  const bytes = await (
    source === 'worktree'
      ? readProjectBytes(git.root, path, gitImageMaxBytes, { signal })
      : readGitBlob(git, path, source, gitImageMaxBytes, signal)
  ).catch((error: unknown) => {
    if (
      error instanceof AppError &&
      error.code === 'FILE_TOO_LARGE' &&
      typeof error.details?.actual === 'number'
    )
      throw tooLarge('bytes', error.details.actual, gitImageMaxBytes);
    throw error;
  });
  signal?.throwIfAborted();
  let info;
  try {
    info = imageSize(bytes);
  } catch {
    throw invalidImage();
  }
  if (
    info.type !== type ||
    !Number.isSafeInteger(info.width) ||
    !Number.isSafeInteger(info.height) ||
    info.width <= 0 ||
    info.height <= 0
  )
    throw invalidImage();
  const pixels = info.width * info.height;
  if (pixels > gitImageMaxPixels) throw tooLarge('pixels', pixels, gitImageMaxPixels);
  return { bytes, mime: gitImageMime.parse('image/' + (type === 'jpg' ? 'jpeg' : type)) };
}
