/**
 * @file Provides the agent's scoped Excalidraw project file operations.
 * @implementation Reads bounded scene summaries and creates new simple vector scenes using the host's exclusive filesystem publication.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { bridge, serve } from '../sdk/worker-rpc.js';
const path = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (p) =>
      /\.excalidraw(?:\.json)?$/iu.test(p) &&
      p.split('/').every((s) => /^[\p{L}\p{N}][\p{L}\p{N}._ -]*$/u.test(s)),
  );
const coordinate = z.number().finite().min(-1e6).max(1e6),
  size = z.number().finite().min(0).max(1e6);
const geometry = { x: coordinate, y: coordinate, width: size, height: size };
const readable = z.object({
  id: z.string().max(200),
  type: z.string().max(60),
  ...geometry,
  text: z.string().max(12000).optional(),
  isDeleted: z.boolean().optional(),
});
const document = z.object({
  type: z.literal('excalidraw'),
  version: z.literal(2),
  elements: z.array(readable).max(5000),
});
const shape = z
  .strictObject({
    type: z.enum(['rectangle', 'ellipse', 'diamond', 'text']),
    ...geometry,
    text: z.string().min(1).max(4000).optional(),
  })
  .refine((e) => (e.type === 'text' ? Boolean(e.text) : e.text === undefined));
function element(e: z.infer<typeof shape>) {
  return {
    ...e,
    id: randomUUID(),
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
    ...(e.type === 'text'
      ? {
          fontSize: 20,
          fontFamily: 1,
          textAlign: 'left',
          verticalAlign: 'top',
          containerId: null,
          originalText: e.text,
          autoResize: true,
          lineHeight: 1.25,
        }
      : {}),
  };
}
serve(
  'draw',
  async () => {
    throw new Error('Unknown scene operation');
  },
  {
    agent: async (method, input, signal) => {
      if (method === 'agent.scene.read') {
        const q = z.strictObject({ path }).parse(input);
        const source = z
          .string()
          .max(1024 * 1024)
          .parse(await bridge.hostCall('fs', 'readFile', { path: q.path }));
        const summary = document.parse(JSON.parse(source));
        if (Buffer.byteLength(JSON.stringify(summary)) > 60000)
          throw new Error('Scene summary exceeds tool output limit / 场景摘要超出工具输出限制');
        return { path: q.path, ...summary };
      }
      const q = z
        .strictObject({ path, elements: z.array(shape).max(200).default([]) })
        .parse(input);
      const content = JSON.stringify({
        type: 'excalidraw',
        version: 2,
        source: 'atelier',
        elements: q.elements.map(element),
        appState: {},
        files: {},
      });
      signal.throwIfAborted();
      await bridge.hostCall('fs', 'writeFile', { path: q.path, content, createOnly: true });
      return { path: q.path, elements: q.elements.length };
    },
  },
);
