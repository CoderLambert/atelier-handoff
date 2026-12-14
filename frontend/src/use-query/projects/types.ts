/**
 * @file 定义项目文件浏览与检索的响应契约。
 * @implementation 用 Zod 描述目录条目，供文件列表与 @ 引用两条查询在响应边界复用。
 * @updated 2026-12-14T00:00:00+08:00
 */
import { z } from 'zod';

export const projectFileListSchema = z.object({
  path: z.string(),
  items: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      isDirectory: z.boolean(),
      size: z.number(),
    }),
  ),
});
export type ProjectFileList = z.infer<typeof projectFileListSchema>;

export const projectFileTextSchema = z.object({
  path: z.string(),
  text: z.string(),
});
export type ProjectFileText = z.infer<typeof projectFileTextSchema>;
