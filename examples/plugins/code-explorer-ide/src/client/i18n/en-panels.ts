/**
 * @file examples/plugins/code-explorer-ide/src/client/i18n/en-panels.ts
 * @implementation Code Explorer IDE 英文扩展面板与高级功能文案词典。
 * @updated 2026-12-28T13:54:00-08:00
 */

export const EN_PANELS_MESSAGES = {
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
  'extensions.filterVim': 'Vim',
  'extensions.kindVim': 'Vim',
  'extensions.vimInactiveNotice': 'Vim mode is currently off. Extensions take effect once enabled.',
  'extensions.vimEnableAction': 'Enable Vim',
  'editor.vimModeToggleTitle': 'Click to toggle Vim / Nvim keymap mode',
  'editor.vimModeOn': 'Vim',
  'editor.vimModeOff': 'Vim',
  'editorExtensions.items.vimRelativeNumbers.name': 'Hybrid relative line numbers',
  'editorExtensions.items.vimRelativeNumbers.description':
    'Shows absolute number on the current line and relative offsets elsewhere for faster jumps.',
  'editorExtensions.items.vimFolding.name': 'Code folding (za / zc / zo / zM / zR)',
  'editorExtensions.items.vimFolding.description':
    'Bridges Monaco folding commands for single block, recursive (zC/zO), and full-file folds.',
  'editorExtensions.items.vimComment.name': 'Comment operator (gcc / gc)',
  'editorExtensions.items.vimComment.description':
    'Toggle line comments with gcc in Normal mode and gc in Visual mode.',
  'editorExtensions.items.vimClipboard.name': 'System clipboard registers ("+ / "*)',
  'editorExtensions.items.vimClipboard.description':
    'Syncs yank and paste operations with the OS clipboard via "+ and "* registers.',
  'editorExtensions.settings.vimClipboardUnnamedplus.label':
    'Use system clipboard by default (unnamedplus)',
  'editorExtensions.settings.vimClipboardUnnamedplus.description':
    'When enabled, standard yank and paste operations read/write the OS clipboard.',
  'editorExtensions.items.vimTabNavigation.name': 'Tab navigation (gt / gT)',
  'editorExtensions.items.vimTabNavigation.description':
    'Cycle through open editor tabs with gt (next) and gT (previous).',
  'editorExtensions.items.vimEscapeClearSearch.name': 'Esc clears search highlights',
  'editorExtensions.items.vimEscapeClearSearch.description':
    'Pressing Esc in Normal mode clears active search highlights (:nohlsearch).',
  'editorExtensions.items.vimInsertEscape.name': 'Insert mode escape sequence',
  'editorExtensions.items.vimInsertEscape.description':
    'Exit Insert mode back to Normal mode quickly with a two-key sequence.',
  'editorExtensions.settings.vimInsertEscapeSequence.label': 'Escape sequence',
  'editorExtensions.settings.vimInsertEscapeSequence.description':
    'Choose jk or jj to exit Insert mode.',
  'editorExtensions.items.vimCenterOnSearch.name': 'Center viewport on search (n / N)',
  'editorExtensions.items.vimCenterOnSearch.description':
    'Automatically centers the cursor line after jumping with n or N.',
  'editorExtensions.items.vimMoveAndIndent.name': 'Visual move & indent (J / K / < / >)',
  'editorExtensions.items.vimMoveAndIndent.description':
    'Move selected lines up/down with K/J and indent/outdent with >/< in Visual mode.',
  'editorExtensions.items.vimDiagnosticNav.name': 'Diagnostic navigation ([d / ]d)',
  'editorExtensions.items.vimDiagnosticNav.description':
    'Jump to previous or next LSP diagnostic marker with [d and ]d in Normal mode.',
  'editorExtensions.items.vimCheatsheet.name': 'Vim keymap cheatsheet (g? / <Space>?)',
  'editorExtensions.items.vimCheatsheet.description':
    'Opens a categorized, searchable reference of shortcuts for all currently enabled Vim extensions.',
  'editor.vimCheatsheetTriggerTitle': 'Open Vim keymap cheatsheet (g? / <Space>?)',
  'vimCheatsheet.title': 'Vim Keymap Cheatsheet',
  'vimCheatsheet.activeCount': '{enabled}/{total} Vim extensions active',
  'vimCheatsheet.manageExtensions': 'Manage Vim extensions',
  'vimCheatsheet.close': 'Close',
  'vimCheatsheet.searchPlaceholder': 'Search keys or actions (e.g. za, gcc, fold)...',
  'vimCheatsheet.showDisabled': 'Show disabled',
  'vimCheatsheet.categoriesAria': 'Filter Vim shortcuts by category',
  'vimCheatsheet.categoryAll': 'All',
  'vimCheatsheet.empty': 'No matching Vim shortcuts found.',
  'vimCheatsheet.disabledTag': 'Disabled',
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
  'editorExtensions.settings.oxlintRun.label': 'Lint Trigger',
  'editorExtensions.settings.oxlintRun.description':
    'Run Oxlint diagnostics live while typing (onType) or only when saving files (onSave).',
  'editorExtensions.settings.oxlintConfigPath.label': 'Config File Path',
  'editorExtensions.settings.oxlintConfigPath.description':
    'Optional custom .oxlintrc.json path relative to the workspace root (leave empty to auto-discover).',
  'editorExtensions.settings.oxlintTypeAware.label': 'Type-Aware Linting',
  'editorExtensions.settings.oxlintTypeAware.description':
    'Enable type-aware Promise and TypeScript rules in the editor (requires oxlint-tsgolint in the project).',
  'editorExtensions.settings.oxlintUnusedDisableDirectives.label': 'Unused Disable Directives',
  'editorExtensions.settings.oxlintUnusedDisableDirectives.description':
    'Report redundant // oxlint-disable comments as allow (ignored), warn, or deny (error).',
  'editorExtensions.settings.tsEngine.label': 'Language Server Engine',
  'editorExtensions.settings.tsEngine.description':
    'auto prefers installed TSServer (full VS Code Quick Fixes & Refactors) and falls back to built-in TS7 Native.',
  'editorExtensions.items.astGrep.name': 'AST Rules Engine (ast-grep LSP)',
  'editorExtensions.items.astGrep.description':
    'Built-in structural AST rule diagnostics and deterministic Quick Fixes powered by bundled ast-grep.',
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
  'editorExtensions.items.oxlint.name': 'Oxlint Linter (LSP)',
  'editorExtensions.items.oxlint.description':
    'Rust-powered Oxc linter via resident oxlint --lsp with real-time diagnostics, React/A11y/Import checks, and Quick Fixes.',
  'editorExtensions.items.oxfmt.name': 'Oxfmt Code Formatter (LSP)',
  'editorExtensions.items.oxfmt.description':
    'Rust-powered Prettier-compatible formatter via resident oxfmt --lsp for TS/JS, JSON/JSONC, CSS/SCSS/LESS, HTML, Markdown/MDX, YAML, TOML, GraphQL, Vue, Svelte, and Astro.',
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

  // Language Picker & Custom Local Stdio LSP
  'editor.languageModeTitle': 'Select Language Mode',
  'editor.languageSearchPlaceholder': 'Search language mode...',
  'editor.languageAutoDetect': 'Auto Detect (Reset)',
  'editor.languageAssociatePattern': 'Always open {pattern} as {lang}',
  'editor.languageClearAssociation': 'Clear default association for {pattern} ({lang})',
  'editor.languageAssociationSaved': 'Associated {pattern} with {lang}',
  'editor.languageAssociationCleared': 'Cleared association for {pattern}',
  'extensions.addCustomLsp': 'Add Custom LSP',
  'extensions.customBadge': 'Custom',
  'extensions.edit': 'Edit',
  'extensions.delete': 'Delete',
  'extensions.confirmDelete': 'Confirm Delete',
  'extensions.logs': 'Logs',
  'customLsp.addTitle': 'Add Custom Local Stdio LSP',
  'customLsp.editTitle': 'Edit Custom Local Stdio LSP',
  'customLsp.modeLabel': 'Configuration mode',
  'customLsp.modeForm': 'Form',
  'customLsp.modeJson': 'JSON',
  'customLsp.presetPlaceholder': 'Quick-fill from 17 presets (Terraform, Zig, Ruby, Gleam...)',
  'customLsp.presetNoMatch': 'No matching presets or languages.',
  'customLsp.fieldId': 'Server ID (custom.*)',
  'customLsp.fieldName': 'Display Name',
  'customLsp.fieldCommand': 'Command (PATH or absolute path)',
  'customLsp.fieldArgs': 'Arguments (space separated)',
  'customLsp.fieldLanguageId': 'LSP Language ID',
  'customLsp.fieldExtensions': 'Extensions (e.g. .tf, .tfvars)',
  'customLsp.fieldFilenames': 'Exact Filenames (optional)',
  'customLsp.fieldRootMarkers': 'Root Markers (e.g. .git, Cargo.toml)',
  'customLsp.fieldRequireRootMarker': 'Require root marker before starting',
  'customLsp.builtinCoexistHint':
    'A built-in LSP already covers this language. Custom LSP runs at higher priority (150) alongside it; you can disable the built-in one if you prefer exclusive results.',
  'customLsp.testBtn': 'Test Connection',
  'customLsp.testing': 'Testing...',
  'customLsp.saving': 'Saving...',
  'customLsp.testSuccess': 'Handshake succeeded',
  'customLsp.testFailed': 'Handshake failed',
  'customLsp.errInvalidId':
    'ID must start with "custom." followed by lowercase letters, numbers, dots, underscores, or hyphens.',
  'customLsp.errRequiredFields': 'Display Name, Language ID, and Command are required.',
  'customLsp.errExtensionsRequired': 'Provide at least one file extension or exact filename.',
  'customLsp.errInvalidJson': 'Invalid JSON configuration.',
  'customLsp.logsTitle': 'LSP Logs — {name}',
  'customLsp.logsLoading': 'Loading logs...',
  'customLsp.logsEmpty': 'No stderr or protocol log messages captured yet.',

  // AST Rules Modal & Inline AI Fix
  'problems.astRulesBtn': 'AST Rules',
  'problems.astRulesTitle': 'Manage AST rules and Before/After Rule Builder',
  'problems.aiFixBtn': 'AI Fix',
  'problems.aiFixTitle': 'Run inline AI fix for this diagnostic',
  'astRules.modalTitle': 'AST Rules & Rule Builder',
  'astRules.tabsAria': 'AST rules modal sections',
  'astRules.refresh': 'Refresh',
  'astRules.tabRules': 'Project Rules',
  'astRules.tabBuilder': 'Rule Builder',
  'astRules.noProject': 'Open a project workspace to manage AST rules.',
  'astRules.loading': 'Loading AST rules and local preferences...',
  'astRules.loadFailed': 'Failed to load AST rules.',
  'astRules.saveFailed': 'Failed to save local rule preference.',
  'astRules.emptyRules': 'No AST rules found in this project.',
  'astRules.localPrefsCaption':
    'Local preferences are saved in your local SQLite database and never modify .atelier/ast-rules/*.yml.',
  'astRules.badgeZeroToken': '0 Token',
  'astRules.badgeAiFix': 'AI Fix',
  'astRules.toggleRuleAria': 'Toggle local preference for {id}',
  'astRules.localNotePlaceholder': 'Optional local note...',
  'astRules.localNoteAria': 'Local note for {id}',
  'astRules.showExamples': 'Preview examples',
  'astRules.hideExamples': 'Hide examples',
  'astRules.invalidExamplesTitle': 'Invalid (triggers diagnostic)',
  'astRules.validExamplesTitle': 'Valid (allowed)',
  'astRules.ruleYamlTitle': 'Rule YAML',
  'astRules.loadInBuilder': 'Load in Builder',
  'astRules.searchPlaceholder': 'Filter by rule ID, message, or note...',
  'astRules.filterAria': 'Filter AST rules',
  'astRules.filterAll': 'All',
  'astRules.filterDisabled': 'Disabled',
  'astRules.noMatchingRules': 'No AST rules match the current filter.',
  'astRules.metavarHint': 'Supports $A, $$$ARGS wildcards',
  'astRules.testExamplesSection': 'Test examples (Valid / Invalid)',
  'astRules.previewEmptyHint':
    'Enter a Before pattern on the left and click Test & Preview to run ast-grep test, inspect YAML, and measure blast radius.',
  'astRules.previewRunningHint': 'Running ast-grep test and repository blast radius scan...',
  'astRules.testOutputTitle': 'ast-grep test output',
  'astRules.close': 'Close',
  'astRules.builderCaption':
    'Paste concrete Before (bad) and optional After (fixed) code snippets to generate and test an ast-grep rule.',
  'astRules.fieldId': 'Rule ID (kebab-case)',
  'astRules.fieldLanguage': 'Language',
  'astRules.fieldSeverity': 'Severity',
  'astRules.fieldMessage': 'Diagnostic Message',
  'astRules.messagePlaceholder': 'Describe why this pattern should be avoided',
  'astRules.fieldBeforeCode': 'Before (bad code)',
  'astRules.beforePlaceholder': 'eval(userInput)',
  'astRules.fieldAfterCode': 'After (optional fixed code)',
  'astRules.afterPlaceholder': 'safeParse(userInput)',
  'astRules.fieldValidExamples': 'Valid examples (optional, separate by blank line)',
  'astRules.fieldInvalidExamples': 'Invalid examples (optional, separate by blank line)',
  'astRules.examplesPlaceholder': 'const ok = safeParse(raw);',
  'astRules.errInvalidId': 'Rule ID must be kebab-case (lowercase letters, digits, hyphens).',
  'astRules.errMessageRequired': 'Diagnostic message is required.',
  'astRules.errBeforeCodeRequired': 'Before (bad code) snippet is required.',
  'astRules.testAndPreview': 'Test & Preview',
  'astRules.previewing': 'Testing...',
  'astRules.previewFailed': 'Failed to test and preview AST rule.',
  'astRules.previewTestLabel': 'ast-grep test',
  'astRules.testPassed': 'Passed',
  'astRules.testFailed': 'Failed',
  'astRules.blastRadiusCount': 'Blast Radius: {count} matches',
  'astRules.blastRadiusWarning':
    'High blast radius: {count} workspace matches exceed the {threshold}-match threshold. Consider narrowing your pattern before saving.',
  'astRules.copyYaml': 'Copy YAML',
  'astRules.sampleMatchesLabel': 'Sample matches',
  'astRules.removeMatchToggle': "Remove match (fix: '')",
  'astRules.removeMatchHint':
    "Deletion mode active: matched AST nodes will be removed automatically (emits fix: '', 0-Token deterministic fix).",
  'astRules.previewStaleHint': 'Draft or examples changed since last test.',
  'astRules.refreshPreview': 'Re-run',
  'astRules.exampleRewriteTitle': 'Example Rewrite Preview (Before → After)',
  'astRules.exampleNotMatched': 'Not matched',
  'astRules.exampleMatchedNoFix': 'Matched (no fix)',
  'astRules.exampleRewritten': 'Rewritten',
  'astRules.exampleUnchanged': 'Matched (unchanged)',
  'astRules.exampleDeleted': '(matched code removed)',
  'astRules.exampleNoFixHint':
    'Add After code on the left or enable "Remove match" to preview rewritten output.',
  'astRules.fixStarting': 'Starting inline AI fix...',
  'astRules.fixRefining': 'Refining inline AI fix...',
  'astRules.fixFailed': 'Inline AI fix failed.',
} as const;
