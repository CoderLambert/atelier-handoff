/**
 * @file 按需懒加载 shiki/core 纯 JS 正则引擎与单语言 TextMate 语法并挂载至 Monaco。
 * @implementation 纯 JS 正则引擎零 WASM 隔离实现；依据 shared/lsp 单源语言描述符的 shikiGrammar 按需动态 import 对应内置 TextMate 语法包，就绪后自动触发已打开同语言模型重染色。
 * @updated 2026-12-22T20:30:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import type { HighlighterCore, LanguageInput } from 'shiki/core';
import { LANGUAGE_DESCRIPTORS } from '@shared/lsp/language-descriptors';
import { resolveShikiGrammarId } from '@shared/lsp/languages';
import { shouldSkipShikiForModel, type ShikiModelSizeLike } from './limits';
import { createShikiTokensProvider, type ShikiGrammarLike } from './tokens-provider';

export type ShikiHighlightLoadStatus = 'not-applicable' | 'skipped-large-file' | 'ready' | 'failed';

export const SHIKI_FALLBACK_LANGUAGES: ReadonlySet<string> = new Set(
  LANGUAGE_DESCRIPTORS.filter((d) => d.shikiFallback).map((d) => d.monacoLanguageId),
);

const SHIKI_GRAMMAR_LOADERS: Readonly<Record<string, LanguageInput>> = {
  toml: () => import('shiki/langs/toml.mjs'),
  zig: () => import('shiki/langs/zig.mjs'),
  prisma: () => import('shiki/langs/prisma.mjs'),
  nix: () => import('shiki/langs/nix.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  astro: () => import('shiki/langs/astro.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  dotenv: () => import('shiki/langs/dotenv.mjs'),
  nginx: () => import('shiki/langs/nginx.mjs'),
  makefile: () => import('shiki/langs/makefile.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  properties: () => import('shiki/langs/properties.mjs'),
  'ssh-config': () => import('shiki/langs/ssh-config.mjs'),
  apache: () => import('shiki/langs/apache.mjs'),
  systemd: () => import('shiki/langs/systemd.mjs'),
  gleam: () => import('shiki/langs/gleam.mjs'),
  ocaml: () => import('shiki/langs/ocaml.mjs'),
  haskell: () => import('shiki/langs/haskell.mjs'),
  erlang: () => import('shiki/langs/erlang.mjs'),
  nim: () => import('shiki/langs/nim.mjs'),
  crystal: () => import('shiki/langs/crystal.mjs'),
  odin: () => import('shiki/langs/odin.mjs'),
  d: () => import('shiki/langs/d.mjs'),
  move: () => import('shiki/langs/move.mjs'),
  cairo: () => import('shiki/langs/cairo.mjs'),
  glsl: () => import('shiki/langs/glsl.mjs'),
  hlsl: () => import('shiki/langs/hlsl.mjs'),
  cmake: () => import('shiki/langs/cmake.mjs'),
  just: () => import('shiki/langs/just.mjs'),
  cue: () => import('shiki/langs/cue.mjs'),
  jsonnet: () => import('shiki/langs/jsonnet.mjs'),
  kdl: () => import('shiki/langs/kdl.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  groovy: () => import('shiki/langs/groovy.mjs'),
  fish: () => import('shiki/langs/fish.mjs'),
  nushell: () => import('shiki/langs/nushell.mjs'),
  typst: () => import('shiki/langs/typst.mjs'),
  latex: () => import('shiki/langs/latex.mjs'),
  bibtex: () => import('shiki/langs/bibtex.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  csv: () => import('shiki/langs/csv.mjs'),
  http: () => import('shiki/langs/http.mjs'),
  mermaid: () => import('shiki/langs/mermaid.mjs'),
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

function reTokenizeOpenModels(monaco: PrunedMonaco, languageId: string): void {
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
  monaco: PrunedMonaco,
  languageId: string,
  model?: ShikiModelSizeLike | null,
): Promise<ShikiHighlightLoadStatus> {
  if (!isShikiFallbackLanguage(languageId)) {
    return 'not-applicable';
  }
  const grammarId = resolveShikiGrammarId(languageId);
  const loader = grammarId ? SHIKI_GRAMMAR_LOADERS[grammarId] : undefined;
  if (!grammarId || !loader) {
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
      const grammar: ShikiGrammarLike = highlighter.getLanguage(grammarId);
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
