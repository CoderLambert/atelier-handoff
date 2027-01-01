/**
 * @file 验证共享工具详情的参数格式化、回执摘要与静态渲染回退。
 * @implementation 使用本地 ToolCall 和 SSR 验证工具回退、Codex 子任务活动识别和多文件差异。
 * @updated 2027-01-01T20:36:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolCall } from '@shared/types';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ToolDetail, ToolDetailBody, toolCallSummary as rendererSummary } from '../detail';
import {
  splitCommandForDisplay,
  toolCallSummary,
  toolDisplayStatus,
  toolInputView,
  toolOutputMessage,
  toolOutputPresentation,
  toolOutputView,
} from '../detail-format';
function tool(patch: Partial<ToolCall> & { command?: string } = {}): ToolCall {
  return {
    id: 'tool-fixture',
    runId: 'run-fixture',
    sessionId: 'session-fixture',
    name: 'Bash',
    inputSummary: JSON.stringify({ command: 'printf fixture', description: '打印测试内容' }),
    status: 'succeeded',
    output: JSON.stringify({ stdout: 'fixture\n', stderr: '', interrupted: false }),
    startedAt: '2026-11-22T10:00:00.000Z',
    endedAt: '2026-11-22T10:00:01.000Z',
    ...patch,
  };
}

test('renderer public exports load in Node without importing CSS and the body renders without an outer disclosure', () => {
  const value = tool();
  assert.equal(typeof ToolDetail, 'function');
  assert.equal(rendererSummary(value), toolCallSummary(value));
  const markup = renderToStaticMarkup(
    createElement(ToolDetailBody, { tool: value, automaticallyApproved: false }),
  );
  assert.doesNotMatch(markup, /<details/u);
  assert.match(markup, /tool-detail__sh-command/u);
  assert.match(markup.replace(/<[^>]+>/gu, ''), /printf fixture/u);
  assert.match(markup, /stdout/u);
});

test('tool summary uses the recorded command ahead of JSON input, preserves multiline command in details, and identifies other tools', () => {
  const command = 'printf first\nnode -e "console.log(\'second\')"';
  const value = tool({
    command,
    inputSummary: JSON.stringify({
      command: 'old command',
      description: '打印内容',
      timeout: 1000,
    }),
  });
  assert.equal(toolCallSummary(value), 'Bash · printf first node -e "console.log(\'second\')"');
  assert.equal(toolInputView(value).command, command);
  assert.equal(toolInputView(value).explanation, '打印内容');
  assert.equal(toolInputView(value).parameters, '{\n  "timeout": 1000\n}');
  assert.equal(
    toolCallSummary(
      tool({ name: 'Read', inputSummary: '{"file_path":"/fixture/source.ts","limit":20}' }),
    ),
    'Read · /fixture/source.ts',
  );
  assert.equal(
    toolCallSummary(tool({ name: 'mcp__atelier__weather_lookup', inputSummary: '' })),
    'weather_lookup',
  );
});

test('HTTP URL targets decode readable text once while preserving reserved escapes and original parameters', () => {
  const url =
    'https://example.test/%E4%B8%AD%E6%96%87?q=%E6%B5%8B%E8%AF%95%2F%3F%23%26%3D%2B&nested=%250A';
  const inputSummary = JSON.stringify({ url, timeout: 1000 });
  const value = tool({ name: 'WebFetch', inputSummary });
  const view = toolInputView(value);
  assert.equal(view.target, 'https://example.test/中文?q=测试%2F%3F%23%26%3D%2B&nested=%0A');
  assert.equal(toolCallSummary(value), `WebFetch · ${view.target}`);
  assert.equal(view.parameters, JSON.stringify({ url, timeout: 1000 }, null, 2));
  assert.equal(value.inputSummary, inputSummary);
  assert.equal(
    toolInputView(
      tool({
        name: 'WebFetch',
        inputSummary: JSON.stringify({ url: `HTTP://example.test/${'%E4%B8%AD'.repeat(60)}` }),
      }),
    ).target,
    `HTTP://example.test/${'中'.repeat(60)}`,
  );
});

test('non-HTTP targets and malformed URLs stay encoded, including commands containing a URL', () => {
  for (const target of [
    '/fixture/%E4%B8%AD.txt',
    'fixture/%E4%B8%AD',
    '//example.test/%E4%B8%AD',
    'ftp://example.test/%E4%B8%AD',
    'javascript:alert("%E4%B8%AD")',
    'curl https://example.test/%E4%B8%AD',
    'https://',
    'https://[invalid]/%E4%B8%AD',
    'https://example.test/%E4%B8%AD%',
    'https://example.test/%E4%B8%AD%GG',
    'https://example.test/%E4%B8%AD%E0%A4',
  ]) {
    assert.equal(
      toolInputView(tool({ name: 'WebFetch', inputSummary: JSON.stringify({ url: target }) }))
        .target,
      target,
    );
  }
  const command = 'https://example.test/%E4%B8%AD%0A';
  for (const name of ['Bash', 'mcp__atelier__run_command']) {
    const view = toolInputView(tool({ name, inputSummary: JSON.stringify({ command }) }));
    assert.equal(view.command, command);
    assert.equal(view.target, command);
  }
});

test('decoded URL controls and line separators remain escaped in single-line summaries', () => {
  const escapes = '%00%01%09%0A%0D%1B%7F%C2%85%E2%80%A8%E2%80%A9%E2%80%AE%E2%80%8B';
  const url = `https://example.test/%E4%B8%AD${escapes}/tail`;
  const value = tool({ name: 'WebFetch', inputSummary: JSON.stringify({ url }) });
  assert.equal(toolInputView(value).target, `https://example.test/中${escapes}/tail`);
  assert.doesNotMatch(toolCallSummary(value), /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
});

const semicolonCommand = String.raw`printf 'first;\n'; export SAMPLE=$(printf x; printf y); printf '%s\n' "$SAMPLE"`;

test('shell display breaks between top-level statements and preserves source characters', () => {
  const lines = splitCommandForDisplay(semicolonCommand);
  assert.deepEqual(lines, [
    String.raw`printf 'first;\n'; `,
    'export SAMPLE=$(printf x; printf y); ',
    String.raw`printf '%s\n' "$SAMPLE"`,
  ]);
  assert.equal(lines.join(''), semicolonCommand);
  const escaped = String.raw`printf a\;b; printf $'it\'s; OK'; echo done;`;
  assert.equal(splitCommandForDisplay(escaped).length, 3);
  assert.equal(splitCommandForDisplay(escaped).join(''), escaped);
});

test('shell display preserves multiline or ambiguous shell sources as written', () => {
  for (const command of [
    'printf first; printf second\nprintf third',
    'cat <<EOF; echo done',
    'echo a; echo b # c; echo d',
    'echo a; echo "$(printf x; printf y)"',
    'case x in x) echo y;; esac',
    "echo a; printf 'unfinished; tail",
  ]) {
    assert.deepEqual(splitCommandForDisplay(command), [command]);
  }
});

test('truncated or non-JSON historical input is kept verbatim without claiming a recovered command', () => {
  const fragment = '{"command":"printf ' + 'x'.repeat(3980);
  const view = toolInputView(tool({ inputSummary: fragment }));
  assert.equal(view.command, undefined);
  assert.equal(view.parameters, fragment);
  assert.equal(view.rawInput, true);
  assert.ok(view.target.includes('printf'));
  assert.ok(view.target.length <= 180);
  const preserved = toolInputView(tool({ command: 'printf complete', inputSummary: fragment }));
  assert.equal(preserved.command, 'printf complete');
  assert.equal(preserved.parameters, fragment);
  assert.equal(
    toolInputView(tool({ inputSummary: 'printf old-history' })).command,
    'printf old-history',
  );
  assert.equal(
    toolInputView(tool({ inputSummary: '"printf string-history"' })).command,
    'printf string-history',
  );
});

test('successful Read image previews suppress encoded output even for an incomplete receipt', () => {
  const image = tool({
    name: 'Read',
    status: 'succeeded',
    output: '{"type":"image","file":{"base64":"' + 'A'.repeat(32000),
    outputTruncated: true,
  });
  assert.deepEqual(toolOutputView(image), { image: true, sections: [], truncated: false });
  assert.equal(toolDisplayStatus(image, toolOutputView(image)), 'succeeded');
  assert.equal(toolOutputView({ ...image, name: 'Bash' }).image, undefined);
  assert.equal(toolOutputView({ ...image, status: 'failed' }).image, undefined);
});

test('native Bash receipt keeps streams separate and does not infer an exit code from success or output text', () => {
  const value = tool({
    output: JSON.stringify({ stdout: 'exit code 7\n', stderr: 'warning\n', interrupted: false }),
  });
  assert.deepEqual(toolOutputView(value), {
    sections: [
      { label: 'stdout', text: 'exit code 7\n' },
      { label: 'stderr', text: 'warning\n' },
    ],
    exitCode: undefined,
    interrupted: false,
    backgroundTaskId: undefined,
    truncated: false,
  });
  assert.equal(toolDisplayStatus(value, toolOutputView(value)), 'succeeded');
  for (const key of ['exitCode', 'exit_code', 'code']) {
    const coded = tool({
      output: JSON.stringify({ stdout: '', stderr: 'failed', interrupted: false, [key]: 2 }),
    });
    assert.equal(toolOutputView(coded).exitCode, 2);
    assert.equal(toolDisplayStatus(coded, toolOutputView(coded)), 'failed');
  }
});

test('native interruption and background acknowledgment remain distinct from completed empty output', () => {
  const interrupted = tool({
    output: JSON.stringify({ stdout: '', stderr: '', interrupted: true }),
  });
  assert.equal(toolDisplayStatus(interrupted, toolOutputView(interrupted)), 'interrupted');
  assert.equal(toolOutputMessage(interrupted, toolOutputView(interrupted)), '命令已中断。');
  const background = tool({
    output: JSON.stringify({
      stdout: '',
      stderr: '',
      interrupted: false,
      backgroundTaskId: 'task-fixture',
    }),
  });
  assert.equal(toolDisplayStatus(background, toolOutputView(background)), 'running');
  assert.match(
    toolOutputMessage(background, toolOutputView(background)) ?? '',
    /后台.*等待最终回执/u,
  );
  const empty = tool({ output: JSON.stringify({ stdout: '', stderr: '', interrupted: false }) });
  assert.equal(toolOutputMessage(empty, toolOutputView(empty)), '（无输出）');
  const canceled = tool({ status: 'canceled', output: '' });
  assert.match(toolOutputMessage(canceled, toolOutputView(canceled)) ?? '', /已取消/u);
});

test('Bash task lifecycle shows background work and missing receipts without changing known exits', () => {
  const execution = {
    controllable: true,
    lastObservedAt: '2026-11-25T22:05:00+08:00',
  };
  const background = tool({
    status: 'running',
    endedAt: null,
    bashExecution: { ...execution, phase: 'background' },
  });
  assert.equal(toolDisplayStatus(background, toolOutputView(background)), 'background');
  assert.match(toolOutputMessage(background, toolOutputView(background)) ?? '', /后台/u);
  const interrupted = tool({
    status: 'canceled',
    bashExecution: { ...execution, phase: 'unknown', controllable: false },
  });
  assert.equal(toolDisplayStatus(interrupted, toolOutputView(interrupted)), 'unknown');
  const failed = tool({
    status: 'failed',
    bashExecution: { ...execution, phase: 'background', controllable: false },
  });
  assert.equal(toolDisplayStatus(failed, toolOutputView(failed)), 'failed');
});

test('controlled command success and failure use actual merged-output receipts and available code', () => {
  const value = tool({
    name: 'mcp__atelier__run_command',
    inputSummary: '{"command":"printf fixture","reason":"验证命令"}',
    output: '{"output":"fixture\\n","code":0,"truncated":false}',
  });
  assert.equal(toolInputView(value).explanation, '验证命令');
  assert.equal(toolCallSummary(value), 'run_command · printf fixture');
  assert.deepEqual(toolOutputView(value), {
    sections: [{ label: 'stdout / stderr（合并）', text: 'fixture\n' }],
    exitCode: 0,
    truncated: false,
  });
  const failure = tool({
    name: 'run_command',
    status: 'failed',
    output: '命令退出 7\nfixture error',
  });
  assert.equal(toolOutputView(failure).exitCode, 7);
  assert.equal(toolOutputView(failure).sections[0]?.text, failure.output);
  assert.equal(
    toolOutputView(tool({ ...failure, output: '命令退出 null\nterminated' })).exitCode,
    null,
  );
  assert.equal(
    toolOutputView(tool({ ...failure, output: 'unrecognized exit 7' })).exitCode,
    undefined,
  );
});

test('waiting, denied, failed and empty outputs have explicit states without inventing a receipt', () => {
  for (const status of [
    'running',
    'awaiting_permission',
    'succeeded',
    'failed',
    'denied',
    'canceled',
  ] as const) {
    const value = tool({ status, output: '', endedAt: null });
    const view = toolOutputView(value);
    assert.equal(view.sections.length, 0);
    assert.equal(view.exitCode, undefined);
    assert.ok(toolOutputMessage(value, view));
    if (status === 'running' || status === 'awaiting_permission')
      assert.match(toolOutputMessage(value, view) ?? '', /回执/u);
  }
});

test('unknown or malformed receipts and arbitrary JSON remain readable lossless text', () => {
  for (const output of [
    'not JSON <script>alert(1)</script>',
    '{"stdout":"truncated',
    'null',
    'false',
    '0',
  ]) {
    assert.equal(toolOutputView(tool({ output })).sections[0]?.text, output);
  }
  const value = tool({
    name: 'Read',
    inputSummary: '{"file_path":"/fixture/file","offset":4}',
    output: '{"data":{"lines":["one","two"]}}',
  });
  assert.match(toolInputView(value).parameters, /\n  "offset": 4/u);
  assert.match(toolOutputView(value).sections[0]?.text ?? '', /\n  "data":/u);
  const unknown = tool({
    output:
      '{"stdout":"ok","stderr":"","interrupted":false,"persistedOutputPath":"/fixture/output.txt","returnCodeInterpretation":"matched"}',
  });
  assert.match(toolOutputView(unknown).sections[2]?.text ?? '', /persistedOutputPath/u);
});

test('invalid receipt fields and non-string explanations stay visible in the text fallback', () => {
  const value = tool({
    output:
      '{"stdout":"ok","stderr":"","interrupted":"unknown","exitCode":"invalid","backgroundTaskId":12}',
  });
  const view = toolOutputView(value);
  assert.equal(view.exitCode, undefined);
  assert.equal(view.interrupted, undefined);
  assert.match(view.sections[2]?.text ?? '', /"exitCode": "invalid"/u);
  assert.match(view.sections[2]?.text ?? '', /"interrupted": "unknown"/u);
  const command = tool({
    name: 'run_command',
    output: '{"output":"ok","code":"invalid","truncated":false}',
  });
  assert.match(toolOutputView(command).sections[0]?.text ?? '', /"code": "invalid"/u);
  assert.match(
    toolInputView(
      tool({ inputSummary: '{"command":"printf fixture","description":{"hint":"preserved"}}' }),
    ).parameters,
    /preserved/u,
  );
});

test('executor and stored-preview truncation are reported without mislabeling partial output as empty', () => {
  const executor = tool({ name: 'run_command', output: '{"output":"","code":0,"truncated":true}' });
  assert.equal(toolOutputView(executor).truncated, true);
  assert.equal(toolOutputMessage(executor, toolOutputView(executor)), undefined);
  const stored = tool({ output: '{"stdout":"cut', outputTruncated: true, outputLength: 80000 });
  assert.equal(toolOutputView(stored).truncated, true);
  assert.equal(toolOutputView(stored).sections[0]?.text, stored.output);
});

test('Bash log actions and byte counts reflect the saved scope while historical output keeps its labels', () => {
  const receipt = JSON.stringify({ stdout: '中🙂', stderr: '', interrupted: false });
  const bytes = Buffer.byteLength('中🙂', 'utf8');
  const complete = tool({ output: receipt, bashLog: { status: 'complete', bytes } });
  assert.equal(bytes, 7);
  assert.match(toolOutputPresentation(complete).scope ?? '', /7 字节（UTF-8）/u);
  assert.equal(toolOutputPresentation(complete).actionLabel, '查看完整日志');
  const partial = tool({
    output: receipt,
    bashLog: { status: 'partial', bytes, sourceBytes: 100 },
  });
  const presentation = toolOutputPresentation(partial);
  assert.equal(presentation.actionLabel, '查看已保存日志');
  assert.equal(presentation.downloadLabel, '下载已保存内容');
  assert.equal(presentation.downloadName, 'bash-log-saved.txt');
  assert.match(presentation.scope ?? '', /已保存 7 字节 \/ 原日志 100 字节/u);
  for (const status of ['partial', 'unavailable', 'receipt-only'] as const) {
    const value = tool({ output: 'SDK error preview', bashLog: { status } });
    const view = toolOutputPresentation(value);
    assert.doesNotMatch(view.title + view.actionLabel + view.downloadLabel, /完整/u);
    assert.ok(view.scope);
    const markup = renderToStaticMarkup(
      createElement(ToolDetailBody, {
        tool: value,
        automaticallyApproved: false,
        onOutput() {},
      }),
    );
    assert.match(markup, /SDK 回执预览/u);
    assert.match(markup, /SDK error preview/u);
    assert.ok(markup.includes(view.actionLabel));
    assert.doesNotMatch(markup, /查看完整|下载完整/u);
  }
  const legacy = toolOutputPresentation(tool());
  assert.equal(legacy.title, '完整工具输出');
  assert.equal(legacy.actionLabel, '查看完整输出');
  assert.equal(legacy.downloadName, 'tool-output.txt');
});

test('Codex shell output stays literal and does not grant Bash controls', () => {
  const output = '{"stdout":"opaque","stderr":"raw","exitCode":2}';
  const value = tool({
    name: 'commandExecution',
    inputSummary: JSON.stringify({ native: 'codex', summary: 'echo test' }),
    output,
  });
  assert.equal(toolInputView(value).command, 'echo test');
  assert.equal(toolOutputView(value).sections[0]?.text, output);
  assert.equal(toolOutputView(value).exitCode, undefined);
  assert.equal(toolDisplayStatus(value, toolOutputView(value)), 'succeeded');
  const markup = renderToStaticMarkup(
    createElement(ToolDetailBody, { tool: value, automaticallyApproved: false }),
  );
  assert.doesNotMatch(markup, /tool-detail__result|<button/);
  for (const invalid of [
    { ...value, name: 'mcp__atelier__commandExecution' },
    { ...value, inputSummary: '{"summary":"cmd"}' },
    { ...value, inputSummary: '{"native":"codex","summary":123}' },
    { ...value, inputSummary: '{"native":"codex","summary":"cmd","other":"evidence"}' },
  ])
    assert.equal(toolInputView(invalid).codex, undefined);
});

test('only native file changes render a multi-file patch and malformed diffs fall back to text', () => {
  const output =
    '--- a\n+++ a\n@@ -1 +1 @@\n-before\n+after\n--- /dev/null\n+++ b\n@@ -0,0 +1 @@\n+added\n';
  const value = tool({
    name: 'fileChange',
    inputSummary: '{"native":"codex","summary":"a, b"}',
    output,
  });
  const render = (item: ToolCall) =>
    renderToStaticMarkup(
      createElement(ToolDetailBody, { tool: item, automaticallyApproved: false }),
    );
  assert.equal(render(value).match(/<table/g)?.length, 2);
  for (const other of [
    { ...value, outputTruncated: true },
    { ...value, output: 'could not write file' },
    { ...value, output: output + '…' },
    { ...value, inputSummary: '{}' },
    { ...value, name: 'webSearch' },
    { ...value, name: 'mcpToolCall' },
  ]) {
    const markup = render(other);
    assert.doesNotMatch(markup, /<table/);
    assert.ok(markup.includes(other.output));
  }
});

test('Codex child activity keeps its reported phase and requires the native marker', () => {
  const child = tool({
    name: 'subAgentActivity',
    inputSummary: JSON.stringify({ native: 'codex', summary: 'started' }),
    output: '',
  });
  const input = toolInputView(child);
  assert.equal(input.codex, true);
  assert.equal(input.target, 'started');
  assert.match(input.name, /Codex/);
  assert.equal(
    toolInputView({ ...child, inputSummary: '{"summary":"started"}' }).name,
    'subAgentActivity',
  );
});
