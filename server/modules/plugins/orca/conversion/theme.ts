/**
 * @file Projects declared Orca desktop and terminal palettes.
 * @implementation Joins themes by stable contribution ID, verifies mode and copies only approved color keys.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { z } from 'zod';
import {
  orcaThemeSchema,
  orcaUiColorKeys,
  orcaTerminalColorKeys,
  type OrcaTheme,
} from '#shared/plugins/orca-conversion.js';
import { readJson } from './input.js';
const entries = z
  .array(
    z.object({ id: z.string().max(80), title: z.string().max(100), path: z.string().max(200) }),
  )
  .min(1)
  .max(32);
const mode = z.enum(['light', 'dark']);
const palette = z.object({
  schemaVersion: z.literal(1).optional(),
  base: mode,
  tokens: z.record(z.string(), z.unknown()),
});
const terminal = z.object({
  schemaVersion: z.literal(1).optional(),
  mode,
  terminal: z.record(z.string(), z.unknown()),
});
export function convertThemes(
  files: ReadonlyMap<string, Buffer>,
  contributions: Record<string, unknown>,
) {
  const themes = new Map<string, OrcaTheme>();
  for (const k of ['themes', 'terminalThemes']) {
    if (contributions[k] === undefined) continue;
    const seen = new Set<string>();
    for (const entry of entries.parse(contributions[k])) {
      if (seen.has(entry.id) || !entry.path.endsWith('.json')) throw new Error('invalid_theme');
      seen.add(entry.id);
      const data = readJson(files, entry.path, 256 * 1024);
      const prior = themes.get(entry.id);
      const colors = k === 'themes' ? palette.parse(data) : terminal.parse(data);
      const m = 'base' in colors ? colors.base : colors.mode;
      if (prior && prior.mode !== m) throw new Error('invalid_theme');
      const tokens =
        'tokens' in colors
          ? Object.fromEntries(
              orcaUiColorKeys.flatMap((key) => {
                const v = colors.tokens[key.replace('--ui-', '--')];
                return v === undefined ? [] : [[key, v]];
              }),
            )
          : (prior?.tokens ?? {});
      const term =
        'terminal' in colors
          ? Object.fromEntries(
              orcaTerminalColorKeys.flatMap((key) => {
                const v = colors.terminal[key];
                return v === undefined ? [] : [[key, v]];
              }),
            )
          : (prior?.terminal ?? {});
      if (
        ('tokens' in colors && !Object.keys(tokens).length) ||
        ('terminal' in colors && !Object.keys(term).length)
      )
        throw new Error('invalid_theme');
      themes.set(
        entry.id,
        orcaThemeSchema.parse({
          id: entry.id,
          title: prior?.title ?? entry.title,
          mode: m,
          tokens,
          terminal: term,
        }),
      );
    }
  }
  return [...themes.values()];
}
