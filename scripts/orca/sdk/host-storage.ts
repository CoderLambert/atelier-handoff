/**
 * @file Bridges Orca JSON preferences to Atelier's project plugin storage.
 * @implementation Validates and namespaces every caller-controlled key independently of document scene keys.
 * @updated 2027-01-01T02:33:55+08:00
 */
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { z } from 'zod';
const key = z
  .string()
  .min(1)
  .max(140)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/u);
const item = z.strictObject({ key });
const entry = item.extend({ value: z.json() });
export async function accessStorage(
  storage: Pick<AtelierHostSDK['storage'], 'get' | 'put'>,
  scope: string,
  method: string,
  input: unknown,
) {
  if (method === 'storage.get') {
    const data = item.parse(input);
    const stored = await storage.get('orca.storage.' + data.key, scope);
    return { value: stored?.value ?? null };
  }
  if (method === 'storage.set') {
    const data = entry.parse(input);
    await storage.put('orca.storage.' + data.key, data.value, scope);
    return { ok: true };
  }
  throw new Error('Unavailable storage method');
}
