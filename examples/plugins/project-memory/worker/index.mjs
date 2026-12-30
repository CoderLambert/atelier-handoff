// Built by scripts/build-plugins.mts from src/worker — do not edit worker/index.mjs directly.
import { createRequire as __atelierCreateRequire } from 'node:module';
const require = __atelierCreateRequire(import.meta.url);

// server/infra/plugins/worker-host-bridge.ts
var DEFAULT_HOST_CALL_TIMEOUT_MS = 15e3;
function resolveDefaultTimeout(options) {
  if (options?.respectEnvTimeout) {
    const envVal = Number(process.env.ATELIER_WORKER_HOST_CALL_TIMEOUT_MS);
    if (Number.isFinite(envVal) && envVal >= 50 && envVal <= 3e5) {
      return Math.trunc(envVal);
    }
  }
  return Math.max(10, Math.trunc(options?.timeoutMs ?? DEFAULT_HOST_CALL_TIMEOUT_MS));
}
function createCodedError(message, code) {
  const err = new Error(message);
  if (code) err.code = code;
  return err;
}
function normalizeHostCallResult(msg) {
  if (typeof msg.id !== "string") return null;
  const rawError = msg.error !== null && typeof msg.error === "object" && !Array.isArray(msg.error) ? msg.error : null;
  const error = rawError ? {
    ...typeof rawError.code === "string" ? { code: rawError.code } : {},
    ...typeof rawError.message === "string" ? { message: rawError.message } : {}
  } : void 0;
  return {
    id: msg.id,
    ok: Boolean(msg.ok),
    result: msg.result,
    ...error ? { error } : {}
  };
}
function createWorkerHostBridge(options) {
  const pending = /* @__PURE__ */ new Map();
  const prefix = options?.idPrefix?.trim() || "plugin-hc";
  const defaultTimeoutMs = resolveDefaultTimeout(options);
  let seq = 0;
  let disposed = false;
  let detachDisconnect = null;
  const sendMessage = (msg) => {
    if (options?.send) {
      options.send(msg);
      return true;
    }
    if (typeof process.send === "function") {
      process.send(msg);
      return true;
    }
    return false;
  };
  const bridge2 = {
    hostCall(service, method, params = {}, timeoutMsOverride) {
      if (disposed) {
        return Promise.reject(createCodedError("Host bridge is disposed.", "IPC_DISCONNECTED"));
      }
      const timeoutMs = typeof timeoutMsOverride === "number" && Number.isFinite(timeoutMsOverride) ? Math.max(10, Math.trunc(timeoutMsOverride)) : defaultTimeoutMs;
      const id = `${prefix}-${++seq}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const entry = pending.get(id);
          if (!entry) return;
          pending.delete(id);
          entry.reject(
            createCodedError(
              `Host call "${service}.${method}" timed out after ${timeoutMs}ms.`,
              "HOST_CALL_TIMEOUT"
            )
          );
        }, timeoutMs);
        timer.unref?.();
        pending.set(id, {
          resolve: (value) => resolve(value),
          reject,
          timer
        });
        try {
          const sent = sendMessage({ kind: "host-call", id, service, method, params });
          if (!sent) {
            clearTimeout(timer);
            pending.delete(id);
            reject(
              createCodedError(
                `Host IPC channel is unavailable for "${service}.${method}".`,
                "IPC_DISCONNECTED"
              )
            );
          }
        } catch (err) {
          clearTimeout(timer);
          pending.delete(id);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
    emitEvent(event, payload) {
      if (disposed) return;
      sendMessage({ kind: "worker.event", event, payload });
    },
    handleHostResult(msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(createCodedError(msg.error?.message || "Host service error", msg.error?.code));
      }
    },
    dispose(reason = "Host bridge disconnected.") {
      disposed = true;
      if (detachDisconnect) {
        detachDisconnect();
        detachDisconnect = null;
      }
      const err = createCodedError(reason, "IPC_DISCONNECTED");
      for (const [id, entry] of Array.from(pending.entries())) {
        clearTimeout(entry.timer);
        pending.delete(id);
        entry.reject(err);
      }
    }
  };
  const shouldAutoDispose = options?.autoDisposeOnDisconnect ?? !options?.send;
  if (shouldAutoDispose && typeof process !== "undefined" && typeof process.on === "function") {
    const onDisconnect = () => {
      bridge2.dispose("Worker IPC channel disconnected.");
    };
    process.on("disconnect", onDisconnect);
    detachDisconnect = () => {
      if (typeof process.off === "function") {
        process.off("disconnect", onDisconnect);
      } else if (typeof process.removeListener === "function") {
        process.removeListener("disconnect", onDisconnect);
      }
    };
  }
  return bridge2;
}

// examples/plugins/project-memory/src/worker/types.ts
var PLUGIN_ID = "community.project-memory";
var STORE_DIR = ".atelier";
var STORE_PATH = ".atelier/project-memory.json";
var EXPORT_DIR = "docs";
var EXPORT_PATH = "docs/PROJECT_MEMORY.md";
var MAX_PROMPT_CONTEXT_CHARS = 1800;
var VALID_CATEGORIES = [
  "rule",
  "adr",
  "pitfall",
  "command",
  "note"
];
var CATEGORY_SET = new Set(VALID_CATEGORIES);
var CATEGORY_PRIORITY = {
  rule: 0,
  adr: 1,
  pitfall: 2,
  command: 3,
  note: 4
};
var CATEGORY_TITLES = {
  rule: "Rules & Conventions",
  adr: "Architecture Decision Records (ADRs)",
  pitfall: "Pitfalls & Gotchas",
  command: "Commands & Workflows",
  note: "Notes"
};
var STOPWORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "have",
  "are",
  "was",
  "were",
  "will",
  "can",
  "not",
  "but",
  "you",
  "your",
  "our",
  "all",
  "any",
  "how",
  "why",
  "what",
  "when",
  "where",
  "which",
  "into",
  "onto",
  "about",
  "after",
  "before",
  "please",
  "help",
  "make",
  "need",
  "want",
  "should",
  "could",
  "would"
]);
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function getErrorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

// examples/plugins/project-memory/src/worker/store.ts
var bridge = createWorkerHostBridge({ idPrefix: "pm-hc" });
var storeLoaded = false;
var storageMode = "fs";
var store = {
  version: 1,
  autoInject: true,
  items: []
};
function getStore() {
  return store;
}
function getStorageMode() {
  return storageMode;
}
function createId() {
  return `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
function normalizeCategory(raw) {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return CATEGORY_SET.has(value) ? value : "note";
}
function normalizeTags(raw) {
  let parts = [];
  if (Array.isArray(raw)) {
    parts = raw.map((x) => String(x ?? ""));
  } else if (typeof raw === "string") {
    parts = raw.split(/[,\n]+/u);
  }
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const part of parts) {
    const cleaned = part.trim().replace(/^#+/u, "").toLowerCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned.slice(0, 40));
    if (out.length >= 12) break;
  }
  return out;
}
function normalizeItem(raw) {
  if (!isRecord(raw)) return null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const content = typeof raw.content === "string" ? raw.content.trim() : "";
  if (!title && !content) return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : createId();
  const updatedAt = typeof raw.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt.trim() : (/* @__PURE__ */ new Date()).toISOString();
  return {
    id,
    title: (title || content.slice(0, 64)).slice(0, 140),
    content: content || title,
    category: normalizeCategory(raw.category),
    pinned: Boolean(raw.pinned),
    tags: normalizeTags(raw.tags),
    updatedAt
  };
}
function sortItems(items) {
  return [...items].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
}
async function ensureLoaded() {
  if (storeLoaded) return store;
  try {
    const raw = await bridge.hostCall("fs", "readFile", { path: STORE_PATH });
    const text = typeof raw === "string" ? raw : String(raw ?? "");
    if (text.trim()) {
      const parsed = JSON.parse(text);
      const parsedObj = isRecord(parsed) ? parsed : {};
      const rawItems = Array.isArray(parsedObj.items) ? parsedObj.items : [];
      const items = [];
      for (const entry of rawItems) {
        const normalized = normalizeItem(entry);
        if (normalized) items.push(normalized);
      }
      store = {
        version: 1,
        autoInject: parsedObj.autoInject !== false,
        items: sortItems(items)
      };
    }
    storageMode = "fs";
  } catch {
  }
  storeLoaded = true;
  return store;
}
async function persistStore() {
  store.items = sortItems(store.items);
  const serialized = `${JSON.stringify(store, null, 2)}
`;
  try {
    try {
      await bridge.hostCall("fs", "mkdir", { path: STORE_DIR });
    } catch {
    }
    await bridge.hostCall("fs", "writeFile", { path: STORE_PATH, content: serialized });
    storageMode = "fs";
  } catch {
    storageMode = "memory";
  }
  const pinnedCount = store.items.filter((item) => item.pinned).length;
  bridge.emitEvent("memory.updated", {
    autoInject: store.autoInject,
    count: store.items.length,
    pinnedCount,
    storageMode,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function buildStateSummary(items = store.items) {
  const pinnedCount = store.items.filter((item) => item.pinned).length;
  return {
    autoInject: store.autoInject,
    items,
    total: store.items.length,
    pinnedCount,
    storageMode
  };
}
function upsertMemory(input) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const requestedId = typeof input.id === "string" && input.id.trim() ? input.id.trim() : "";
  const rawTitle = typeof input.title === "string" ? input.title.trim() : "";
  const rawContent = typeof input.content === "string" ? input.content.trim() : "";
  if (!rawTitle && !rawContent) {
    throw new Error('Either "title" or "content" must be provided.');
  }
  let existingIndex = -1;
  if (requestedId) {
    existingIndex = store.items.findIndex((item) => item.id === requestedId);
  } else if (rawTitle) {
    const titleLower = rawTitle.toLowerCase();
    existingIndex = store.items.findIndex((item) => item.title.toLowerCase() === titleLower);
  }
  const existing = existingIndex >= 0 ? store.items[existingIndex] ?? null : null;
  const nextItem = {
    id: existing ? existing.id : requestedId || createId(),
    title: (rawTitle || existing?.title || rawContent.slice(0, 64)).slice(0, 140),
    content: rawContent || existing?.content || rawTitle,
    category: input.category !== void 0 ? normalizeCategory(input.category) : existing ? existing.category : "note",
    pinned: input.pinned !== void 0 ? Boolean(input.pinned) : existing ? existing.pinned : false,
    tags: input.tags !== void 0 ? normalizeTags(input.tags) : existing ? existing.tags : [],
    updatedAt: now
  };
  if (existingIndex >= 0) {
    store.items[existingIndex] = nextItem;
  } else {
    store.items.unshift(nextItem);
  }
  store.items = sortItems(store.items);
  return { item: nextItem, updated: existingIndex >= 0 };
}

// examples/plugins/project-memory/src/worker/markdown.ts
function renderMarkdownDocument() {
  const lines = [
    "# Project Memory",
    "",
    `> Auto-generated by Atelier Project Memory on ${(/* @__PURE__ */ new Date()).toISOString()}.`,
    `> Total entries: ${getStore().items.length} \xB7 Pinned: ${getStore().items.filter((i) => i.pinned).length} \xB7 Auto-Inject: ${getStore().autoInject ? "Enabled" : "Disabled"}`,
    ""
  ];
  if (getStore().items.length === 0) {
    lines.push("_No project memories recorded yet._", "");
    return lines.join("\n");
  }
  for (const category of VALID_CATEGORIES) {
    const group = getStore().items.filter((item) => item.category === category);
    if (group.length === 0) continue;
    lines.push(`## ${CATEGORY_TITLES[category]}`, "");
    for (const item of group) {
      const pinBadge = item.pinned ? " *(pinned)*" : "";
      const tagText = item.tags.length > 0 ? ` \u2014 ${item.tags.map((t) => `\`#${t}\``).join(" ")}` : "";
      lines.push(`### ${item.title}${pinBadge}`, "");
      if (category === "command") {
        lines.push("```bash", item.content, "```", "");
      } else {
        lines.push(item.content, "");
      }
      lines.push(`- **ID:** \`${item.id}\` \xB7 **Updated:** ${item.updatedAt}${tagText}`, "");
    }
  }
  return lines.join("\n");
}
function parseRememberCommandArgs(rawArgs) {
  let text = String(rawArgs || "").trim();
  if (!text) return null;
  let category = "rule";
  const pinned = true;
  const bracketMatch = text.match(/^\[(rule|adr|pitfall|command|note)\]\s*/iu);
  if (bracketMatch && bracketMatch[1]) {
    category = normalizeCategory(bracketMatch[1]);
    text = text.slice(bracketMatch[0].length).trim();
  } else {
    const colonMatch = text.match(/^(rule|adr|pitfall|command|note):\s*/iu);
    if (colonMatch && colonMatch[1]) {
      category = normalizeCategory(colonMatch[1]);
      text = text.slice(colonMatch[0].length).trim();
    }
  }
  const tags = [];
  text = text.replace(/(?:^|\s)#([a-zA-Z0-9_-]{1,32})\b/gu, (_m, tag) => {
    tags.push(tag.toLowerCase());
    return "";
  }).trim();
  if (!text) return null;
  let title = "";
  let content = text;
  const sepIdx = text.indexOf("::");
  if (sepIdx > 0) {
    title = text.slice(0, sepIdx).trim();
    content = text.slice(sepIdx + 2).trim() || title;
  } else {
    const firstLine = (text.split("\n")[0] ?? "").trim();
    title = firstLine.length > 64 ? `${firstLine.slice(0, 61).trimEnd()}...` : firstLine;
  }
  return { title, content, category, pinned, tags };
}

// examples/plugins/project-memory/src/worker/search.ts
function tokenizeQuery(text) {
  return String(text || "").toLowerCase().split(/[^a-z0-9_./-]+/u).map((t) => t.trim()).filter((t) => t.length >= 2);
}
function searchMemories(items, options = {}) {
  const categoryFilter = typeof options.category === "string" && CATEGORY_SET.has(options.category.trim().toLowerCase()) ? options.category.trim().toLowerCase() : "";
  const rawQuery = typeof options.query === "string" ? options.query.trim() : "";
  const terms = tokenizeQuery(rawQuery);
  const pool = categoryFilter ? items.filter((item) => item.category === categoryFilter) : [...items];
  if (terms.length === 0) {
    return sortItems(pool);
  }
  const scored = [];
  for (const item of pool) {
    const titleLower = item.title.toLowerCase();
    const contentLower = item.content.toLowerCase();
    const tagsLower = item.tags.map((t) => t.toLowerCase());
    let score = 0;
    for (const term of terms) {
      if (titleLower.includes(term)) score += 5;
      if (tagsLower.includes(term)) score += 4;
      else if (tagsLower.some((t) => t.includes(term))) score += 2;
      if (contentLower.includes(term)) score += 2;
      if (item.category === term) score += 2;
    }
    if (score > 0) {
      if (item.pinned) score += 1;
      scored.push({ item, score });
    }
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.item.updatedAt || "").localeCompare(String(a.item.updatedAt || ""));
  });
  return scored.map((entry) => entry.item);
}
function formatPromptLine(item) {
  const compactContent = item.content.replace(/\s+/gu, " ").trim();
  const tagSuffix = item.tags.length > 0 ? ` [${item.tags.join(", ")}]` : "";
  return `- [${item.category.toUpperCase()}] ${item.title}: ${compactContent}${tagSuffix}`;
}
function buildPromptContext(inputText) {
  if (!getStore().autoInject || getStore().items.length === 0) {
    return "";
  }
  const pinned = getStore().items.filter((item) => item.pinned).sort((a, b) => {
    const pa = CATEGORY_PRIORITY[a.category] ?? 9;
    const pb = CATEGORY_PRIORITY[b.category] ?? 9;
    if (pa !== pb) return pa - pb;
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });
  const pinnedIds = new Set(pinned.map((item) => item.id));
  const keywords = tokenizeQuery(inputText).filter(
    (token) => token.length >= 3 && !STOPWORDS.has(token)
  );
  let relevant = [];
  if (keywords.length > 0) {
    const unpinned = getStore().items.filter((item) => !pinnedIds.has(item.id));
    relevant = searchMemories(unpinned, { query: keywords.slice(0, 12).join(" ") }).slice(0, 6);
  }
  const ordered = [...pinned, ...relevant];
  if (ordered.length === 0) return "";
  const header = "[Project Memory]";
  const lines = [header];
  let totalChars = header.length;
  for (const item of ordered) {
    const line = formatPromptLine(item);
    const needed = line.length + 1;
    if (totalChars + needed > MAX_PROMPT_CONTEXT_CHARS) {
      const remaining = MAX_PROMPT_CONTEXT_CHARS - totalChars - 1;
      if (remaining > 48) {
        lines.push(`${line.slice(0, remaining - 3).trimEnd()}...`);
      }
      break;
    }
    lines.push(line);
    totalChars += needed;
  }
  return lines.length > 1 ? lines.join("\n") : "";
}

