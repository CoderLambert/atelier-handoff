# Todo Kanban (`community.todo-kanban`)

Standalone external workbench plugin demonstrating:

- Zero-build ES module UI running inside `<iframe sandbox="allow-scripts">` (opaque `null` Origin)
- Automatic light/dark theme variable synchronization via `@atelier/plugin-sdk` `MessageChannel` Bridge
- Project-scoped `PluginStorage` persistence (`todos:*` keys, zero SQLite migrations required)
- Declarative `storageTools` (`todo_list`, `todo_upsert`, `todo_move`, `todo_delete`) enabling AI Chat sessions to read and update the Kanban board in real time

## Install in Atelier

Open **Settings → Workbench plugins → Install plugin** and paste:

- **GitHub URL**: `https://github.com/CoderLambert/atelier-handoff/tree/feat/workbench-plugin-system/examples/plugins/todo-kanban`
- **Local dev path** (with `ATELIER_ENABLE_LOCAL_PLUGINS=1`): `local:<abs-path>/examples/plugins/todo-kanban`
