/**
 * @file Defines the environment passed from a trusted surface to its bound Orca frame.
 * @implementation Validates appearance, permitted methods and optional project context before exposing them.
 * @updated 2027-01-01T02:34:55+08:00
 */
import { z } from 'zod';
export const workspaceContext = z
  .object({
    workspaceId: z.string().optional(),
    displayName: z.string(),
    branch: z.string(),
    terminals: z.array(z.object({ id: z.string(), title: z.string().optional() })),
  })
  .nullable();
export const frameEnvironment = z.object({
  locale: z.string(),
  theme: z.enum(['light', 'dark']),
  colors: z.record(z.string(), z.string()),
  methods: z.array(z.string()),
  context: workspaceContext.optional(),
  settings: z.record(z.string(), z.json()).optional(),
});
export type FrameEnvironment = z.infer<typeof frameEnvironment>;
