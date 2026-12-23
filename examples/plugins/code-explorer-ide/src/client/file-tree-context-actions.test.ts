/**
 * @file 验证文件树右键菜单辅助逻辑（剪贴板粘贴守卫、副本命名、目录搜索 glob、对话引用格式与中英文 i18n）。
 * @implementation 纯函数单元测试，零 DOM/Worker 依赖，确保所有右键菜单动作边界与防环路规则确定性通过。
 * @updated 2026-12-22T18:32:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildChatPathReference,
  buildDuplicateName,
  buildFolderIncludeGlob,
  canPasteIntoTarget,
  resolvePasteDestinationDir,
} from './file-tree-context-actions';
import { formatPluginMessage } from './i18n';

test('buildDuplicateName appends copy suffixes cleanly for files, dotfiles, and directories', () => {
  const existing = new Set(['App.tsx', 'App copy.tsx', '.gitignore', 'utils', 'foo.test.ts']);

  assert.equal(buildDuplicateName('App.tsx', new Set(['App.tsx']), false), 'App copy.tsx');
  assert.equal(buildDuplicateName('App.tsx', existing, false), 'App copy 2.tsx');
  assert.equal(buildDuplicateName('.gitignore', existing, false), '.gitignore copy');
  assert.equal(buildDuplicateName('utils', existing, true), 'utils copy');
  assert.equal(buildDuplicateName('foo.test.ts', existing, false), 'foo.test copy.ts');
});

test('resolvePasteDestinationDir resolves directories directly and files to their parent directory', () => {
  assert.equal(resolvePasteDestinationDir('src/features', true), 'src/features');
  assert.equal(resolvePasteDestinationDir('src/features/App.tsx', false), 'src/features');
  assert.equal(resolvePasteDestinationDir('README.md', false), '');
  assert.equal(resolvePasteDestinationDir('', true), '');
});

test('canPasteIntoTarget blocks self/descendant folder paste and same-parent cut no-ops', () => {
  assert.equal(canPasteIntoTarget(null, 'src'), false);

  // Copying a file into its own parent is allowed (generates duplicate suffix).
  assert.equal(
    canPasteIntoTarget({ path: 'src/App.tsx', mode: 'copy', isDirectory: false }, 'src'),
    true,
  );
  // Cutting a file into its own parent is a no-op -> blocked.
  assert.equal(
    canPasteIntoTarget({ path: 'src/App.tsx', mode: 'cut', isDirectory: false }, 'src'),
    false,
  );
  // Cutting a file into another directory is allowed.
  assert.equal(
    canPasteIntoTarget({ path: 'src/App.tsx', mode: 'cut', isDirectory: false }, 'src/pages'),
    true,
  );
  // Moving or copying a folder into itself or a descendant is blocked.
  assert.equal(
    canPasteIntoTarget({ path: 'src/ui', mode: 'copy', isDirectory: true }, 'src/ui'),
    false,
  );
  assert.equal(
    canPasteIntoTarget({ path: 'src/ui', mode: 'cut', isDirectory: true }, 'src/ui/buttons'),
    false,
  );
  // Copying a folder into a sibling is allowed.
  assert.equal(
    canPasteIntoTarget({ path: 'src/ui', mode: 'copy', isDirectory: true }, 'src/shared'),
    true,
  );
});

test('buildChatPathReference and buildFolderIncludeGlob format paths consistently', () => {
  assert.equal(buildChatPathReference('src/App.tsx', false), '`@src/App.tsx`');
  assert.equal(buildChatPathReference('/src/components/', true), '`@src/components/`');
  assert.equal(buildFolderIncludeGlob('src/features'), 'src/features/**');
  assert.equal(buildFolderIncludeGlob(''), '');
});

test('i18n covers all enriched VS Code-style explorer context menu strings in en and zh', () => {
  assert.equal(formatPluginMessage('en', 'explorer.menuFindInFolder'), 'Find in Folder...');
  assert.equal(formatPluginMessage('zh', 'explorer.menuFindInFolder'), '在文件夹中查找...');
  assert.equal(
    formatPluginMessage('en', 'explorer.menuOpenInTerminal'),
    'Open in Integrated Terminal',
  );
  assert.equal(formatPluginMessage('zh', 'explorer.menuOpenInTerminal'), '在集成终端中打开');
  assert.equal(formatPluginMessage('en', 'explorer.menuAddToChat'), 'Add to Chat');
  assert.equal(formatPluginMessage('zh', 'explorer.menuAddToChat'), '添加到对话');
  assert.equal(formatPluginMessage('en', 'explorer.menuOpenChanges'), 'Open Changes');
  assert.equal(formatPluginMessage('zh', 'explorer.menuOpenChanges'), '查看更改');
  assert.equal(formatPluginMessage('en', 'explorer.menuCut'), 'Cut');
  assert.equal(formatPluginMessage('zh', 'explorer.menuCut'), '剪切');
  assert.equal(formatPluginMessage('en', 'explorer.menuCopy'), 'Copy');
  assert.equal(formatPluginMessage('zh', 'explorer.menuCopy'), '复制');
  assert.equal(formatPluginMessage('en', 'explorer.menuPaste'), 'Paste');
  assert.equal(formatPluginMessage('zh', 'explorer.menuPaste'), '粘贴');
  assert.equal(formatPluginMessage('en', 'explorer.menuDuplicate'), 'Duplicate');
  assert.equal(formatPluginMessage('zh', 'explorer.menuDuplicate'), '创建副本');
  assert.equal(formatPluginMessage('en', 'explorer.menuCopyName'), 'Copy Name');
  assert.equal(formatPluginMessage('zh', 'explorer.menuCopyName'), '复制名称');
  assert.equal(
    formatPluginMessage('en', 'explorer.menuRevealInFileManager'),
    'Reveal in File Manager',
  );
  assert.equal(formatPluginMessage('zh', 'explorer.menuRevealInFileManager'), '在文件管理器中显示');
});
