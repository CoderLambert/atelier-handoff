/**
 * @file 验证四级词法识别（fileAssociations / 静态描述符 / Monaco 内置语言 / 精选 Shiki / Shebang）与动态 LSP 规则解析。
 * @implementation 覆盖 Level 0–4 优先级、动态规则与静态高亮不冲突、按扩展名覆盖 didOpen languageId 及未知文件安全降级。
 * @updated 2026-12-22T20:28:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHIKI_FALLBACK_LANGUAGES,
  isBackendLspSupported,
  resolveLspLanguageId,
  resolveMonacoLanguageId,
  resolveShikiGrammarId,
  resolveShebangLanguageId,
  type DynamicLspLanguageRule,
} from '#shared/lsp/index.js';

test('Level 2: resolves Monaco 0.58 built-in languages without Shiki fallback or backend LSP', () => {
  const shikiSet = new Set(SHIKI_FALLBACK_LANGUAGES);
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['app.rb', 'ruby'],
    ['Gemfile', 'ruby'],
    ['Rakefile', 'ruby'],
    ['index.php', 'php'],
    ['Sources/App.swift', 'swift'],
    ['infra/main.tf', 'hcl'],
    ['infra/prod.tfvars', 'hcl'],
    ['service.proto', 'proto'],
    ['lib/app.ex', 'elixir'],
    ['mix.exs', 'elixir'],
    ['lib/main.dart', 'dart'],
    ['build.sbt', 'scala'],
    ['Main.scala', 'scala'],
    ['Program.cs', 'csharp'],
    ['Program.fs', 'fsharp'],
    ['core.clj', 'clojure'],
    ['model.jl', 'julia'],
    ['script.pl', 'perl'],
    ['deploy.ps1', 'powershell'],
    ['analysis.r', 'r'],
    ['schema.sql', 'sql'],
    ['Info.plist', 'xml'],
    ['App.csproj', 'xml'],
    ['schema.xsd', 'xml'],
    ['Token.sol', 'sol'],
    ['alu.sv', 'systemverilog'],
    ['api.tsp', 'typespec'],
    ['shader.wgsl', 'wgsl'],
    ['main.bicep', 'bicep'],
    ['schema.graphql', 'graphql'],
    ['view.hbs', 'handlebars'],
    ['theme.liquid', 'liquid'],
    ['index.pug', 'pug'],
    ['base.twig', 'twig'],
    ['AppDelegate.m', 'objective-c'],
    ['build.bat', 'bat'],
  ];

  for (const [filePath, expected] of cases) {
    assert.equal(resolveMonacoLanguageId(filePath), expected, `file=${filePath}`);
    assert.equal(
      shikiSet.has(expected),
      false,
      `expected built-in Monaco (no Shiki) for ${filePath}`,
    );
    assert.equal(isBackendLspSupported(filePath), false, `no default backend LSP for ${filePath}`);
  }
});

test('Level 3: resolves curated long-tail Shiki languages with grammar IDs and no default backend LSP', () => {
  const shikiSet = new Set(SHIKI_FALLBACK_LANGUAGES);
  const cases: ReadonlyArray<readonly [string, string, string]> = [
    ['src/main.gleam', 'gleam', 'gleam'],
    ['src/parser.ml', 'ocaml', 'ocaml'],
    ['src/parser.mli', 'ocaml', 'ocaml'],
    ['src/Main.hs', 'haskell', 'haskell'],
    ['src/server.erl', 'erlang', 'erlang'],
    ['src/app.nim', 'nim', 'nim'],
    ['src/app.cr', 'crystal', 'crystal'],
    ['src/main.odin', 'odin', 'odin'],
    ['src/main.d', 'd', 'd'],
    ['sources/coin.move', 'move', 'move'],
    ['src/lib.cairo', 'cairo', 'cairo'],
    ['shaders/frag.glsl', 'glsl', 'glsl'],
    ['shaders/vert.hlsl', 'hlsl', 'hlsl'],
    ['CMakeLists.txt', 'cmake', 'cmake'],
    ['cmake/deps.cmake', 'cmake', 'cmake'],
    ['Justfile', 'just', 'just'],
    ['tasks.just', 'just', 'just'],
    ['schema.cue', 'cue', 'cue'],
    ['config.jsonnet', 'jsonnet', 'jsonnet'],
    ['lib.libsonnet', 'jsonnet', 'jsonnet'],
    ['layout.kdl', 'kdl', 'kdl'],
    ['BUILD', 'starlark', 'python'],
    ['BUILD.bazel', 'starlark', 'python'],
    ['WORKSPACE', 'starlark', 'python'],
    ['rules/defs.bzl', 'starlark', 'python'],
    ['Jenkinsfile', 'groovy', 'groovy'],
    ['build.gradle', 'groovy', 'groovy'],
    ['config.fish', 'fish', 'fish'],
    ['env.nu', 'nushell', 'nushell'],
    ['paper.typ', 'typst', 'typst'],
    ['paper.tex', 'latex', 'latex'],
    ['refs.bib', 'bibtex', 'bibtex'],
    ['changes.diff', 'diff', 'diff'],
    ['fix.patch', 'diff', 'diff'],
    ['data.csv', 'csv', 'csv'],
    ['requests.http', 'http', 'http'],
    ['diagram.mmd', 'mermaid', 'mermaid'],
  ];

  for (const [filePath, expectedMonaco, expectedGrammar] of cases) {
    assert.equal(resolveMonacoLanguageId(filePath), expectedMonaco, `file=${filePath}`);
    assert.equal(shikiSet.has(expectedMonaco), true, `expected shikiFallback for ${filePath}`);
    assert.equal(resolveShikiGrammarId(expectedMonaco), expectedGrammar, `grammar for ${filePath}`);
    assert.equal(isBackendLspSupported(filePath), false, `no default backend LSP for ${filePath}`);
  }
});

test('Level 4: resolves shebang first lines and degrades unknown files to plaintext', () => {
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env python3\nprint(1)'), 'python');
  assert.equal(resolveShebangLanguageId('#!/bin/bash'), 'shell');
  assert.equal(resolveShebangLanguageId('#!/bin/sh -eu'), 'shell');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env zsh'), 'shell');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env fish'), 'fish');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env node'), 'javascript');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env -S deno run'), 'typescript');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env tsx'), 'typescript');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env bun'), 'typescript');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env ruby'), 'ruby');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env perl'), 'perl');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env php'), 'php');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env lua'), 'lua');
  assert.equal(resolveShebangLanguageId('#!/usr/bin/env elixir'), 'elixir');
  assert.equal(resolveShebangLanguageId('not a shebang'), null);
  assert.equal(resolveShebangLanguageId(`#!${'a'.repeat(200)} python3`), null);

  assert.equal(resolveMonacoLanguageId('notes.unknownext'), 'plaintext');
  assert.equal(isBackendLspSupported('notes.unknownext'), false);
});

test('Level 0 fileAssociations and DynamicLspLanguageRule priority', () => {
  const dynamicRules: readonly DynamicLspLanguageRule[] = [
    {
      languageId: 'terraform',
      languageIdByExtension: { '.tfvars': 'terraform-vars' },
      extensions: ['.tf', '.tfvars'],
      filenames: [],
    },
    {
      languageId: 'mydsl',
      extensions: ['.mydsl'],
      filenames: ['MyDslfile'],
    },
  ];

  // Static Monaco built-in 'hcl' wins over dynamic rule's 'terraform' for syntax highlighting
  assert.equal(resolveMonacoLanguageId('infra/main.tf', undefined, { dynamicRules }), 'hcl');
  // Unknown private extension falls back to dynamic rule's languageId
  assert.equal(resolveMonacoLanguageId('rules/demo.mydsl', undefined, { dynamicRules }), 'mydsl');
  assert.equal(resolveMonacoLanguageId('MyDslfile', undefined, { dynamicRules }), 'mydsl');

  // Backend LSP resolution honors dynamic rules and languageIdByExtension
  assert.equal(resolveLspLanguageId('infra/main.tf', dynamicRules), 'terraform');
  assert.equal(resolveLspLanguageId('infra/prod.tfvars', dynamicRules), 'terraform-vars');
  assert.equal(resolveLspLanguageId('rules/demo.mydsl', dynamicRules), 'mydsl');
  assert.equal(isBackendLspSupported('infra/main.tf', undefined, dynamicRules), true);
  assert.equal(isBackendLspSupported('rules/demo.mydsl', undefined, dynamicRules), true);

  // Level 0 fileAssociations overrides path detection
  assert.equal(
    resolveMonacoLanguageId('custom/site.conf', undefined, {
      fileAssociations: { '*.conf': 'nginx' },
    }),
    'nginx',
  );
  assert.equal(
    resolveMonacoLanguageId('foo/MySpecialFile', undefined, {
      fileAssociations: { MySpecialFile: 'yaml' },
    }),
    'yaml',
  );
});
