/**
 * @file 按需懒加载 shiki/core 纯 JS 正则引擎与单语言 TextMate 语法并挂载至 Monaco。
 * @implementation 纯 JS 正则引擎零 WASM 隔离实现；仅在打开小众语言时动态 import 对应单语言包，就绪后自动触发已打开同语言模型重染色。
 * @updated 2026-12-22T04:22:30-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { HighlighterCore, LanguageInput } from 'shiki/core';
import { LANGUAGE_DESCRIPTORS } from '@shared/lsp/language-descriptors';
import { shouldSkipShikiForModel, type ShikiModelSizeLike } from './limits';
import { createShikiTokensProvider, type ShikiGrammarLike } from './tokens-provider';

export type ShikiHighlightLoadStatus = 'not-applicable' | 'skipped-large-file' | 'ready' | 'failed';

export const SHIKI_FALLBACK_LANGUAGES: ReadonlySet<string> = new Set(
  LANGUAGE_DESCRIPTORS.filter((d) => d.shikiFallback).map((d) => d.monacoLanguageId),
);

const SHIKI_LANG_LOADERS: Record<string, LanguageInput> = {
  toml: () => import('shiki/langs/toml.mjs'),
  zig: () => import('shiki/langs/zig.mjs'),
  prisma: () => import('shiki/langs/prisma.mjs'),
  nix: () => import('shiki/langs/nix.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  astro: () => import('shiki/langs/astro.mjs'),
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
let loadedByMonaco = new WeakMap<object, Set<string>>();
let inflightByMonaco = new WeakMap<object, Map<string, Promise<ShikiHighlightLoadStatus>>>();

export function isShikiFallbackLanguage(languageId: string | null | undefined): boolean {
  return typeof languageId === 'string' && SHIKI_FALLBACK_LANGUAGES.has(languageId);
}

async function getOrCreateHighlighterCore(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = Promise.all([import('shiki/core'), import('shiki/engine/javascript')])
      .then(([core, jsEngine]) =>
        core.createHighlighterCore({
          engine: jsEngine.createJavaScriptRegexEngine(),
          langs: [],
          themes: [],
        }),
      )
      .catch((err) => {
        highlighterPromise = null;
        throw err;
      });
  }
  return highlighterPromise;
}

function getLoadedSet(monaco: object): Set<string> {
  let set = loadedByMonaco.get(monaco);
  if (!set) {
    set = new Set<string>();
    loadedByMonaco.set(monaco, set);
  }
  return set;
}

function getInflightMap(monaco: object): Map<string, Promise<ShikiHighlightLoadStatus>> {
  let map = inflightByMonaco.get(monaco);
  if (!map) {
    map = new Map<string, Promise<ShikiHighlightLoadStatus>>();
    inflightByMonaco.set(monaco, map);
  }
  return map;
}

function hasForceTokenization(
  model: Monaco.editor.ITextModel,
): model is Monaco.editor.ITextModel & { forceTokenization: (lineNumber: number) => void } {
  return (
    'forceTokenization' in model &&
    typeof (model as { forceTokenization?: unknown }).forceTokenization === 'function'
  );
}

function reTokenizeOpenModels(monaco: typeof Monaco, languageId: string): void {
  const models = monaco.editor?.getModels?.() ?? [];
  for (const model of models) {
    if (!model || model.isDisposed()) continue;
    if (model.getLanguageId() !== languageId) continue;
    if (shouldSkipShikiForModel(model)) continue;
    if (hasForceTokenization(model)) {
      // First-paint re-tokenization cap; deeper lines re-tokenize lazily as Monaco scrolls.
      model.forceTokenization(Math.min(model.getLineCount(), 200));
    }
  }
}

export async function ensureShikiLanguageHighlighter(
  monaco: typeof Monaco,
  languageId: string,
  model?: ShikiModelSizeLike | null,
): Promise<ShikiHighlightLoadStatus> {
  if (!isShikiFallbackLanguage(languageId)) {
    return 'not-applicable';
  }
  const loader = SHIKI_LANG_LOADERS[languageId];
  if (!loader) {
    return 'not-applicable';
  }

  const loaded = getLoadedSet(monaco);
  if (loaded.has(languageId)) {
    return 'ready';
  }

  if (shouldSkipShikiForModel(model)) {
    return 'skipped-large-file';
  }

  const inflight = getInflightMap(monaco);
  const existing = inflight.get(languageId);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<ShikiHighlightLoadStatus> => {
    try {
      const highlighter = await getOrCreateHighlighterCore();
      await highlighter.loadLanguage(loader);
      const grammar: ShikiGrammarLike = highlighter.getLanguage(languageId);
      monaco.languages.setTokensProvider(languageId, createShikiTokensProvider(grammar));
      loaded.add(languageId);
      reTokenizeOpenModels(monaco, languageId);
      return 'ready';
    } catch {
      return 'failed';
    } finally {
      inflight.delete(languageId);
    }
  })();

  inflight.set(languageId, task);
  return task;
}

export function resetShikiMonacoForTests(): void {
  highlighterPromise = null;
  loadedByMonaco = new WeakMap<object, Set<string>>();
  inflightByMonaco = new WeakMap<object, Map<string, Promise<ShikiHighlightLoadStatus>>>();
}

export { registerNicheMonacoLanguages } from './register-languages';
export { shouldSkipShikiForModel } from './limits';
