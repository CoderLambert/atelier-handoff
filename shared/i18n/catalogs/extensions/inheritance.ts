/**
 * @file 定义扩展继承与依赖关系双语词条。
 * @implementation 维护 inheritance 与 dependency 词条。
 * @updated 2026-12-27T19:00:00-08:00
 */
export const extensionsInheritance = {
  'dependency.skillsLabel': ['Skill 配置', 'Skill configuration'],
  'dependency.skillsHelp': [
    '选择项目已安装的 Skill，并为每个 Skill 设置调用方式。',
    'Select installed project Skills and set the activation mode for each.',
  ],
  'dependency.noSkills': [
    '暂无 Skill，可先在「项目扩展」中安装并启用。',
    'No Skills yet. Install and enable them in Project extensions first.',
  ],
  'dependency.auto': ['自动调用', 'Automatic activation'],
  'dependency.manual': ['手动调用', 'Manual activation'],
  'dependency.autoHelp': [
    '智能体可以按任务需要自动加载。',
    'The agent can load it automatically as needed.',
  ],
  'dependency.manualHelp': [
    '在会话中输入 / 手动选择后加载。',
    'Type / in a session to select and load it manually.',
  ],
  'dependency.removeReference': ['移除引用', 'Remove reference'],
  'dependency.mcpLabel': ['MCP 工具配置', 'MCP tool configuration'],
  'dependency.mcpHelp': [
    '逐项选择智能体可用的工具。新发现或新允许的工具需要再次勾选。',
    'Select tools available to the agent individually. Newly discovered or newly allowed tools must be selected again.',
  ],
  'dependency.noMcp': [
    '暂无 MCP，可先在「项目扩展」中连接服务并允许工具。',
    'No MCP services yet. Connect a service and allow tools in Project extensions first.',
  ],
  'dependency.removeMcp': ['移除此 MCP', 'Remove this MCP'],
  'dependency.noAllowedTools': [
    '尚无允许的工具，请先在项目扩展中配置。',
    'No tools allowed yet. Configure them in Project extensions first.',
  ],
  'dependency.toolMissing': ['工具已不在发现结果中', 'The tool is no longer in discovery results'],
  'dependency.permissionRevoked': ['项目已撤销允许', 'Project permission was revoked'],
  'dependency.editRequired': ['需要编辑模式', 'Edit mode required'],
  'dependency.noToolDescription': ['暂无工具描述', 'No tool description'],
  'dependency.approvalHelp': ['每次执行需确认', 'Approval required for each execution'],
  'dependency.skillMissing': [
    'Skill 已移除或类型已改变',
    'The Skill was removed or its type changed',
  ],
  'dependency.skillDisabled': ['Skill 已停用', 'The Skill is disabled'],
  'dependency.skillUnsupported': ['Skill 暂不兼容', 'The Skill is currently incompatible'],
  'dependency.autoNotAllowed': [
    '项目未允许自动调用',
    'The project does not allow automatic activation',
  ],
  'dependency.manualUnsupported': [
    'Skill 不支持手动调用',
    'The Skill does not support manual activation',
  ],
  'dependency.mcpMissing': ['MCP 已移除或类型已改变', 'The MCP was removed or its type changed'],
  'dependency.mcpDisabled': ['MCP 已停用', 'The MCP is disabled'],
  'dependency.mcpNotConnected': [
    '请先在项目扩展中测试并连接 MCP',
    'Test and connect the MCP in Project extensions first',
  ],
  'inheritance.scopeLabel': ['Skill 设置范围', 'Skill settings scope'],
  'inheritance.projectSkills': ['项目 Skills', 'Project Skills'],
  'inheritance.local': ['本机继承', 'Local inheritance'],
  'inheritance.global': ['全局', 'Global'],
  'inheritance.globalTitle': ['继承本机 Skills', 'Inherit local Skills'],
  'inheritance.globalHelp': [
    '只继承你为下一次新运行明确启用的本机 Skill。关闭总开关时仍可编辑设置，但设置不会生效。',
    'Only explicitly enabled local Skills are inherited for new runs. You can edit policies while inheritance is off, but they will not take effect until it is on.',
  ],
  'inheritance.hostPath': ['~/.claude/skills/', '~/.claude/skills/'],
  'inheritance.hostCatalog': ['检测到的本机 Skills', 'Detected local Skills'],
  'inheritance.hostSearch': ['搜索本机 Skills', 'Search local Skills'],
  'inheritance.noHostSkills': ['未检测到本机 Skill。', 'No local Skills detected.'],
  'inheritance.hostPolicy': ['{{name}} 的全局用法', 'Global policy for {{name}}'],
  'inheritance.policyOff': ['停用', 'Off'],
  'inheritance.policyManual': ['仅手动', 'Manual only'],
  'inheritance.policyAuto': ['允许自动调用', 'Allow automatic use'],
  'inheritance.autoUnavailable': [
    '此 Skill 不支持自动调用。',
    'This Skill does not support automatic use.',
  ],
  'inheritance.projectTitle': ['此项目的本机继承', 'Local inheritance for this project'],
  'inheritance.projectHelp': [
    '只控制来自用户目录的 Skill，不影响已安装的项目 Skills 或项目目录中的 Skills。',
    'This only controls Skills from your user directory. Installed and workspace Skills are unaffected.',
  ],
  'inheritance.projectFollow': ['跟随全局', 'Follow global policy'],
  'inheritance.projectBlock': ['本项目不使用', 'Block for this project'],
  'inheritance.workspaceHelp': [
    '这些 Skill 来自项目目录，仅在本机信任模式下可用。',
    'These Skills come from the workspace and are only available in Native trust mode.',
  ],
  'inheritance.sourceAtelier': ['Atelier 安装', 'Atelier-installed'],
  'inheritance.sourceWorkspace': ['项目目录', 'Workspace directory'],
  'inheritance.sourceHost': ['本机用户目录', 'Local user directory'],
  'inheritance.sourceBuiltin': ['Atelier 内置', 'Atelier Built-in'],
  'inheritance.version': ['版本 {{version, number}}', 'Version {{version, number}}'],
  'inheritance.statusOff': ['不可用', 'Unavailable'],
  'inheritance.statusManual': ['仅手动', 'Manual only'],
  'inheritance.statusAuto': ['自动可用', 'Automatic'],
  'inheritance.reasonGlobalOff': ['全局继承已关闭。', 'Global inheritance is off.'],
  'inheritance.reasonProjectBlocked': [
    '项目已阻止本机继承。',
    'This project blocks local inheritance.',
  ],
  'inheritance.reasonNotNative': [
    '仅在本机信任模式下可用。',
    'Available only in Native trust mode.',
  ],
  'inheritance.reasonWorkspaceMode': [
    '当前模式不可用。请切换到全工具自动化或本机信任。',
    'Unavailable in this mode. Switch to Full tool automation or Native trust.',
  ],
  'inheritance.reasonDisabled': ['已在上层设置中停用。', 'Disabled by the parent policy.'],
  'inheritance.reasonSessionOff': ['已在本会话停用。', 'Disabled for this session.'],
  'inheritance.loading': ['正在读取 Skill 可用范围…', 'Loading Skill availability…'],
  'inheritance.loadFailed': [
    '无法读取 Skill 可用范围。请重新加载。',
    'Couldn’t load Skill availability. Reload to try again.',
  ],
  'inheritance.saveFailed': [
    '未能确认设置已保存。请重试。',
    'Couldn’t confirm the change. Please try again.',
  ],
  'inheritance.sessionTitle': ['本会话 Skills', 'Session Skills'],
  'inheritance.sessionDescription': [
    '设置影响下一次新运行。添加到草稿不会发送。',
    'Settings apply to the next new run. Adding to the draft does not send it.',
  ],
  'inheritance.activeRun': ['当前运行不受影响。', 'The active run is unaffected.'],
  'inheritance.sessionDraftGroup': ['草稿中', 'In draft'],
  'inheritance.sessionAvailableGroup': ['可用', 'Available'],
  'inheritance.sessionUnavailableGroup': ['不可用', 'Unavailable'],
  'inheritance.sessionAvailableTotal': ['可用 {{total, number}} 项', '{{total, number}} available'],
  'inheritance.sessionDraftTotal': ['草稿已选 {{total, number}} 项', '{{total, number}} in draft'],
  'inheritance.sessionStaleBadge': ['选择已失效', 'Selection expired'],
  'inheritance.showFullDescription': ['展开全文', 'Show full description'],
  'inheritance.showLessDescription': ['收起描述', 'Show less'],
  'inheritance.recordedOnRun': ['已记录在当前运行中', 'Recorded on active run'],
  'inheritance.sessionPolicy': [
    '{{name}}（{{source}}）的会话限制',
    'Session restriction for {{name}} ({{source}})',
  ],
  'inheritance.sessionFollow': ['跟随上层', 'Follow parent policy'],
  'inheritance.sessionEmpty': ['此会话没有 Skill。', 'No Skills in this session.'],
  'inheritance.addToDraft': ['添加到草稿', 'Add to draft'],
  'inheritance.addToDraftLabel': [
    '将 {{name}}（{{source}}）添加到草稿',
    'Add {{name}} ({{source}}) to draft',
  ],
  'inheritance.removeFromDraft': ['从草稿移除', 'Remove from draft'],
  'inheritance.removeFromDraftLabel': [
    '从草稿移除 {{name}}（{{source}}）',
    'Remove {{name}} ({{source}}) from draft',
  ],
  'inheritance.draftSelected': ['已在草稿中', 'In draft'],
  'inheritance.draftStale': [
    '草稿中的选择已失效，请移除后重新选择。',
    'This draft selection is no longer valid. Remove it before selecting again.',
  ],
  'inheritance.missingSelections': ['未找到的草稿 Skills', 'Draft Skills no longer listed'],
  'inheritance.removeMissing': ['从草稿移除 {{id}}', 'Remove {{id}} from draft'],
  'inheritance.draftSkills': ['草稿中的 Skills', 'Draft Skills'],
  'inheritance.availableCount': [
    '下一次新运行可用 {{count, number}} 项',
    '{{count, number}} Skill available for the next new run',
  ],
  'inheritance.availableCount_one': [
    '下一次新运行可用 {{count, number}} 项',
    '{{count, number}} Skill available for the next new run',
  ],
  'inheritance.availableCount_other': [
    '下一次新运行可用 {{count, number}} 项',
    '{{count, number}} Skills available for the next new run',
  ],
  'inheritance.selectionLimit': [
    '草稿中的 Skill 和工具最多可选 {{count, number}} 项。',
    'You can select up to {{count, number}} Skills and tools per draft.',
  ],
  'dependency.activationLabel': ['{{name}} 调用方式', 'Activation mode for {{name}}'],
  'dependency.updatedVersion': [
    '项目版本已更新至 v{{version}}，请刷新依赖并确认。',
    'The project version was updated to v{{version}}. Refresh dependencies and confirm.',
  ],
  'dependency.autoUnavailable': [
    '自动调用不可用：{{reason}}。',
    'Automatic activation unavailable: {{reason}}.',
  ],
  'dependency.manualUnavailable': [
    '手动调用不可用：{{reason}}。',
    'Manual activation unavailable: {{reason}}.',
  ],
  'dependency.removedSkill': [
    '{{name}} · v{{version}} · Skill 已移除',
    '{{name}} · v{{version}} · Skill removed',
  ],
  'dependency.removedMcp': [
    '{{name}} · v{{version}} · MCP 已移除',
    '{{name}} · v{{version}} · MCP removed',
  ],
  'dependency.reason': ['{{name}}：{{reason}}。', '{{name}}: {{reason}}.'],
  'dependency.versionChanged': [
    '{{name}}：已从 v{{previousVersion}} 更新至 v{{version}}，请刷新依赖并确认。',
    '{{name}}: updated from v{{previousVersion}} to v{{version}}. Refresh dependencies and confirm.',
  ],
  'dependency.toolsUnavailable': [
    '{{name}}：{{tools}} 当前不可用，请移除或调整模式与项目工具权限。',
    '{{name}}: {{tools}} currently unavailable. Remove them or adjust the mode and project tool permissions.',
  ],
  'dependency.toolRequired': [
    '{{name}}：请至少选择一个工具，或移除此 MCP。',
    '{{name}}: select at least one tool, or remove this MCP.',
  ],
  'dependency.versionUpdate': [
    '{{name}}：v{{previousVersion}} → v{{version}}',
    '{{name}}: v{{previousVersion}} → v{{version}}',
  ],
} as const;
