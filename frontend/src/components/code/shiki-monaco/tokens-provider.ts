/**
 * @file 提供基于 shiki/core TextMate 语法的原生 Monaco ITokensProvider 与跨行状态封装。
 * @implementation 将 TextMate Scope 归一化至 Monaco vs/vs-dark 基础 Token 表，包装不可变 StateStack 并实施行深度与超长行 O(1) 熔断，防止多行闪烁与主线程卡顿。
 * @updated 2026-12-29T04:10:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import {
  SHIKI_MAX_TOKENIZE_LINE_DEPTH,
  SHIKI_MAX_TOKENIZE_LINE_LENGTH,
  SHIKI_TOKENIZE_TIME_LIMIT_MS,
} from './limits';

export interface ShikiRuleStackLike {
  equals(other: ShikiRuleStackLike): boolean;
  clone?(): ShikiRuleStackLike;
}

export interface ShikiLineTokenLike {
  readonly startIndex: number;
  readonly endIndex: number;
  readonly scopes: readonly string[];
}

export interface ShikiGrammarLike {
  tokenizeLine(
    lineText: string,
    prevState: ShikiRuleStackLike | null,
    timeLimit?: number,
  ): {
    readonly tokens: readonly ShikiLineTokenLike[];
    readonly ruleStack: ShikiRuleStackLike | null;
  };
}

export function mapTextMateScopesToMonacoToken(scopes: readonly string[]): string {
  for (let i = scopes.length - 1; i >= 0; i -= 1) {
    const scope = scopes[i];
    if (!scope) continue;
    if (scope.startsWith('comment')) return 'comment';
    if (scope.startsWith('string.regexp')) return 'regexp';
    if (scope.startsWith('string')) return 'string';
    if (scope.startsWith('constant.numeric')) return 'number';
    if (scope.startsWith('entity.name.tag')) return 'tag';
    if (scope.startsWith('entity.other.attribute-name')) return 'attribute.name';
    if (
      scope.startsWith('keyword') ||
      scope.startsWith('storage') ||
      scope.startsWith('constant.language') ||
      scope.startsWith('constant.character')
    ) {
      return 'keyword';
    }
    if (
      scope.startsWith('entity.name.type') ||
      scope.startsWith('entity.name.class') ||
      scope.startsWith('entity.name.struct') ||
      scope.startsWith('entity.name.interface') ||
      scope.startsWith('support.type') ||
      scope.startsWith('support.class')
    ) {
      return 'type.identifier';
    }
    if (
      scope.startsWith('entity.name.function') ||
      scope.startsWith('support.function') ||
      scope.startsWith('variable')
    ) {
      return 'identifier';
    }
    if (scope.startsWith('punctuation') || scope.startsWith('meta.brace')) {
      return 'delimiter';
    }
  }
  return '';
}

export class ShikiMonacoState implements Monaco.languages.IState {
  readonly ruleStack: ShikiRuleStackLike | null;
  readonly lineDepth: number;
  readonly frozen: boolean;

  constructor(ruleStack: ShikiRuleStackLike | null, lineDepth: number, frozen: boolean) {
    this.ruleStack = ruleStack;
    this.lineDepth = lineDepth;
    this.frozen = frozen;
  }

  clone(): ShikiMonacoState {
    return new ShikiMonacoState(this.ruleStack, this.lineDepth, this.frozen);
  }

  equals(other: Monaco.languages.IState): boolean {
    if (this === other) return true;
    if (!(other instanceof ShikiMonacoState)) return false;
    if (this.frozen !== other.frozen) return false;
    if (this.frozen && other.frozen) return true;
    if (this.ruleStack === other.ruleStack) return true;
    if (!this.ruleStack || !other.ruleStack) return false;
    return this.ruleStack.equals(other.ruleStack);
  }
}

const SHIKI_COLD_COMPILE_TIME_LIMIT_MS = 500;

export function createShikiTokensProvider(
  grammar: ShikiGrammarLike,
): Monaco.languages.TokensProvider {
  let warmedUp = false;

  return {
    getInitialState(): Monaco.languages.IState {
      return new ShikiMonacoState(null, 0, false);
    },

    tokenize(line: string, state: Monaco.languages.IState): Monaco.languages.ILineTokens {
      const current =
        state instanceof ShikiMonacoState ? state : new ShikiMonacoState(null, 0, false);

      if (current.frozen || current.lineDepth >= SHIKI_MAX_TOKENIZE_LINE_DEPTH) {
        return {
          tokens: [{ startIndex: 0, scopes: '' }],
          endState: new ShikiMonacoState(current.ruleStack, current.lineDepth + 1, true),
        };
      }

      if (line.length > SHIKI_MAX_TOKENIZE_LINE_LENGTH) {
        return {
          tokens: [{ startIndex: 0, scopes: '' }],
          endState: new ShikiMonacoState(current.ruleStack, current.lineDepth + 1, false),
        };
      }

      const timeLimit = warmedUp
        ? SHIKI_TOKENIZE_TIME_LIMIT_MS
        : Math.max(SHIKI_TOKENIZE_TIME_LIMIT_MS, SHIKI_COLD_COMPILE_TIME_LIMIT_MS);
      warmedUp = true;
      const result = grammar.tokenizeLine(line, current.ruleStack, timeLimit);
      const tokens: Monaco.languages.IToken[] = [];

      for (const raw of result.tokens) {
        const mapped = mapTextMateScopesToMonacoToken(raw.scopes);
        const prev = tokens[tokens.length - 1];
        if (prev && prev.scopes === mapped) continue;
        tokens.push({ startIndex: raw.startIndex, scopes: mapped });
      }

      if (tokens.length === 0) {
        tokens.push({ startIndex: 0, scopes: '' });
      }

      return {
        tokens,
        endState: new ShikiMonacoState(result.ruleStack, current.lineDepth + 1, false),
      };
    },
  };
}
