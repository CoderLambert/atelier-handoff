/**
 * @file Code Explorer IDE 轻量中英文双语词典与宿主语言同步 Hook。
 * @implementation 零外部依赖，通过 MutationObserver + useSyncExternalStore 监听 document.documentElement.lang，自动在 zh 与 en 之间切换全插件文案。
 * @updated 2026-12-22T20:10:00-08:00
 */
import { useCallback, useSyncExternalStore } from 'react';

export type PluginLocale = 'en' | 'zh';

export function resolvePluginLocale(rawLang?: string | null): PluginLocale {
  const value = (
    rawLang ??
    (typeof document !== 'undefined' ? document.documentElement.lang : '') ??
    ''
  )
    .trim()
    .toLowerCase();
  if (value.startsWith('zh')) return 'zh';
  return 'en';
}

const EN_MESSAGES = {
  // Workbench Slots & Surfaces
  'slot.explorer': 'Explorer',
  'slot.search': 'Search',
  'slot.extensions': 'Extensions',
  'slot.problems': 'Problems',
  'slot.problemsFull': 'Problems & References',
  'slot.branchStatus': 'Repository Status',
  'slot.quickOpen': 'Quick Open',
  'surface.codeViewer': 'Code Editor',
  'surface.workspaceSearch': 'Code Search',

  // Editor Footer Meta
  'editor.openProblemsPanel': 'Open Problems panel ({count} in current file)',
  'editor.refsCount': '{count} refs',
  'editor.cursorPosition': 'Ln {line}, Col {column}',
  'editor.lineCount': '{count} lines',
  'editor.updatedAt': 'Updated {time}',
  'editor.unsavedStatus': 'Unsaved · Cmd/Ctrl+S',
  'editor.syncedStatus': 'Synced',

  // Explorer & File Tree
  'explorer.title': 'Explorer',
  'explorer.tabFiles': 'Files',
  'explorer.tabPinned': 'Pinned',
  'explorer.openSearch': 'Open global workspace search',
  'explorer.filterPlaceholder': 'Filter loaded files...',
  'explorer.filterAria': 'Filter loaded files',
  'explorer.sectionTitle': 'EXPLORER',
  'explorer.newFile': 'New file',
  'explorer.newFolder': 'New folder',
  'explorer.revealActive': 'Reveal active file in Explorer',
  'explorer.collapseAll': 'Collapse folders in Explorer',
  'explorer.refreshTree': 'Refresh explorer tree',
  'explorer.loadingRoot': 'Loading workspace...',
  'explorer.emptyFilter': 'No loaded files match your filter.',
  'explorer.emptyWorkspace': 'Workspace directory is empty.',
  'explorer.noPinned':
    'No pinned files yet. Click the pin icon in the editor toolbar to pin files here.',
  'explorer.noPinnedFilter': 'No pinned files match filter.',
  'explorer.clearFilter': 'Clear filter',
  'explorer.aiModifiedHeader': 'AI MODIFIED',
  'explorer.aiBadge': 'AI',
  'explorer.aiBadgeTitle': 'Modified by AI in recent run',
  'explorer.clearAiTouched': 'Clear AI modified badges',
  'explorer.rename': 'Rename',
  'explorer.delete': 'Delete',
  'explorer.confirmDelete': 'Delete',
  'explorer.cancel': 'Cancel',
  'explorer.newFilePlaceholder': 'path/to/file.ts',
  'explorer.newFolderPlaceholder': 'path/to/folder',

  // Outline
  'outline.title': 'OUTLINE',
  'outline.filterPlaceholder': 'Filter symbols...',
  'outline.filterAria': 'Filter document symbols',
  'outline.noActiveFile': 'Open a file to inspect its symbols.',
  'outline.empty': 'No symbols found in current file.',
  'outline.count': '{count}',
  'outline.symbolTitle': '{name} (Ln {line})',
  'outline.resizeAria': 'Resize outline panel',
  'outline.resizeTitle': 'Drag to resize outline (double-click to reset)',

  // Code Viewer & Toolbar
  'editor.empty': 'Select a file from the Code Explorer sidebar to start viewing or editing.',
  'editor.streaming': 'Streaming...',
  'editor.externalReadOnly': 'External Stdlib (Read-only)',
  'editor.save': 'Save',
  'editor.saving': 'Saving...',
  'editor.saveDirtyTitle': 'Save changes (Cmd/Ctrl+S)',
  'editor.saveCleanTitle': 'All changes saved',
  'editor.format': 'Format',
  'editor.formatTitle': 'Format document (Shift+Alt+F)',
  'editor.formatMissingInstallable':
    '{name} is not installed. Click Install in the Extensions sidebar.',
  'editor.formatMissingCli': '{name} not found on PATH. Run: {cmd}',
  'editor.refs': 'Refs',
  'editor.refsTitle': 'Find semantic references at cursor (Shift+F12)',
  'editor.openReferencesPanel': 'Open References panel',
  'editor.findTitle': 'Find in file (Cmd/Ctrl+F)',
  'editor.replaceTitle': 'Find and replace in file (Cmd/Ctrl+H)',
  'editor.wrap': 'Wrap',
  'editor.wrapTitle': 'Toggle line wrap',
  'editor.diff': 'Diff',
  'editor.diffTitle': 'Inspect Git diff for this file',
  'editor.quoteToChat': 'Ask AI',
  'editor.quoteRangeToChat': 'Ask AI (L{start}-{end})',
  'editor.quoteToChatTitle': 'Insert file/selection reference into active chat composer',
  'editor.quoteInserted': 'Reference inserted into chat composer',
  'editor.quoteFailed': 'Could not insert reference into chat',
  'editor.pin': 'Pin file',
  'editor.unpin': 'Unpin file',
  'editor.copyPath': 'Copy relative file path',
  'editor.copiedPath': 'Path copied',
  'editor.openPreview': 'Open in host file preview drawer',
  'editor.reload': 'Reload file from disk',
  'editor.saveAndClose': 'Save & Close',
  'editor.discardAndClose': 'Discard & Close',
  'editor.reloadFromDisk': 'Reload from Disk',
  'editor.svgViewModeAria': 'SVG view mode',
  'editor.svgPreviewMode': 'Preview',
  'editor.svgSourceMode': 'Source',
  'editor.mediaLoading': 'Loading media preview...',
  'editor.mediaUnavailable': 'Host file preview component is unavailable.',
  'editor.openWith': 'Open With',
  'editor.openWithAria': 'Switch file viewer or set default viewer',
  'editor.viewerMediaPreview': 'Media Preview',
  'editor.viewerMarkdownPreview': 'Markdown Preview',
  'editor.viewerCodeEditor': 'Code Editor',
  'editor.viewerDefaultBadge': 'Default',
  'editor.setDefaultForExt': 'Set as default for .{ext}',
  'editor.resetDefaultForExt': 'Reset default for .{ext}',
  'editor.mediaLoadFailed': 'Failed to preview media file',
  'editor.mediaOversized': 'File is too large for inline preview ({size}, limit {limit}).',
  'editor.mediaRetry': 'Retry',
  'editor.mediaOpenSource': 'View Source',
  'editor.mediaOpenExternal': 'Open in Drawer',
  'editor.mediaTypeMeta': '{type} · {mime}',
  'editor.externalModifiedBanner':
    'This file changed on disk (e.g. via Agent or terminal). Reload or keep your local draft?',
  'editor.externalDeletedBanner': 'This file was deleted or moved on disk.',
  'editor.keepDraft': 'Keep Draft',
  'editor.saveToRestore': 'Save to Restore',
  'editor.closeTab': 'Close Tab',
  'editor.overwriteAnyway': 'Overwrite Anyway',
  'editor.dismiss': 'Dismiss',
  'editor.unsavedPrompt': 'Save changes to {name} before closing?',
  'editor.unsavedHint': 'Unsaved · Cmd/Ctrl+S',
  'editor.synced': 'Synced',

  // Quick Open
  'quickOpen.trigger': 'Quick Open…',
  'quickOpen.title': 'Quick Open File',
  'quickOpen.placeholder': 'Search files by name (@symbol or :line to jump)…',
  'quickOpen.symbolsShown': '{count} symbols',
  'quickOpen.symbolsNoFile': 'Open a file first to search symbols.',
  'quickOpen.symbolsEmpty': 'No matching symbols in current file.',
  'quickOpen.goToLinePrompt': 'Type a line number to jump in {path} (e.g. :42)',
  'quickOpen.clearQuery': 'Clear query',
  'quickOpen.listFilesFailed': 'Failed to list workspace files',
  'quickOpen.indexing': 'Indexing workspace files…',
  'quickOpen.noMatches': 'No matching files found.',
  'quickOpen.jumpActive': 'Press Enter to jump to line {line} in {path}',
  'quickOpen.jumpLine': 'Jump to line {line}',
  'quickOpen.shown': '{count} shown',
  'quickOpen.capped': ' · index capped at 5000 files',
  'quickOpen.unsaved': 'Unsaved',
  'quickOpen.open': 'Open',
  'quickOpen.hintNav': 'navigate',
  'quickOpen.hintOpen': 'open',
  'quickOpen.hintClose': 'close',

  // Workspace Search
  'search.placeholder': 'Search in workspace...',
  'search.replacePlaceholder': 'Replace with...',
  'search.includePlaceholder': 'files to include (e.g. src/**/*.ts)',
  'search.excludePlaceholder': 'files to exclude (e.g. **/*.test.ts)',
  'search.searchBtn': 'Search',
  'search.searching': 'Searching...',
  'search.replaceAll': 'Replace All',
  'search.toggleReplace': 'Toggle replace',
  'search.toggleFilters': 'Toggle include/exclude files',
  'search.caseSensitive': 'Match Case',
  'search.wholeWord': 'Match Whole Word',
  'search.regex': 'Use Regular Expression',
  'search.emptyPrompt': 'Enter a query to search across workspace files.',
  'search.noResults': 'No matches found.',
  'search.filesToInclude': 'Files to include',
  'search.filesToExclude': 'Files to exclude',
  'search.tip': 'Tip: Click any match or use ↑/↓ + Enter to open that file at the matching line.',
  'search.summary': '{matches} match(es) in {files} file(s) · scanned {scanned} file(s)',
  'search.summaryCapped': ' (capped)',
  'search.summaryStale': ' · inputs changed, re-run Search to replace',
  'search.unsaved': 'Unsaved',
  'search.unsavedFileTitle': 'Has unsaved changes in editor; save before replacing',
  'search.saveBeforeReplaceTitle': 'Save unsaved changes in editor before replacing',
  'search.replaceAllTitle': 'Replace all matches in shown files',
  'search.replaceStaleTitle': 'Search options changed — run Search again before replacing',
  'search.replaceInFileTitle': 'Replace all in {name}',
  'search.replaceInFileAria': 'Replace all in {path}',
  'search.replaceMatchTitle': 'Replace match at line {line}',
  'search.replaceMatchAria': 'Replace match at {path}:{line}',
  'search.confirmReplaceAria': 'Confirm replace all',
  'search.confirmReplaceTitle': 'Replace {matches} match(es) in {files} file(s)?',
  'search.confirmReplaceAllDirty': 'All matched files have unsaved changes',
  'search.confirmReplaceCapped':
    'Search results are capped ({reason}). Replace All will only modify the {files} matched file(s) currently listed.',
  'search.cappedReasonFiles': 'max files',
  'search.cappedReasonMatches': 'max matches',
  'search.confirmReplaceSkipping': 'Skipping {count} unsaved open tab(s) — save first to include:',
  'search.confirmReplaceMore': '... and {count} more',
  'search.confirmReplaceBtn': 'Confirm Replace',
  'search.replacing': 'Replacing...',
  'search.skippedAllDirty': 'Skipped replace: all target files have unsaved changes in the editor.',
  'search.skippedSingleDirty':
    'Skipped {name}: save unsaved changes in the editor before replacing.',
  'search.replacedDone': 'Replaced {count} occurrence(s) in {files} file(s).',
  'search.replacedWithSkips': 'Replaced {count} occurrence(s) in {files} file(s); {notes}.',
  'search.skipDirtyNote': 'skipped {count} unsaved file(s)',
  'search.skipOtherNote': 'skipped {count} non-text/unreadable file(s)',
  'explorer.menuAria': 'File tree actions',
  'explorer.menuNewFile': 'New File...',
  'explorer.menuNewFolder': 'New Folder...',
  'explorer.menuOpen': 'Open',
  'explorer.menuPinFile': 'Pin File',
  'explorer.menuUnpinFile': 'Unpin File',
  'explorer.menuRename': 'Rename',
  'explorer.menuCopyRelativePath': 'Copy Relative Path',
  'explorer.toastRenamed': 'Renamed to {name}',
  'explorer.toastDeleted': 'Deleted {name}',
  'explorer.menuCopiedRelativePath': 'Copied relative path',
  'explorer.menuDelete': 'Delete',
  'explorer.menuFindInFolder': 'Find in Folder...',
  'explorer.menuFindInWorkspace': 'Find in Workspace...',
  'explorer.menuOpenInTerminal': 'Open in Integrated Terminal',
  'explorer.menuRevealInFileManager': 'Reveal in File Manager',
  'explorer.menuOpenChanges': 'Open Changes',
  'explorer.menuAddToChat': 'Add to Chat',
  'explorer.menuCut': 'Cut',
  'explorer.menuCopy': 'Copy',
  'explorer.menuPaste': 'Paste',
  'explorer.menuDuplicate': 'Duplicate',
  'explorer.menuCopyName': 'Copy Name',
  'explorer.menuCopiedName': 'Copied name',
  'explorer.menuCollapseSubfolders': 'Collapse Subfolders',
  'explorer.menuRefreshFolder': 'Refresh',
  'explorer.toastCut': 'Cut {name} — select a folder and paste',
  'explorer.toastCopied': 'Copied {name}',
  'explorer.toastPasted': 'Pasted {name}',
  'explorer.toastMoved': 'Moved to {path}',
  'explorer.toastDuplicated': 'Created {name}',
  'explorer.toastAddedToChat': 'Added {name} to chat',
  'explorer.toastTerminalUnavailable': 'Integrated terminal is unavailable in the current session.',
  'explorer.toastRevealFailed': 'Unable to open file manager.',
  'explorer.selectedCount': '{count} selected',
  'explorer.clearSelection': 'Clear selection',
  'explorer.menuAddSelectedToChat': 'Add {count} Items to Chat',
  'explorer.menuDeleteSelected': 'Delete {count} Items',
  'explorer.menuCompareSelected': 'Compare Selected',
  'explorer.menuSelectForCompare': 'Select for Compare',
  'explorer.menuCompareWithSelected': 'Compare with {name}',
  'explorer.menuRunTestInTerminal': 'Run Test in Terminal',
  'explorer.menuAskAiReviewChanges': 'Ask AI to Review Changes',
  'explorer.menuAskAiExplainFolder': 'Ask AI to Explain Folder',
  'explorer.dialogDeleteBatchTitle': 'Delete {count} selected items?',
  'explorer.dialogDeleteBatchDesc':
    'This will permanently remove {count} selected item(s) and any nested files from the workspace:',
  'explorer.toastBatchDeleted': 'Deleted {count} item(s)',
  'explorer.toastBatchMoved': 'Moved {count} item(s) to {dest}',
  'explorer.toastBatchAddedToChat': 'Added {count} item(s) to chat',
  'explorer.toastUploadedFiles': 'Added {count} file(s) to {dest}',
  'explorer.toastUploadSkipped': 'Skipped {count} binary or oversized file(s)',
  'explorer.toastSelectedForCompare': 'Selected {name} for compare',
  'explorer.toastTestStarted': 'Running test for {name} in terminal',
  'explorer.toastAiPromptInserted': 'Prompt inserted into chat composer',
  'explorer.compareTitle': 'Compare Files',
  'explorer.compareSwap': 'Swap',
  'explorer.compareIdentical': 'Files are identical.',
  'explorer.compareLoading': 'Loading files for comparison...',
  'explorer.compareUnified': 'Unified',
  'explorer.compareSplit': 'Split',
  'explorer.compareClose': 'Close',
  'tabs.menuAria': 'Editor tab actions',
  'tabs.close': 'Close',
  'tabs.closeOthers': 'Close Others',
  'tabs.closeToRight': 'Close to the Right',
  'tabs.closeSaved': 'Close Saved',
  'tabs.pin': 'Pin File',
  'tabs.unpin': 'Unpin File',
  'tabs.revealInExplorer': 'Reveal in Explorer',
  'tabs.revealInFileManager': 'Reveal in File Manager',
  'tabs.copyRelativePath': 'Copy Relative Path',
  'tabs.copyName': 'Copy Name',
  'explorer.dialogDeleteFolderTitle': 'Delete folder and its contents?',
  'explorer.dialogDeleteFileTitle': 'Delete file?',
  'explorer.dialogRenameDirtyTitle': 'Rename with unsaved drafts?',
  'explorer.dialogDeleteFolderDesc':
    'This will permanently remove {path} and all nested files from the workspace.',
  'explorer.dialogDeleteFileDesc': 'This will permanently remove {path} from the workspace.',
  'explorer.dialogDeleteDirtyWarn':
    '{count} open tab(s) have unsaved changes that will be discarded:',
  'explorer.dialogRenameDirtyDesc':
    'Renaming {from} to {to} affects {count} unsaved tab(s). Their unsaved drafts will move to the new path.',
  'explorer.dialogMoreItems': '... and {count} more',
  'explorer.dialogDeleteConfirm': 'Delete Permanently',
  'explorer.dialogDeleting': 'Deleting...',
  'explorer.dialogRenameConfirm': 'Rename & Keep Drafts',
  'explorer.dialogRenaming': 'Renaming...',

  // Problems & References
  'problems.ariaLabel': 'Diagnostics and References',
  'problems.viewTabsAria': 'Bottom panel view',
  'problems.filterAria': 'Filter problems by severity',
  'problems.tabProblems': 'Problems ({count})',
  'problems.tabReferences': 'References ({count})',
  'problems.filterAll': 'All ({count})',
  'problems.filterErrors': 'Errors ({count})',
  'problems.filterWarnings': 'Warnings ({count})',
  'problems.noProblems': 'No problems detected in the workspace.',
  'problems.noProblemsInFilter': 'No problems detected in this filter.',
  'problems.searchingReferences': 'Searching semantic references...',
  'problems.noReferences': 'No references found for this symbol.',
  'problems.referencesHint':
    'Place the cursor on a symbol and click Refs (Shift+F12) to inspect references.',
  'problems.closePanel': 'Close panel',
  'problems.closePanelTitle': 'Close panel (Esc)',

  // Status bar
  'status.openGitDiff': 'Open Git Diff',
  'status.noGitRepo': 'No Git repo',
  'status.noGitRepoTitle': 'Current project directory is not a Git repository',
  'status.offline': 'IDE offline',
  'status.changed': '{count} changed',
  'status.lspDiagnosticsTitle': 'LSP Diagnostics: {errors} errors, {warnings} warnings',
  'status.search': 'Search',
  'status.searchTitle': 'Search across workspace files',
  'status.tools': '{count} tools',
  'status.toolsTitle': 'AI tool calls observed in this workspace session',
  'status.noGit': 'No Git',

  // Editor Extensions Sidebar
  'extensions.title': 'EXTENSIONS',
  'extensions.enabledCount': '{enabled}/{total}',
  'extensions.refresh': 'Refresh extensions',
  'extensions.scopeLabel': 'Configuration scope',
  'extensions.scopeGlobal': 'Global',
  'extensions.scopeProject': 'Project',
  'extensions.searchPlaceholder': 'Search extensions...',
  'extensions.searchAria': 'Search editor extensions',
  'extensions.clearFilter': 'Clear filter',
  'extensions.filterAria': 'Filter extensions by category',
  'extensions.filterAll': 'All',
  'extensions.filterRecommended': 'Recommended',
  'extensions.filterLsp': 'LSP',
  'extensions.filterEditor': 'Editor',
  'extensions.loading': 'Loading extensions...',
  'extensions.loadError': 'Failed to load editor extensions.',
  'extensions.retry': 'Retry',
  'extensions.unavailable': 'Editor extensions service is not available.',
  'extensions.emptyFilter': 'No extensions match the current filter.',
  'extensions.recommendedBadge': 'Recommended',
  'extensions.projectOverrideBadge': 'Project override',
  'extensions.kindLsp': 'LSP',
  'extensions.kindFeature': 'Editor',
  'extensions.kindSnippets': 'Snippets',
  'extensions.kindFormatter': 'Formatter',
  'extensions.kindSchema': 'Schema',
  'extensions.statusActive': 'Active',
  'extensions.statusRunning': 'Running',
  'extensions.statusStarting': 'Starting',
  'extensions.statusIdle': 'Ready',
  'extensions.statusMissingBinary': 'Missing binary',
  'extensions.statusError': 'Error',
  'extensions.statusDisabled': 'Disabled',
  'extensions.restart': 'Restart',
  'extensions.restarted': 'Language server restarted',
  'extensions.actionFailed': 'Failed to update extension',
  'extensions.overrideAria': 'Project override for {name}',
  'extensions.overrideInherit': 'Inherit',
  'extensions.overrideOn': 'On',
  'extensions.overrideOff': 'Off',
  'extensions.install': 'Install',
  'extensions.installing': 'Installing…',
  'extensions.statusNotInstalled': 'Not installed',
  'extensions.installingProgress': 'Downloading & verifying…',
  'extensions.installedToast': 'Installed {name}',
  'extensions.uninstall': 'Uninstall',
  'extensions.confirmUninstall': 'Confirm',
  'extensions.cancel': 'Cancel',
  'extensions.copy': 'Copy',
  'extensions.copied': 'Copied',
  'extensions.copyInstallCmd': 'Copy install command',
  'extensions.redetect': 'Re-detect',
  'extensions.redetectTitle': 'Re-detect local runtime and restart language server',
  'extensions.sourceWorkspace': 'Workspace',
  'extensions.sourceManaged': 'Managed',
  'extensions.sourceSystemPath': 'System',
  'extensions.settings': 'Settings',
  'extensions.save': 'Save',
  'editorExtensions.items.tailwindcss.name': 'Tailwind CSS LSP',
  'editorExtensions.items.tailwindcss.description':
    'Class completions, hover previews, and v3/v4 directives for Tailwind CSS.',
  'editorExtensions.settings.registryMode.label': 'Registry Mirror',
  'editorExtensions.settings.registryMode.description':
    'Package registry source for zero-npm managed installs.',
  'editorExtensions.settings.customRegistryUrl.label': 'Custom Registry URL',
  'editorExtensions.settings.emmetTriggerOnTab.label': 'Trigger Expansion on Tab',
  'editorExtensions.settings.emmetTriggerOnTab.description':
    'Expand Emmet abbreviations directly when pressing Tab outside selections and suggest popups.',
  'editorExtensions.settings.emmetShowSuggestions.label': 'Show Abbreviation Suggestions',
  'editorExtensions.settings.emmetShowSuggestions.description':
    'Show Emmet abbreviation completions in the autocomplete popup.',
  'editorExtensions.settings.formatOnSave.label': 'Format on Save',
  'editorExtensions.settings.formatOnSave.description':
    'Automatically run the active formatter before saving a file (2.5s timeout fallback).',
  'editorExtensions.settings.emmetDefaultLang.label': 'HTML Document Language (lang)',
  'editorExtensions.settings.emmetDefaultLang.description':
    'Default lang attribute injected when expanding HTML boilerplate (!), e.g. en or zh-CN.',
  'editorExtensions.settings.customRegistryUrl.description':
    'Optional registry URL when Registry Mirror is set to custom.',
  'editorExtensions.settings.tailwindConfigFile.label': 'Tailwind Entry / Config File',
  'editorExtensions.settings.tailwindConfigFile.description':
    'Relative path to Tailwind v4 CSS entry (e.g. frontend/src/styles.css) or v3 config. Leave blank for auto-detection.',
  'editorExtensions.settings.tailwindClassFunctions.label': 'Class Helper Functions',
  'editorExtensions.settings.tailwindClassFunctions.description':
    'Comma-separated helper function names for className completion (e.g. cn, clsx, cva, twMerge).',
  'editorExtensions.settings.tsEngine.label': 'Language Server Engine',
  'editorExtensions.settings.tsEngine.description':
    'auto prefers installed TSServer (full VS Code Quick Fixes & Refactors) and falls back to built-in TS7 Native.',
  'editorExtensions.items.typescript.name': 'TypeScript & JavaScript LSP',
  'editorExtensions.items.typescript.description':
    'Diagnostics, completions, hover, navigation, and full VS Code Quick Fixes & Refactors (installable).',
  'editorExtensions.items.python.name': 'Python LSP',
  'editorExtensions.items.python.description':
    'Static analysis, completions, and go-to-definition for Python projects.',
  'editorExtensions.items.go.name': 'Go LSP (gopls)',
  'editorExtensions.items.go.description':
    'Type checking, completions, and references for Go modules.',
  'editorExtensions.items.rust.name': 'Rust LSP (rust-analyzer)',
  'editorExtensions.items.rust.description':
    'Semantic diagnostics, completions, and navigation for Cargo crates.',
  'editorExtensions.items.ruffLsp.name': 'Ruff Python LSP (ruff server)',
  'editorExtensions.items.ruffLsp.description':
    'Instant Python lint diagnostics, Quick Fixes, and import sorting via Astral Ruff.',
  'editorExtensions.items.htmlLsp.name': 'HTML LSP (vscode-html-language-server)',
  'editorExtensions.items.htmlLsp.description':
    'Official VS Code HTML completions, hover, validation, and formatting.',
  'editorExtensions.items.cssLsp.name': 'CSS/SCSS/Less LSP (vscode-css-language-server)',
  'editorExtensions.items.cssLsp.description':
    'Official VS Code CSS, SCSS, and Less diagnostics, completions, color swatches, and Quick Fixes.',
  'editorExtensions.items.jsonLsp.name': 'JSON LSP (vscode-json-language-server)',
  'editorExtensions.items.jsonLsp.description':
    'Official VS Code JSON/JSONC schema validation, hover, and completions.',
  'editorExtensions.items.yamlLsp.name': 'YAML LSP (yaml-language-server)',
  'editorExtensions.items.yamlLsp.description':
    'Red Hat YAML language server with SchemaStore validation, hover, and completions.',
  'editorExtensions.items.clangd.name': 'C/C++ LSP (clangd)',
  'editorExtensions.items.clangd.description':
    'Official LLVM clangd with clang-tidy diagnostics, Quick Fixes, and header insertion.',
  'editorExtensions.items.javaLsp.name': 'Java LSP (Eclipse JDT LS)',
  'editorExtensions.items.javaLsp.description':
    'Official Eclipse JDT Language Server for Maven and Gradle Java projects.',
  'editorExtensions.items.vueLsp.name': 'Vue LSP (@vue/language-server 2.2)',
  'editorExtensions.items.vueLsp.description':
    'Official Vue SFC template, script, and TypeScript intelligence in single-process mode.',
  'editorExtensions.items.svelteLsp.name': 'Svelte LSP (svelte-language-server)',
  'editorExtensions.items.svelteLsp.description':
    'Official Svelte component diagnostics, completions, and TypeScript navigation.',
  'editorExtensions.items.zigLsp.name': 'Zig LSP (zls)',
  'editorExtensions.items.zigLsp.description':
    'Zig Language Server with semantic completions, hover docs, and build.zig support.',
  'editorExtensions.items.tomlLsp.name': 'TOML LSP (Taplo)',
  'editorExtensions.items.tomlLsp.description':
    'Schema-aware validation, hover, and completions for Cargo.toml, pyproject.toml, and TOML files.',
  'editorExtensions.items.luaLsp.name': 'Lua LSP (lua-language-server)',
  'editorExtensions.items.luaLsp.description':
    'LuaLS static analysis, annotations, completions, and workspace symbol navigation.',
  'editorExtensions.items.prismaLsp.name': 'Prisma LSP (@prisma/language-server)',
  'editorExtensions.items.prismaLsp.description':
    'Schema validation, model completions, and formatting for Prisma schema files.',
  'editorExtensions.items.bashLsp.name': 'Bash / Shell LSP (bash-language-server)',
  'editorExtensions.items.bashLsp.description':
    'Shell script completions, hover docs, and diagnostics for Bash and POSIX scripts.',
  'editorExtensions.items.dockerfileLsp.name': 'Dockerfile LSP',
  'editorExtensions.items.dockerfileLsp.description':
    'Instruction completions, hover documentation, and linting for Dockerfile and Containerfile.',
  'editorExtensions.items.markdownLsp.name': 'Markdown LSP (Marksman)',
  'editorExtensions.items.markdownLsp.description':
    'Wiki-link navigation, heading references, and workspace diagnostics for Markdown docs.',
  'editorExtensions.items.kotlinLsp.name': 'Kotlin LSP (kotlin-language-server)',
  'editorExtensions.items.kotlinLsp.description':
    'Diagnostics, completions, and navigation for Gradle and Maven Kotlin projects (requires JDK 17+).',
  'editorExtensions.items.emmet.name': 'Emmet',
  'editorExtensions.items.emmet.description':
    'Abbreviation expansion for HTML, JSX/TSX (className), and CSS.',
  'editorExtensions.items.jsxAutoClose.name': 'JSX / HTML Auto Close Tag',
  'editorExtensions.items.jsxAutoClose.description':
    'Automatically inserts closing tags while skipping void tags and TS generics.',
  'editorExtensions.items.reactSnippets.name': 'React & TypeScript Snippets',
  'editorExtensions.items.reactSnippets.description':
    'Common React component, hooks, and TypeScript boilerplate snippets.',
  'editorExtensions.items.prettier.name': 'Prettier Code Formatter',
  'editorExtensions.items.prettier.description':
    'Format Markdown/MDX, JSON/JSONC, YAML, TS/JS, CSS/SCSS/LESS, HTML, and GraphQL via workspace or managed Prettier.',
  'editorExtensions.items.biome.name': 'Biome Formatter',
  'editorExtensions.items.biome.description':
    'Fast formatting for TS/JS, JSON/JSONC, and CSS using workspace, managed, or system Biome.',
  'editorExtensions.items.ruff.name': 'Ruff Python Formatter',
  'editorExtensions.items.ruff.description':
    'Ultra-fast Python formatting using system Ruff CLI (ruff format), compatible with Black.',
  'editorExtensions.items.gofmt.name': 'Go Formatter (gofmt)',
  'editorExtensions.items.gofmt.description':
    'Official Go source code formatting via system gofmt.',
  'editorExtensions.items.rustfmt.name': 'Rust Formatter (rustfmt)',
  'editorExtensions.items.rustfmt.description':
    'Official Rust source code formatting via system rustfmt (respects rustfmt.toml).',
  'editorExtensions.items.taplo.name': 'Taplo TOML Formatter',
  'editorExtensions.items.taplo.description':
    'Format Cargo.toml, pyproject.toml, and TOML files via managed or system Taplo CLI.',
  'editorExtensions.items.shfmt.name': 'Shell Formatter (shfmt)',
  'editorExtensions.items.shfmt.description':
    'Format Bash, Zsh, and POSIX shell scripts via system shfmt.',
  'editorExtensions.items.pathIntellisense.name': 'Path IntelliSense',
  'editorExtensions.items.pathIntellisense.description':
    'Relative file and directory path completions inside imports and strings.',
  'editorExtensions.items.todoHighlight.name': 'TODO / FIXME Highlight',
  'editorExtensions.items.todoHighlight.description':
    'Subtle semantic highlights for TODO, FIXME, BUG, HACK, and NOTE comment tags.',
  'editorExtensions.items.jsonSchemas.name': 'Built-in JSON Schemas',
  'editorExtensions.items.jsonSchemas.description':
    'Offline validation and completions for package.json, tsconfig.json, and atelier-plugin.json.',
  'editorExtensions.items.inlineGitBlame.name': 'Inline Git Blame',
  'editorExtensions.items.inlineGitBlame.description':
    'Subtle end-of-line author, relative time, and commit summary for the active cursor line.',
} as const;

