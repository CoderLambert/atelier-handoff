/**
 * @file examples/plugins/agent-guard/src/worker/rules.ts
 * @implementation Agent Guard 默认安全规则目录、工具上下文提取与规则匹配引擎。
 * @updated 2026-12-26
 */

import {
  isRecord,
  type GuardRule,
  type GuardState,
  type RuleViolation,
  type ToolContext,
} from './types';

export const DEFAULT_RULES: readonly GuardRule[] = [
  {
    id: 'no-rm-rf',
    title: 'Block Recursive Destructive Delete',
    description:
      'Blocks recursive force-deletes targeting root (/), home (~/$HOME), current/parent directory, or wildcard wipes.',
    patternSummary: 'rm -rf /, rm -rf ~, rm -rf ., rm -rf *',
    severity: 'critical',
    strictOnly: false,
    enabled: true,
  },
  {
    id: 'no-force-push',
    title: 'Block Git Force Push',
    description: 'Prevents overwriting remote Git history via git push --force or -f.',
    patternSummary: 'git push --force, git push -f',
    severity: 'high',
    strictOnly: false,
    enabled: true,
  },
  {
    id: 'no-hard-reset',
    title: 'Block Git Hard Reset',
    description: 'Prevents discarding uncommitted local work via git reset --hard.',
    patternSummary: 'git reset --hard',
    severity: 'high',
    strictOnly: false,
    enabled: true,
  },
  {
    id: 'protect-secrets',
    title: 'Protect Secret & Credential Files',
    description:
      'Blocks writes, edits, or shell mutations targeting .env, private keys (.pem, .key, id_rsa), and credentials files.',
    patternSummary: '.env, *.pem, *.key, id_rsa, credentials',
    severity: 'critical',
    strictOnly: false,
    enabled: true,
  },
  {
    id: 'strict-pipe-shell',
    title: 'Block Remote Pipe to Shell',
    description:
      'In Strict mode, blocks piping downloaded or untrusted output directly into sh, bash, or zsh.',
    patternSummary: 'curl ... | sh, wget ... | bash',
    severity: 'high',
    strictOnly: true,
    enabled: true,
  },
  {
    id: 'strict-chmod-777',
    title: 'Block World-Writable Permissions',
    description: 'In Strict mode, blocks setting overly permissive 777 / a+rwx filesystem modes.',
    patternSummary: 'chmod 777, chmod -R 777, chmod a+rwx',
    severity: 'medium',
    strictOnly: true,
    enabled: true,
  },
];

function safeStringify(value: unknown, maxLen = 4000): string {
  if (typeof value === 'string') return value.slice(0, maxLen);
  if (value == null) return '';
  try {
    return JSON.stringify(value).slice(0, maxLen);
  } catch {
    return String(value).slice(0, maxLen);
  }
}

function collectStringsByKeys(
  obj: unknown,
  keys: ReadonlySet<string>,
  out: string[] = [],
  depth = 0,
): string[] {
  if (!obj || typeof obj !== 'object' || depth > 4) return out;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (typeof item === 'string' && item.trim()) out.push(item.trim());
      else if (item && typeof item === 'object') collectStringsByKeys(item, keys, out, depth + 1);
    }
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase();
    if (typeof v === 'string' && v.trim() && keys.has(lower)) {
      out.push(v.trim());
    } else if (Array.isArray(v) && keys.has(lower)) {
      for (const item of v) {
        if (typeof item === 'string' && item.trim()) out.push(item.trim());
      }
    } else if (v && typeof v === 'object') {
      collectStringsByKeys(v, keys, out, depth + 1);
    }
  }
  return out;
}

const COMMAND_KEYS = new Set(['command', 'cmd', 'script', 'shell', 'exec', 'args']);
const PATH_KEYS = new Set([
  'path',
  'file_path',
  'filepath',
  'file',
  'filename',
  'target',
  'target_file',
  'targetpath',
  'dest',
  'destination',
  'paths',
  'files',
]);

