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

// examples/plugins/git-release-pilot/src/worker/index.ts
var PLUGIN_ID = "community.git-release-pilot";
var GROUP_ORDER = [
  "feat",
  "fix",
  "refactor",
  "docs",
  "test",
  "chore",
  "other"
];
var GROUP_LABELS = {
  feat: "Features",
  fix: "Bug Fixes",
  refactor: "Refactoring",
  docs: "Documentation",
  test: "Tests",
  chore: "Chores & Maintenance",
  other: "Other Changes"
};
var KNOWN_TYPES = /* @__PURE__ */ new Set(["feat", "fix", "refactor", "docs", "test", "chore"]);
var CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/u;
var bridge = createWorkerHostBridge({ idPrefix: "grp-hc", timeoutMs: 3e4 });
process.on("disconnect", () => {
  bridge.dispose("Worker IPC channel disconnected.");
});
function clampLimit(value, fallback = 20, max = 50) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(max, Math.trunc(n)));
}
function classifyCommit(commit) {
  const oid = String(commit?.oid || "");
  const shortOid = oid.slice(0, 7);
  const rawSummary = String(commit?.summary || "").trim();
  const author = String(commit?.author || "");
  const authoredAt = String(commit?.authoredAt || "");
  const match = CONVENTIONAL_RE.exec(rawSummary);
  if (match) {
    const rawType = (match[1] ?? "").toLowerCase();
    const type = KNOWN_TYPES.has(rawType) ? rawType : "other";
    const scope = match[2] ? match[2].trim() : null;
    const breaking = Boolean(match[3]);
    const subject = (match[4] ?? "").trim();
    return {
      oid,
      shortOid,
      type,
      scope,
      breaking,
      subject,
      summary: rawSummary,
      author,
      authoredAt
    };
  }
  return {
    oid,
    shortOid,
    type: "other",
    scope: null,
    breaking: false,
    subject: rawSummary || "(no commit message)",
    summary: rawSummary,
    author,
    authoredAt
  };
}
function groupCommits(commits) {
  const groups = {
    feat: [],
    fix: [],
    refactor: [],
    docs: [],
    test: [],
    chore: [],
    other: []
  };
  const list = Array.isArray(commits) ? commits : [];
  for (const commit of list) {
    const entry = classifyCommit(commit);
    groups[entry.type].push(entry);
  }
  return groups;
}
function buildGroupCounts(groups) {
  return {
    feat: groups.feat.length,
    fix: groups.fix.length,
    refactor: groups.refactor.length,
    docs: groups.docs.length,
    test: groups.test.length,
    chore: groups.chore.length,
    other: groups.other.length
  };
}
function buildChangelogSection(versionInput, commits) {
  const version = typeof versionInput === "string" && versionInput.trim() ? versionInput.trim() : "Unreleased";
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const isUnreleased = version.toLowerCase() === "unreleased";
  const heading = isUnreleased ? "## [Unreleased]" : `## [${version}] - ${today}`;
  const groups = groupCommits(commits);
  const groupCounts = buildGroupCounts(groups);
  const lines = [heading];
  let totalEntries = 0;
  for (const key of GROUP_ORDER) {
    const items = groups[key];
    if (items.length === 0) continue;
    lines.push("", `### ${GROUP_LABELS[key]}`);
    for (const item of items) {
      totalEntries += 1;
      const scopePrefix = item.scope ? `**${item.scope}**: ` : "";
      const breakingPrefix = item.breaking ? "**BREAKING**: " : "";
      const oidSuffix = item.shortOid ? ` (\`${item.shortOid}\`)` : "";
      lines.push(`- ${breakingPrefix}${scopePrefix}${item.subject}${oidSuffix}`);
    }
  }
  if (totalEntries === 0) {
    lines.push("", "_No commits found in the selected range._");
  }
  return {
    version,
    date: today,
    totalCommits: Array.isArray(commits) ? commits.length : 0,
    groups,
    groupCounts,
    markdown: lines.join("\n")
  };
}
function prependChangelogSection(existingContent, sectionMarkdown) {
  const section = String(sectionMarkdown || "").trim();
  const normalized = String(existingContent || "").replace(/\r\n/gu, "\n");
  if (!normalized.trim()) {
    return `# Changelog

${section}
`;
  }
  const firstSectionMatch = /^##\s+/mu.exec(normalized);
  if (firstSectionMatch && typeof firstSectionMatch.index === "number") {
    const before = normalized.slice(0, firstSectionMatch.index).trimEnd();
    const after = normalized.slice(firstSectionMatch.index).trimStart();
    if (before) {
      return `${before}

${section}

${after.trimEnd()}
`;
    }
    return `# Changelog

${section}

${after.trimEnd()}
`;
  }
  if (/^#\s+/u.test(normalized.trimStart())) {
    return `${normalized.trimEnd()}

${section}
`;
  }
  return `# Changelog

${section}

${normalized.trimStart().trimEnd()}
`;
}
function summarizeDirtyFiles(files) {
  const breakdown = {
    staged: 0,
    modified: 0,
    untracked: 0,
    deleted: 0,
    renamed: 0
  };
  for (const file of files) {
    const idx = String(file?.indexStatus ?? "").trim();
    const wt = String(file?.workingTreeStatus ?? "").trim();
    if (idx === "?" || wt === "?") {
      breakdown.untracked += 1;
      continue;
    }
    if (idx && idx !== "?") {
      breakdown.staged += 1;
    }
    if (idx === "D" || wt === "D") {
      breakdown.deleted += 1;
    } else if (idx === "R" || wt === "R") {
      breakdown.renamed += 1;
    } else if (idx === "M" || wt === "M" || idx === "A" || wt === "A") {
      breakdown.modified += 1;
    }
  }
  return breakdown;
}
function parseChangelogCommandArgs(rawArgs) {
  const text = typeof rawArgs === "string" ? rawArgs.trim() : "";
  if (!text) return { version: "Unreleased", limit: 20 };
  const tokens = text.split(/\s+/u).filter(Boolean);
  if (tokens.length === 1) {
    const first = tokens[0] ?? "";
    if (/^\d+$/u.test(first)) {
      return { version: "Unreleased", limit: clampLimit(first, 20) };
    }
    return { version: first, limit: 20 };
  }
  const last = tokens[tokens.length - 1] ?? "";
  if (/^\d+$/u.test(last)) {
    return {
      version: tokens.slice(0, -1).join(" "),
      limit: clampLimit(last, 20)
    };
  }
  return { version: text, limit: 20 };
}
async function handleRpc(method, params) {
  const input = params && typeof params === "object" && !Array.isArray(params) ? params : {};
  switch (method) {
    case "ping":
      return { ok: true, pluginId: PLUGIN_ID };
    case "git.overview": {
      const limit = clampLimit(input.limit, 30, 50);
      const [status, commits] = await Promise.all([
        bridge.hostCall("git", "status", {}),
        bridge.hostCall("git", "log", { limit })
      ]);
      const branch = status?.branch || "HEAD";
      const files = Array.isArray(status?.files) ? status.files : [];
      const commitList = Array.isArray(commits) ? commits : [];
      return {
        branch,
        files,
        dirtyCount: files.length,
        commits: commitList
      };
    }
    case "git.fileDiff": {
      const targetPath = typeof input.path === "string" && input.path.trim() ? input.path.trim() : void 0;
      const diff = await bridge.hostCall(
        "git",
        "diff",
        targetPath ? { path: targetPath } : {}
      );
      return {
        path: targetPath || "",
        diff: typeof diff === "string" ? diff : String(diff ?? "")
      };
    }
    case "git.stageAndCommit": {
      const message = typeof input.message === "string" ? input.message.trim() : "";
      if (!message) {
        throw new Error("Commit message is required.");
      }
      const paths = Array.isArray(input.paths) ? input.paths.filter((p) => typeof p === "string" && p.trim().length > 0) : [];
      if (paths.length > 0) {
        await bridge.hostCall("git", "stage", { paths });
      }
      const committed = await bridge.hostCall("git", "commit", { message });
      const oid = typeof committed?.oid === "string" ? committed.oid : String(committed?.oid ?? "");
      bridge.emitEvent("git.committed", {
        oid,
        message,
        stagedCount: paths.length
      });
      return { oid };
    }
    case "release.previewChangelog": {
      const limit = clampLimit(input.limit, 20, 50);
      const commits = await bridge.hostCall("git", "log", { limit });
      const result = buildChangelogSection(input.version, commits);
      return { ...result, limit };
    }
    case "release.writeChangelog": {
      const limit = clampLimit(input.limit, 20, 50);
      let sectionMarkdown = typeof input.markdown === "string" && input.markdown.trim() ? input.markdown.trim() : "";
      let version = typeof input.version === "string" && input.version.trim() ? input.version.trim() : "Unreleased";
      if (!sectionMarkdown) {
        const commits = await bridge.hostCall("git", "log", { limit });
        const generated = buildChangelogSection(version, commits);
        sectionMarkdown = generated.markdown;
        version = generated.version;
      }
      let existing = "";
      let existed = false;
      try {
        const content = await bridge.hostCall("fs", "readFile", { path: "CHANGELOG.md" });
        existing = typeof content === "string" ? content : String(content ?? "");
        existed = true;
      } catch {
        existing = "";
        existed = false;
      }
      const nextContent = prependChangelogSection(existing, sectionMarkdown);
      const writeRes = await bridge.hostCall("fs", "writeFile", {
        path: "CHANGELOG.md",
        content: nextContent
      });
      const bytesWritten = typeof writeRes?.bytesWritten === "number" ? writeRes.bytesWritten : Buffer.byteLength(nextContent, "utf8");
      bridge.emitEvent("changelog.written", {
        path: "CHANGELOG.md",
        version,
        bytesWritten,
        created: !existed
      });
      return {
        path: "CHANGELOG.md",
        version,
        bytesWritten,
        created: !existed
      };
    }
    case "commands.changelog": {
      const parsed = parseChangelogCommandArgs(input.args);
      const commits = await bridge.hostCall("git", "log", { limit: parsed.limit });
      const generated = buildChangelogSection(parsed.version, commits);
      return {
        message: `Changelog (${generated.version}) \xB7 ${generated.totalCommits} commit(s)`,
        detail: generated.markdown
      };
    }
    case "tools.releaseSummary": {
      const limit = clampLimit(input.limit, 20, 50);
      const [status, commits] = await Promise.all([
        bridge.hostCall("git", "status", {}),
        bridge.hostCall("git", "log", { limit })
      ]);
      const branch = status?.branch || "HEAD";
      const files = Array.isArray(status?.files) ? status.files : [];
      const commitList = Array.isArray(commits) ? commits : [];
      const groups = groupCommits(commitList);
      const groupCounts = buildGroupCounts(groups);
      return {
        branch,
        dirtyCount: files.length,
        dirtyBreakdown: summarizeDirtyFiles(files),
        files,
        commitCount: commitList.length,
        groupCounts,
        groups
      };
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
process.on("message", (rawMsg) => {
  void (async () => {
    if (!rawMsg || typeof rawMsg !== "object") return;
    const msg = rawMsg;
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
          error: {
            code: "WORKER_ERROR",
            message: error instanceof Error ? error.message : String(error)
          }
        });
      }
    }
  })();
});
