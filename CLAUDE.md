@AGENTS.md

# Claude Code 补充说明

- `.claude/rules/technical-decisions.md` 与 `.claude/rules/repo-structure.md` 全仓常驻加载，其余领域规则按 `paths` 自动匹配。
- 涉及 Electron 时使用 `atelier-electron` Skill（不可用时直接读 `.claude/skills/atelier-electron/SKILL.md`）；设计或修改页面、组件或插件 UI 前必须先读取 `DESIGN.md` 与 `.claude/skills/shadcn/SKILL.md`。
- 跨进程、权限边界或发行变更的独立只读评审可委派 `atelier-desktop-reviewer`。
- 新的长期约束写回 `AGENTS.md` 或对应领域规则；阶段进展与验证证据写入路线图执行日志。
