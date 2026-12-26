/**
 * @file 定义扩展与 MCP 导入双语词条。
 * @implementation 维护 mcpImport 与 publicImport 词条。
 * @updated 2026-12-26T10:12:00-06:00
 */
export const extensionsImport = {
  'mcpImport.openButton': ['生态导入', 'Import Config'],
  'mcpImport.title': ['导入外部 MCP 配置', 'Import External MCP'],
  'mcpImport.subtitle': [
    '支持粘贴标准 JSON / JSONC / OpenClaw / Codex TOML，或只读扫描本机已安装客户端配置。',
    'Paste JSON / JSONC / OpenClaw / Codex TOML snippets, or scan local client configs read-only.',
  ],
  'mcpImport.tabPaste': ['粘贴配置', 'Paste Config'],
  'mcpImport.tabDiscover': ['发现本机客户端', 'Discover Local Clients'],
  'mcpImport.tabsLabel': ['MCP 导入方式', 'MCP import modes'],
  'mcpImport.pasteLabel': ['配置文本', 'Configuration text'],
  'mcpImport.pastePlaceholder': [
    '粘贴 mcpServers JSON、WorkBuddy JSONC、OpenClaw mcp.servers 或 Codex [mcp_servers.*] TOML…',
    'Paste mcpServers JSON, WorkBuddy JSONC, OpenClaw mcp.servers, or Codex [mcp_servers.*] TOML…',
  ],
  'mcpImport.parseButton': ['解析配置', 'Parse Config'],
  'mcpImport.parsing': ['解析中…', 'Parsing…'],
  'mcpImport.parseEmpty': [
    '未识别到可用的 MCP 服务条目，请检查格式。',
    'No valid MCP server entries found. Check the snippet format.',
  ],
  'mcpImport.rescan': ['重新扫描', 'Rescan'],
  'mcpImport.scanning': ['正在扫描本机客户端配置…', 'Scanning local client configurations…'],
  'mcpImport.discoverEmptyTitle': ['未发现外部 MCP 配置', 'No external MCP configs found'],
  'mcpImport.discoverEmptyDesc': [
    '当前工作区及本机常见客户端（Claude / Cursor / WorkBuddy / OpenClaw / Codex）中未检测到可导入条目。',
    'No importable MCP entries were detected in this workspace or local clients (Claude / Cursor / WorkBuddy / OpenClaw / Codex).',
  ],
  'mcpImport.importAction': ['导入', 'Import'],
  'mcpImport.importing': ['导入中…', 'Importing…'],
  'mcpImport.imported': ['已导入', 'Imported'],
  'mcpImport.importedNotice': [
    '已导入 MCP「{{name}}」（默认停用，可在测试连接并授权工具后启用）。',
    'Imported MCP "{{name}}" (disabled by default; test and approve tools before enabling).',
  ],
  'mcpImport.fillExample': ['填入示例', 'Insert example'],
  'mcpImport.shortcutHint': ['支持 Ctrl/⌘ + Enter 快速解析', 'Press Ctrl/⌘ + Enter to parse'],
  'mcpImport.importAll': ['全部导入（{{count}}）', 'Import all ({{count}})'],
  'mcpImport.alreadyExists': ['已存在', 'Already added'],
  'mcpImport.openAndTest': ['去测试授权', 'Test & enable'],
  'mcpImport.envCount': ['{{count}} 个环境变量', '{{count}} env'],
  'mcpImport.headerCount': ['{{count}} 个请求头', '{{count}} headers'],
  'mcpImport.batchImportedNotice': [
    '已批量导入 {{count}} 个 MCP（默认停用，可测试连接后启用）。',
    'Imported {{count}} MCP servers (disabled by default; test before enabling).',
  ],
  'mcpImport.invalidBadge': ['需补全', 'Needs fix'],
  'mcpImport.sourceProject': ['项目 .mcp.json', 'Project .mcp.json'],
  'mcpImport.sourceMcporter': ['项目 mcporter', 'Project mcporter'],
  'mcpImport.sourceClaudeCode': ['Claude Code', 'Claude Code'],
  'mcpImport.sourceClaudeDesktop': ['Claude Desktop', 'Claude Desktop'],
  'mcpImport.sourceCursor': ['Cursor', 'Cursor'],
  'mcpImport.sourceWorkbuddy': ['WorkBuddy', 'WorkBuddy'],
  'mcpImport.sourceOpenclaw': ['OpenClaw', 'OpenClaw'],
  'mcpImport.sourceCodex': ['Codex', 'Codex'],
  'mcpImport.sourcePaste': ['粘贴配置', 'Pasted config'],
  'publicImport.missingItems': [
    '公开来源响应缺少 items。',
    'The public source response is missing items.',
  ],
  'publicImport.synced': ['同步已完成', 'Sync complete'],
  'publicImport.imported': ['已导入当前项目', 'Imported into the current project'],
  'publicImport.conflictSuffix': [
    ' 请关闭后重新打开最新版本，再检查更新。',
    ' Close and reopen the latest version before checking for updates.',
  ],
  'publicImport.sync': ['同步公开来源', 'Sync public source'],
  'publicImport.registrySource': [
    'MCP Registry 搜索词或 GitHub 配置链接',
    'MCP Registry search term or GitHub configuration link',
  ],
  'publicImport.githubSource': [
    'GitHub 仓库、目录或文件链接',
    'GitHub repository, folder, or file link',
  ],
  'publicImport.backToResults': ['返回结果', 'Back to results'],
  'publicImport.skillResults': [
    '找到 {{count, number}} 个 Skill',
    '{{count, number}} Skills found',
  ],
  'publicImport.skillResults_one': [
    '找到 {{count, number}} 个 Skill',
    '{{count, number}} Skill found',
  ],
  'publicImport.skillResults_other': [
    '找到 {{count, number}} 个 Skill',
    '{{count, number}} Skills found',
  ],
  'publicImport.chooseSkill': [
    '选择要预览和安装的 Skill。',
    'Choose a Skill to preview and install.',
  ],
  'publicImport.skillBody': ['查看 Skill 正文', 'Read Skill instructions'],
  'publicImport.installSkill': ['安装 Skill', 'Install Skill'],
  'publicImport.loadingSkill': ['正在读取 Skill 安装预览…', 'Loading Skill installation preview…'],
  'publicImport.claudeRecommended': ['推荐 Claude 版', 'Claude version recommended'],
  'publicImport.githubCommit': ['GitHub 提交 {{commit}}', 'GitHub commit {{commit}}'],
  'publicImport.packageFiles': ['包内文件（{{count}}）', 'Package files ({{count}})'],
  'publicImport.executable': ['可执行', 'Executable'],
  'publicImport.githubPolicy': [
    '默认手动选用。可在项目设置开启自动调用。脚本遵循会话权限。动态命令展开和插件钩子不可用。',
    'Select manually by default. Enable automatic use in project settings. Scripts follow session permissions. Dynamic command expansion and plugin hooks are unavailable.',
  ],
  'publicImport.githubCompatibility': [
    '此 Skill 包含不受支持的动态命令、钩子或权限配置，或引用了包外文件。安装后会保持停用。',
    'This Skill contains unsupported dynamic commands, hooks, or permission settings, or refers to files outside its package. It installs disabled.',
  ],
  'publicImport.invalidSource': ['请输入有效的公开来源链接。', 'Enter a valid public source link.'],
  'publicImport.sourceFailed': [
    '读取公开来源失败。请检查网络和链接后重试。',
    'Could not read the public source. Check the connection and link, then try again.',
  ],
  'publicImport.sourceChanged': [
    '来源版本或校验信息已变化，请重新预览。',
    'The source version or verification data changed. Preview it again.',
  ],
  'publicImport.sourceTooLarge': [
    '公开文件或技能包超过读取上限。',
    'The public file or Skill package exceeds the size limit.',
  ],
  'publicImport.manifestEncoding': [
    'SKILL.md 必须使用 UTF-8 编码。',
    'SKILL.md must use UTF-8 encoding.',
  ],
  'publicImport.manifestTooLarge': ['SKILL.md 超过读取上限。', 'SKILL.md exceeds the size limit.'],
  'publicImport.sourceExists': [
    '当前项目已导入此条目，请从对应卡片检查更新。',
    'This entry is already installed. Check for updates from its card.',
  ],
  'publicImport.githubConnected': ['GitHub 已连接 · @{{login}}', 'GitHub connected · @{{login}}'],
  'publicImport.githubAnonymous': [
    '正在使用 GitHub 的匿名额度。',
    'Using GitHub’s anonymous rate limit.',
  ],
  'publicImport.githubConnect': ['连接本机 GitHub 账号', 'Connect local GitHub account'],
  'publicImport.githubDisconnect': ['断开 GitHub', 'Disconnect GitHub'],
  'publicImport.githubLoginRequired': [
    '请先通过 GitHub CLI 登录 github.com，再连接。',
    'Sign in to github.com with GitHub CLI, then connect here.',
  ],
  'publicImport.githubLoginHelp': ['GitHub CLI 登录说明', 'GitHub CLI sign-in instructions'],
  'publicImport.githubPublicOnly': [
    '请选择公开 GitHub 仓库。',
    'Choose a public GitHub repository.',
  ],
  'publicImport.githubRateLimit': [
    'GitHub 请求暂时达到限制，请稍后重试。',
    'GitHub temporarily limited requests. Try again later.',
  ],
  'publicImport.githubNotFound': [
    '找不到链接指向的 GitHub 分支、目录或 SKILL.md。',
    'The GitHub branch, folder, or SKILL.md could not be found.',
  ],
  'publicImport.githubUnsafeFiles': [
    '技能目录包含不安全的路径、链接或非普通文件。',
    'The Skill folder contains an unsafe path, link, or non-regular file.',
  ],
  'publicImport.githubTruncated': [
    'GitHub 目录结果不完整。请使用更具体的 GitHub 目录或 SKILL.md 链接。',
    'GitHub returned an incomplete directory. Use a more specific GitHub folder or SKILL.md link.',
  ],
  'publicImport.nameTaken': [
    '当前项目已有同名扩展。请先处理已有条目。',
    'This project already has an extension with that name. Resolve the existing entry first.',
  ],
  'publicImport.extensionChanged': [
    '项目条目已经更新。请关闭并重新打开更新界面。',
    'The project entry changed. Close and reopen the update dialog.',
  ],
  'publicImport.localModified': [
    '此扩展包含本地修改。请备份后恢复来源内容，或移除原条目后再导入。',
    'This extension has local edits. Back them up and restore the source content, or remove the existing entry and import again.',
  ],
  'publicImport.searchContext7': ['搜索 Context7', 'Search Context7'],
  'publicImport.recommendedSkillRepos': ['推荐 Skill 仓库：', 'Recommended skill repos:'],
  'publicImport.query': ['查询', 'Look up'],
  'publicImport.importing': ['正在导入…', 'Importing…'],
  'publicImport.loading': ['正在读取公开来源…', 'Loading public source…'],
  'publicImport.replaceWarning': [
    '同步将替换当前 Markdown 正文。请比较预览，并按需备份。',
    'Syncing replaces the current Markdown body. Compare the preview and back up if needed.',
  ],
  'publicImport.confirmReplace': [
    '我已检查正文，确认同步公开来源',
    'I reviewed the body and confirm syncing the public source',
  ],
  'publicImport.preview': ['预览 Markdown', 'Preview Markdown'],
  'publicImport.upToDate': [
    '当前已是此来源的最新版本。',
    'Already using the latest version from this source.',
  ],
  'publicImport.applyUpdate': ['应用更新', 'Apply update'],
  'publicImport.import': ['导入到当前项目', 'Import into current project'],
  'publicImport.viewFile': ['查看文件', 'View file'],
  'publicImport.noMatches': ['未找到匹配的扩展。', 'No matching extensions found.'],
  'publicImport.project': ['当前项目 · {{name}}', 'Current project · {{name}}'],
  'publicImport.localVersion': [
    '当前项目正文 · v{{version}}',
    'Current project body · v{{version}}',
  ],
} as const;
