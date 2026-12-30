/**
 * @file 定义 UI 静态检查器的类型契约、插件棘轮 Schema 与预算校验纯函数。
 * @implementation 维护 Violation、PluginControlRatchetBucket、pluginRatchetSchema 及行数、十六进制颜色与插件原生控件（rawCheckbox/rawTextarea）只减不增棘轮比对逻辑。
 * @updated 2026-12-29T21:45:00-08:00
 */
import { z } from 'zod';

export type PluginControlRatchetBucket = 'rawCheckbox' | 'rawTextarea';
export type TooltipRatchetBucket = 'hostNativeTitle' | 'pluginNativeTitle';

export const TOOLTIP_RATCHET_BUCKETS: readonly TooltipRatchetBucket[] = [
  'hostNativeTitle',
  'pluginNativeTitle',
];

export const PLUGIN_CONTROL_RATCHET_BUCKETS: readonly PluginControlRatchetBucket[] = [
  'rawCheckbox',
  'rawTextarea',
];

export interface Violation {
  rule:
    | 'color'
    | 'legacy-control'
    | 'icon-label'
    | 'motion-import'
    | 'scrollbar'
    | 'focus-outline'
    | 'raw-control'
    | 'raw-font-size'
    | 'legacy-token'
    | 'button-type'
    | 'custom-tooltip'
    | 'hardcoded-z-index'
    | 'native-title';
  detail: string;
  line: number;
  pluginRatchetBucket?: PluginControlRatchetBucket;
  tooltipRatchetBucket?: TooltipRatchetBucket;
}

export const pluginRatchetSchema = z.object({
  largeFiles: z.record(z.string(), z.number().int().positive()),
  hardcodedHexColors: z.record(z.string(), z.number().int().positive()),
  rawCheckbox: z.record(z.string(), z.number().int().positive()).default({}),
  rawTextarea: z.record(z.string(), z.number().int().positive()).default({}),
});

export type PluginRatchetBudget = z.infer<typeof pluginRatchetSchema>;

export const tooltipRatchetSchema = z.object({
  hostNativeTitle: z.record(z.string(), z.number().int().positive()).default({}),
  pluginNativeTitle: z.record(z.string(), z.number().int().positive()).default({}),
});

export type TooltipRatchetBudget = z.infer<typeof tooltipRatchetSchema>;

export const PLUGIN_LARGE_FILE_LIMIT = 600;
export const PLUGIN_RATCHET_TIGHTEN_DELTA = 10;

export const TOKEN_AND_SCROLLBAR_FILES = new Set([
  'styles.css',
  'styles/tokens.css',
  'styles/theme.css',
  'styles/themes.css',
  'styles/base.css',
  'styles/scrollbars.css',
  'styles/reset.css',
]);

export const hexColor = /#[\da-f]{3,8}\b/i;
export const colorFunction = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d.+-]/i;

export function countLines(source: string): number {
  if (source.length === 0) return 0;
  return source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
}

const hexColorLiteral = /#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/gi;

export function countHexColors(source: string): number {
  const withoutUrls = source.replace(/url\([^)]*\)/gi, '');
  return withoutUrls.match(hexColorLiteral)?.length ?? 0;
}

