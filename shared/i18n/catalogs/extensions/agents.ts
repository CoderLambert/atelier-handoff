/**
 * @file 定义智能体管理、编辑器与诊断问题双语词条。
 * @implementation 维护 agents、agentEditor 与 agentIssue 词条，包含项目版本委派授权、原生角色草稿和诊断。
 * @updated 2027-01-02T02:12:00+08:00
 */
export const extensionsAgents = {
  'agents.pageTitle': ['项目智能体', 'Project agents'],
  'agents.eyebrow': ['AGENTS', 'AGENTS'],
  'agents.subtitle': [
    '把常用的工作方式、能力与工具，配置成随时可用的专属智能体。',
    'Create dedicated agents with your preferred workflows, capabilities, and tools.',
  ],
  'agents.projectSelector': ['选择智能体所属项目', 'Select the project for agents'],
  'agents.searchLabel': ['搜索智能体', 'Search agents'],
  'agents.searchPlaceholder': ['搜索名称或介绍', 'Search names or introductions'],
  'agents.active': ['可用智能体', 'Available agents'],
  'agents.archived': ['已归档', 'Archived'],
  'agents.create': ['创建智能体', 'Create agent'],
  'agents.enableAuto': ['允许自动委派', 'Allow automatic delegation'],
  'agents.disableAuto': ['关闭自动委派', 'Disable automatic delegation'],
  'agents.autoScope': [
    '仅限此项目的当前文件版本。启用后，主会话可按任务选用此角色，无需点名。只读工具为 {{tools}}。',
    'Applies only to this file version in this project. When enabled, the main session may choose this role without a mention. Read-only tools: {{tools}}.',
  ],
  'agents.nativeCreate': ['新建原生角色', 'New native agent'],
  'agents.nativeCatalog': ['原生角色 · {{total}}', 'Native agents · {{total}}'],
  'agents.nativeCatalogError': [
    '无法读取原生角色，请刷新目录。',
    'Could not load native agents. Refresh the catalog.',
  ],
  'agents.nativeIncomplete': [
    '目录存在扫描或兼容性问题，请核对文件并刷新。',
    'Scan or compatibility issues detected. Check the files and refresh.',
  ],
  'agents.nativeEditDescription': ['编辑描述', 'Edit description'],
  'agents.nativeEditTarget': [
    '编辑 {{target}} 的角色描述。',
    'Edit the description in {{target}}.',
  ],
  'agents.nativeWithdraw': ['撤回', 'Withdraw'],
  'agents.nativeWithdrawTarget': [
    '撤回 {{target}} 的最近一次 Atelier 操作。',
    'Withdraw the latest Atelier change to {{target}}.',
  ],
  'agents.nativeWithdrawCreation': [
    '确认后将删除刚创建的角色文件。',
    'Confirming will delete the newly created agent file.',
  ],
  'agents.nativeWithdrawEdit': [
    '确认后将恢复本次编辑前的文件。',
    'Confirming will restore the file as it was before this edit.',
  ],
  'agents.nativeReading': ['正在读取角色文件…', 'Reading the agent file…'],
  'agents.nativeReadFailed': [
    '无法读取该版本。请刷新目录后重试。',
    'Could not read this version. Refresh the catalog and try again.',
  ],
  'agents.nativeEditUnavailable': [
    '此文件的描述需在源码中编辑。',
    'Edit this file’s description in its source.',
  ],
  'agents.nativeWithdrawUnavailable': [
    '当前版本没有可撤回的 Atelier 操作。',
    'This version has no Atelier change to withdraw.',
  ],
  'agents.nativeCurrentDescription': ['当前描述', 'Current description'],
  'agents.nativeNewDescription': ['新描述', 'New description'],
  'agents.nativeDescriptionInvalid': [
    '无法应用此描述，请修改后重试。',
    'Could not apply this description. Revise it and try again.',
  ],
  'agents.nativeConfirmDescription': ['确认修改描述', 'Confirm description change'],
  'agents.nativeConfirmWithdraw': ['确认撤回', 'Confirm withdrawal'],
  'agents.nativeUpdateFailed': [
    '未确认修改结果，输入已保留。请刷新目录并核对目标文件。',
    'Update not confirmed. Your input is preserved. Refresh the catalog and check the target file.',
  ],
  'agents.nativeWithdrawFailed': [
    '未确认撤回结果。请刷新目录并核对目标文件。',
    'Withdrawal not confirmed. Refresh the catalog and check the target file.',
  ],
  'agents.nativeDescriptionSaved': [
    '已更新 {{target}} 的描述。',
    'Updated the description in {{target}}.',
  ],
  'agents.nativeWithdrawn': [
    '已撤回 {{target}} 的最近一次 Atelier 操作。',
    'Withdrew the latest Atelier change to {{target}}.',
  ],
  'agents.nativeHint': [
    '项目：{{project}}。只新建 Claude Code 文件，不覆盖已有文件，不启动角色。',
    'Project: {{project}}. Creates a Claude Code file without overwriting existing files or running the agent.',
  ],
  'agents.nativeMethod': ['起草方式', 'Draft method'],
  'agents.nativeForm': ['表单', 'Form'],
  'agents.nativeSource': ['Markdown 源码', 'Markdown source'],
  'agents.nativeSourceConflict': [
    '已有手动编辑的源码。请选择要继续编辑的版本，保存前需重新预览。',
    'You edited the Markdown. Choose which version to continue editing, then preview it again before saving.',
  ],
  'agents.nativeKeepSource': ['保留我的源码', 'Keep my Markdown'],
  'agents.nativeReplaceSource': ['使用新版本', 'Use new version'],
  'agents.nativeChat': ['从对话导入', 'From chat'],
  'agents.nativeScope': ['保存范围', 'Destination'],
  'agents.nativePersonal': ['个人', 'Personal'],
  'agents.nativePersonalHint': [
    '个人目录仅支持复制，请自行保存文件。',
    'Personal drafts are copy-only. Save the file manually.',
  ],
  'agents.nativeFile': ['文件名（.md）', 'File name (.md)'],
  'agents.nativeExampleName': ['例如：api-reviewer', 'e.g. api-reviewer'],
  'agents.nativeExampleFile': ['例如：api-reviewer.md', 'e.g. api-reviewer.md'],
  'agents.nativeExampleModel': ['例如：inherit', 'e.g. inherit'],
  'agents.nativeTools': ['声明工具', 'Declared tools'],
  'agents.nativeToolsHint': [
    '用逗号分隔工具名。项目保存仅支持 Read、Glob、Grep，其他工具请手动配置。',
    'Separate tool names with commas. Project saves support only Read, Glob and Grep. Configure other tools manually.',
  ],
  'agents.nativeModel': ['模型（可选）', 'Model (optional)'],
  'agents.nativeTurns': ['最大轮次（1–100，可选）', 'Max turns (1–100, optional)'],
  'agents.nativePaste': [
    'Markdown 原文或 preview_subagent JSON',
    'Markdown or preview_subagent JSON',
  ],
  'agents.nativeImportHint': [
    '载入会替换源码。粘贴原文时请核对文件名和范围。对话回执不能授权保存。',
    'Loading replaces the source. Check the file name and scope for pasted Markdown. Chat receipts cannot authorize saves.',
  ],
  'agents.nativeInvalidReceipt': [
    '请粘贴以 --- 开头的 Markdown 原文或完整的 preview_subagent 成功回执。',
    'Paste Markdown starting with --- or a complete successful preview_subagent receipt.',
  ],
  'agents.nativeLoad': ['载入草稿', 'Load draft'],
  'agents.nativeSessions': [
    '选择项目主会话，读取已保存的草稿',
    'Select a project conversation to read saved drafts',
  ],
  'agents.nativeSessionError': [
    '无法读取会话，请改用粘贴。',
    'Could not read the conversation. Paste a draft instead.',
  ],
  'agents.nativeNoSessions': ['暂无项目主会话。', 'No project conversations yet.'],
  'agents.nativeNoReceipts': [
    '没有完整、成功的 preview_subagent 回执。',
    'No complete, successful preview_subagent receipts.',
  ],
  'agents.nativePreview': ['预览', 'Preview'],
  'agents.nativeReviewHint': [
    '预览后核对完整文件和工具。切换方式或修改草稿需重新预览。请勿填写凭据。',
    'Review the full file and tools before saving. Preview again after edits or switching methods. Do not include credentials.',
  ],
  'agents.nativeToolPreview': [
    '编辑模式工具预览（不授予权限）：{{tools}}',
    'Edit mode tool preview (not a grant): {{tools}}',
  ],
  'agents.nativeWarning.unmappedFields': [
    '含未映射字段，宿主无法完整应用。',
    'Some fields are not mapped by the host.',
  ],
  'agents.nativeWarning.toolsRestricted': [
    '部分工具被限制或无法识别。',
    'Some tools are restricted or unrecognized.',
  ],
  'agents.nativeWarning.toolsInherited': [
    '未指定工具，将继承上级工具。',
    'Tools are omitted and will be inherited.',
  ],
  'agents.nativeWarning.noTools': ['没有可用工具。', 'No tools available.'],
  'agents.nativeWarning.emptyInstructions': ['缺少工作指令。', 'Instructions are empty.'],
  'agents.nativeWarning.modelUnverified': [
    '尚未验证模型可用性。',
    'Model availability has not been verified.',
  ],
  'agents.nativeManual': [
    '草稿含受限或高风险配置，或未获得写入确认。仅可复制后手动保存。',
    'This draft has restricted or high-risk settings, or lacks write confirmation. Copy and save it manually.',
  ],
  'agents.nativeCopy': ['复制 Markdown', 'Copy Markdown'],
  'agents.nativeCopied': ['已复制', 'Copied'],
  'agents.nativeCopyFailed': [
    '复制失败，请手动选择源码。',
    'Copy failed. Select the source manually.',
  ],
  'agents.nativeInvalidFile': [
    '请填写单层 .md 文件名，仅用英文字母、数字、连字符或下划线，以字母或数字开头。',
    'Enter a single .md file name using letters, digits, hyphens or underscores. Start with a letter or digit.',
  ],
  'agents.nativeInvalidInput': [
    '请检查 {{field}}。名称用小写英文或数字，可用连字符分隔；介绍、指令和工具不能为空。',
    'Check {{field}}. Use lowercase letters or digits with optional hyphens for names. Description, instructions and tools are required.',
  ],
  'agents.nativePreviewError': [
    '预览失败，已保留草稿。{{error}}',
    'Preview failed. Your draft is preserved. {{error}}',
  ],
  'agents.nativeSaveError': [
    '未确认保存结果，已保留草稿。请检查目标文件并重新预览。{{error}}',
    'Save not confirmed. Your draft is preserved. Check the target file and preview again. {{error}}',
  ],
  'agents.nativeChecking': ['正在预览…', 'Previewing…'],
  'agents.nativeSaving': ['正在保存…', 'Saving…'],
  'agents.nativeConfirm': ['确认保存到项目', 'Confirm project save'],
  'agents.nativeSaved': [
    '已保存 {{target}} 并重新读取目录。',
    'Saved {{target}} and reloaded the catalog.',
  ],
  'agents.nativeRefreshNeeded': [
    '已保存 {{target}}，但重载失败。请刷新目录，不要重复保存。',
    'Saved {{target}}, but reload failed. Refresh the catalog instead of saving again.',
  ],
  'agents.importGithub': ['从 GitHub 导入', 'Import from GitHub'],
  'agents.importGithubTitle': ['从 GitHub 仓库导入智能体', 'Import Agent from GitHub'],
  'agents.importGithubDescription': [
    '检索开源 Subagent / Agent 仓库或粘贴公开 Markdown 链接，解析后预填至智能体编辑器。',
    'Search curated Subagent / Agent repositories or paste a public Markdown URL to prefill the agent editor.',
  ],
  'agents.importGithubSearchTab': ['已知仓库检索', 'Browse repos'],
  'agents.importGithubUrlTab': ['粘贴 GitHub 链接', 'Paste GitHub URL'],
  'agents.importGithubSearchPlaceholder': [
    '输入关键词检索（如 react, python, reviewer, security）...',
    'Search by keyword (e.g. react, python, reviewer, security)...',
  ],
  'agents.importGithubAllRepos': ['全部仓库', 'All repos'],
  'agents.importGithubLoading': ['正在检索仓库索引...', 'Searching repositories...'],
  'agents.importGithubMatched': ['匹配 {{count}} 项', '{{count}} matched'],
  'agents.importGithubEmpty': ['未找到匹配的智能体文件', 'No matching agent files found'],
  'agents.importGithubUrlLabel': ['公开 GitHub 文件链接', 'Public GitHub file URL'],
  'agents.importGithubPreview': ['拉取预览', 'Preview'],
  'agents.importGithubUrlHint': [
    '支持 github.com/.../blob/... 或 raw.githubusercontent.com/... 的公开 Markdown 文件。',
    'Supports public Markdown files from github.com/.../blob/... or raw.githubusercontent.com/...',
  ],
  'agents.importGithubLoadingPreview': [
    '正在拉取并解析智能体定义...',
    'Fetching and parsing agent definition...',
  ],
  'agents.importGithubSelectPrompt': [
    '在左侧选择一条仓库文件，或粘贴 GitHub 链接查看解析结果。',
    'Select an item on the left or paste a GitHub link to preview.',
  ],
  'agents.importGithubOpenSource': ['在 GitHub 查看源文件', 'View source on GitHub'],
  'agents.importGithubUrlPlaceholder': [
    'https://github.com/owner/repo/blob/main/agent.md',
    'https://github.com/owner/repo/blob/main/agent.md',
  ],
  'agents.importGithubTokens': ['约 {{count}} tokens', '~{{count}} tokens'],
  'agents.importGithubApply': ['导入到编辑器', 'Import to editor'],
  'agents.templateName': ['资料整理助手', 'Research organizer'],
  'agents.templateDescription': [
    '从一个只读模板开始，整理项目资料、附件和待办。',
    'Start with a read-only template to organize project materials, attachments, and tasks.',
  ],
  'agents.useTemplate': ['使用模板', 'Use template'],
  'agents.scope': [
    '智能体仅属于当前项目。每次保存生成新版本，已有会话保留创建时的配置。',
    'Agents belong to the current project. Each save creates a new version; existing sessions keep their original configuration.',
  ],
  'agents.pathUnavailable': [
    '项目路径当前不可用，请先在项目管理中恢复访问。',
    'The project path is unavailable. Restore access in project management first.',
  ],
  'agents.listLabel': ['智能体列表', 'Agent list'],
  'agents.bindHelp': [
    '项目绑定后，就可以为它创建专属智能体。',
    'Once a project is bound, you can create dedicated agents for it.',
  ],
  'agents.loading': ['正在读取项目智能体…', 'Loading project agents…'],
  'agents.noMatches': ['没有符合条件的智能体', 'No matching agents'],
  'agents.noArchived': ['还没有已归档的智能体', 'No archived agents yet'],
  'agents.createFirst': ['创建你的第一个项目智能体', 'Create your first project agent'],
  'agents.archivedHelp': [
    '归档后的智能体会保留在这里，已有会话可以继续查看。',
    'Archived agents remain here, and existing sessions stay accessible.',
  ],
  'agents.createHelp': [
    '从「资料整理助手」模板开始，或定义一套自己的工作方式。',
    'Start with the Research organizer template, or define your own workflow.',
  ],
  'agents.readonlyMode': ['只读模式', 'Read-only mode'],
  'agents.editMode': ['编辑模式', 'Edit mode'],
  'agents.updateConfig': ['需要更新配置', 'Configuration needs updating'],
  'agents.starting': ['正在启动…', 'Starting…'],
  'agents.startSession': ['开始会话', 'Start session'],
  'agents.viewConfig': ['查看配置', 'View configuration'],
  'agents.edit': ['编辑', 'Edit'],
  'agents.copy': ['复制', 'Duplicate'],
  'agents.archive': ['归档', 'Archive'],
  'agents.archiveTitle': ['归档智能体', 'Archive agent'],
  'agents.archiveHelp': [
    '归档后将无法使用此智能体创建新会话。',
    'After archiving, this agent cannot be used to create new sessions.',
  ],
  'agents.archiving': ['正在归档…', 'Archiving…'],
  'agents.confirmArchive': ['确认归档', 'Confirm archive'],
  'agents.missingList': [
    '智能体列表响应缺少 items，请重新加载。',
    'The agent list response is missing items. Please reload.',
  ],
  'agents.missingAgent': [
    '操作响应缺少智能体信息，请刷新列表确认结果。',
    'The response is missing agent details. Refresh the list to confirm the result.',
  ],
  'agents.missingSession': [
    '创建会话响应缺少会话信息，请刷新会话列表确认结果。',
    'The response is missing session details. Refresh the session list to confirm the result.',
  ],
  'agentEditor.dependenciesCurrent': [
    '已读取最新项目依赖。当前引用版本无需更新，请检查下方可用性提示。',
    'Loaded the latest project dependencies. Pinned versions are current; check availability below.',
  ],
  'agentEditor.missingAgent': [
    '此智能体已不存在，请关闭编辑器并刷新列表。',
    'This agent no longer exists. Close the editor and refresh the list.',
  ],
  'agentEditor.required': ['请填写智能体名称和工作指令。', 'Enter an agent name and instructions.'],
  'agentEditor.dependenciesChanged': [
    '项目依赖已变化。请处理依赖提示，版本更新需要刷新并确认后才能保存。',
    'Project dependencies have changed. Resolve the warnings; refresh and confirm version updates before saving.',
  ],
  'agentEditor.viewTitle': ['查看智能体配置', 'View agent configuration'],
  'agentEditor.editTitle': ['编辑智能体', 'Edit agent'],
  'agentEditor.templateTitle': ['从模板创建智能体', 'Create agent from template'],
  'agentEditor.versionHelp': [
    '配置保存为独立版本，已有会话继续使用原版本。',
    'Configurations are saved as separate versions. Existing sessions keep their original version.',
  ],
  'agentEditor.archived': [
    '此智能体已归档，可在列表中复制为新智能体。',
    'This agent is archived. Duplicate it from the list to create a new agent.',
  ],
  'agentEditor.missing': [
    '此智能体已不存在，请关闭编辑器并重新加载列表。',
    'This agent no longer exists. Close the editor and reload the list.',
  ],
  'agentEditor.conflict': [
    '其他操作已更新此智能体，当前输入已保留。加载最新配置后可继续编辑。',
    'Another operation updated this agent. Your input is preserved. Load the latest configuration to continue editing.',
  ],
  'agentEditor.loadLatest': ['加载最新配置', 'Load latest configuration'],
  'agentEditor.basicInfo': ['基本信息', 'Basic information'],
  'agentEditor.nameLabel': ['智能体名称', 'Agent name'],
  'agentEditor.namePlaceholder': ['例如：资料整理助手', 'For example: Research organizer'],
  'agentEditor.introLabel': ['一句话介绍', 'Short introduction'],
  'agentEditor.introPlaceholder': ['这个智能体擅长什么？', 'What is this agent good at?'],
  'agentEditor.instructionsLabel': ['工作指令', 'Instructions'],
  'agentEditor.instructionsPlaceholder': [
    '描述智能体的角色、工作方法、输出要求和边界。',
    'Describe the agent’s role, methods, output requirements, and boundaries.',
  ],
  'agentEditor.instructionsHelp': [
    '工作指令会在每次运行时生效；工具访问范围由下面的能力与依赖共同限定。',
    'Instructions apply on every run. The capabilities and dependencies below determine tool access.',
  ],
  'agentEditor.starters': ['开场建议', 'Conversation starters'],
  'agentEditor.startersHelp': [
    '为新会话准备常用问题，点击后可填入输入框。',
    'Prepare common questions for new sessions. Click one to fill the composer.',
  ],
  'agentEditor.starterPlaceholder': ['输入一条常用问题', 'Enter a common question'],
  'agentEditor.addStarter': ['添加开场建议', 'Add conversation starter'],
  'agentEditor.capabilitiesTitle': ['运行模式与能力', 'Run mode and capabilities'],
  'agentEditor.modeLabel': ['运行模式', 'Run mode'],
  'agentEditor.controlledEdit': ['受控修改', 'Controlled edits'],
  'agentEditor.modeHelp': [
    '选择受控修改后，可勾选所需能力，再在会话中启用。相关操作需逐次审批。',
    'Choose controlled edits to select capabilities, then enable them in the session. Each related operation requires approval.',
  ],
  'agentEditor.invalidCapabilities': [
    '只读模式不能启用修改文件或执行命令，请调整运行模式。',
    'Read-only mode cannot modify files or run commands. Change the run mode.',
  ],
  'agentEditor.autoDelegate': [
    '允许主会话自动委派给本次保存的版本',
    'Allow the main session to delegate automatically to this new version',
  ],
  'agentEditor.autoDelegateHelp': [
    '仅限受控只读任务。请填写一句话介绍，设为只读，只选读取文件、搜索中的一项或两项，且不添加 Skill 或 MCP。用途描述会进入模型上下文，请勿包含敏感信息。修改后需重新勾选。',
    'Only controlled read-only tasks are allowed. Fill in the short introduction, select read-only mode and enable only reading files, searching or both. Remove all skills and MCP tools. The introduction enters the model context, so omit sensitive information. Check again after any edits.',
  ],
  'agentEditor.autoDelegateCurrent': [
    '已发布版本已勾选自动委派，新版本不会继承。',
    'The published version opted in. New versions do not inherit this choice.',
  ],
  'agentEditor.dependenciesTitle': ['项目依赖', 'Project dependencies'],
  'agentEditor.dependenciesHelp': [
    'Skill 与 MCP 按保存时的版本引用。项目扩展更新后，需要检查并确认。',
    'Skills and MCP reference the versions pinned at save time. Review and confirm project extension updates.',
  ],
  'agentEditor.reading': ['正在读取…', 'Loading…'],
  'agentEditor.refreshDependencies': ['检查并刷新依赖', 'Check and refresh dependencies'],
  'agentEditor.dependencyProblems': ['依赖需要处理', 'Resolve dependency issues'],
  'agentEditor.saveVersion': ['保存新版本', 'Save new version'],
  'agentEditor.confirmDependencies': ['确认更新依赖版本', 'Confirm dependency version updates'],
  'agentEditor.confirmDependenciesHelp': [
    '请确认这些依赖的新版本。已有会话继续使用原配置。',
    'Confirm the new versions of these dependencies. Existing sessions keep their original configuration.',
  ],
  'agentEditor.refreshHelp': [
    '已选 Skill 调用方式与 MCP 工具保持原选择。更新后不可用的引用会继续提示，需要手动处理。',
    'Selected Skill activation modes and MCP tools stay selected. References that become unavailable will remain flagged for manual resolution.',
  ],
  'agentEditor.dependenciesUpdated': [
    '依赖版本已更新到当前草稿，请检查后保存。',
    'Dependency versions are updated in this draft. Review them before saving.',
  ],
  'agentEditor.confirmDraftUpdate': ['确认更新到草稿', 'Confirm update in draft'],
  'agentEditor.loadTitle': ['载入最新配置', 'Load latest configuration'],
  'agentEditor.unsavedLost': ['尚未保存的修改将丢弃。', 'Unsaved changes will be discarded.'],
  'agentEditor.keepEditing': ['保留当前编辑', 'Keep current edits'],
  'agentEditor.loaded': ['已载入最新配置。', 'Loaded the latest configuration.'],
  'agentEditor.confirmLoad': ['确认载入', 'Confirm load'],
  'agentEditor.discardTitle': ['放弃未保存的修改？', 'Discard unsaved changes?'],
  'agentEditor.discardHelp': [
    '关闭后，本次输入不会保存。',
    'Your input will not be saved after closing.',
  ],
  'agentEditor.continueEditing': ['继续编辑', 'Continue editing'],
  'agentEditor.discard': ['放弃修改', 'Discard changes'],
  'agentEditor.problems': ['请先处理以下问题', 'Resolve the following issues first'],
  'agents.copied': [
    '已复制为「{{name}}」，可继续调整配置。',
    'Duplicated as “{{name}}”. You can continue editing its configuration.',
  ],
  'agents.archivedNotice': [
    '「{{name}}」已归档。已有会话与历史版本仍会保留。',
    '“{{name}}” was archived. Existing sessions and historical versions are preserved.',
  ],
  'agents.archiveConfirmation': [
    '确认归档「{{name}}」v{{version}}？已有会话与历史版本会保留。',
    'Archive “{{name}}” v{{version}}? Existing sessions and historical versions will be preserved.',
  ],
  'agents.dependencyError': [
    '无法检查最新项目依赖：{{error}} 请刷新后再启动智能体。',
    'Unable to check the latest project dependencies: {{error}} Refresh before starting the agent.',
  ],
  'agents.archiveError': [
    '{{error}} 请关闭后刷新列表，确认最新状态。',
    '{{error}} Close and refresh the list to confirm the latest status.',
  ],
  'agents.capabilitiesLabel': ['{{name}} 的能力', 'Capabilities for {{name}}'],
  'agents.copyLabel': ['复制 {{name}}', 'Duplicate {{name}}'],
  'agents.archiveLabel': ['归档 {{name}}', 'Archive {{name}}'],
  'agents.skillCount_one': ['{{count}} 个 Skill', '{{count}} Skill'],
  'agents.skillCount_other': ['{{count}} 个 Skill', '{{count}} Skills'],
  'agents.mcpCount_one': ['{{count}} 个 MCP 工具', '{{count}} MCP tool'],
  'agents.mcpCount_other': ['{{count}} 个 MCP 工具', '{{count}} MCP tools'],
  'agentEditor.saved': [
    '「{{name}}」已保存为 v{{version}}，新会话将使用此版本。',
    '“{{name}}” was saved as v{{version}}. New sessions will use this version.',
  ],
  'agentEditor.saveError': [
    '{{error}} 当前编辑内容已保留。',
    '{{error}} Your current edits are preserved.',
  ],
  'agentEditor.starterLabel': ['开场建议 {{number}}', 'Conversation starter {{number}}'],
  'agentEditor.removeStarter': [
    '移除开场建议 {{number}}',
    'Remove conversation starter {{number}}',
  ],
  'agentEditor.dependencyError': [
    '{{error}} 请点击「检查并刷新依赖」重试。',
    '{{error}} Click “Check and refresh dependencies” to try again.',
  ],
  'agentEditor.replaceConfirmation': [
    '将使用「{{name}}」v{{version}} 替换当前编辑内容。',
    'Replace current edits with “{{name}}” v{{version}}.',
  ],
  'agentIssue.archived': ['智能体已归档。', 'The agent is archived.'],
  'agentIssue.invalidSnapshot': [
    '智能体依赖的历史快照无效，请重新发布配置。',
    'The saved dependency snapshot is invalid. Publish the configuration again.',
  ],
  'agentIssue.snapshotMismatch': [
    '智能体依赖的历史快照与配置不一致，请重新发布配置。',
    'The saved dependency snapshot does not match the configuration. Publish the configuration again.',
  ],
  'agentIssue.legacyBrowser': [
    '桌面端已改用原生浏览器，请移除 Playwright 依赖并在新版本启用浏览器能力。',
    'The desktop app now uses its native browser. Remove the Playwright dependency and enable browser capabilities in a new version.',
  ],
  'agentIssue.changed': [
    '{{kind}} {{name}} 的内容或授权已变化，请重新选择并发布新版本。',
    'The content or permissions for {{kind}} {{name}} changed. Select it again and publish a new version.',
  ],
  'agentIssue.missing': [
    '{{kind}} {{name}} 已移除或不属于当前项目。',
    '{{kind}} {{name}} was removed or does not belong to this project.',
  ],
  'agentIssue.disabled': [
    '{{kind}} {{name}} 已停用或更新，请重新选择。',
    '{{kind}} {{name}} was disabled or updated. Select it again.',
  ],
  'agentIssue.incompatible': [
    'Skill {{name}} 的内容不兼容，请检查扩展配置。',
    'The content of Skill {{name}} is incompatible. Check its extension configuration.',
  ],
  'agentIssue.manualForbidden': [
    'Skill {{name}} 不允许手动调用。',
    'Skill {{name}} does not allow manual activation.',
  ],
  'agentIssue.autoForbidden': [
    'Skill {{name}} 当前不允许按需调用或缺少用途描述。',
    'Skill {{name}} does not allow automatic activation or is missing a purpose description.',
  ],
  'agentIssue.toolUnavailable': [
    'MCP {{name}} 的工具 {{tool}} 已移除或撤销授权。',
    'Tool {{tool}} in MCP {{name}} was removed or its permission was revoked.',
  ],
  'agentIssue.toolRequiresEdit': [
    'MCP {{name}} 的工具 {{tool}} 需要受控修改模式。',
    'Tool {{tool}} in MCP {{name}} requires controlled edit mode.',
  ],
} as const;
