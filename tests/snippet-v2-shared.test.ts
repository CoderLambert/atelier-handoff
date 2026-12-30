/**
 * @file 验证 Snippet Schema v2、TextMate 变量派生、O(N) 诊断引擎、VS Code JSONC 双向转换与内置多语言片段包。
 * @implementation 覆盖向后兼容、XOR path/snippets 校验、JS 模板 ${expr} 漏转义 error、Nginx $host warning、Transform ReDoS 拦截、JSONC 解析与 5 套内置多语言包完整性。
 * @updated 2026-12-30T14:15:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILTIN_SNIPPET_PACKS,
  diagnoseSnippetItem,
  diagnoseSnippetPack,
  escapeSelectionForSnippetBody,
  exportToVsCodeSnippets,
  extractSnippetVariables,
  importVsCodeSnippets,
  pluginSnippetItemSchema,
  pluginSnippetPackContributionSchema,
  snippetPackFileSchema,
  TEXTMATE_STANDARD_VARIABLES,
  validatePluginEditorExtensions,
} from '#shared/editor-extensions/index.js';

test('Schema v2 validates inline and path-based snippet-pack contributions while enforcing XOR', () => {
  const inlineResult = validatePluginEditorExtensions('demo.inline', 'sandboxed', [
    {
      id: 'react-pack',
      kind: 'snippet-pack',
      name: 'React Pack',
      languages: ['typescriptreact'],
      snippets: [
        {
          id: 'react.use-state',
          prefix: ['usestate', 'us'],
          body: 'const [${1:state}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:null});$0',
          detail: 'React useState',
          whenToUse: 'Declare local React component state.',
          tags: ['hooks', 'state'],
          isFileTemplate: false,
          supportsSurround: false,
          variableDescriptions: { '1': 'State variable name' },
          source: { origin: 'builtin', updatedAt: '2026-12-30T00:00:00.000Z' },
        },
      ],
    },
  ]);
  assert.equal(inlineResult.accepted.length, 1);
  assert.equal(inlineResult.rejected.length, 0);

  const pathResult = validatePluginEditorExtensions('demo.external', 'sandboxed', [
    {
      id: 'nginx-pack',
      kind: 'snippet-pack',
      name: 'Nginx Pack',
      languages: ['nginx'],
      path: './snippets/nginx.json',
      lazyLoad: true,
    },
  ]);
  assert.equal(pathResult.accepted.length, 1);
  assert.equal(pathResult.rejected.length, 0);

  // Rejects path traversal
  const badPath = pluginSnippetPackContributionSchema.safeParse({
    id: 'evil-pack',
    kind: 'snippet-pack',
    name: 'Evil',
    languages: ['nginx'],
    path: './snippets/../../etc/passwd.json',
  });
  assert.equal(badPath.success, false);

  // Rejects specifying both path and snippets
  const bothXor = pluginSnippetPackContributionSchema.safeParse({
    id: 'both-pack',
    kind: 'snippet-pack',
    name: 'Both',
    languages: ['typescript'],
    path: './snippets/ts.json',
    snippets: [{ prefix: 'a', body: 'b' }],
  });
  assert.equal(bothXor.success, false);

  // Rejects prefix containing whitespace
  const wsPrefix = pluginSnippetItemSchema.safeParse({
    prefix: 'bad prefix',
    body: 'const a = 1;',
  });
  assert.equal(wsPrefix.success, false);

  // Rejects unknown fields (z.strictObject)
  const extraField = snippetPackFileSchema.safeParse({
    schemaVersion: 2,
    id: 'custom',
    name: 'Custom',
    languages: ['typescript'],
    snippets: [],
    unexpectedKey: true,
  });
  assert.equal(extraField.success, false);
});

test('extractSnippetVariables derives tabstops, choices, and transforms directly from body', () => {
  assert.ok(TEXTMATE_STANDARD_VARIABLES.size >= 35);
  assert.ok(TEXTMATE_STANDARD_VARIABLES.has('TM_SELECTED_TEXT'));
  assert.ok(TEXTMATE_STANDARD_VARIABLES.has('TM_FILENAME_BASE'));
  assert.ok(TEXTMATE_STANDARD_VARIABLES.has('CLIPBOARD'));
  assert.ok(TEXTMATE_STANDARD_VARIABLES.has('UUID'));

  const vars = extractSnippetVariables(
    'const [${1:state}, set${1/(.*)/${1:/capitalize}/}] = useState<${2|string,number,boolean|}>(${3:null});$0',
  );
  assert.equal(vars.length, 3);
  assert.deepEqual(vars[0], {
    index: 1,
    defaultValue: 'state',
    hasTransform: true,
  });
  assert.deepEqual(vars[1], {
    index: 2,
    choices: ['string', 'number', 'boolean'],
    hasTransform: false,
  });
  assert.deepEqual(vars[2], {
    index: 3,
    defaultValue: 'null',
    hasTransform: false,
  });
});

test('O(N) diagnostics detect unescaped JS template ${expr}, bare Nginx $host, ReDoS regex, missing surround var, and scope mismatch', () => {
  // 1. Unescaped JS template ${response.status} -> error + autoFixBody
  const jsDiag = diagnoseSnippetItem(
    {
      id: 'api.bad-template',
      prefix: 'badfetch',
      body: 'throw new Error(`HTTP ${response.status}`);',
    },
    ['typescript'],
  );
  const templateErr = jsDiag.find((d) => d.code === 'INVALID_PLACEHOLDER_SYNTAX');
  assert.ok(templateErr);
  assert.equal(templateErr.severity, 'error');
  assert.equal(templateErr.autoFixBody, 'throw new Error(`HTTP \\${response.status}`);');

  // 2. Bare Nginx $host -> warning + autoFixBody
  const ngxDiag = diagnoseSnippetItem(
    {
      id: 'ngx.raw-host',
      prefix: 'ngxraw',
      body: 'proxy_set_header Host $host;\nproxy_set_header X-Real-IP $remote_addr;',
    },
    ['nginx'],
  );
  const dollarWarn = ngxDiag.find((d) => d.code === 'UNESCAPED_DOLLAR_RISK');
  assert.ok(dollarWarn);
  assert.equal(dollarWarn.severity, 'warning');
  assert.ok(dollarWarn.autoFixBody?.includes('\\$host'));
  assert.ok(dollarWarn.autoFixBody?.includes('\\$remote_addr'));

  // 3. Nested quantifier ReDoS transform regex -> error
  const redosDiag = diagnoseSnippetItem(
    {
      id: 'bad.redos',
      prefix: 'redos',
      body: '${1/(a+)+/$1/g}',
    },
    ['typescript'],
  );
  assert.ok(redosDiag.some((d) => d.code === 'UNSAFE_TRANSFORM_REGEX' && d.severity === 'error'));

  // 4. supportsSurround without $TM_SELECTED_TEXT -> error
  const surroundDiag = diagnoseSnippetItem(
    {
      id: 'bad.surround',
      prefix: 'wrap',
      body: 'try {\n  $0\n} catch (e) {}',
      supportsSurround: true,
    },
    ['typescript'],
  );
  assert.ok(surroundDiag.some((d) => d.code === 'MISSING_SURROUND_VAR' && d.severity === 'error'));

  // 5. Empty effective scope -> error
  const scopeDiag = diagnoseSnippetItem(
    {
      id: 'bad.scope',
      prefix: 'wronglang',
      body: 'print(1)',
      scope: ['python'],
    },
    ['typescript'],
  );
  assert.ok(scopeDiag.some((d) => d.code === 'EMPTY_EFFECTIVE_SCOPE' && d.severity === 'error'));

  // 6. Cross-pack PREFIX_CONFLICT warning
  const packDiag = diagnoseSnippetPack(
    {
      id: 'team-api',
      languages: ['typescript'],
      snippets: [{ id: 'team.req', prefix: 'fetchapi', body: 'fetch($1)' }],
    },
    [
      {
        packId: 'http-client',
        layer: 'builtin',
        languages: ['typescript'],
        snippets: [{ id: 'http.fetch', prefix: 'fetchapi' }],
      },
    ],
  );
  assert.ok(packDiag.some((d) => d.code === 'PREFIX_CONFLICT' && d.severity === 'warning'));
});

test('VS Code JSONC codec imports comments/trailing commas, normalizes scopes, exports cleanly, and escapes raw selections', () => {
  const rawJsonc = `{
    // Team React snippets
    "Log Value": {
      "prefix": ["clg", "log"],
      "scope": "ts, tsx, javascript",
      "body": [
        "console.log('$1', $1);$0",
      ],
      "description": "Log a labeled value",
    },
    /* Nginx proxy block */
    "Nginx Proxy": {
      "prefix": "ngx-p",
      "body": "proxy_set_header Host $host;",
    },
  }`;

  const imported = importVsCodeSnippets(rawJsonc, {
    packId: 'imported-pack',
    name: 'Imported Pack',
    defaultLanguages: ['nginx'],
  });
  assert.equal(imported.pack.snippets.length, 2);
  assert.deepEqual(imported.pack.snippets[0]?.scope, [
    'typescript',
    'typescriptreact',
    'javascript',
  ]);
  assert.equal(imported.pack.snippets[0]?.source?.origin, 'vscode-import');

  const exported = exportToVsCodeSnippets(imported.pack);
  const reparsed = JSON.parse(exported) as Record<string, { prefix: string | string[] }>;
  assert.ok(Object.keys(reparsed).length === 2);

  const escaped = escapeSelectionForSnippetBody('const url = `${host}/a\\b`;');
  assert.equal(escaped, 'const url = `\\${host\\}/a\\\\b`;');
});

test('All 6 builtin snippet packs have stable unique IDs and zero error-level diagnostics', () => {
  assert.equal(BUILTIN_SNIPPET_PACKS.length, 6);
  assert.ok(BUILTIN_SNIPPET_PACKS.some((pack) => pack.id === 'markdown-snippets'));
  const ids = new Set<string>();
  for (const pack of BUILTIN_SNIPPET_PACKS) {
    assert.ok(pack.snippets.length >= 2, `Expected >=2 snippets in ${pack.id}`);
    const parsed = snippetPackFileSchema.safeParse(pack);
    assert.equal(parsed.success, true, `Pack ${pack.id} failed schema validation`);
    for (const snip of pack.snippets) {
      assert.ok(snip.id, `Missing stable id in ${pack.id}`);
      assert.equal(ids.has(snip.id), false, `Duplicate builtin snippet id: ${snip.id}`);
      ids.add(snip.id);
    }
    const diags = diagnoseSnippetPack(pack, []);
    const errors = diags.filter((d) => d.severity === 'error');
    assert.deepEqual(
      errors,
      [],
      `Unexpected errors in builtin pack ${pack.id}: ${JSON.stringify(errors)}`,
    );
  }
});
