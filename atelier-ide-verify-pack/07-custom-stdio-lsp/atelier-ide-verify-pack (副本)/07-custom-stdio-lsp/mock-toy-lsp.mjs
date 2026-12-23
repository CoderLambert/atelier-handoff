#!/usr/bin/env node
/**
 * 零依赖标准 JSON-RPC 2.0 stdio LSP 服务（供 Atelier IDE 自定义 LSP 端到端验收）。
 * 支持能力：
 *  - initialize / shutdown / exit
 *  - textDocument/didOpen & didChange -> 实时推送 publishDiagnostics（检测 ERROR / TODO）
 *  - textDocument/hover -> 悬停返回当前标识符说明
 *  - textDocument/completion -> 输入 '.' 或触发补全返回候选方法
 *  - textDocument/definition -> 跳转到同文件内的 `fn <name>` 定义行
 *  - textDocument/formatting -> 归一化多余空格并确保末尾换行（验证 LSP formatting 兜底）
 */
import process from 'node:process';

const docs = new Map();
let buffer = Buffer.alloc(0);

function logStderr(msg) {
  process.stderr.write(`[mock-toy-lsp] ${new Date().toISOString()} ${msg}\n`);
}

function sendMessage(payload) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...payload });
  const bytes = Buffer.byteLength(json, 'utf8');
  process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
}

function publishDiagnostics(uri, text) {
  const diagnostics = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const errCol = line.indexOf('ERROR');
    if (errCol !== -1) {
      diagnostics.push({
        range: {
          start: { line: idx, character: errCol },
          end: { line: idx, character: errCol + 5 },
        },
        severity: 1,
        source: 'mock-toy-lsp',
        code: 'TOY001',
        message: 'Mock LSP Error: detected ERROR marker (remove it to clear diagnostic).',
      });
    }
    const todoCol = line.indexOf('TODO');
    if (todoCol !== -1) {
      diagnostics.push({
        range: {
          start: { line: idx, character: todoCol },
          end: { line: idx, character: todoCol + 4 },
        },
        severity: 2,
        source: 'mock-toy-lsp',
        code: 'TOY002',
        message: 'Mock LSP Warning: unresolved TODO item.',
      });
    }
  });
  sendMessage({
    method: 'textDocument/publishDiagnostics',
    params: { uri, diagnostics },
  });
}

function wordAt(text, line, character) {
  const target = text.split(/\r?\n/)[line] ?? '';
  let start = character;
  let end = character;
  while (start > 0 && /[A-Za-z0-9_]/.test(target[start - 1])) start -= 1;
  while (end < target.length && /[A-Za-z0-9_]/.test(target[end])) end += 1;
  return target.slice(start, end);
}

function handleMessage(msg) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    logStderr(`initialize received from ${params?.clientInfo?.name ?? 'unknown-client'}`);
    sendMessage({
      id,
      result: {
        capabilities: {
          textDocumentSync: 1,
          hoverProvider: true,
          definitionProvider: true,
          documentFormattingProvider: true,
          completionProvider: {
            triggerCharacters: ['.'],
          },
        },
        serverInfo: {
          name: 'mock-toy-lsp',
          version: '1.0.0',
        },
      },
    });
    return;
  }

  if (method === 'initialized') {
    logStderr('server initialized and ready');
    return;
  }

  if (method === 'shutdown') {
    logStderr('shutdown requested');
    sendMessage({ id, result: null });
    return;
  }

  if (method === 'exit') {
    process.exit(0);
  }

  if (method === 'textDocument/didOpen') {
    const { uri, text, languageId } = params.textDocument;
    docs.set(uri, text);
    logStderr(`didOpen uri=${uri} languageId=${languageId}`);
    publishDiagnostics(uri, text);
    return;
  }

  if (method === 'textDocument/didChange') {
    const uri = params.textDocument.uri;
    const nextText = params.contentChanges?.[params.contentChanges.length - 1]?.text ?? '';
    docs.set(uri, nextText);
    publishDiagnostics(uri, nextText);
    return;
  }

  if (method === 'textDocument/didClose') {
    docs.delete(params.textDocument.uri);
    return;
  }

  if (method === 'textDocument/hover') {
    const uri = params.textDocument.uri;
    const text = docs.get(uri) ?? '';
    const word = wordAt(text, params.position.line, params.position.character);
    sendMessage({
      id,
      result: word
        ? {
            contents: {
              kind: 'markdown',
              value: `**ToyLang Symbol**: \`${word}\`\n\nServed live by \`mock-toy-lsp\` over stdio JSON-RPC.`,
            },
          }
        : null,
    });
    return;
  }

  if (method === 'textDocument/completion') {
    sendMessage({
      id,
      result: {
        isIncomplete: false,
        items: [
          { label: 'greet', kind: 3, detail: 'fn greet(name: string) -> string' },
          { label: 'format_now', kind: 3, detail: 'fn format_now() -> void' },
          { label: 'version', kind: 10, detail: 'const version: "1.0.0"' },
        ],
      },
    });
    return;
  }

  if (method === 'textDocument/definition') {
    const uri = params.textDocument.uri;
    const text = docs.get(uri) ?? '';
    const word = wordAt(text, params.position.line, params.position.character);
    const lines = text.split(/\r?\n/);
    const defLine = word
      ? lines.findIndex((l) => new RegExp(`^\\s*fn\\s+${word}\\b`).test(l))
      : -1;
    sendMessage({
      id,
      result:
        defLine >= 0
          ? {
              uri,
              range: {
                start: { line: defLine, character: 0 },
                end: { line: defLine, character: lines[defLine].length },
              },
            }
          : null,
    });
    return;
  }

  if (method === 'textDocument/formatting') {
    const uri = params.textDocument.uri;
    const text = docs.get(uri) ?? '';
    const lines = text.split(/\r?\n/);
    const formatted =
      lines
        .map((line) => line.replace(/[ \t]+$/g, '').replace(/^( +)/g, (m) => '  '.repeat(Math.round(m.length / 2))).replace(/(\S) {2,}(?=\S)/g, '$1 '))
        .join('\n')
        .trimEnd() + '\n';
    logStderr(`formatting applied to ${uri}`);
    sendMessage({
      id,
      result:
        formatted === text
          ? []
          : [
              {
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: lines.length, character: 0 },
                },
                newText: formatted,
              },
            ],
    });
    return;
  }

  if (id !== undefined) {
    sendMessage({ id, result: null });
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (true) {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd === -1) break;
    const headerText = buffer.slice(0, headerEnd).toString('utf8');
    const match = /Content-Length:\s*(\d+)/i.exec(headerText);
    if (!match) {
      buffer = buffer.slice(headerEnd + 4);
      continue;
    }
    const len = Number(match[1]);
    const bodyStart = headerEnd + 4;
    if (buffer.length < bodyStart + len) break;
    const body = buffer.slice(bodyStart, bodyStart + len).toString('utf8');
    buffer = buffer.slice(bodyStart + len);
    try {
      handleMessage(JSON.parse(body));
    } catch (err) {
      logStderr(`parse error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
});
