/**
 * @file Defines the safe color-only Atelier projection of Orca themes.
 * @implementation Defines reviewed editor kinds, scope labels and validated theme palettes for Orca conversions.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { z } from 'zod';
export const orcaEditorKindSchema = z.enum(['sqlite-browser', 'image-markup', 'spreadsheet']);

export const orcaEditorScopeKeys = {
  'sqlite-browser': 'market.editor.sqlite',
  'image-markup': 'market.editor.image',
  spreadsheet: 'market.editor.spreadsheet',
} as const satisfies Record<z.infer<typeof orcaEditorKindSchema>, string>;
export const orcaUiColorKeys = [
  '--ui-background',
  '--ui-foreground',
  '--ui-card',
  '--ui-card-foreground',
  '--ui-popover',
  '--ui-popover-foreground',
  '--ui-sidebar',
  '--ui-primary',
  '--ui-primary-foreground',
  '--ui-secondary',
  '--ui-secondary-foreground',
  '--ui-accent',
  '--ui-accent-foreground',
  '--ui-muted',
  '--ui-muted-foreground',
  '--ui-border',
  '--ui-input',
  '--ui-ring',
  '--ui-destructive',
] as const;
export const orcaTerminalColorKeys = [
  'foreground',
  'background',
  'cursor',
  'cursorAccent',
  'selectionBackground',
  'selectionForeground',
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const;
const color = z
  .string()
  .max(48)
  .refine((value) => {
    if (/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/iu.test(value)) return true;
    const rgb =
      /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d{1,4})?|1(?:\.0{1,4})?)\s*\)$/u.exec(
        value,
      );
    return Boolean(rgb && rgb.slice(1, 4).every((v) => Number(v) <= 255));
  });
export const orcaThemeSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/u),
    title: z.string().trim().min(1).max(100),
    mode: z.enum(['light', 'dark']),
    tokens: z.partialRecord(z.enum(orcaUiColorKeys), color),
    terminal: z.partialRecord(z.enum(orcaTerminalColorKeys), color),
  })
  .refine((t) => Object.keys(t.tokens).length + Object.keys(t.terminal).length > 0);
export type OrcaTheme = z.infer<typeof orcaThemeSchema>;