export type PluginMessageKey = keyof typeof EN_MESSAGES;

const ZH_MESSAGES: Record<PluginMessageKey, string> = {
  // 工作台槽位与视图
  'slot.explorer': '资源管理器',
  'slot.search': '搜索',
  'slot.extensions': '扩展',
  'slot.problems': '问题',
  'slot.problemsFull': '问题与引用',
  'slot.branchStatus': '仓库状态',
  'slot.quickOpen': '快速打开',
  'surface.codeViewer': '代码编辑器',
  'surface.workspaceSearch': '代码搜索',

  // 编辑器底部状态栏
  'editor.openProblemsPanel': '打开问题面板（当前文件 {count} 项）',
  'editor.refsCount': '{count} 处引用',
  'editor.cursorPosition': '行 {line}，列 {column}',
  'editor.lineCount': '共 {count} 行',
  'editor.updatedAt': '更新于 {time}',
  'editor.unsavedStatus': '未保存 · Cmd/Ctrl+S',
  'editor.syncedStatus': '已同步',

  // Explorer & File Tree
  'explorer.title': '资源管理器',
  'explorer.tabFiles': '文件',
  'explorer.tabPinned': '置顶',
  'explorer.openSearch': '打开全局代码搜索',
  'explorer.filterPlaceholder': '筛选已加载文件...',
  'explorer.filterAria': '筛选已加载文件',
  'explorer.sectionTitle': '文件树',
  'explorer.newFile': '新建文件',
  'explorer.newFolder': '新建文件夹',
  'explorer.revealActive': '在文件树中定位当前文件',
  'explorer.collapseAll': '折叠全部文件夹',
  'explorer.refreshTree': '刷新文件树',
  'explorer.loadingRoot': '正在加载工作区...',
  'explorer.emptyFilter': '没有匹配筛选条件的已加载文件。',
  'explorer.emptyWorkspace': '工作区目录为空。',
  'explorer.noPinned': '暂无置顶文件。点击编辑器工具栏中的图钉按钮即可将常用文件固定到这里。',
  'explorer.noPinnedFilter': '没有匹配筛选条件的置顶文件。',
  'explorer.clearFilter': '清空筛选',
  'explorer.aiModifiedHeader': '本轮 AI 修改',
  'explorer.aiBadge': 'AI',
  'explorer.aiBadgeTitle': '近期由 AI 修改过的文件',
  'explorer.clearAiTouched': '清空 AI 修改标记',
  'explorer.rename': '重命名',
  'explorer.delete': '删除',
  'explorer.confirmDelete': '确认删除',
  'explorer.cancel': '取消',
  'explorer.newFilePlaceholder': '输入文件路径，如 src/app.ts',
  'explorer.newFolderPlaceholder': '输入目录路径，如 src/utils',

  // Outline
  'outline.title': '大纲',
  'outline.filterPlaceholder': '筛选符号...',
  'outline.filterAria': '筛选当前文件符号',
  'outline.noActiveFile': '打开文件后即可查看代码大纲。',
  'outline.empty': '当前文件未提取到符号。',
  'outline.count': '{count}',
  'outline.symbolTitle': '{name}（第 {line} 行）',
  'outline.resizeAria': '调整大纲面板高度',
  'outline.resizeTitle': '拖动调整大纲高度（双击重置）',

  // Code Viewer & Toolbar
  'editor.empty': '从左侧资源管理器中选择文件即可开始浏览或编辑。',
  'editor.streaming': '加载中...',
  'editor.externalReadOnly': '外部标准库（只读）',
  'editor.save': '保存',
  'editor.saving': '保存中...',
  'editor.saveDirtyTitle': '保存修改 (Cmd/Ctrl+S)',
  'editor.saveCleanTitle': '所有更改已保存',
  'editor.format': '格式化',
  'editor.formatTitle': '格式化当前文件 (Shift+Alt+F)',
  'editor.formatMissingInstallable': '{name} 尚未安装，请在左侧「扩展」面板一键安装。',
  'editor.formatMissingCli': '本机未检测到 {name}，可在终端运行：{cmd}',
  'editor.refs': '引用',
  'editor.refsTitle': '查找光标处符号的语义引用 (Shift+F12)',
  'editor.openReferencesPanel': '打开引用面板',
  'editor.findTitle': '在文件内查找 (Cmd/Ctrl+F)',
  'editor.replaceTitle': '在文件内查找并替换 (Cmd/Ctrl+H)',
  'editor.wrap': '换行',
  'editor.wrapTitle': '切换自动换行',
  'editor.diff': '对比',
  'editor.diffTitle': '查看此文件的 Git Diff',
  'editor.quoteToChat': '引用到对话',
  'editor.quoteRangeToChat': '引用 L{start}-{end}',
  'editor.quoteToChatTitle': '将当前文件/选区代码引用回填到会话输入框并返回对话',
  'editor.quoteInserted': '已将代码引用插入会话输入框',
  'editor.quoteFailed': '无法将引用插入当前对话',
  'editor.pin': '置顶文件',
  'editor.unpin': '取消置顶',
  'editor.copyPath': '复制相对路径',
  'editor.copiedPath': '路径已复制',
  'editor.openPreview': '在宿主文件预览抽屉中打开',
  'editor.reload': '从磁盘重新加载',
  'editor.saveAndClose': '保存并关闭',
  'editor.discardAndClose': '放弃更改并关闭',
  'editor.reloadFromDisk': '从磁盘重载',
  'editor.svgViewModeAria': 'SVG 视图模式',
  'editor.svgPreviewMode': '预览',
  'editor.svgSourceMode': '源码',
  'editor.mediaLoading': '正在加载媒体预览...',
  'editor.mediaUnavailable': '当前宿主环境暂不支持文件预览组件。',
  'editor.openWith': '打开方式',
  'editor.openWithAria': '切换文件查看器或设置默认打开方式',
  'editor.viewerMediaPreview': '媒体预览',
  'editor.viewerMarkdownPreview': 'Markdown 预览',
  'editor.viewerCodeEditor': '代码编辑器',
  'editor.viewerDefaultBadge': '默认',
  'editor.setDefaultForExt': '设为 .{ext} 默认打开方式',
  'editor.resetDefaultForExt': '恢复 .{ext} 默认打开方式',
  'editor.mediaLoadFailed': '媒体文件预览失败',
  'editor.mediaOversized': '文件体积过大，无法在标签页内联预览（{size}，上限 {limit}）。',
  'editor.mediaRetry': '重试',
  'editor.mediaOpenSource': '查看源码',
  'editor.mediaOpenExternal': '在抽屉中打开',
  'editor.mediaTypeMeta': '{type} · {mime}',
  'editor.externalModifiedBanner':
    '磁盘文件已在外部修改（例如 Agent 或终端），当前标签有未保存改动或超出自动同步体积上限。',
  'editor.externalDeletedBanner': '该文件已在磁盘上被删除或移动。',
  'editor.keepDraft': '保留当前草稿',
  'editor.saveToRestore': '保存以恢复文件',
  'editor.closeTab': '关闭标签',
  'editor.overwriteAnyway': '强制覆盖',
  'editor.dismiss': '忽略',
  'editor.unsavedPrompt': '关闭前是否保存对 {name} 的更改？',
  'editor.unsavedHint': '未保存 · Cmd/Ctrl+S',
  'editor.synced': '已同步',

  // Quick Open
  'quickOpen.trigger': '快速打开…',
  'quickOpen.title': '快速打开文件',
  'quickOpen.placeholder': '输入文件名模糊搜索（支持 @符号、:行号 直达）…',
  'quickOpen.symbolsShown': '共 {count} 个符号',
  'quickOpen.symbolsNoFile': '请先打开一个文件以搜索符号。',
  'quickOpen.symbolsEmpty': '当前文件中未找到匹配的符号。',
  'quickOpen.goToLinePrompt': '输入行号跳转到 {path}（例如 :42）',
  'quickOpen.clearQuery': '清空输入',
  'quickOpen.listFilesFailed': '获取工作区文件列表失败',
  'quickOpen.indexing': '正在索引工作区文件…',
  'quickOpen.noMatches': '未找到匹配的文件。',
  'quickOpen.jumpActive': '按 Enter 跳转到 {path} 第 {line} 行',
  'quickOpen.jumpLine': '跳转到第 {line} 行',
  'quickOpen.shown': '已显示 {count} 项',
  'quickOpen.capped': ' · 索引上限 5000 个文件',
  'quickOpen.unsaved': '未保存',
  'quickOpen.open': '已打开',
  'quickOpen.hintNav': '选择',
  'quickOpen.hintOpen': '打开',
  'quickOpen.hintClose': '关闭',

  // Workspace Search
  'search.placeholder': '在工作区中搜索...',
  'search.replacePlaceholder': '替换为...',
  'search.includePlaceholder': '包含文件（如 src/**/*.ts）',
  'search.excludePlaceholder': '排除文件（如 **/*.test.ts）',
  'search.searchBtn': '搜索',
  'search.searching': '搜索中...',
  'search.replaceAll': '全部替换',
  'search.toggleReplace': '展开/收起替换框',
  'search.toggleFilters': '展开/收起路径过滤',
  'search.caseSensitive': '区分大小写',
  'search.wholeWord': '全字匹配',
  'search.regex': '使用正则表达式',
  'search.emptyPrompt': '输入关键词在工作区源码中搜索。',
  'search.noResults': '未找到匹配结果。',
  'search.filesToInclude': '包含的文件',
  'search.filesToExclude': '排除的文件',
  'search.tip': '提示：点击任意结果，或按 ↑/↓ + Enter 直接跳转到匹配行。',
  'search.summary': '{files} 个文件中共 {matches} 处匹配 · 已扫描 {scanned} 个文件',
  'search.summaryCapped': '（已达上限）',
  'search.summaryStale': ' · 条件已变更，请重新搜索后再替换',
  'search.unsaved': '未保存',
  'search.unsavedFileTitle': '编辑器中存在未保存更改，请先保存后再替换',
  'search.saveBeforeReplaceTitle': '请先保存编辑器中的未保存更改再替换',
  'search.replaceAllTitle': '替换当前结果中的所有匹配项',
  'search.replaceStaleTitle': '搜索条件已变更，请重新搜索后再替换',
  'search.replaceInFileTitle': '替换 {name} 中的全部匹配',
  'search.replaceInFileAria': '替换 {path} 中的全部匹配',
  'search.replaceMatchTitle': '替换第 {line} 行匹配项',
  'search.replaceMatchAria': '替换 {path}:{line} 的匹配项',
  'search.confirmReplaceAria': '确认全部替换',
  'search.confirmReplaceTitle': '确认替换 {files} 个文件中的 {matches} 处匹配？',
  'search.confirmReplaceAllDirty': '所有匹配文件均有未保存更改',
  'search.confirmReplaceCapped':
    '搜索结果已达上限（{reason}），全部替换仅修改当前列出的 {files} 个匹配文件。',
  'search.cappedReasonFiles': '文件数上限',
  'search.cappedReasonMatches': '匹配数上限',
  'search.confirmReplaceSkipping': '将跳过 {count} 个未保存标签页（保存后方可包含）：',
  'search.confirmReplaceMore': '……以及另外 {count} 项',
  'search.confirmReplaceBtn': '确认替换',
  'search.replacing': '替换中...',
  'search.skippedAllDirty': '已跳过替换：所有目标文件在编辑器中均有未保存更改。',
  'search.skippedSingleDirty': '已跳过 {name}：请先保存编辑器中的未保存更改后再替换。',
  'search.replacedDone': '已在 {files} 个文件中替换 {count} 处匹配。',
  'search.replacedWithSkips': '已在 {files} 个文件中替换 {count} 处匹配；{notes}。',
  'search.skipDirtyNote': '跳过 {count} 个未保存文件',
  'search.skipOtherNote': '跳过 {count} 个非文本/不可读文件',
  'explorer.menuAria': '文件树操作',
  'explorer.menuNewFile': '新建文件...',
  'explorer.menuNewFolder': '新建文件夹...',
  'explorer.menuOpen': '打开',
  'explorer.menuPinFile': '置顶文件',
  'explorer.menuUnpinFile': '取消置顶',
  'explorer.menuRename': '重命名',
  'explorer.menuCopyRelativePath': '复制相对路径',
  'explorer.toastRenamed': '已重命名为 {name}',
  'explorer.toastDeleted': '已删除 {name}',
  'explorer.menuCopiedRelativePath': '已复制相对路径',
  'explorer.menuDelete': '删除',
  'explorer.menuFindInFolder': '在文件夹中查找...',
  'explorer.menuFindInWorkspace': '在工作区中查找...',
  'explorer.menuOpenInTerminal': '在集成终端中打开',
  'explorer.menuRevealInFileManager': '在文件管理器中显示',
  'explorer.menuOpenChanges': '查看更改',
  'explorer.menuAddToChat': '添加到对话',
  'explorer.menuCut': '剪切',
  'explorer.menuCopy': '复制',
  'explorer.menuPaste': '粘贴',
  'explorer.menuDuplicate': '创建副本',
  'explorer.menuCopyName': '复制名称',
  'explorer.menuCopiedName': '已复制名称',
  'explorer.menuCollapseSubfolders': '折叠子文件夹',
  'explorer.menuRefreshFolder': '刷新',
  'explorer.toastCut': '已剪切 {name}，选择目标位置后粘贴',
  'explorer.toastCopied': '已复制 {name}',
  'explorer.toastPasted': '已粘贴 {name}',
  'explorer.toastMoved': '已移动到 {path}',
  'explorer.toastDuplicated': '已创建副本 {name}',
  'explorer.toastAddedToChat': '已将 {name} 添加到对话',
  'explorer.toastTerminalUnavailable': '当前会话暂不可用集成终端。',
  'explorer.toastRevealFailed': '无法打开文件管理器。',
  'explorer.selectedCount': '已选 {count} 项',
  'explorer.clearSelection': '取消选择',
  'explorer.menuAddSelectedToChat': '将已选 {count} 项添加到对话',
  'explorer.menuDeleteSelected': '删除已选 {count} 项',
  'explorer.menuCompareSelected': '对比选中的两个文件',
  'explorer.menuSelectForCompare': '选择以进行比较',
  'explorer.menuCompareWithSelected': '与 {name} 对比',
  'explorer.menuRunTestInTerminal': '在终端运行此测试',
  'explorer.menuAskAiReviewChanges': '让 AI Review 更改',
  'explorer.menuAskAiExplainFolder': '让 AI 概览此目录',
  'explorer.dialogDeleteBatchTitle': '确认删除已选的 {count} 个项目？',
  'explorer.dialogDeleteBatchDesc': '将从工作区永久删除以下 {count} 个项目及其全部子文件：',
  'explorer.toastBatchDeleted': '已删除 {count} 个项目',
  'explorer.toastBatchMoved': '已移动 {count} 个项目到 {dest}',
  'explorer.toastBatchAddedToChat': '已将 {count} 个项目添加到对话',
  'explorer.toastUploadedFiles': '已拖入 {count} 个文件到 {dest}',
  'explorer.toastUploadSkipped': '已跳过 {count} 个二进制或超大文件',
  'explorer.toastSelectedForCompare': '已选择 {name} 用于对比',
  'explorer.toastTestStarted': '已在终端运行 {name} 测试',
  'explorer.toastAiPromptInserted': '已插入到右侧对话输入框',
  'explorer.compareTitle': '文件对比',
  'explorer.compareSwap': '交换左右',
  'explorer.compareIdentical': '两个文件内容完全一致。',
  'explorer.compareLoading': '正在加载对比文件...',
  'explorer.compareUnified': '单栏',
  'explorer.compareSplit': '分栏',
  'explorer.compareClose': '关闭',
  'tabs.menuAria': '标签页操作',
  'tabs.close': '关闭',
  'tabs.closeOthers': '关闭其他',
  'tabs.closeToRight': '关闭右侧',
  'tabs.closeSaved': '关闭已保存',
  'tabs.pin': '置顶文件',
  'tabs.unpin': '取消置顶',
  'tabs.revealInExplorer': '在文件树中定位',
  'tabs.revealInFileManager': '在文件管理器中显示',
  'tabs.copyRelativePath': '复制相对路径',
  'tabs.copyName': '复制名称',
  'explorer.dialogDeleteFolderTitle': '确认删除文件夹及其全部内容？',
  'explorer.dialogDeleteFileTitle': '确认删除文件？',
  'explorer.dialogRenameDirtyTitle': '存在未保存草稿，是否继续重命名？',
  'explorer.dialogDeleteFolderDesc': '将从工作区永久删除 {path} 及其包含的所有子文件。',
  'explorer.dialogDeleteFileDesc': '将从工作区永久删除 {path}。',
  'explorer.dialogDeleteDirtyWarn': '以下 {count} 个已打开标签页有未保存更改，将被丢弃：',
  'explorer.dialogRenameDirtyDesc':
    '将 {from} 重命名为 {to} 会影响 {count} 个未保存标签页，草稿将自动迁移至新路径。',
  'explorer.dialogMoreItems': '……以及另外 {count} 项',
  'explorer.dialogDeleteConfirm': '永久删除',
  'explorer.dialogDeleting': '删除中...',
  'explorer.dialogRenameConfirm': '重命名并保留草稿',
  'explorer.dialogRenaming': '重命名中...',

  // Problems & References
  'problems.ariaLabel': '诊断与引用面板',
  'problems.viewTabsAria': '底部面板视图',
  'problems.filterAria': '按严重程度筛选问题',
  'problems.tabProblems': '问题 ({count})',
  'problems.tabReferences': '引用 ({count})',
  'problems.filterAll': '全部 ({count})',
  'problems.filterErrors': '错误 ({count})',
  'problems.filterWarnings': '警告 ({count})',
  'problems.noProblems': '当前工作区未检测到问题。',
  'problems.noProblemsInFilter': '当前筛选条件下未检测到问题。',
  'problems.searchingReferences': '正在搜索语义引用...',
  'problems.noReferences': '未找到该符号的引用。',
  'problems.referencesHint': '将光标放在符号上并点击「引用」(Shift+F12) 查看所有引用位置。',
  'problems.closePanel': '关闭面板',
  'problems.closePanelTitle': '关闭面板 (Esc)',

  // Status bar
  'status.openGitDiff': '打开 Git Diff',
  'status.noGitRepo': '非 Git 仓库',
  'status.noGitRepoTitle': '当前项目目录未初始化 Git 仓库',
  'status.offline': 'IDE 离线',
  'status.changed': '{count} 个变更',
  'status.lspDiagnosticsTitle': 'LSP 诊断：{errors} 个错误，{warnings} 个警告',
  'status.search': '搜索',
  'status.searchTitle': '在工作区文件中全局搜索',
  'status.tools': '{count} 次工具调用',
  'status.toolsTitle': '当前工作区会话中观测到的 AI 工具调用次数',
  'status.noGit': '非 Git 仓库',

  // Editor Extensions Sidebar
  'extensions.title': '扩展',
  'extensions.enabledCount': '{enabled}/{total}',
  'extensions.refresh': '刷新扩展列表',
  'extensions.scopeLabel': '配置作用域',
  'extensions.scopeGlobal': '全局',
  'extensions.scopeProject': '当前项目',
  'extensions.searchPlaceholder': '搜索编辑器扩展...',
  'extensions.searchAria': '搜索编辑器扩展',
  'extensions.clearFilter': '清空筛选',
  'extensions.filterAria': '按分类筛选扩展',
  'extensions.filterAll': '全部',
  'extensions.filterRecommended': '推荐',
  'extensions.filterLsp': '语言服务',
  'extensions.filterEditor': '编辑增强',
  'extensions.loading': '正在加载扩展...',
  'extensions.loadError': '加载编辑器扩展失败。',
  'extensions.retry': '重试',
  'extensions.unavailable': '当前宿主未启用编辑器扩展服务。',
  'extensions.emptyFilter': '没有符合当前筛选条件的扩展。',
  'extensions.recommendedBadge': '推荐',
  'extensions.projectOverrideBadge': '项目覆盖',
  'extensions.kindLsp': 'LSP',
  'extensions.kindFeature': '增强',
  'extensions.kindSnippets': '片段',
  'extensions.kindFormatter': '格式化',
  'extensions.kindSchema': '规范',
  'extensions.statusActive': '已启用',
  'extensions.statusRunning': '运行中',
  'extensions.statusStarting': '启动中',
  'extensions.statusIdle': '就绪',
  'extensions.statusMissingBinary': '缺少可执行文件',
  'extensions.statusError': '异常',
  'extensions.statusDisabled': '已停用',
  'extensions.restart': '重启',
  'extensions.restarted': '已重启语言服务器',
  'extensions.actionFailed': '更新扩展状态失败',
  'extensions.overrideAria': '{name} 的项目级覆盖设置',
  'extensions.overrideInherit': '继承全局',
  'extensions.overrideOn': '启用',
  'extensions.overrideOff': '禁用',
  'extensions.install': '安装',
  'extensions.installing': '安装中…',
  'extensions.statusNotInstalled': '未安装',
  'extensions.installingProgress': '正在下载并校验…',
  'extensions.installedToast': '已安装 {name}',
  'extensions.uninstall': '卸载',
  'extensions.confirmUninstall': '确认卸载',
  'extensions.cancel': '取消',
  'extensions.copy': '复制',
  'extensions.copied': '已复制',
  'extensions.copyInstallCmd': '复制安装命令',
  'extensions.redetect': '重新检测',
  'extensions.redetectTitle': '重新检测本机运行时并热启语言服务',
  'extensions.sourceWorkspace': '工作区',
  'extensions.sourceManaged': '托管',
  'extensions.sourceSystemPath': '系统',
  'extensions.settings': '设置',
  'extensions.save': '保存',
  'editorExtensions.items.tailwindcss.name': 'Tailwind CSS 语言服务',
  'editorExtensions.items.tailwindcss.description':
    '提供 Tailwind CSS 类名补全、悬停预览及 v3/v4 指令支持。',
  'editorExtensions.settings.registryMode.label': '镜像源模式',
  'editorExtensions.settings.registryMode.description': '零 npm 托管安装使用的包仓库源策略。',
  'editorExtensions.settings.customRegistryUrl.label': '自定义镜像地址',
  'editorExtensions.settings.customRegistryUrl.description':
    '当镜像源模式设为 custom 时使用的包仓库地址。',
  'editorExtensions.settings.tailwindConfigFile.label': 'Tailwind 入口 / 配置文件路径',
  'editorExtensions.settings.tailwindConfigFile.description':
    'Tailwind v4 主 CSS 入口（如 frontend/src/styles.css）或 v3 配置文件相对路径，留空自动探测。',
  'editorExtensions.settings.tailwindClassFunctions.label': '类名辅助函数列表',
  'editorExtensions.settings.tailwindClassFunctions.description':
    '逗号分隔的类名拼接函数名（如 cn, clsx, cva, twMerge），用于触发补全与预览。',
  'editorExtensions.settings.emmetTriggerOnTab.label': 'Tab 键直接展开缩写',
  'editorExtensions.settings.emmetTriggerOnTab.description':
    '在无选区且补全弹窗未打开时，按 Tab 键直接展开 Emmet 缩写。',
  'editorExtensions.settings.emmetShowSuggestions.label': '在补全弹窗中显示缩写建议',
  'editorExtensions.settings.emmetShowSuggestions.description':
    '在自动补全列表中展示 Emmet 缩写候选项与展开预览。',
  'editorExtensions.settings.formatOnSave.label': '保存时自动格式化（Format on Save）',
  'editorExtensions.settings.formatOnSave.description':
    '按 Cmd/Ctrl+S 保存前自动执行格式化（2.5s 超时保护，不阻塞保存）。',
  'editorExtensions.settings.emmetDefaultLang.label': 'HTML 默认语言属性（lang）',
  'editorExtensions.settings.emmetDefaultLang.description':
    '展开 HTML 模板（!）时默认写入的 lang 属性值，例如 en 或 zh-CN。',
  'editorExtensions.settings.tsEngine.label': '语言服务引擎',
  'editorExtensions.settings.tsEngine.description':
    'auto 优先使用托管/工作区 TSServer（完整 VS Code Quick Fix 与重构），未安装时自动回退至内置 TS7 Native。',
  'editorExtensions.items.typescript.name': 'TypeScript / JavaScript 语言服务',
  'editorExtensions.items.typescript.description':
    '为 TS/JS 提供实时诊断、补全、悬停导航及一键安装的完整 VS Code Quick Fix 与重构能力。',
  'editorExtensions.items.python.name': 'Python 语言服务',
  'editorExtensions.items.python.description': '为 Python 项目提供静态检查、补全与跳转定义。',
  'editorExtensions.items.go.name': 'Go 语言服务 (gopls)',
  'editorExtensions.items.go.description': '为 Go 模块提供类型检查、补全与引用查找。',
  'editorExtensions.items.rust.name': 'Rust 语言服务 (rust-analyzer)',
  'editorExtensions.items.rust.description': '为 Cargo 工程提供语义诊断、补全与定义导航。',
  'editorExtensions.items.ruffLsp.name': 'Ruff Python 语言服务 (ruff server)',
  'editorExtensions.items.ruffLsp.description':
    '基于 Astral 官方 Ruff 提供极速 Python Lint 诊断、Quick Fix 与自动整理导入。',
  'editorExtensions.items.htmlLsp.name': 'HTML 语言服务 (vscode-html-language-server)',
  'editorExtensions.items.htmlLsp.description':
    '基于 VS Code 官方 HTML 语言服务提供补全、悬停文档与结构校验。',
  'editorExtensions.items.cssLsp.name': 'CSS/SCSS/Less 语言服务 (vscode-css-language-server)',
  'editorExtensions.items.cssLsp.description':
    '基于 VS Code 官方 CSS/SCSS/Less 语言服务提供诊断、补全、色块与快速修复。',
  'editorExtensions.items.jsonLsp.name': 'JSON 语言服务 (vscode-json-language-server)',
  'editorExtensions.items.jsonLsp.description':
    '基于 VS Code 官方 JSON/JSONC 语言服务提供 Schema 校验、悬停提示与补全。',
  'editorExtensions.items.yamlLsp.name': 'YAML 语言服务 (yaml-language-server)',
  'editorExtensions.items.yamlLsp.description':
    '基于 Red Hat 官方 YAML 语言服务提供 SchemaStore 校验、补全与快速修复。',
  'editorExtensions.items.clangd.name': 'C/C++ 语言服务 (clangd)',
  'editorExtensions.items.clangd.description':
    '基于 LLVM 官方 clangd 提供 clang-tidy 诊断、Quick Fix 与头文件自动插入。',
  'editorExtensions.items.javaLsp.name': 'Java 语言服务 (Eclipse JDT LS)',
  'editorExtensions.items.javaLsp.description':
    '基于 Eclipse 官方 JDT 语言服务为 Maven / Gradle 工程提供完整语义分析与重构。',
  'editorExtensions.items.vueLsp.name': 'Vue 语言服务 (@vue/language-server 2.2)',
  'editorExtensions.items.vueLsp.description':
    'Vue 官方单进程模式语言服务，提供 SFC 模板、脚本与 TypeScript 补全与诊断。',
  'editorExtensions.items.svelteLsp.name': 'Svelte 语言服务 (svelte-language-server)',
  'editorExtensions.items.svelteLsp.description':
    'Svelte 官方组件诊断、补全与 TypeScript 跳转支持。',
  'editorExtensions.items.zigLsp.name': 'Zig 语言服务 (zls)',
  'editorExtensions.items.zigLsp.description':
    'Zig 语言服务器，支持语义补全、悬停文档与 build.zig 工程解析。',
  'editorExtensions.items.tomlLsp.name': 'TOML 语言服务 (Taplo)',
  'editorExtensions.items.tomlLsp.description':
    '为 Cargo.toml、pyproject.toml 等 TOML 配置提供 Schema 校验与智能补全。',
  'editorExtensions.items.luaLsp.name': 'Lua 语言服务 (lua-language-server)',
  'editorExtensions.items.luaLsp.description': 'LuaLS 静态分析、类型注解补全与工作区符号导航。',
  'editorExtensions.items.prismaLsp.name': 'Prisma 语言服务 (@prisma/language-server)',
  'editorExtensions.items.prismaLsp.description':
    '为 Prisma 数据模型文件提供 Schema 校验、模型补全与格式化支持。',
  'editorExtensions.items.bashLsp.name': 'Bash / Shell 语言服务 (bash-language-server)',
  'editorExtensions.items.bashLsp.description':
    '为 Bash 与 POSIX Shell 脚本提供补全、悬停文档与语法诊断。',
  'editorExtensions.items.dockerfileLsp.name': 'Dockerfile 语言服务',
  'editorExtensions.items.dockerfileLsp.description':
    '为 Dockerfile / Containerfile 提供指令补全、悬停文档与最佳实践检查。',
  'editorExtensions.items.markdownLsp.name': 'Markdown 语言服务 (Marksman)',
  'editorExtensions.items.markdownLsp.description':
    '为 Markdown 文档提供标题引用、链接跳转与跨文档符号诊断。',
  'editorExtensions.items.kotlinLsp.name': 'Kotlin 语言服务 (kotlin-language-server)',
  'editorExtensions.items.kotlinLsp.description':
    '为 Gradle 与 Maven Kotlin 工程提供诊断、补全与跳转（需本机 JDK 17+）。',
  'editorExtensions.items.emmet.name': 'Emmet 缩写展开',
  'editorExtensions.items.emmet.description':
    '支持 HTML、JSX/TSX（自动 className）与 CSS 缩写快速展开。',
  'editorExtensions.items.jsxAutoClose.name': 'JSX / HTML 标签自动闭合',
  'editorExtensions.items.jsxAutoClose.description':
    '输入 > 时自动补全闭合标签，自动跳过空标签与 TS 泛型。',
  'editorExtensions.items.reactSnippets.name': 'React & TypeScript 代码片段',
  'editorExtensions.items.reactSnippets.description':
    '内置常用 React 组件、Hooks 与 TypeScript 模板片段。',
  'editorExtensions.items.prettier.name': 'Prettier 代码格式化',
  'editorExtensions.items.prettier.description':
    '使用工作区或托管 Prettier 格式化 Markdown/MDX、JSON/JSONC、YAML、TS/JS、CSS/SCSS/LESS、HTML 与 GraphQL。',
  'editorExtensions.items.biome.name': 'Biome 代码格式化',
  'editorExtensions.items.biome.description':
    '使用工作区、托管或本机 Biome 高速格式化 TS/JS、JSON/JSONC 与 CSS。',
  'editorExtensions.items.ruff.name': 'Ruff Python 格式化',
  'editorExtensions.items.ruff.description':
    '使用本机 Ruff（ruff format）高速格式化 Python 代码，兼容 Black 规范。',
  'editorExtensions.items.gofmt.name': 'Go 格式化 (gofmt)',
  'editorExtensions.items.gofmt.description': '使用 Go 官方工具链 gofmt 格式化 Go 源码。',
  'editorExtensions.items.rustfmt.name': 'Rust 格式化 (rustfmt)',
  'editorExtensions.items.rustfmt.description':
    '使用 Rust 官方 rustfmt 格式化 Rust 源码（自动遵循 rustfmt.toml）。',
  'editorExtensions.items.taplo.name': 'Taplo TOML 格式化',
  'editorExtensions.items.taplo.description':
    '使用托管或本机 Taplo 格式化 Cargo.toml、pyproject.toml 等 TOML 配置文件。',
  'editorExtensions.items.shfmt.name': 'Shell 脚本格式化 (shfmt)',
  'editorExtensions.items.shfmt.description':
    '使用本机 shfmt 格式化 Bash / Zsh / POSIX Shell 脚本。',
  'editorExtensions.items.pathIntellisense.name': '相对路径智能补全',
  'editorExtensions.items.pathIntellisense.description':
    '在 import/路径字符串内输入 ./ 或 ../ 时自动补全工作区文件与目录。',
  'editorExtensions.items.todoHighlight.name': 'TODO / FIXME 注释高亮',
  'editorExtensions.items.todoHighlight.description':
    '以语义主题色弱高亮 TODO、FIXME、BUG、HACK 与 NOTE 注释标记。',
  'editorExtensions.items.jsonSchemas.name': '内置离线 JSON Schema',
  'editorExtensions.items.jsonSchemas.description':
    '为 package.json、tsconfig.json 与 atelier-plugin.json 提供离线字段补全与校验。',
  'editorExtensions.items.inlineGitBlame.name': '行尾 Git Blame 弱提示',
  'editorExtensions.items.inlineGitBlame.description':
    '在当前光标行尾以克制弱色调展示最近提交者、相对时间与提交摘要。',
};