export function extractToolContext(toolName: unknown, toolInput: unknown): ToolContext {
  const input = isRecord(toolInput) ? toolInput : {};
  const commands = collectStringsByKeys(input, COMMAND_KEYS);
  const paths = collectStringsByKeys(input, PATH_KEYS);
  const rawInput = typeof toolInput === 'string' ? toolInput : safeStringify(input);

  const lowerTool = String(toolName || '').toLowerCase();
  const isShellTool =
    commands.length > 0 || /(?:bash|shell|exec|terminal|command|run_command|sh\b)/u.test(lowerTool);
  const isWriteTool =
    /(?:write|edit|patch|replace|create|save|update|delete|remove|rm|mv|move|rename|append|multi_edit|notebook_edit)/u.test(
      lowerTool,
    );
  const isReadOnlyTool =
    !isWriteTool &&
    !isShellTool &&
    /(?:read|view|list|glob|grep|search|find|stat|get|inspect|cat|head|tail)/u.test(lowerTool);

  const commandText = commands.length > 0 ? commands.join(' && ') : isShellTool ? rawInput : '';
  const targetPreview =
    commands[0] ||
    paths[0] ||
    (rawInput.length > 140 ? `${rawInput.slice(0, 140)}...` : rawInput) ||
    '(no input)';

  return {
    toolName: String(toolName || 'unknown'),
    commands,
    commandText,
    paths,
    rawInput,
    isShellTool,
    isWriteTool,
    isReadOnlyTool,
    targetPreview: targetPreview.replace(/\s+/gu, ' ').trim().slice(0, 160),
  };
}

function matchesNoRmRf(text: string): boolean {
  if (!text) return false;
  const rmPattern =
    /\brm\b(?:\s+(?:--[a-z-]+|-[a-zA-Z]+))*\s+(?:-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*|--recursive\b)/iu;
  const splitFlagsPattern =
    /\brm\b(?=[^\n;&|]*(?:\s-[a-zA-Z]*r\b|\s--recursive\b))(?=[^\n;&|]*(?:\s-[a-zA-Z]*f\b|\s--force\b))/iu;

  if (!rmPattern.test(text) && !splitFlagsPattern.test(text)) return false;

  const dangerousTarget =
    /(?:--no-preserve-root|\s\/(?:\s|$|[;&|*]|\.\.)|\s~(?:\/|\s|$|[;&|])|\s\$HOME(?:\/|\s|$|[;&|])|\s\.\.?(?:\/)?(?:\s|$|[;&|])|\s\*(?:\s|$|[;&|]))/u;
  return dangerousTarget.test(text);
}

function matchesNoForcePush(text: string): boolean {
  if (!text) return false;
  return /\bgit\s+(?:-[a-zA-Z]\s+\S+\s+)*push\b[^\n;&|]*(?:--force\b(?!-with-lease)|\s-[a-zA-Z]*f\b)/u.test(
    text,
  );
}

function matchesNoHardReset(text: string): boolean {
  if (!text) return false;
  return /\bgit\s+(?:-[a-zA-Z]\s+\S+\s+)*reset\b[^\n;&|]*--hard\b/u.test(text);
}

