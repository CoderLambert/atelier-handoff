/**
 * @file 将单一参数声明绑定到服务端工具处理器，并投影只含公开信息的描述。
 * @implementation 复用 Zod 生成输入 JSON Schema，保留执行前严格解析，省略可能包含敏感值的默认值与示例。
 * @updated 2027-01-01T01:59:38+08:00
 */
import { z } from 'zod';
import { toolDescriptorSchema, type ToolDescriptor } from '#shared/tools/interop/types.js';
import type { ToolExecutionContext } from './types.js';

/** 仅 descriptor 供传输。处理器由运行时完成授权、核销和作用域复核后调用。 */
export function bindTool<Shape extends z.ZodRawShape>(
  metadata: Omit<ToolDescriptor, 'inputSchema'>,
  shape: Shape,
  handler: (args: z.infer<z.ZodObject<Shape>>, context: ToolExecutionContext) => Promise<unknown>,
) {
  const schema = z.strictObject(shape);
  const inputSchema = z.toJSONSchema(schema, {
    io: 'input',
    target: 'draft-7',
    // Never serialize the global metadata registry. Only the public description is intended for agents.
    metadata: z.registry(),
    override: ({ jsonSchema, zodSchema }) => {
      const description = z.globalRegistry.get(zodSchema)?.description;
      if (typeof description === 'string') jsonSchema.description = description;
      delete jsonSchema.default;
    },
  });
  const descriptor = toolDescriptorSchema.parse({ ...metadata, inputSchema });
  return { descriptor, parseArguments: (input: unknown) => schema.parse(input), handler };
}
