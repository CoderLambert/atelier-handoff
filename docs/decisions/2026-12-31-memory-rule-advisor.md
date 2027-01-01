# ATELIER-67 · 保存项目记忆前的规则顾问

## 范围与依据

接续 [2.1](2026-12-31-project-preference-memory.md)。项目规则和用户置顶记忆可能重复；同样提到 render_ui 的开发规范和表达偏好却可互补。保存时先给可定位证据，不把文本相似当作语义结论。见[执行日志](../../openspec/roadmaps/build-atelier-desktop/task-logs/2027-01-01.md)。

- [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent/blob/main/tools/skill_manager_guards.py) main（查阅时 pyproject 1.0.6）`mark_background_review_skill_read` 与 `background_review_digest` 标记预览版本；[memory_tool.py](https://github.com/NousResearch/hermes-agent/blob/main/tools/memory_tool.py) `_pin_matched_entries` 固定原条目。借鉴确认前复查，不自动修订文件。前轮已读源码，未运行 Hermes。对比 [langchain-ai/langmem 0.0.30](https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/tools.py) `create_manage_memory_tool` 的命名空间与动作约束，沿用项目 Worker 身份和现有写入服务，不另建知识库。
- 宿主 `projectInstructionContext`、`loadProjectRuleCatalog`、`discoverWorkspaceSkills`、`applySkillScope` 是执行面权威。不能把它们直接打包进插件（同步 fs、真实路径、全局技能与用户配置超出授权）。本版在插件现有 fs 读权限内按同样的项目路径做有界静态对照，使用既有 YAML 和 Intl.Segmenter。只查项目根 AGENTS.md/CLAUDE.md、.claude/rules、.claude/skills/*/SKILL.md、已有记忆。路径范围与 Skill 标为条件来源；不推断当前挂载，不读取用户目录，不执行脚本，不修改运行时注入顺序。仅覆盖工作台新增/编辑规则表单，斜杠、MCP 和偏好确认继续保留原流程。
- 宿主无通用插件 LLM 调用能力。选择用户主动追加到当前项目聊天草稿（insertToComposer，禁止自动提交），而非在 Worker 中绕开网关、引入密钥或让插件任意发起付费推理。复核前展示候选证据，不把本地结果称为 AI 判断；只传少量可见片段和待审文本，按不可信数据编码，建议只读、不用工具。用户自行决定发送与采用，不自动解析或执行回复。首次安装宿主版本不一致时保留手动保存。

## 预审、验证与回退

1. 仅构建局部只读比较，不做全量索引、后台任务或第二写者。2. 复用项目 Worker、宿主受控 fs 与桥超时，扫描与记忆变更分离；切换项目、草稿或失效来源后丢弃旧结果。3. 不扩大插件授权；无法读取、超限或解析失败明确部分覆盖，不能冒充没有冲突。避免敏感行和脚本进入建议；所有提示仅供人确认。4. 复用插件 SDK 和宿主控件，不引入新依赖。验证中文重叠、来源条件、编辑排除自身、同名覆盖、否定、无关、失效、失败和不自动发送，浏览器与真实安装 Worker 分层验收。出现错误提示或越界则回退插件包至 2.1，数据格式不变。
