---
paths:
  - 'frontend/src/components/code/**/*'
  - 'frontend/src/app/editor-extensions/**/*'
  - 'frontend/vite.config.ts'
  - 'package.json'
---

# Monaco 裁剪运行时规则

- **禁止运行时导入全量入口**：在 `frontend/src/` 非测试源码中，严禁值导入、副作用导入、动态 `import()`、`require()` 或 re-export `monaco-editor` 根入口及 `editor/editor.main`。纯类型注解只允许 `import type * as Monaco from 'monaco-editor'`；运行时实例统一从 `ensureMonacoConfigured()`（`@components/code/monaco-setup`）或 `monaco`（`@components/code/monaco/monaco-runtime`）获取。
- **使用 `PrunedMonaco` 收窄类型**：所有接收 Monaco 运行时实例的函数参数、Hook、类成员与 ref 统一标注为 `PrunedMonaco`（`Omit<typeof Monaco, 'typescript' | 'lsp'>`），不要使用 `typeof Monaco`。
- **禁止访问已裁剪命名空间**：不得访问 `monaco.typescript` 或 `monaco.lsp`；TS/JS/Oxlint 语义与诊断统一走后端 stdio LSP（`server/modules/lsp/`）与 `frontend/src/components/code/monaco-lsp/`。
- **升级或调整 Monaco 模块必读维护指南**：升级 `monaco-editor`、恢复被裁剪模块（如 `diffEditor`）或继续裁剪 contrib 前，先阅读[Monaco 裁剪运行时与编辑器维护指南](../../docs/monaco-runtime-maintenance.md)，并确保 `monaco-runtime.test.ts` 与生产构建零 `ts.worker` 检查通过。