export const PLUGIN_I18N_DICTIONARIES: Readonly<
  Record<PluginLocale, Record<PluginMessageKey, string>>
> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
};

export function formatPluginMessage(
  locale: PluginLocale,
  key: PluginMessageKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  const template = PLUGIN_I18N_DICTIONARIES[locale][key] ?? EN_MESSAGES[key];
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (_match, name: string) =>
    params[name] !== undefined ? String(params[name]) : `{${name}}`,
  );
}

const localeListeners = new Set<() => void>();
let currentLocale: PluginLocale = resolvePluginLocale();
let langObserver: MutationObserver | null = null;

function ensureLangObserver(): void {
  if (langObserver || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  currentLocale = resolvePluginLocale();
  langObserver = new MutationObserver(() => {
    const next = resolvePluginLocale();
    if (next !== currentLocale) {
      currentLocale = next;
      for (const listener of localeListeners) {
        try {
          listener();
        } catch {
          // isolate individual subscriber errors
        }
      }
    }
  });
  langObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
}

function subscribeLocale(listener: () => void): () => void {
  ensureLangObserver();
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
    if (localeListeners.size === 0 && langObserver) {
      langObserver.disconnect();
      langObserver = null;
    }
  };
}

function getLocaleSnapshot(): PluginLocale {
  return currentLocale;
}

export function usePluginI18n(): {
  readonly locale: PluginLocale;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
} {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, () => 'en' as const);
  const t = useCallback(
    (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) =>
      formatPluginMessage(locale, key, params),
    [locale],
  );
  return { locale, t };
}
