# Atelier IDE 统一验证包 v2（内置 LSP + 四级长尾高亮 + 自定义本地 stdio LSP）

将本目录作为 Atelier 的一个本地项目打开，即可一次性验证所有编辑器语言高亮、内置 LSP、持久化文件关联以及自定义本地 stdio LSP 能力。

## 目录结构

| 目录 | 覆盖能力 | 重点验证文件 |
| --- | --- | --- |
| `01-lsp-languages/` | Level 1 内置后端 LSP 与外部 CLI 格式化 | `app.ts`, `main.py`, `go-service/main.go`, `rust-crate/src/main.rs`, `styles.css`, `settings.jsonc`, `App.vue` 等 |
| `02-dockerfile-lsp/` | Level 1 特殊文件名/复合后缀匹配 + Dockerfile LSP | `Dockerfile`, `Dockerfile.dev`, `prod.dockerfile`, `.dockerfile`, `Containerfile` |
| `03-config-shiki/` | Level 1/3 常见配置文件 Shiki 懒加载高亮 | `nginx.conf`, `site.nginx.conf`, `app.service`, `httpd.conf`, `.env`, `Makefile`, `Caddyfile` 等 |
| `04-level2-monaco-builtin/` | **Level 2** Monaco 内置 80+ Monarch 语言唤醒（0 新增 chunk） | `Gemfile`, `server.rb`, `main.tf`, `prod.tfvars`, `service.proto`, `UserController.cs`, `Router.swift`, `pipeline.ex`, `Vault.sol`, `api.tsp`, `shader.wgsl`, `infra.bicep` |
| `05-level3-shiki-longtail/` | **Level 3** 精选研发长尾 Shiki 纯 JS 懒加载（零 WASM） | `app.gleam`, `parser.ml`, `Main.hs`, `worker.erl`, `Justfile`, `Jenkinsfile`, `BUILD.bazel`, `policy.cue`, `deploy.jsonnet`, `config.kdl`, `script.nu`, `paper.typ`, `paper.tex`, `requests.http`, `architecture.mmd`, `changes.diff` |
| `06-level4-shebang-and-level0/` | **Level 4** Shebang 首行识别 + **Level 0** 状态栏切换与持久化 `fileAssociations` + 未知文件降级 | `run-task`, `release-tool`, `rake-helper`, `sample.myconf`, `another.myconf`, `LICENSE`, `notes.xyz123` |
| `07-custom-stdio-lsp/` | **自定义本地 stdio LSP 端到端闭环**（零依赖） | `mock-toy-lsp.mjs`, `demo.toylang`, `custom-lsp-config.example.json` |

---

## 推荐验证顺序（约 5 分钟走完）

### 1. 内置 LSP 与格式化（`01-lsp-languages/` + `02-dockerfile-lsp/`）
1. 打开 `01-lsp-languages/app.ts`、`main.py`、`go-service/main.go`、`02-dockerfile-lsp/Dockerfile.dev`。
2. 确认语法高亮正常，悬浮 Hover、跳转定义、诊断波浪线与 `Shift+Alt+F` 格式化工作正常。

### 2. Level 2 & Level 3 长尾语言高亮（`04-level2-monaco-builtin/` + `05-level3-shiki-longtail/`）
1. 依次点开 `server.rb`、`Gemfile`、`main.tf`、`service.proto`、`Vault.sol`、`shader.wgsl`：
   - 底部状态栏应显示正确语言名（`Ruby`、`HCL`、`Proto` 等），不再降级为 `Plain Text`。
2. 依次点开 `app.gleam`、`Justfile`、`BUILD.bazel`、`policy.cue`、`paper.typ`、`requests.http`、`architecture.mmd`：
   - 首次打开时按需异步加载 Shiki 纯 JS 语法并立即重染色，无报错、无 WASM 加载。

### 3. Level 4 Shebang + Level 0 持久化文件关联（`06-level4-shebang-and-level0/`）
1. 打开无后缀文件 `run-task`、`release-tool`、`rake-helper`：确认自动按首行 `#!/usr/bin/env ...` 识别为 Python / Shell / Ruby。
2. 打开 `sample.myconf`：默认识别为 `Plain Text`。
3. 点击编辑器底部状态栏的语言名称打开 **LanguagePickerPopover**，搜索并选择 `YAML`：当前 Buffer 立即按 YAML 高亮。
4. 再次打开 LanguagePickerPopover，点击底部 **「将 `*.myconf` 默认关联为此语言」**。
5. 切换到 `another.myconf`（或刷新页面重开 `sample.myconf`）：确认自动应用持久化关联并高亮为 YAML。
6. 可再次点击 **「清除默认关联」** 验证回退为 Plain Text。

### 4. 自定义本地 stdio LSP 端到端闭环（`07-custom-stdio-lsp/`）
> 无需安装任何第三方语言服务器，仅需本机已有 `node`。

1. 先打开 `07-custom-stdio-lsp/demo.toylang`（保持打开状态，顺便验证**快照更新自动重绑**）。
2. 打开右侧 **扩展（Extensions）** 面板，点击 **「添加自定义 LSP」**，对照 `custom-lsp-config.example.json` 填入：
   - **ID**：`custom.toylang`
   - **名称**：`ToyLang Mock LSP`
   - **Language ID**：`toylang`
   - **文件后缀**：`.toylang`
   - **命令**：`node`
   - **参数**：`<本压缩包解压后的绝对路径>/atelier-ide-verify-pack/07-custom-stdio-lsp/mock-toy-lsp.mjs`
3. 点击 **「测试连接」**：应在 1 秒内返回握手成功（`mock-toy-lsp 1.0.0` 及支持的 capabilities）。
4. 点击 **「保存」** 并确认开关处于启用状态。
5. 回到已打开的 `demo.toylang`，无需刷新即可观察到：
   - **实时诊断**：`TODO` 出现黄色警告波浪线、`ERROR` 出现红色错误波浪线；删除 `ERROR` 后红线实时消失。
   - **Hover 悬停**：鼠标移到 `greet` 上显示 `ToyLang Symbol: greet`。
   - **跳转定义**：`Cmd/Ctrl + Click` 最后一行的 `greet` 跳转到 `fn greet(name)` 定义行。
   - **触发补全**：输入 `app.` 弹出 `greet` / `format_now` / `version` 候选项。
   - **标准 LSP 格式化兜底**：按 `Shift+Alt+F` 格式化，`let   msg   =   "Hello, " + name` 的多余空格被自动规整。
   - **环形日志查看**：在扩展面板点击 `ToyLang Mock LSP` 的 **「查看日志」**，可看到 `initialize`、`didOpen`、`formatting` 日志记录。
6. （可选）如果本机装有 `terraform-ls`，可参考 `custom-lsp-config.example.json` 中的 `terraformLsRealWorldExample` 配置，并用 `04-level2-monaco-builtin/main.tf` 与 `prod.tfvars` 验证 `languageIdByExtension` 映射。
