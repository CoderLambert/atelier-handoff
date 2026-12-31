/**
 * @file 定义扩展详情与编辑器双语词条。
 * @implementation 维护 extensionEditor、extensionDetail 与 preview 词条。
 * @updated 2026-12-31T17:42:00+08:00
 */
export const extensionsDetail = {
  'extensionEditor.inlineHeaders': ['自定义请求头（可选）', 'Custom headers (optional)'],
  'extensionEditor.inlineHeadersHelp': [
    '直接随请求发送的 HTTP/SSE 头（如 X-API-Key），运行时会自动参与敏感值脱敏。',
    'HTTP/SSE headers sent with requests (e.g. X-API-Key); values are redacted from tool output.',
  ],
  'extensionEditor.inlineEnv': ['内联环境变量（可选）', 'Inline environment variables (optional)'],
  'extensionEditor.inlineEnvHelp': [
    '直接填入 MCP 子进程的环境变量值（优先于本机环境）；留空则回退读取上方声明的本机环境变量。',
    'Inline values take precedence over host environment variables; leave blank to fall back to the host environment.',
  ],
  'extensionEditor.kvKeyPlaceholder': ['键名', 'Key'],
  'extensionEditor.kvValuePlaceholder': ['值', 'Value'],
  'extensionEditor.kvAddRow': ['添加一项', 'Add entry'],
  'extensionEditor.kvShowValue': ['显示值', 'Show value'],
  'extensionEditor.kvHideValue': ['隐藏值', 'Hide value'],
  'extensionEditor.kvRemoveRow': ['删除该项', 'Remove entry'],
  'extensionEditor.invalidArgs': [
    '参数必须是 JSON 字符串数组。',
    'Arguments must be a JSON array of strings.',
  ],
  'extensionEditor.invalidTest': [
    '连接测试响应格式不正确。',
    'The connection test response is invalid.',
  ],
  'extensionEditor.invalidName': [
    '名称仅可使用小写字母、数字、短横线或下划线，且以小写字母或数字开头（最多 64 个字符）。',
    'Use up to 64 lowercase letters, numbers, hyphens, or underscores, starting with a letter or number.',
  ],
  'extensionEditor.descriptionTooLong': [
    '描述不能超过 500 个字符。',
    'Description cannot exceed 500 characters.',
  ],
  'extensionEditor.sourceTooLong': [
    '来源说明不能超过 4096 个字符。',
    'Source cannot exceed 4096 characters.',
  ],
  'extensionEditor.bodyRequired': ['请填写扩展指令正文。', 'Enter the extension instruction body.'],
  'extensionEditor.bodyTooLong': [
    '扩展指令正文不能超过 65000 个字符。',
    'Instruction body cannot exceed 65000 characters.',
  ],
  'extensionEditor.invalidUrl': [
    '请输入完整的 HTTPS 或本机 HTTP 服务 URL。',
    'Enter a complete HTTPS or localhost HTTP service URL.',
  ],
  'extensionEditor.unsafeUrl': [
    '服务 URL 仅支持 HTTPS 或本机 HTTP，且不能包含用户名、密码、查询参数或片段；凭据请使用环境变量。',
    'The service URL must use HTTPS or localhost HTTP without username, password, query, or hash; provide credentials via environment variables.',
  ],
  'extensionEditor.invalidToken': [
    '令牌环境变量名只能包含大写字母、数字和下划线，且不能以数字开头。',
    'Token environment variable names may contain uppercase letters, numbers, and underscores, and cannot start with a number.',
  ],
  'extensionEditor.invalidEnv': [
    '环境变量名只能包含大写字母、数字和下划线，且不能以数字开头。',
    'Environment variable names may contain uppercase letters, numbers, and underscores, and cannot start with a number.',
  ],
  'extensionEditor.tooManyEnvNames': [
    '环境变量名最多填写 20 个。',
    'Specify at most 20 environment variable names.',
  ],
  'extensionEditor.tooManyArgs': [
    '命令参数最多填写 40 项。',
    'Specify at most 40 command arguments.',
  ],
  'extensionEditor.invalidInput': [
    '扩展配置格式无效，请检查输入项。',
    'Extension configuration is invalid. Check your inputs.',
  ],
  'extensionEditor.commandRequired': [
    '请输入可执行文件的绝对路径。',
    'Enter the absolute path to an executable command.',
  ],
  'extensionEditor.saved': ['扩展已保存', 'Extension saved'],
  'extensionEditor.unknownSavedId': [
    '扩展已保存，但无法确认可用于测试的扩展 ID。请关闭编辑器并重新加载列表。',
    'The extension was saved, but its ID could not be confirmed for testing. Close the editor and reload the list.',
  ],
  'extensionEditor.conflictSuffix': [
    ' 当前编辑内容已保留，请关闭后重新打开最新版本再保存。',
    ' Your edits are preserved. Close the editor and reopen the latest version before saving.',
  ],
  'extensionEditor.markdownRequired': [
    '请选择 Markdown 文件（.md 或 .markdown）。',
    'Choose a Markdown file (.md or .markdown).',
  ],
  'extensionEditor.markdownTooLarge': [
    'Markdown 文件不能超过 1 MiB。',
    'Markdown files cannot exceed 1 MiB.',
  ],
  'extensionEditor.invalidUtf8': [
    '文件不是有效的 UTF-8 文本。',
    'The file is not valid UTF-8 text.',
  ],
  'extensionEditor.savedTool': [
    '已保存的工具；本次尚未发现。',
    'Saved tool; not discovered in this test.',
  ],
  'extensionEditor.new': ['新建', 'New'],
  'extensionEditor.mcpNameHelp': [
    '在 # 菜单中显示；仅支持小写字母、数字、短横线或下划线（最多 64 个字符）',
    'Displayed in the # menu; use up to 64 lowercase letters, numbers, hyphens, or underscores',
  ],
  'extensionEditor.markdownNameHelp': [
    '在 / 菜单中显示；仅支持小写字母、数字、短横线或下划线（最多 64 个字符）',
    'Displayed in the / menu; use up to 64 lowercase letters, numbers, hyphens, or underscores',
  ],
  'extensionEditor.enable': ['启用此扩展', 'Enable this extension'],
  'extensionEditor.bindingsLabel': ['Skill 工具绑定', 'Skill tool bindings'],
  'extensionEditor.bindings': ['工具绑定', 'Tool bindings'],
  'extensionEditor.configureBindings': ['配置工具绑定', 'Configure tool bindings'],
  'extensionEditor.bindingsHelp': [
    '配置 Skill 使用的内置工具、项目 MCP 工具、HTTPS 请求或命令预设，单独保存。',
    'Configure built-in tools, project MCP tools, HTTPS requests, or command presets for this Skill, and save them separately.',
  ],
  'extensionEditor.saveSkillFirst': [
    '先保存 Skill，再打开详情配置工具绑定。',
    'Save the Skill first, then open its details to configure tool bindings.',
  ],
  'extensionEditor.usage': ['使用方式', 'Usage mode'],
  'extensionEditor.autoChat': ['自动发现', 'Auto-discover'],
  'extensionEditor.manualChat': ['手动引用', 'Manual'],
  'extensionEditor.manualNotice': [
    '已切换为手动引用，下一轮对话生效',
    'Manual selection starts next turn.',
  ],
  'extensionEditor.autoChatHelp': [
    '推荐用于常用服务。连接成功后，普通项目会话可发现已授权工具，无需输入 #。调用仍受会话模式和审批规则限制。',
    'Recommended for frequent use. Once connected, authorized tools are available in regular project chats without #. Session mode and approval rules still apply.',
  ],
  'extensionEditor.manualChatHelp': [
    '在普通项目会话中输入 # 选择服务或工具。常用服务推荐选择「自动发现」。',
    'Type # in regular project chats to select a service or tool. Choose Auto-discover for frequent use.',
  ],
  'extensionEditor.disabledHelp': [
    '不向会话提供此服务的工具，保留连接配置和授权列表。',
    'Tools are unavailable in chat. Connection settings and the allowlist are preserved.',
  ],
  'extensionEditor.sharedManualHelp': [
    '跨项目共享的服务仅支持手动引用。在输入框键入 # 选择服务或工具。',
    'Shared services require manual selection. Type # to select a service or tool.',
  ],
  'extensionEditor.shareAcrossProjects': [
    '所有项目可手动选用',
    'Allow manual selection in all projects',
  ],
  'extensionEditor.shareAcrossProjectsHelp': [
    '仅适用于本地 stdio 进程。启用并通过连接测试后，可在任何项目的会话中用 # 手动选用已允许的工具。共享时不会自动提供工具；在其他项目中每次调用都要审批。',
    'Only for local stdio processes. Once enabled and successfully tested, allowed tools can be selected manually with # in any project. Shared tools are never offered automatically and each call from another project requires approval.',
  ],
  'extensionEditor.transport': ['连接方式', 'Connection type'],
  'extensionEditor.stdio': ['本地进程 · stdio', 'Local process · stdio'],
  'extensionEditor.serviceUrl': ['服务 URL', 'Service URL'],
  'extensionEditor.tokenEnv': [
    '令牌环境变量名（可选）',
    'Token environment variable name (optional)',
  ],
  'extensionEditor.tokenEnvHelp': [
    '填写本地服务端读取的变量名称。',
    'Enter the variable name read by the local server.',
  ],
  'extensionEditor.command': ['可执行命令', 'Executable command'],
  'extensionEditor.args': ['参数 · JSON 字符串数组', 'Arguments · JSON string array'],
  'extensionEditor.keepAlive': ['跨会话保留进程', 'Keep process across sessions'],
  'extensionEditor.keepAliveHelp': [
    '同一项目的聊天共享此 MCP 状态，直到服务停止或配置变更。',
    'Sessions in this project share the MCP state until the service stops or its configuration changes.',
  ],
  'extensionEditor.envNames': [
    '环境变量名 · 每行一个',
    'Environment variable names · one per line',
  ],
  'extensionEditor.envHelp': [
    '仅填写变量名，值由本地服务端提供。',
    'Enter only variable names. Values are supplied by the local server.',
  ],
  'extensionEditor.notTested': [
    '连接尚未测试。测试会由本地服务端发起。',
    'The connection has not been tested. Tests are initiated by the local server.',
  ],
  'extensionEditor.allowedTools': ['允许的工具', 'Allowed tools'],
  'extensionEditor.allowedToolsHelp': [
    '勾选项目可以使用的工具，并设置访问方式。新发现的工具默认不勾选。',
    'Select tools this project may use and set access levels. Newly discovered tools are unselected by default.',
  ],
  'extensionEditor.noTools': [
    '保存并测试连接后，在这里选择工具。',
    'Save and test the connection, then select tools here.',
  ],
  'extensionEditor.markdown': ['Markdown 指令', 'Markdown instructions'],
  'extensionEditor.importFile': ['导入文件', 'Import file'],
  'extensionEditor.importMarkdownLabel': ['导入 Markdown 文件', 'Import Markdown file'],
  'extensionEditor.bodyLabel': ['Markdown 指令正文', 'Markdown instruction body'],
  'extensionEditor.autoHelp': [
    '启用后，模型可在当前项目中按需加载。保存后从下一轮对话生效。',
    'When enabled, the model can load it as needed in this project, starting with the next turn after saving.',
  ],
  'extensionEditor.autoForbidden': [
    '上游声明禁止模型调用，当前自动调用已关闭。',
    'Upstream forbids model activation. Automatic activation is disabled.',
  ],
  'extensionEditor.metadataHelp': [
    '手动调用与兼容性由服务端解析 Markdown 元数据。',
    'The server determines manual activation and compatibility from Markdown metadata.',
  ],
  'extensionEditor.noManual': [
    '当前不支持 / 手动调用。',
    'Manual activation with / is currently unavailable.',
  ],
  'extensionEditor.manualHelp': [
    '关闭自动调用后，仍可使用 / 手动选择兼容的 Skill。',
    'With automatic activation disabled, you can still use / to select compatible Skills manually.',
  ],
  'extensionEditor.testing': ['正在测试连接…', 'Testing connection…'],
  'extensionEditor.readingFile': ['正在读取文件…', 'Reading file…'],
  'extensionEditor.saveTest': ['保存并测试', 'Save and test'],
  'extensionEditor.bindingsSaved': ['工具绑定已保存', 'Tool bindings saved'],
  'preview.dialogDescription': [
    '管理当前项目的扩展。',
    'Manage extensions for the current project.',
  ],
  'preview.image': ['图片', 'Image'],
  'preview.label': ['预览内容', 'Preview content'],
  'preview.empty': ['暂无内容', 'No content'],
  'preview.copyUnsupported': [
    '当前浏览器无法复制，请下载 Markdown 备份。',
    'This browser cannot copy. Download a Markdown backup instead.',
  ],
  'preview.copied': ['已复制本地正文。', 'Local body copied.'],
  'preview.downloadStarted': ['已发起 Markdown 备份下载。', 'Markdown backup download started.'],
  'preview.copy': ['复制本地正文', 'Copy local body'],
  'preview.backup': ['下载 Markdown 备份', 'Download Markdown backup'],
  'extensionEditor.project': ['项目 · {{name}}', 'Project · {{name}}'],
  'extensionEditor.discoveredCount_one': ['发现 {{count}} 个工具', 'Discovered {{count}} tool'],
  'extensionEditor.discoveredCount_other': ['发现 {{count}} 个工具', 'Discovered {{count}} tools'],
  'extensionEditor.selectedCount_one': ['已选择 {{count}} 个', '{{count}} selected'],
  'extensionEditor.selectedCount_other': ['已选择 {{count}} 个', '{{count}} selected'],
  'extensionEditor.accessLabel': ['{{name}} 访问方式', 'Access level for {{name}}'],
  'extensionDetail.invalidFrontmatter': [
    'Markdown frontmatter 格式无效。',
    'The Markdown frontmatter format is invalid.',
  ],
  'extensionDetail.unclosedFrontmatter': [
    'Markdown frontmatter 缺少结束标记。',
    'The Markdown frontmatter is missing its closing delimiter.',
  ],
  'extensionDetail.emptyBody': ['请填写扩展说明正文。', 'Enter the extension instruction body.'],
  'extensionDetail.unsupportedPackage': [
    '此扩展包含动态命令、钩子、专用权限配置或包中不存在的附属文件。',
    'This extension contains dynamic commands, hooks, custom permission settings, or supporting files missing from the package.',
  ],
  'extensionDetail.unsupportedMarkdown': [
    '此扩展依赖 Claude Code 的动态命令、脚本、附属文件或专用工具配置。当前支持独立 Markdown 说明。',
    'This extension depends on Claude Code dynamic commands, scripts, supporting files, or custom tool configuration. Only standalone Markdown instructions are currently supported.',
  ],
  'extensionDetail.authRequired': [
    'MCP 服务要求有效的凭据。',
    'The MCP service requires valid credentials.',
  ],
  'extensionDetail.connectionFailed': [
    'MCP 连接或调用失败。请检查地址、进程参数和服务端日志。',
    'The MCP connection or call failed. Check the address, process arguments, and server logs.',
  ],
  'extensionDetail.processLimit': [
    '已打开 8 个常驻 MCP。停用不再使用的服务后重试。',
    'Eight persistent MCP services are already open. Disable unused services and try again.',
  ],
  'extensionDetail.sessionClosedRetry': [
    'MCP 会话已关闭，请重新发起工具调用。',
    'The MCP session is closed. Retry the tool call.',
  ],
  'extensionDetail.sessionClosed': ['MCP 会话已关闭。', 'The MCP session is closed.'],
  'extensionDetail.nativeBrowser': [
    '请使用桌面内置浏览器工具。',
    'Use the built-in desktop browser tools.',
  ],
  'extensionDetail.secretMetadata': [
    'MCP 工具描述包含配置中的凭据，请修改服务端工具定义。',
    'The MCP tool description contains configured credentials. Update the server tool definitions.',
  ],
  'extensionDetail.discovered_one': ['已发现 {{count}} 项工具。', 'Discovered {{count}} tool.'],
  'extensionDetail.discovered_other': ['已发现 {{count}} 项工具。', 'Discovered {{count}} tools.'],
  'extensionDetail.environmentRequired': [
    '请在本机服务环境中设置 {{name}}。',
    'Set {{name}} in the local service environment.',
  ],
} as const;