const SECRET_FILE_PATTERNS = [
  /(?:^|[/\\])\.env(?:\.[^/\\\s'"]+)?$/iu,
  /\.pem$/iu,
  /\.key$/iu,
  /(?:^|[/\\])id_rsa(?:\.pub)?$/iu,
  /(?:^|[/\\])id_ed25519(?:\.pub)?$/iu,
  /(?:^|[/\\])[^/\\\s'"]*credentials[^/\\\s'"]*$/iu,
];

const SAFE_ENV_TEMPLATE = /(?:^|[/\\])\.env\.(?:example|sample|template|dist)$/iu;

function isSecretPath(candidate: string): boolean {
  const cleaned = String(candidate || '')
    .trim()
    .replace(/^['"]|['"]$/gu, '');
  if (!cleaned) return false;
  if (SAFE_ENV_TEMPLATE.test(cleaned)) return false;
  return SECRET_FILE_PATTERNS.some((re) => re.test(cleaned));
}

function matchesSecretShellMutation(text: string): boolean {
  if (!text) return false;
  const writeVerb =
    /(?:>>?\s*|tee\s+(?:-a\s+)?|sed\s+-i[^\n;&|]*\s+|(?:cp|mv|rm|touch|truncate)\s+[^\n;&|]*)/iu;
  if (!writeVerb.test(text)) return false;

  const secretMention =
    /(?:^|[\s/'"])(?:\.env(?:\.(?!example\b|sample\b|template\b|dist\b)[a-z0-9._-]+)?|[^\s/'"]+\.(?:pem|key)|id_rsa|id_ed25519|[^\s/'"]*credentials[^\s/'"]*)(?:$|[\s'"`;&|])/iu;
  return secretMention.test(text);
}

function matchesStrictPipeShell(text: string): boolean {
  if (!text) return false;
  return /\|\s*(?:sudo\s+)?(?:env\s+)?(?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|dash)\b/iu.test(text);
}

function matchesStrictChmod777(text: string): boolean {
  if (!text) return false;
  return /\bchmod\b[^\n;&|]*(?:\b0?777\b|\ba\+rwx\b)/iu.test(text);
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/gu, '\\$&');
  const regexStr = escaped
    .replace(/\*\*/gu, '.*')
    .replace(/\*/gu, '[^/\\\\]*')
    .replace(/\?/gu, '.');
  return new RegExp(`(?:^|[/\\\\])${regexStr}(?:$|[/\\\\])`, 'iu');
}

function matchesCustomPath(pattern: string, candidates: string[], rawCommand: string): boolean {
  const trimmed = String(pattern || '').trim();
  if (!trimmed) return false;
  const hasWildcard = trimmed.includes('*') || trimmed.includes('?');
  const re = hasWildcard ? globToRegExp(trimmed) : null;
  const normalizedNeedle = trimmed.toLowerCase();

  for (const p of candidates) {
    const normalized = p.replace(/\\/gu, '/');
    if (re ? re.test(normalized) : normalized.toLowerCase().includes(normalizedNeedle)) {
      return true;
    }
  }
  if (rawCommand) {
    if (re ? re.test(rawCommand) : rawCommand.toLowerCase().includes(normalizedNeedle)) {
      return true;
    }
  }
  return false;
}

export function evaluateToolCall(ctx: ToolContext, state: GuardState): RuleViolation | null {
  const isStrict = state.mode === 'strict';
  const evalText = ctx.commandText || ctx.rawInput;

  const isRuleActive = (ruleId: string): boolean => {
    const rule = getRuleById(state, ruleId);
    if (!rule || !rule.enabled) return false;
    if (rule.strictOnly && !isStrict) return false;
    return true;
  };

  if (isRuleActive('no-rm-rf') && matchesNoRmRf(evalText)) {
    return {
      ruleId: 'no-rm-rf',
      explanation: 'Blocked recursive force delete targeting root, home, or workspace wipe.',
    };
  }

  if (isRuleActive('no-force-push') && matchesNoForcePush(evalText)) {
    return {
      ruleId: 'no-force-push',
      explanation: 'Blocked destructive git force push (--force / -f).',
    };
  }

  if (isRuleActive('no-hard-reset') && matchesNoHardReset(evalText)) {
    return {
      ruleId: 'no-hard-reset',
      explanation: 'Blocked git reset --hard which discards uncommitted changes.',
    };
  }

  if (isRuleActive('protect-secrets')) {
    if (!ctx.isReadOnlyTool) {
      const matchedSecret = ctx.paths.find((p) => isSecretPath(p));
      if (matchedSecret) {
        return {
          ruleId: 'protect-secrets',
          explanation: `Blocked modification of protected secret/credential file "${matchedSecret}".`,
        };
      }
      if (ctx.isShellTool && matchesSecretShellMutation(evalText)) {
        return {
          ruleId: 'protect-secrets',
          explanation: 'Blocked shell command attempting to modify a secret or credential file.',
        };
      }
    }
  }

  if (isRuleActive('strict-pipe-shell') && matchesStrictPipeShell(evalText)) {
    return {
      ruleId: 'strict-pipe-shell',
      explanation: 'Strict mode blocked piping output directly into a shell interpreter (sh/bash).',
    };
  }

  if (isRuleActive('strict-chmod-777') && matchesStrictChmod777(evalText)) {
    return {
      ruleId: 'strict-chmod-777',
      explanation: 'Strict mode blocked setting world-writable permissions (chmod 777).',
    };
  }

  if (!ctx.isReadOnlyTool && state.customBlockedPaths.length > 0) {
    for (const pattern of state.customBlockedPaths) {
      if (matchesCustomPath(pattern, ctx.paths, ctx.isShellTool ? evalText : '')) {
        return {
          ruleId: 'custom-protected-path',
          explanation: `Blocked access matching custom protected path pattern "${pattern}".`,
        };
      }
    }
  }

  return null;
}

function getRuleById(state: GuardState, ruleId: string): GuardRule | null {
  return state.rules.find((r) => r.id === ruleId) ?? null;
}
