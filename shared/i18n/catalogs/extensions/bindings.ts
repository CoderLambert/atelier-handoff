/**
 * @file 定义扩展绑定与选择器双语词条。
 * @implementation 维护 bindings 与 picker 词条。
 * @updated 2026-12-26T10:12:00-06:00
 */
export const extensionsBindings = {
  'picker.selectedLabel': ['已选择的扩展', 'Selected extensions'],
  'picker.skillHint': [
    '此会话会保留该 Skill，点击 × 可移除。',
    'This Skill stays in the session. Click × to remove it.',
  ],
  'picker.heading': ['Commands & Skills', 'Commands & Skills'],
  'picker.filesHeading': ['项目文件', 'Project files'],
  'picker.chooseCommand': ['选择命令或 Skill', 'Choose a command or Skill'],
  'picker.chooseMcp': ['选择 MCP 工具', 'Choose an MCP tool'],
  'picker.mcpScope': ['当前项目与共享 MCP', 'Current project and shared MCPs'],
  'picker.sharedApproval': ['共享 · 每次调用需审批', 'Shared · approval required for each call'],
  'picker.chooseFile': ['选择要引用的项目文件', 'Choose a project file to reference'],
  'picker.noTools': [
    '没有可用工具。请先测试 MCP 并允许工具。',
    'No tools available. Test the MCP and allow tools first.',
  ],
  'picker.noCommands': [
    '此项目暂无已启用的命令或可手动调用的 Skill。',
    'This project has no enabled commands or manually invocable Skills.',
  ],
  'picker.noFiles': ['没有匹配的项目文件。', 'No matching project files found.'],
  'picker.selectHint': ['↑ ↓ 选择', '↑ ↓ Select'],
  'picker.confirmHint': ['Enter / Tab 确认', 'Enter / Tab Confirm'],
  'picker.closeHint': ['Esc 关闭', 'Esc Close'],
  'picker.unavailable': ['已不可用', 'Unavailable'],
  'picker.incompatible': ['暂不兼容', 'Currently incompatible'],
  'picker.changed': ['版本已变化，请重新选择', 'The version changed. Select it again.'],
  'picker.reselect': ['请测试连接或重新选择工具', 'Test the connection or select tools again'],
  'picker.approvalTool': ['需审批工具', 'Tool requiring approval'],
  'bindings.builtin': ['内置工具', 'Built-in tools'],
  'bindings.https': ['HTTPS 请求', 'HTTPS request'],
  'bindings.command': ['命令预设', 'Command preset'],
  'bindings.listFiles': ['列出项目文件', 'List project files'],
  'bindings.searchFiles': ['搜索项目文件', 'Search project files'],
  'bindings.publishArtifact': ['发布产物', 'Publish artifact'],
  'bindings.mcpMissing': [
    'MCP 服务未安装或已移除，请重新选择。',
    'The MCP service is not installed or was removed. Select it again.',
  ],
  'bindings.mcpDisabled': [
    'MCP 服务已停用，请先在项目扩展中启用。',
    'The MCP service is disabled. Enable it in Project extensions first.',
  ],
  'bindings.mcpDisconnected': [
    'MCP 服务尚未连接，请先在项目扩展中测试连接。',
    'The MCP service is not connected. Test its connection in Project extensions first.',
  ],
  'bindings.toolMissing': [
    '工具已不在发现结果中，请重新测试连接或选择其他工具。',
    'The tool is no longer in discovery results. Test again or choose another tool.',
  ],
  'bindings.toolNotAllowed': [
    '项目尚未允许此工具或已撤销权限，请先在 MCP 配置中允许。',
    'The project has not allowed this tool or revoked access. Allow it in the MCP configuration first.',
  ],
  'bindings.invalidParameter': [
    '参数名须以小写字母开头，仅含小写字母、数字和下划线，最多 32 个字符。',
    'Parameter names must start with a lowercase letter and contain only lowercase letters, numbers, and underscores, up to 32 characters.',
  ],
  'bindings.invalidDescription': [
    '请填写 1–300 个字符的输入描述。',
    'Enter an input description of 1–300 characters.',
  ],
  'bindings.invalidUrlLength': [
    '请填写不超过 1000 个字符的固定 HTTPS URL。',
    'Enter a fixed HTTPS URL of at most 1,000 characters.',
  ],
  'bindings.invalidUrl': ['请输入完整的固定 HTTPS URL。', 'Enter a complete fixed HTTPS URL.'],
  'bindings.unsafeUrl': [
    'URL 须使用公开域名、HTTPS 默认端口，且不能含账号、密码或片段。',
    'The URL must use a public domain and the default HTTPS port, with no credentials or fragment.',
  ],
  'bindings.invalidPlaceholder': [
    'URL 占位符格式不正确。',
    'The URL placeholder format is invalid.',
  ],
  'bindings.invalidName': [
    '名称须以小写字母开头，仅含小写字母、数字和下划线，最多 32 个字符。',
    'Names must start with a lowercase letter and contain only lowercase letters, numbers, and underscores, up to 32 characters.',
  ],
  'bindings.chooseMcpTool': ['请选择 MCP 服务和工具。', 'Choose an MCP service and tool.'],
  'bindings.invalid': ['配置无效。', 'Invalid configuration.'],
  'bindings.saved': ['工具绑定已保存。', 'Tool bindings saved.'],
  'bindings.loading': ['正在读取工具绑定…', 'Loading tool bindings…'],
  'bindings.reload': ['重新加载绑定', 'Reload bindings'],
  'bindings.boundTools': ['已绑定工具', 'Bound tools'],
  'bindings.unnamed': ['未命名工具', 'Unnamed tool'],
  'bindings.add': ['添加工具', 'Add tool'],
  'bindings.refreshing': ['正在刷新…', 'Refreshing…'],
  'bindings.refreshMcp': ['刷新 MCP 工具', 'Refresh MCP tools'],
  'bindings.empty': [
    '添加工具后，可以在这里设置调用名称和来源。',
    'Add a tool to configure its invocation name and source here.',
  ],
  'bindings.nameLabel': ['工具名称', 'Tool name'],
  'bindings.nameHelp': [
    '小写字母开头，可含数字和下划线，最多 32 个字符。',
    'Start with a lowercase letter; numbers and underscores are allowed, up to 32 characters.',
  ],
  'bindings.sourceLabel': ['工具来源', 'Tool source'],
  'bindings.mcpService': ['项目 MCP 服务', 'Project MCP service'],
  'bindings.chooseMcp': ['请选择 MCP 服务', 'Choose an MCP service'],
  'bindings.noToolsSuffix': [' · 暂无可用工具', ' · No tools available'],
  'bindings.allowedTools': ['项目已允许的工具', 'Tools allowed by the project'],
  'bindings.chooseTool': ['请选择工具', 'Choose a tool'],
  'bindings.loadingMcp': ['正在读取项目 MCP 服务…', 'Loading project MCP services…'],
  'bindings.addMcpHelp': [
    '请在项目扩展的 MCP 标签添加并授权工具。',
    'Add and allow tools in the MCP tab of Project extensions.',
  ],
  'bindings.fixedUrl': ['固定 HTTPS URL', 'Fixed HTTPS URL'],
  'bindings.urlHelp': [
    '使用公开域名和默认端口，不包含账号、密码或 # 片段。',
    'Use a public domain and default port, without credentials or a # fragment.',
  ],
  'bindings.parameterLabel': ['输入参数名', 'Input parameter name'],
  'bindings.parameterHelp': [
    '作为查询参数键；也可在 URL 的完整路径段中使用同名占位符。',
    'Used as the query parameter key, or as a matching placeholder in a whole URL path segment.',
  ],
  'bindings.inputDescription': ['输入描述', 'Input description'],
  'bindings.inputDescriptionHelp': [
    '说明唯一字符串输入的用途，最多 300 个字符。',
    'Describe the purpose of the single string input, up to 300 characters.',
  ],
  'bindings.weatherPlaceholder': [
    '要查询天气的城市名称，例如 Beijing',
    'City name for the weather query, for example Beijing',
  ],
  'bindings.httpsHelp': [
    '只接受一个 1–200 个字符的字符串输入。例：参数 location 可填入 https://wttr.in/{location}?format=j1 的路径；没有占位符时会添加为查询参数。',
    'Accepts one string input of 1–200 characters. For example, location fills the path in https://wttr.in/{location}?format=j1; without a placeholder, it is added as a query parameter.',
  ],
  'bindings.pdfPreset': ['pdftotext · PDF 转文本', 'pdftotext · PDF to text'],
  'bindings.pdfHelp': [
    '需要编辑模式、本地已安装 pdftotext，并逐次审批。仅处理项目内不超过 16 MiB 的 PDF，提取前 10 页。',
    'Requires edit mode, a local pdftotext installation, and approval each time. Processes project PDFs up to 16 MiB and extracts the first 10 pages.',
  ],
  'bindings.remove': ['移除绑定', 'Remove binding'],
  'bindings.saving': ['正在保存工具绑定…', 'Saving tool bindings…'],
  'bindings.unsaved': [
    '有未保存的工具绑定，关闭后将丢弃更改。',
    'There are unsaved tool bindings. Closing will discard changes.',
  ],
  'bindings.save': ['保存工具绑定', 'Save tool bindings'],
  'picker.allowedToolsCount_one': ['{{count}} 个已允许的工具', '{{count}} allowed tool'],
  'picker.allowedToolsCount_other': ['{{count}} 个已允许的工具', '{{count}} allowed tools'],
  'picker.toolsCount_one': [' · {{count}} 个工具', ' · {{count}} tool'],
  'picker.toolsCount_other': [' · {{count}} 个工具', ' · {{count}} tools'],
  'picker.removeLabel': ['移除 {{name}}', 'Remove {{name}}'],
  'bindings.placeholder': [
    'URL 只能在完整路径段中使用一次 {{placeholder}} 占位符。',
    'The URL may use the {{placeholder}} placeholder once in a whole path segment.',
  ],
  'bindings.maxBindings_one': [
    '每个 Skill 最多绑定 {{count}} 个工具。',
    'Each Skill can bind up to {{count}} tool.',
  ],
  'bindings.maxBindings_other': [
    '每个 Skill 最多绑定 {{count}} 个工具。',
    'Each Skill can bind up to {{count}} tools.',
  ],
  'bindings.duplicateName': [
    '名称 {{name}} 重复，请使用唯一名称。',
    'The name {{name}} is duplicated. Use a unique name.',
  ],
  'bindings.numberedError': ['第 {{number}} 个绑定：{{error}}', 'Binding {{number}}: {{error}}'],
  'bindings.numberedLabel': ['第 {{number}} 个绑定', 'Binding {{number}}'],
  'bindings.removedTarget': ['已移除 · {{name}}', 'Removed · {{name}}'],
  'bindings.unavailableTarget': ['不可用 · {{name}}', 'Unavailable · {{name}}'],
  'bindings.removeLabel': ['移除绑定 {{name}}', 'Remove binding {{name}}'],
} as const;
