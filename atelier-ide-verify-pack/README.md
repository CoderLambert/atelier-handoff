# Atelier IDE — LSP 与语法高亮统一验证包

解压后直接在 Atelier 中将本目录作为项目打开，按目录逐类验证即可。

## 快速验证清单

### 1. `01-lsp-languages/`（支持后端 LSP + 语法高亮）
打开文件后，观察：
- 语法高亮正常；
- 对应 LSP 已安装且启用时，悬停（Hover）、补全（Ctrl/Cmd+Space）、跳转定义生效；
- 标有 `INTENTIONAL LSP CHECK` 的行应出现诊断波浪线（验证 LSP 通信链路正常）。

覆盖语言：TypeScript / TSX / JavaScript / JSX / HTML / CSS / SCSS / Less / JSON / JSONC / YAML / Python / Go / Rust / C / C++ / Java / Shell / Markdown / TOML / Zig / Prisma / Vue / Svelte / Lua / Kotlin。

### 2. `02-dockerfile-lsp/`（Dockerfile 全变体 -> 统一路由到 `dockerfile` + `lsp.dockerfile`）
- `Dockerfile`、`Dockerfile.dev`、`prod.dockerfile`、`.dockerfile`、`Containerfile`
- 预期：全部识别为 `dockerfile` 语法高亮，且都会触发 `lsp.dockerfile`（若已安装启用，文件内有意保留了 `FROM` 大写/指令校验点供观察诊断）。

### 3. `03-config-shiki/`（配置类与小众语言 -> Shiki / Monaco 高亮，**不触发后端 LSP**）
- `nginx.conf`、`site.nginx.conf` → `nginx`
- `httpd.conf`、`.htaccess` → `apache`
- `app.service`、`backup.timer` → `systemd`
- `redis.conf`、`app.ini`、`setup.cfg`、`.editorconfig` → `ini`
- `.env`、`.env.local` → `dotenv`
- `.gitignore`、`.dockerignore`、`.npmignore` → `ignore`
- `Makefile`、`rules.mk` → `makefile`
- `Makefile.toml` → `toml`（验证不被 `Makefile.` 前缀误判）
- `application.properties` → `properties`
- `ssh_config` → `ssh-config`
- `Caddyfile` → `caddyfile`
- `CMakeLists.txt`、`schema.graphql`、`flake.nix`、`Page.astro`
- 预期：打开后有正确语法高亮，DevTools Network / 后端日志中**无无效 LSP 启动请求或报错**。

### 4. `04-unknown-plaintext/`（未知后缀 / 无后缀纯文本 -> 优雅降级 `plaintext`）
- `LICENSE`、`README.unknownext`、`notes.xyz123`
- 预期：降级为 `plaintext`，编辑器无报错，不触发任何后端 LSP 请求或 Shiki 报错。
