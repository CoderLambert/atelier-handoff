/**
 * Code Explorer IDE — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * Uses bare `import React from 'react'` resolved to the host's single React instance
 * via Atelier's static importmap + /api/plugins/runtime-shims/*.mjs.
 */
import React, { useEffect, useState } from 'react';

const h = React.createElement;

function inferLanguage(path) {
  const lower = String(path || '').toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.py')) return 'python';
  return 'text';
}

export function activate(sdk) {
  const { CodeViewer, DiffBlock } = sdk.ui.components;

  function FileTreeSection() {
    const [entries, setEntries] = useState([]);
    const [dir, setDir] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
      let alive = true;
      const load = async () => {
        setLoading(true);
        setError('');
        try {
          const res = await sdk.worker.call('fs.listDir', { dir });
          if (alive) setEntries(Array.isArray(res?.entries) ? res.entries : []);
        } catch (err) {
          if (alive) setError(String(err?.message || err));
        } finally {
          if (alive) setLoading(false);
        }
      };
      void load();
      const unsub = sdk.context.onActiveProjectChange(() => void load());
      return () => {
        alive = false;
        unsub();
      };
    }, [dir]);

    const openFile = (entryPath, name) => {
      sdk.ui.openSurface({
        surfaceId: 'code-viewer',
        resourceKey: entryPath,
        title: name,
        params: { path: entryPath },
      });
    };

    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '6px 8px', fontSize: '12px' } },
      h(
        'div',
        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' } },
        h('strong', null, dir ? `/${dir}` : 'Workspace Files'),
        h(
          'button',
          {
            type: 'button',
            onClick: () =>
              sdk.ui.openSurface({
                surfaceId: 'diff-viewer',
                resourceKey: 'git-diff',
                title: 'Git Diff',
              }),
            style: { fontSize: '11px', cursor: 'pointer' },
          },
          'Diff',
        ),
      ),
      dir
        ? h(
            'button',
            {
              type: 'button',
              onClick: () => setDir(dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : ''),
              style: { textAlign: 'left', fontSize: '11px', cursor: 'pointer' },
            },
            '.. (up)',
          )
        : null,
      loading ? h('span', null, 'Loading...') : null,
      error ? h('span', { style: { color: 'var(--destructive)' } }, error) : null,
      ...entries.slice(0, 60).map((entry) => {
        const entryPath = dir ? `${dir}/${entry.name}` : entry.name;
        const isDir = entry.kind === 'directory' || entry.isDirectory;
        return h(
          'button',
          {
            key: entryPath,
            type: 'button',
            onClick: () => (isDir ? setDir(entryPath) : openFile(entryPath, entry.name)),
            style: {
              textAlign: 'left',
              padding: '2px 4px',
              borderRadius: '4px',
              cursor: 'pointer',
              background: 'transparent',
            },
          },
          isDir ? `📁 ${entry.name}/` : `📄 ${entry.name}`,
        );
      }),
    );
  }

  function CodeViewerSurface({ resourceKey, params, refreshSeq, projectId }) {
    const filePath = String(params?.path || resourceKey || '');
    const [content, setContent] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
      if (!filePath) return;
      let alive = true;
      let subscription = null;
      const chunks = [];
      setContent('');
      setError('');

      const load = async () => {
        try {
          const sub = await sdk.worker.openStream(
            'stream.readFileChunks',
            { path: filePath },
            {
              onChunk: (chunk) => {
                if (!alive) return;
                chunks.push(String(chunk));
                setContent(chunks.join(''));
              },
              onError: (err) => {
                if (alive) setError(err?.message || 'Stream error');
              },
            },
          );
          if (!alive) {
            sub?.cancel();
            return;
          }
          subscription = sub;
        } catch {
          if (!alive) return;
          try {
            const fallback = await sdk.worker.call('fs.readFile', { path: filePath });
            if (alive) setContent(String(fallback?.content ?? ''));
          } catch (err) {
            if (alive) setError(String(err?.message || err));
          }
        }
      };
      void load();
      return () => {
        alive = false;
        subscription?.cancel();
      };
    }, [filePath, refreshSeq, projectId]);

    if (error) {
      return h('div', { style: { padding: '12px', color: 'var(--destructive)' } }, error);
    }
    return h(CodeViewer, {
      code: content,
      language: inferLanguage(filePath),
      filePath,
    });
  }

  function DiffViewerSurface({ refreshSeq, projectId }) {
    const [diffText, setDiffText] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
      let alive = true;
      setError('');
      void sdk.worker
        .call('git.diff', {})
        .then((res) => {
          if (alive) setDiffText(String(res?.diff ?? ''));
        })
        .catch((err) => {
          if (alive) setError(String(err?.message || err));
        });
      return () => {
        alive = false;
      };
    }, [refreshSeq, projectId]);

    if (error) {
      return h('div', { style: { padding: '12px', color: 'var(--destructive)' } }, error);
    }
    return h(DiffBlock, {
      diff: diffText || 'No unstaged changes.',
      filePath: 'Workspace Diff',
    });
  }

  function BranchStatusItem() {
    const [label, setLabel] = useState('IDE: ready');

    useEffect(() => {
      let alive = true;
      const refresh = async () => {
        try {
          const status = await sdk.worker.call('git.status', {});
          const branch = status?.branch || 'HEAD';
          const count = Array.isArray(status?.files) ? status.files.length : 0;
          if (alive) setLabel(`${branch} (${count})`);
        } catch {
          if (alive) setLabel('IDE: offline');
        }
      };
      void refresh();
      const unsubProject = sdk.context.onActiveProjectChange(() => void refresh());
      let unsubEvent = null;
      void sdk.worker
        .onEvent((evt) => {
          if (evt?.event === 'run.completed') void refresh();
        })
        .then((fn) => {
          if (alive) unsubEvent = fn;
          else fn?.();
        })
        .catch(() => undefined);
      return () => {
        alive = false;
        unsubProject();
        unsubEvent?.();
      };
    }, []);

    return h('span', { style: { fontSize: '11px' } }, label);
  }

  sdk.ui.registerSlot({
    id: 'file-tree',
    slot: 'sidebar-section',
    order: 20,
    render: FileTreeSection,
  });

  sdk.ui.registerSlot({
    id: 'branch-status',
    slot: 'status-bar',
    order: 30,
    render: BranchStatusItem,
  });

  sdk.ui.registerSurface({
    id: 'code-viewer',
    title: 'Code Preview',
    render: CodeViewerSurface,
  });

  sdk.ui.registerSurface({
    id: 'diff-viewer',
    title: 'Git Diff',
    render: DiffViewerSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-diff',
    title: 'Code Explorer: Open Git Diff',
    run: () => {
      sdk.ui.openSurface({
        surfaceId: 'diff-viewer',
        resourceKey: 'git-diff',
        title: 'Git Diff',
      });
    },
  });
}

export function deactivate() {
  /* All slots, surfaces, commands, and WS streams are deterministically cleaned up by the host. */
}
