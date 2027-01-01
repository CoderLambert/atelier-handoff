/**
 * @file 验证对话 Markdown 链接解析对网页地址、相对文件路径、行号锚点与安全边界的处理。
 * @implementation 覆盖带 :line[:column] 和 #Lline 锚点的项目内路径、项目内绝对路径归一化，以及越界路径、.git 与非法协议的拦截。
 * @updated 2027-01-01T18:28:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseChatMarkdownLinkTarget } from '../markdown-link-target';

test('parseChatMarkdownLinkTarget routes http/https URLs as web targets', () => {
  assert.deepEqual(parseChatMarkdownLinkTarget('https://example.com/docs'), {
    kind: 'web',
    url: 'https://example.com/docs',
  });
  assert.deepEqual(parseChatMarkdownLinkTarget('http://user:pass@example.com'), {
    kind: 'web',
    url: 'http://user:pass@example.com',
  });
});

test('parseChatMarkdownLinkTarget parses workspace-relative file links with line and column', () => {
  assert.deepEqual(parseChatMarkdownLinkTarget('.claude/agents/plane-task-sync.md:1'), {
    kind: 'file',
    path: '.claude/agents/plane-task-sync.md',
    line: 1,
  });
  assert.deepEqual(parseChatMarkdownLinkTarget('./docs/task-routing-and-plane.md#L10-L20'), {
    kind: 'file',
    path: 'docs/task-routing-and-plane.md',
    line: 10,
  });
  assert.deepEqual(parseChatMarkdownLinkTarget('src/app/main.ts:42:5'), {
    kind: 'file',
    path: 'src/app/main.ts',
    line: 42,
    column: 5,
  });
  assert.deepEqual(parseChatMarkdownLinkTarget('docs/my%20guide.md#L8C3'), {
    kind: 'file',
    path: 'docs/my guide.md',
    line: 8,
    column: 3,
  });
  assert.deepEqual(parseChatMarkdownLinkTarget('docs/task-routing-and-plane.md#section-1'), {
    kind: 'file',
    path: 'docs/task-routing-and-plane.md',
  });
  assert.deepEqual(parseChatMarkdownLinkTarget('AGENTS.md:15'), {
    kind: 'file',
    path: 'AGENTS.md',
    line: 15,
  });
});

test('parseChatMarkdownLinkTarget normalizes in-project absolute paths and rejects escapes', () => {
  const projectPath = '/home/lambert/lambert-workspace/atelier-handoff';
  assert.deepEqual(
    parseChatMarkdownLinkTarget(
      `${projectPath}/.claude/agents/plane-task-sync.md:12:4`,
      projectPath,
    ),
    {
      kind: 'file',
      path: '.claude/agents/plane-task-sync.md',
      line: 12,
      column: 4,
    },
  );
  assert.equal(parseChatMarkdownLinkTarget('/etc/passwd', projectPath).kind, 'invalid');
  assert.equal(
    parseChatMarkdownLinkTarget(`${projectPath}-other/a.md`, projectPath).kind,
    'invalid',
  );
  assert.equal(parseChatMarkdownLinkTarget('../secret.md:1', projectPath).kind, 'invalid');
  assert.equal(parseChatMarkdownLinkTarget('.git/config', projectPath).kind, 'invalid');
  assert.equal(parseChatMarkdownLinkTarget('file:///etc/passwd', projectPath).kind, 'invalid');
  assert.equal(parseChatMarkdownLinkTarget('javascript:alert(1)', projectPath).kind, 'invalid');
});