// examples/plugins/project-memory/src/worker/rpc.ts
async function handleRpc(method, params) {
  const input = isRecord(params) ? params : {};
  switch (method) {
    case "ping":
      await ensureLoaded();
      return { ok: true, pluginId: PLUGIN_ID, ...buildStateSummary() };
    case "memory.list": {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? getStore().items.filter((item) => item.pinned) : getStore().items;
      return buildStateSummary(items);
    }
    case "memory.upsert": {
      await ensureLoaded();
      const { item, updated } = upsertMemory(input);
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        ...buildStateSummary()
      };
    }
    case "memory.delete": {
      await ensureLoaded();
      const id = typeof input.id === "string" ? input.id.trim() : "";
      if (!id) throw new Error('Parameter "id" is required.');
      const before = getStore().items.length;
      getStore().items = getStore().items.filter((item) => item.id !== id);
      const deleted = getStore().items.length < before;
      if (deleted) {
        await persistStore();
      }
      return {
        ok: true,
        deleted,
        id,
        ...buildStateSummary()
      };
    }
    case "memory.setAutoInject": {
      await ensureLoaded();
      getStore().autoInject = Boolean(input.enabled ?? input.autoInject);
      await persistStore();
      return {
        ok: true,
        ...buildStateSummary()
      };
    }
    case "memory.exportMarkdown": {
      await ensureLoaded();
      const markdown = renderMarkdownDocument();
      const bytes = Buffer.byteLength(markdown, "utf8");
      try {
        try {
          await bridge.hostCall("fs", "mkdir", { path: EXPORT_DIR });
        } catch {
        }
        await bridge.hostCall("fs", "writeFile", { path: EXPORT_PATH, content: markdown });
        return {
          ok: true,
          written: true,
          path: EXPORT_PATH,
          count: getStore().items.length,
          bytes
        };
      } catch (err) {
        return {
          ok: false,
          written: false,
          path: EXPORT_PATH,
          count: getStore().items.length,
          bytes,
          error: getErrorMessage(err),
          markdown
        };
      }
    }
    case "commands.remember": {
      await ensureLoaded();
      const parsed = parseRememberCommandArgs(input.args);
      if (!parsed) {
        return {
          message: "Usage: /remember [rule|adr|pitfall|command|note] Title :: Details #tag",
          detail: "Examples:\n  /remember [rule] Strict ESM :: Always use .js extensions in relative TypeScript imports #typescript\n  /remember [command] Run tests :: pnpm test -- --run #testing"
        };
      }
      const { item, updated } = upsertMemory(parsed);
      await persistStore();
      return {
        message: `${updated ? "Updated" : "Saved"} [${item.category.toUpperCase()}] ${item.title}`,
        detail: `${item.content}${item.tags.length ? `
Tags: ${item.tags.map((t) => `#${t}`).join(" ")}` : ""}`,
        item
      };
    }
    case "commands.recall": {
      await ensureLoaded();
      const rawArgs = typeof input.args === "string" ? input.args.trim() : "";
      let category = "";
      const cleanedQuery = rawArgs.replace(/\bcategory:(rule|adr|pitfall|command|note)\b/giu, (_m, cat) => {
        category = cat.toLowerCase();
        return "";
      }).trim();
      const matches = searchMemories(getStore().items, {
        query: cleanedQuery,
        category
      });
      return {
        message: `Project Memory \xB7 ${matches.length} match(es)${cleanedQuery ? ` for "${cleanedQuery}"` : ""}`,
        detail: matches.length ? matches.slice(0, 15).map(
          (m) => `${m.pinned ? "\u2605 " : "  "}[${m.category.toUpperCase()}] ${m.title} (${m.id})
    ${m.content.replace(/\s+/gu, " ").slice(0, 180)}`
        ).join("\n") : "No matching project memories found.",
        items: matches
      };
    }
    case "tools.remember": {
      await ensureLoaded();
      const { item, updated } = upsertMemory({
        id: input.id,
        title: input.title,
        content: input.content,
        category: input.category ?? "rule",
        pinned: input.pinned !== void 0 ? Boolean(input.pinned) : true,
        tags: input.tags
      });
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        total: getStore().items.length,
        storageMode: getStorageMode()
      };
    }
    case "tools.recall": {
      await ensureLoaded();
      const query = typeof input.query === "string" ? input.query.trim() : "";
      const category = typeof input.category === "string" ? input.category.trim().toLowerCase() : "";
      const matches = searchMemories(getStore().items, { query, category });
      return {
        query,
        category: category || null,
        matches,
        total: getStore().items.length
      };
    }
    case "tools.list": {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? getStore().items.filter((item) => item.pinned) : getStore().items;
      return buildStateSummary(items);
    }
    case "tools.forget": {
      await ensureLoaded();
      const id = typeof input.id === "string" ? input.id.trim() : "";
      if (!id) throw new Error('Parameter "id" is required.');
      const before = getStore().items.length;
      getStore().items = getStore().items.filter((item) => item.id !== id);
      const deleted = getStore().items.length < before;
      if (deleted) {
        await persistStore();
      }
      return {
        ok: true,
        deleted,
        id,
        remaining: getStore().items.length
      };
    }
    case "hooks.beforePromptAssemble": {
      try {
        await ensureLoaded();
        const inputText = typeof input.inputText === "string" ? input.inputText : "";
        const context = buildPromptContext(inputText);
        return { context };
      } catch {
        return { context: "" };
      }
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

// examples/plugins/project-memory/src/worker/index.ts
process.on("disconnect", () => {
  bridge.dispose("Worker IPC channel disconnected.");
});
process.on("message", (msg) => {
  void (async () => {
    if (!isRecord(msg)) return;
    if (msg.kind === "host-result") {
      const hostResult = normalizeHostCallResult(msg);
      if (hostResult) bridge.handleHostResult(hostResult);
      return;
    }
    if (typeof msg.id === "string" && typeof msg.method === "string") {
      try {
        const result = await handleRpc(msg.method, msg.params);
        process.send?.({ id: msg.id, ok: true, result });
      } catch (error) {
        process.send?.({
          id: msg.id,
          ok: false,
          error: { code: "WORKER_ERROR", message: getErrorMessage(error) }
        });
      }
    }
  })();
});
