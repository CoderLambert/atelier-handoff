/**
 * @file Shared input contract for requesting a reviewed npm script.
 * @implementation The trusted prompt and worker validate the same script identifier and command bounds.
 * @updated 2027-01-01T02:34:39+08:00
 */
import { z } from 'zod';
export const scriptName = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/u);
export const reviewedCommand = z.object({
  script: scriptName,
  expectedCommand: z.string().min(1).max(8192),
});
