/**
 * @file 运行内声明、工具处理器及服务端诊断。
 * @implementation 区分仅限注册和 SDK 投影的声明、可交给可信派发层的绑定和可传输的描述。
 * @updated 2027-01-01T02:20:00+08:00
 */
import type { z } from 'zod';
import type { ToolDescriptor, ToolSource } from '#shared/tools/interop/types.js';
import type { CustomToolExtras } from '#server/modules/runs/mcp-tools/types.js';
import type { ToolExecutionContext } from '../contract/types.js';

export interface Declaration extends Pick<ToolDescriptor, 'source' | 'revision' | 'access'> {
  name: string;
  description: string;
  publicDescription?: string;
  schema: z.ZodRawShape;
  extras?: CustomToolExtras;
  handler(args: Record<string, unknown>, id: string, sdkPromptId?: string): Promise<unknown>;
}

export interface CatalogTool {
  descriptor: ToolDescriptor;
  parseArguments(input: unknown): Record<string, unknown>;
  handler(args: Record<string, unknown>, context: ToolExecutionContext): Promise<unknown>;
}

export type CatalogDiagnostic =
  | { kind: 'unsupported' | 'disconnected' | 'public-name-conflict'; source: ToolSource }
  | ReturnType<
      typeof import('#server/modules/plugins/index.js').analyzePluginToolConflicts
    >[number];
