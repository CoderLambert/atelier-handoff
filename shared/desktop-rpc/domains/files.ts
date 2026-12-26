/**
 * @file 声明桌面原生文件操作与诊断导出域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop/files.ts 既有通道名与 Zod schema，覆盖目录选择、交付物保存/定位、Git 文件定位和诊断导出。
 * @updated 2026-12-26T06:13:00-06:00
 */
import { z } from 'zod';
import {
  desktopArtifactIdSchema,
  desktopArtifactSaveSchema,
  desktopDirectoryResultSchema,
  desktopFileActionResultSchema,
  desktopFilesChannels,
  desktopGitFileSchema,
  desktopGitWorktreeSchema,
} from '#shared/desktop/files.js';
import { defineRpcProcedure } from '../types.js';

export const filesRpcContract = {
  'files.pickDirectory': defineRpcProcedure({
    channel: desktopFilesChannels.pickDirectory,
    input: z.undefined(),
    output: desktopDirectoryResultSchema,
  }),
  'files.saveArtifact': defineRpcProcedure({
    channel: desktopFilesChannels.saveArtifact,
    input: desktopArtifactSaveSchema,
    output: desktopFileActionResultSchema,
  }),
  'files.revealArtifact': defineRpcProcedure({
    channel: desktopFilesChannels.revealArtifact,
    input: desktopArtifactIdSchema,
    output: desktopFileActionResultSchema,
  }),
  'files.revealGitFile': defineRpcProcedure({
    channel: desktopFilesChannels.revealGitFile,
    input: desktopGitFileSchema,
    output: desktopFileActionResultSchema,
  }),
  'files.openGitWorktree': defineRpcProcedure({
    channel: desktopFilesChannels.openGitWorktree,
    input: desktopGitWorktreeSchema,
    output: desktopFileActionResultSchema,
  }),
  'files.exportDiagnostics': defineRpcProcedure({
    channel: desktopFilesChannels.exportDiagnostics,
    input: z.undefined(),
    output: desktopFileActionResultSchema,
  }),
} as const;

export type FilesRpcContract = typeof filesRpcContract;