export function checkPluginRatchet(
  actual: PluginRatchetBudget,
  budget: PluginRatchetBudget,
): string[] {
  const errors: string[] = [];
  for (const [file, lines] of Object.entries(actual.largeFiles)) {
    const cap = budget.largeFiles[file];
    if (cap === undefined) {
      errors.push(
        `${file}: has ${lines} lines (limit ${PLUGIN_LARGE_FILE_LIMIT}); split new oversized plugin file instead of adding to scripts/checks/plugin-ratchet.json.`,
      );
    } else if (lines > cap) {
      errors.push(
        `${file}: grew from ${cap} to ${lines} lines; keep plugin files within their ratchet cap in scripts/checks/plugin-ratchet.json.`,
      );
    } else if (cap - lines >= PLUGIN_RATCHET_TIGHTEN_DELTA) {
      errors.push(
        `${file}: shrank from ${cap} to ${lines} lines; tighten scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
      );
    }
  }
  for (const [file, cap] of Object.entries(budget.largeFiles)) {
    if (!(file in actual.largeFiles)) {
      errors.push(
        `${file}: dropped to <= ${PLUGIN_LARGE_FILE_LIMIT} lines (was capped at ${cap}); remove it from scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
      );
    }
  }
  for (const [plugin, count] of Object.entries(actual.hardcodedHexColors)) {
    const allowed = budget.hardcodedHexColors[plugin] ?? 0;
    if (count > allowed) {
      errors.push(
        `examples/plugins/${plugin}: hardcodedHexColors grew from ${allowed} to ${count}; use semantic CSS variables instead of adding raw hex colors.`,
      );
    }
  }
  for (const [plugin, allowed] of Object.entries(budget.hardcodedHexColors)) {
    const count = actual.hardcodedHexColors[plugin] ?? 0;
    if (count < allowed) {
      errors.push(
        `examples/plugins/${plugin}: hardcodedHexColors shrank from ${allowed} to ${count}; tighten scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
      );
    }
  }
  for (const bucket of PLUGIN_CONTROL_RATCHET_BUCKETS) {
    const actualMap = actual[bucket];
    const budgetMap = budget[bucket];
    for (const [file, count] of Object.entries(actualMap)) {
      const allowed = budgetMap[file] ?? 0;
      if (count > allowed) {
        errors.push(
          `${file}: ${bucket} grew from ${allowed} to ${count}; use shared UI primitives instead of adding native controls to plugins.`,
        );
      }
    }
    for (const [file, allowed] of Object.entries(budgetMap)) {
      const count = actualMap[file] ?? 0;
      if (count < allowed) {
        errors.push(
          `${file}: ${bucket} shrank from ${allowed} to ${count}; tighten scripts/checks/plugin-ratchet.json (run with --plugin-inventory).`,
        );
      }
    }
  }
  return errors;
}

export function sortPluginRatchet(ratchet: PluginRatchetBudget): PluginRatchetBudget {
  const largeFiles: Record<string, number> = {};
  for (const key of Object.keys(ratchet.largeFiles).sort()) {
    const val = ratchet.largeFiles[key];
    if (val !== undefined && val > PLUGIN_LARGE_FILE_LIMIT) largeFiles[key] = val;
  }
  const hardcodedHexColors: Record<string, number> = {};
  for (const key of Object.keys(ratchet.hardcodedHexColors).sort()) {
    const val = ratchet.hardcodedHexColors[key];
    if (val !== undefined && val > 0) hardcodedHexColors[key] = val;
  }
  const rawCheckbox: Record<string, number> = {};
  for (const key of Object.keys(ratchet.rawCheckbox).sort()) {
    const val = ratchet.rawCheckbox[key];
    if (val !== undefined && val > 0) rawCheckbox[key] = val;
  }
  const rawTextarea: Record<string, number> = {};
  for (const key of Object.keys(ratchet.rawTextarea).sort()) {
    const val = ratchet.rawTextarea[key];
    if (val !== undefined && val > 0) rawTextarea[key] = val;
  }
  return { largeFiles, hardcodedHexColors, rawCheckbox, rawTextarea };
}

export function checkTooltipRatchet(
  actual: TooltipRatchetBudget,
  budget: TooltipRatchetBudget,
): string[] {
  const errors: string[] = [];
  for (const bucket of TOOLTIP_RATCHET_BUCKETS) {
    const actualMap = actual[bucket];
    const budgetMap = budget[bucket];
    for (const [file, count] of Object.entries(actualMap)) {
      const allowed = budgetMap[file] ?? 0;
      if (count > allowed) {
        errors.push(
          `${file}: ${bucket} grew from ${allowed} to ${count}; native title tooltips are banned — use @components/ui/tooltip (AppTooltip / Tooltip) instead.`,
        );
      }
    }
    for (const [file, allowed] of Object.entries(budgetMap)) {
      const count = actualMap[file] ?? 0;
      if (count < allowed) {
        errors.push(
          `${file}: ${bucket} shrank from ${allowed} to ${count}; tighten scripts/checks/ui-tooltip-ratchet.json (run with --tooltip-inventory).`,
        );
      }
    }
  }
  return errors;
}

export function sortTooltipRatchet(ratchet: TooltipRatchetBudget): TooltipRatchetBudget {
  const hostNativeTitle: Record<string, number> = {};
  for (const key of Object.keys(ratchet.hostNativeTitle).sort()) {
    const val = ratchet.hostNativeTitle[key];
    if (val !== undefined && val > 0) hostNativeTitle[key] = val;
  }
  const pluginNativeTitle: Record<string, number> = {};
  for (const key of Object.keys(ratchet.pluginNativeTitle).sort()) {
    const val = ratchet.pluginNativeTitle[key];
    if (val !== undefined && val > 0) pluginNativeTitle[key] = val;
  }
  return { hostNativeTitle, pluginNativeTitle };
}
