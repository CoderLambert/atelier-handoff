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

// examples/plugins/code-explorer-ide/src/worker/state.ts
var bridge = createWorkerHostBridge({
  idPrefix: "ce-hc",
  timeoutMs: 3e4,
  respectEnvTimeout: true
});
var activeStreams = /* @__PURE__ */ new Map();
var pendingAiToolPaths = /* @__PURE__ */ new Map();
var recentToolCalls = 0;
var aiTouchedFiles = [];
function getRecentToolCalls() {
  return recentToolCalls;
}
function incrementRecentToolCalls() {
  return ++recentToolCalls;
}
function getAiTouchedFiles() {
  return aiTouchedFiles;
}
function setAiTouchedFiles(next) {
  aiTouchedFiles = next;
}

// examples/plugins/code-explorer-ide/src/worker/file-watcher.ts
var MAX_WATCHED_DIRS = 12;
var watchedFileSet = /* @__PURE__ */ new Set();
var activeDirWatchers = /* @__PURE__ */ new Map();
var pendingWatchChanges = /* @__PURE__ */ new Map();
var watchFlushTimer = null;
var watchGeneration = 0;
var watchReconcileChain = Promise.resolve();
function normalizeWatchedRelPath(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\\/gu, "/").replace(/^\/+|\/+$/gu, "");
}
function parentDirOf(relPath) {
  const idx = relPath.lastIndexOf("/");
  return idx >= 0 ? relPath.slice(0, idx) : "";
}
function scheduleFlushWatchChanges() {
  if (watchFlushTimer) return;
  watchFlushTimer = setTimeout(() => {
    watchFlushTimer = null;
    if (pendingWatchChanges.size === 0) return;
    const changes = Array.from(pendingWatchChanges.entries()).map(([path, eventType]) => ({
      path,
      eventType
    }));
    pendingWatchChanges.clear();
    bridge.emitEvent("workspace.filesChanged", { changes });
  }, 120);
}
async function runReconcileWatchedFiles(rawPaths, generation) {
  if (generation !== watchGeneration) {
    return {
      watchedFiles: watchedFileSet.size,
      watchedDirs: activeDirWatchers.size
    };
  }
  watchedFileSet.clear();
  const neededDirs = /* @__PURE__ */ new Set();
  if (Array.isArray(rawPaths)) {
    for (const raw of rawPaths) {
      const norm = normalizeWatchedRelPath(raw);
      if (!norm) continue;
      watchedFileSet.add(norm);
      if (neededDirs.size < MAX_WATCHED_DIRS) {
        neededDirs.add(parentDirOf(norm));
      }
    }
  }
  for (const [dir, subId] of Array.from(activeDirWatchers.entries())) {
    if (!neededDirs.has(dir)) {
      activeDirWatchers.delete(dir);
      try {
        await bridge.hostCall("fs", "unwatch", { subscriptionId: subId });
      } catch {
      }
    }
  }
  for (const dir of neededDirs) {
    if (generation !== watchGeneration) break;
    if (activeDirWatchers.has(dir)) continue;
    try {
      const res = await bridge.hostCall("fs", "watch", { path: dir });
      if (res && typeof res.subscriptionId === "string") {
        if (generation !== watchGeneration) {
          try {
            await bridge.hostCall("fs", "unwatch", { subscriptionId: res.subscriptionId });
          } catch {
          }
          break;
        }
        activeDirWatchers.set(dir, res.subscriptionId);
      }
    } catch {
    }
  }
  return {
    watchedFiles: watchedFileSet.size,
    watchedDirs: activeDirWatchers.size
  };
}
function reconcileWatchedFiles(rawPaths) {
  const generation = ++watchGeneration;
  const task = watchReconcileChain.then(
    () => runReconcileWatchedFiles(rawPaths, generation),
    () => runReconcileWatchedFiles(rawPaths, generation)
  );
  watchReconcileChain = task.catch(() => {
  });
  return task;
}

// examples/plugins/code-explorer-ide/src/worker/ai-activity-utils.ts
var FILE_MUTATING_TOOL_NAMES = /* @__PURE__ */ new Set([
  "write",
  "edit",
  "multiedit",
  "notebookedit",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "create_file",
  "edit_file",
  "str_replace_editor",
  "apply_patch",
  "patch_file",
  "fs.writefile",
  "fs.createfile",
  "fs.rename"
]);
function normalizeSlashes(value) {
  return String(value || "").replace(/\\/gu, "/").replace(/\/+/gu, "/");
}
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function normalizeWorkspaceRelativePath(rawPath, workspacePath) {
  const trimmed = normalizeSlashes(String(rawPath || "").trim());
  if (!trimmed || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;
  let rel = trimmed;
  const ws = normalizeSlashes(String(workspacePath || "").trim()).replace(/\/+$/u, "");
  if (ws && (rel === ws || rel.startsWith(`${ws}/`))) {
    rel = rel.slice(ws.length);
  } else if (rel.startsWith("/") || rel.startsWith("~") || /^[A-Za-z]:\//u.test(rel)) {
    return null;
  }
  rel = rel.replace(/^(\.\/)+/u, "").replace(/^\/+/u, "").replace(/\/+$/u, "");
  if (!rel || rel === "." || rel === "..") return null;
  if (rel.split("/").some((seg) => seg === "..")) return null;
  return rel;
}
function isFileMutatingTool(toolName) {
  const normalized = String(toolName || "").trim().toLowerCase();
  if (!normalized) return false;
  if (FILE_MUTATING_TOOL_NAMES.has(normalized)) return true;
  const tail = normalized.split(/[:/.]/u).pop() || "";
  return FILE_MUTATING_TOOL_NAMES.has(tail);
}
function extractTouchedPathsFromToolInput(toolName, toolInput, workspacePath) {
  if (!isFileMutatingTool(toolName)) return [];
  if (!isRecord(toolInput)) return [];
  const candidates = [];
  const collectString = (val) => {
    if (typeof val === "string" && val.trim()) {
      candidates.push(val);
    }
  };
  for (const key of [
    "file_path",
    "filePath",
    "path",
    "TargetFile",
    "targetFile",
    "notebook_path",
    "toPath"
  ]) {
    collectString(toolInput[key]);
  }
  if (Array.isArray(toolInput.edits)) {
    for (const edit of toolInput.edits) {
      if (isRecord(edit)) {
        collectString(edit.file_path);
        collectString(edit.filePath);
        collectString(edit.path);
      }
    }
  }
  if (Array.isArray(toolInput.files)) {
    for (const file of toolInput.files) {
      if (typeof file === "string") collectString(file);
      else if (isRecord(file)) {
        collectString(file.path);
        collectString(file.file_path);
      }
    }
  }
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const raw of candidates) {
    const rel = normalizeWorkspaceRelativePath(raw, workspacePath);
    if (rel && !seen.has(rel)) {
      seen.add(rel);
      result.push(rel);
    }
  }
  return result;
}
function mergeAiTouchedFiles(existing, incomingPaths, meta, maxItems = 50) {
  const now = typeof meta?.at === "number" ? meta.at : Date.now();
  const toolName = typeof meta?.toolName === "string" ? meta.toolName : "edit";
  const runId = typeof meta?.runId === "string" ? meta.runId : null;
  const byPath = /* @__PURE__ */ new Map();
  for (const p of incomingPaths) {
    if (typeof p === "string" && p.trim()) {
      byPath.set(p, { path: p, toolName, runId, at: now });
    }
  }
  for (const item of existing || []) {
    if (item && typeof item.path === "string" && !byPath.has(item.path)) {
      byPath.set(item.path, item);
    }
  }
  return Array.from(byPath.values()).slice(0, Math.max(1, maxItems));
}

// examples/plugins/code-explorer-ide/src/worker/search-utils.ts
function escapeRegexLiteral(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
function isMultilineQuery(query, regex = false) {
  const raw = typeof query === "string" ? query : "";
  if (!raw) return false;
  if (raw.includes("\n") || raw.includes("\r")) return true;
  if (regex && /(?:\\n|\\r|\\s|\\R)/u.test(raw)) return true;
  return false;
}
var MAX_REGEX_LENGTH = 512;
var MAX_GLOB_LENGTH = 256;
var MAX_GLOB_PATTERNS = 32;
var MAX_GLOB_BRACE_DEPTH = 3;
var MAX_GLOB_WILDCARDS = 12;
function isQuantifierChar(ch) {
  return ch === "+" || ch === "*" || ch === "{";
}
function assertSafeRegexPattern(pattern) {
  if (pattern.length > MAX_REGEX_LENGTH) {
    throw new Error(`Regex pattern exceeds maximum allowed length (${MAX_REGEX_LENGTH}).`);
  }
  let inCharClass = false;
  const groupStack = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] ?? "";
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (inCharClass) {
      if (ch === "]") inCharClass = false;
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      continue;
    }
    if (ch === "(") {
      groupStack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === "|") {
      const top = groupStack[groupStack.length - 1];
      if (top) {
        top.hasAlternation = true;
      }
      continue;
    }
    if (ch === ")") {
      const closed = groupStack.pop();
      const next = pattern[i + 1];
      const groupQuantified = next !== void 0 && isQuantifierChar(next);
      if (closed && groupQuantified && (closed.hasQuantifier || closed.hasAlternation)) {
        throw new Error(
          "Unsafe regex pattern rejected to prevent catastrophic backtracking (ReDoS)."
        );
      }
      const parent = groupStack[groupStack.length - 1];
      if (closed && parent && (closed.hasQuantifier || groupQuantified)) {
        parent.hasQuantifier = true;
      }
      continue;
    }
    if (isQuantifierChar(ch)) {
      const top = groupStack[groupStack.length - 1];
      if (top) {
        top.hasQuantifier = true;
      }
    }
  }
}
function parseGlobPatterns(raw) {
  if (typeof raw !== "string") return [];
  const patterns = [];
  let current = "";
  let braceDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? "";
    if (ch === "{") {
      braceDepth += 1;
      current += ch;
    } else if (ch === "}") {
      if (braceDepth > 0) braceDepth -= 1;
      current += ch;
    } else if (ch === "," && braceDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) {
        patterns.push(trimmed);
        if (patterns.length >= MAX_GLOB_PATTERNS) return patterns;
      }
      current = "";
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail && patterns.length < MAX_GLOB_PATTERNS) patterns.push(tail);
  return patterns;
}
function globSegmentToRegex(pattern, depth = 0) {
  if (depth > MAX_GLOB_BRACE_DEPTH) {
    return null;
  }
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i] ?? "";
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          out += "(?:.*/)?";
          i += 3;
          continue;
        }
        out += ".*";
        i += 2;
        continue;
      }
      out += "[^/]*";
      i += 1;
      continue;
    }
    if (ch === "?") {
      out += "[^/]";
      i += 1;
      continue;
    }
    if (ch === "{") {
      let braceDepth = 1;
      let closeIdx = -1;
      for (let j = i + 1; j < pattern.length; j += 1) {
        if (pattern[j] === "{") braceDepth += 1;
        else if (pattern[j] === "}") {
          braceDepth -= 1;
          if (braceDepth === 0) {
            closeIdx = j;
            break;
          }
        }
      }
      if (closeIdx > i + 1) {
        const rawAlts = parseGlobPatterns(pattern.slice(i + 1, closeIdx));
        const alternatives = [];
        for (const alt of rawAlts) {
          const compiled = globSegmentToRegex(alt, depth + 1);
          if (compiled === null) return null;
          if (compiled) alternatives.push(compiled);
        }
        if (alternatives.length > 0) {
          out += `(?:${alternatives.join("|")})`;
          i = closeIdx + 1;
          continue;
        }
      }
    }
    out += escapeRegexLiteral(ch);
    i += 1;
  }
  return out;
}
function compileGlobPattern(rawPattern) {
  let normalized = String(rawPattern || "").trim().replace(/\\/gu, "/").replace(/^\.\//u, "").replace(/^\/+/u, "");
  if (!normalized || normalized.length > MAX_GLOB_LENGTH) return () => false;
  normalized = normalized.replace(/\*{3,}/gu, "**").replace(/(?:\*\*\/){2,}/gu, "**/").replace(/(?:\/\*\*){2,}/gu, "/**");
  const wildcardCount = (normalized.match(/\*+/gu) || []).length;
  if (wildcardCount > MAX_GLOB_WILDCARDS) return () => false;
  if (normalized.endsWith("/")) {
    normalized = `${normalized}**`;
  }
  const hasSlash = normalized.includes("/");
  const body = globSegmentToRegex(normalized, 0);
  if (!body) return () => false;
  const re = hasSlash ? new RegExp(`^${body}$`, "iu") : new RegExp(`(?:^|/)${body}$`, "iu");
  return (candidatePath) => {
    const clean = String(candidatePath || "").replace(/\\/gu, "/").replace(/^\.\//u, "").replace(/^\/+/u, "");
    if (!clean) return false;
    return re.test(clean);
  };
}
function createPathFilter(includeRaw, excludeRaw) {
  const includePatterns = parseGlobPatterns(includeRaw).map(compileGlobPattern);
  const excludePatterns = parseGlobPatterns(excludeRaw).map(compileGlobPattern);
  return {
    hasInclude: includePatterns.length > 0,
    hasExclude: excludePatterns.length > 0,
    matchesPath(relPath) {
      if (excludePatterns.length > 0 && excludePatterns.some((fn) => fn(relPath))) {
        return false;
      }
      if (includePatterns.length > 0 && !includePatterns.some((fn) => fn(relPath))) {
        return false;
      }
      return true;
    }
  };
}
function buildSearchRegex({
  query,
  caseSensitive = false,
  regex = false,
  wholeWord = false
}) {
  const rawQuery = typeof query === "string" ? query : "";
  if (!rawQuery) {
    throw new Error("Search query cannot be empty.");
  }
  const normalizedQuery = rawQuery.replace(/\r\n?/gu, "\n");
  if (regex) {
    assertSafeRegexPattern(normalizedQuery);
  }
  const multiline = isMultilineQuery(normalizedQuery, regex);
  const core = regex ? normalizedQuery : normalizedQuery.includes("\n") ? normalizedQuery.split("\n").map(escapeRegexLiteral).join("\\r?\\n") : escapeRegexLiteral(normalizedQuery);
  const wrapped = wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${core})(?![\\p{L}\\p{N}_])` : core;
  const flags = `${caseSensitive ? "g" : "gi"}${multiline ? "m" : ""}u`;
  try {
    return new RegExp(wrapped, flags);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid regex pattern: ${msg}`);
  }
}
function computeLineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}
function findLineIndexForOffset(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = lo + hi + 1 >> 1;
    if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
function extractLinePreview(source, lineStarts, lineIdx) {
  const lineStart = lineStarts[lineIdx] ?? 0;
  const nextLineStart = lineIdx + 1 < lineStarts.length ? lineStarts[lineIdx + 1] ?? source.length : source.length;
  let lineEnd = nextLineStart;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 10) lineEnd -= 1;
  if (lineEnd > lineStart && source.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
  return source.slice(lineStart, lineEnd).trim().slice(0, 180);
}
function findAllContentMatches(content, matcher, maxMatches = Infinity) {
  const source = String(content ?? "");
  matcher.lastIndex = 0;
  const hits = [];
  let lineStarts = null;
  let m;
  while ((m = matcher.exec(source)) !== null) {
    const matched = m[0] ?? "";
    if (matched.length === 0) {
      if (m.index >= source.length) break;
      matcher.lastIndex = m.index + 1;
      continue;
    }
    if (!lineStarts) {
      lineStarts = computeLineStarts(source);
    }
    const lineIdx = findLineIndexForOffset(lineStarts, m.index);
    const lineStart = lineStarts[lineIdx] ?? 0;
    hits.push({
      line: lineIdx + 1,
      column: m.index - lineStart + 1,
      matchText: matched,
      matchLength: matched.length,
      preview: extractLinePreview(source, lineStarts, lineIdx)
    });
    if (hits.length >= maxMatches) break;
  }
  return hits;
}
function findAllLineMatches(lineText, matcher) {
  matcher.lastIndex = 0;
  const hits = [];
  let m;
  while ((m = matcher.exec(lineText)) !== null) {
    const matched = m[0] ?? "";
    if (matched.length === 0) {
      if (m.index >= lineText.length) break;
      matcher.lastIndex = m.index + 1;
      continue;
    }
    hits.push({
      column: m.index + 1,
      matchText: matched,
      matchLength: matched.length
    });
  }
  return hits;
}
function applyMatchReplacement(matchedText, lineMatcher, replacement, isRegex) {
  if (!isRegex) return replacement;
  const singleFlags = lineMatcher.flags.replace(/g/gu, "");
  const singleRe = new RegExp(lineMatcher.source, singleFlags);
  return matchedText.replace(singleRe, replacement);
}
function matchesExpectedText(actual, expected) {
  if (actual === expected) return true;
  return actual.replace(/\r\n?/gu, "\n") === expected.replace(/\r\n?/gu, "\n");
}
function replaceInContent(content, {
  query,
  replacement = "",
  caseSensitive = false,
  regex = false,
  wholeWord = false,
  singleMatch = null
}) {
  const source = String(content ?? "");
  const replaceStr = String(replacement ?? "");
  const matcher = buildSearchRegex({ query, caseSensitive, regex, wholeWord });
  if (isMultilineQuery(query, Boolean(regex))) {
    if (singleMatch && typeof singleMatch === "object") {
      const targetLine = Math.trunc(Number(singleMatch.line) || 0);
      const targetCol = Math.trunc(Number(singleMatch.column) || 0);
      const expectedText = typeof singleMatch.expectedText === "string" ? singleMatch.expectedText : null;
      const lineStarts = computeLineStarts(source);
      if (targetLine < 1 || targetCol < 1 || targetLine > lineStarts.length) {
        return { content: source, replacements: 0, changed: false };
      }
      const targetOffset = (lineStarts[targetLine - 1] ?? 0) + (targetCol - 1);
      matcher.lastIndex = 0;
      let m2;
      while ((m2 = matcher.exec(source)) !== null) {
        const matched = m2[0] ?? "";
        if (m2.index > targetOffset) break;
        if (m2.index === targetOffset) {
          if (expectedText !== null && !matchesExpectedText(matched, expectedText)) {
            return { content: source, replacements: 0, changed: false };
          }
          const replaced = applyMatchReplacement(matched, matcher, replaceStr, Boolean(regex));
          const nextContent2 = source.slice(0, m2.index) + replaced + source.slice(m2.index + matched.length);
          return { content: nextContent2, replacements: 1, changed: nextContent2 !== source };
        }
        if (matched.length === 0) {
          if (m2.index >= source.length) break;
          matcher.lastIndex = m2.index + 1;
        }
      }
      return { content: source, replacements: 0, changed: false };
    }
    matcher.lastIndex = 0;
    let out = "";
    let lastPos = 0;
    let replacements2 = 0;
    let m;
    while ((m = matcher.exec(source)) !== null) {
      const matchStr = m[0] ?? "";
      const matchStart = m.index;
      if (matchStr.length === 0) {
        if (matchStart >= source.length) break;
        matcher.lastIndex = matchStart + 1;
        continue;
      }
      out += source.slice(lastPos, matchStart);
      out += applyMatchReplacement(matchStr, matcher, replaceStr, Boolean(regex));
      lastPos = matchStart + matchStr.length;
      replacements2 += 1;
    }
    if (replacements2 === 0) {
      return { content: source, replacements: 0, changed: false };
    }
    out += source.slice(lastPos);
    return { content: out, replacements: replacements2, changed: out !== source };
  }
  const parts = source.split(/(\r\n|\n)/u);
  let replacements = 0;
  if (singleMatch && typeof singleMatch === "object") {
    const targetLine = Math.trunc(Number(singleMatch.line) || 0);
    const targetCol = Math.trunc(Number(singleMatch.column) || 0);
    const expectedText = typeof singleMatch.expectedText === "string" ? singleMatch.expectedText : null;
    const partIdx = (targetLine - 1) * 2;
    if (targetLine < 1 || targetCol < 1 || partIdx >= parts.length) {
      return { content: source, replacements: 0, changed: false };
    }
    const lineText = parts[partIdx] ?? "";
    matcher.lastIndex = 0;
    let m;
    while ((m = matcher.exec(lineText)) !== null) {
      const matched = m[0] ?? "";
      const col = m.index + 1;
      if (col === targetCol) {
        if (expectedText !== null && matched !== expectedText) {
          return { content: source, replacements: 0, changed: false };
        }
        const replaced = applyMatchReplacement(matched, matcher, replaceStr, Boolean(regex));
        parts[partIdx] = lineText.slice(0, m.index) + replaced + lineText.slice(m.index + matched.length);
        replacements = 1;
        break;
      }
      if (matched.length === 0) {
        matcher.lastIndex += 1;
      }
    }
    const nextContent2 = replacements > 0 ? parts.join("") : source;
    return { content: nextContent2, replacements, changed: nextContent2 !== source };
  }
  for (let i = 0; i < parts.length; i += 2) {
    const lineText = parts[i] ?? "";
    matcher.lastIndex = 0;
    let lineOut = "";
    let lastPos = 0;
    let lineReplaced = 0;
    let m;
    while ((m = matcher.exec(lineText)) !== null) {
      const matchStr = m[0] ?? "";
      const matchStart = m.index;
      if (matchStr.length === 0) {
        if (matchStart >= lineText.length) break;
        matcher.lastIndex = matchStart + 1;
        continue;
      }
      lineOut += lineText.slice(lastPos, matchStart);
      lineOut += applyMatchReplacement(matchStr, matcher, replaceStr, Boolean(regex));
      lastPos = matchStart + matchStr.length;
      lineReplaced += 1;
    }
    if (lineReplaced > 0) {
      lineOut += lineText.slice(lastPos);
      parts[i] = lineOut;
      replacements += lineReplaced;
    }
  }
  const nextContent = replacements > 0 ? parts.join("") : source;
  return { content: nextContent, replacements, changed: nextContent !== source };
}

// examples/plugins/code-explorer-ide/src/worker/workspace-ops.ts
var IGNORED_DIRS = /* @__PURE__ */ new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  "coverage",
  "target",
  ".venv",
  "__pycache__",
  ".idea"
]);
var BINARY_EXTS = /* @__PURE__ */ new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".7z",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".mp3",
  ".mp4",
  ".wav",
  ".mov",
  ".sqlite",
  ".db",
  ".wasm",
  ".exe",
  ".dll",
  ".so",
  ".dylib"
]);
function hasBinaryExt(name) {
  const lower = String(name || "").toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot >= 0 && BINARY_EXTS.has(lower.slice(dot));
}
function normalizeRelativePath(raw, fieldName = "path") {
  if (typeof raw !== "string") {
    throw new Error(`Parameter "${fieldName}" must be a non-empty string.`);
  }
  const normalized = raw.trim().replace(/\\/gu, "/").replace(/^\.\//u, "");
  if (!normalized) {
    throw new Error(`Parameter "${fieldName}" cannot be empty.`);
  }
  if (normalized.startsWith("/") || normalized.startsWith("~") || /^[a-zA-Z]:/u.test(normalized) || /[\u0000-\u001f\u007f]/u.test(normalized)) {
    throw new Error(`Invalid relative path for "${fieldName}": ${raw}`);
  }
  const segments = normalized.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new Error(`Invalid relative path for "${fieldName}": ${raw}`);
    }
  }
  return segments.join("/");
}
async function statIfExists(bridge2, targetPath) {
  try {
    return await bridge2.hostCall("fs", "stat", { path: targetPath });
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String(Reflect.get(err, "code")) : "";
    if (code === "FILE_UNAVAILABLE" || code === "ENOENT") {
      return null;
    }
    throw err;
  }
}
function sortDirEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return [...entries].sort((a, b) => {
    const aDir = Boolean(a?.isDirectory || a?.kind === "directory");
    const bDir = Boolean(b?.isDirectory || b?.kind === "directory");
    if (aDir !== bDir) return aDir ? -1 : 1;
    return String(a?.name || "").localeCompare(String(b?.name || ""));
  });
}
async function listAllFiles(bridge2, options) {
  const maxFiles = Math.max(1, Math.min(1e4, Number(options.maxFiles) || 5e3));
  try {
    const fast = await bridge2.hostCall(
      "fs",
      "listAllFiles",
      { maxFiles }
    );
    if (fast && Array.isArray(fast.files)) {
      return {
        files: fast.files,
        truncated: Boolean(fast.truncated),
        totalCount: fast.files.length
      };
    }
  } catch {
  }
  const queue = [""];
  const files = [];
  let truncated = false;
  const CONCURRENCY = 8;
  while (queue.length > 0 && files.length < maxFiles) {
    const batch = queue.splice(0, CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (currentDir) => {
        try {
          const entries = await bridge2.hostCall("fs", "readdir", {
            path: currentDir
          });
          return { currentDir, entries, err: null };
        } catch (err) {
          return { currentDir, entries: null, err };
        }
      })
    );
    for (const { currentDir, entries, err } of results) {
      if (err) {
        if (currentDir === "") throw err instanceof Error ? err : new Error(String(err));
        continue;
      }
      const sorted = sortDirEntries(entries);
      for (const entry of sorted) {
        if (files.length >= maxFiles) {
          truncated = true;
          break;
        }
        const name = String(entry?.name || "");
        if (!name) continue;
        const entryPath = currentDir ? `${currentDir}/${name}` : name;
        const isDir = Boolean(entry?.isDirectory || entry?.kind === "directory");
        if (isDir) {
          if (!IGNORED_DIRS.has(name)) queue.push(entryPath);
          continue;
        }
        files.push(entryPath);
      }
      if (truncated) break;
    }
  }
  if (!truncated && queue.length > 0 && files.length >= maxFiles) {
    truncated = true;
  }
  return {
    files,
    truncated,
    totalCount: files.length
  };
}
async function searchWorkspace(bridge2, options) {
  const rawQuery = typeof options.query === "string" ? options.query.trim() : "";
  if (!rawQuery) {
    return { query: "", matches: [], scannedFiles: 0, truncated: false, truncatedReason: null };
  }
  const caseSensitive = Boolean(options.caseSensitive);
  const useRegex = Boolean(options.regex);
  const wholeWord = Boolean(options.wholeWord);
  const includeRaw = typeof options.include === "string" ? options.include : "";
  const excludeRaw = typeof options.exclude === "string" ? options.exclude : "";
  const maxMatches = Math.max(1, Math.min(200, Number(options.maxMatches) || 100));
  const maxFiles = Math.max(10, Math.min(800, Number(options.maxFiles) || 400));
  const maxFileBytes = 256 * 1024;
  const matcher = buildSearchRegex({
    query: rawQuery,
    caseSensitive,
    regex: useRegex,
    wholeWord
  });
  try {
    const rgResult = await bridge2.hostCall("fs", "search", {
      query: rawQuery,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      include: includeRaw || void 0,
      exclude: excludeRaw || void 0,
      maxMatches
    });
    if (rgResult && typeof rgResult === "object" && rgResult.engine === "ripgrep") {
      return rgResult;
    }
  } catch {
  }
  const pathFilter = createPathFilter(includeRaw, excludeRaw);
  const queue = [""];
  const matches = [];
  let scannedFiles = 0;
  let truncated = false;
  let truncatedReason = null;
  while (queue.length > 0 && scannedFiles < maxFiles && matches.length < maxMatches) {
    const currentDir = queue.shift() ?? "";
    let entries;
    try {
      entries = await bridge2.hostCall("fs", "readdir", { path: currentDir });
    } catch {
      continue;
    }
    const sorted = sortDirEntries(entries);
    for (const entry of sorted) {
      if (scannedFiles >= maxFiles) {
        truncated = true;
        truncatedReason = truncatedReason || "maxFiles";
        break;
      }
      if (matches.length >= maxMatches) {
        truncated = true;
        truncatedReason = truncatedReason || "maxMatches";
        break;
      }
      const name = String(entry?.name || "");
      if (!name) continue;
      const entryPath = currentDir ? `${currentDir}/${name}` : name;
      const isDir = Boolean(entry?.isDirectory || entry?.kind === "directory");
      if (isDir) {
        if (!IGNORED_DIRS.has(name)) queue.push(entryPath);
        continue;
      }
      if (hasBinaryExt(name)) continue;
      if (!pathFilter.matchesPath(entryPath)) continue;
      let stat;
      try {
        stat = await bridge2.hostCall("fs", "stat", { path: entryPath });
      } catch {
        continue;
      }
      if (!stat?.isFile || Number(stat.size || 0) > maxFileBytes) continue;
      scannedFiles += 1;
      let content;
      try {
        content = String(await bridge2.hostCall("fs", "readFile", { path: entryPath }));
      } catch {
        continue;
      }
      if (content.includes("\0")) continue;
      if (isMultilineQuery(rawQuery, useRegex)) {
        const hits = findAllContentMatches(content, matcher, maxMatches - matches.length);
        for (const hit of hits) {
          matches.push({
            path: entryPath,
            line: hit.line,
            column: hit.column,
            matchText: hit.matchText,
            matchLength: hit.matchLength,
            preview: hit.preview
          });
          if (matches.length >= maxMatches) {
            truncated = true;
            truncatedReason = "maxMatches";
            break;
          }
        }
      } else {
        const lines = content.replace(/\r\n/gu, "\n").split("\n");
        for (let i = 0; i < lines.length && matches.length < maxMatches; i += 1) {
          const lineText = lines[i] ?? "";
          const hits = findAllLineMatches(lineText, matcher);
          for (const hit of hits) {
            matches.push({
              path: entryPath,
              line: i + 1,
              column: hit.column,
              matchText: hit.matchText,
              matchLength: hit.matchLength,
              preview: lineText.trim().slice(0, 180)
            });
            if (matches.length >= maxMatches) {
              truncated = true;
              truncatedReason = "maxMatches";
              break;
            }
          }
        }
      }
    }
  }
  if (!truncated && queue.length > 0 && scannedFiles >= maxFiles) {
    truncated = true;
    truncatedReason = "maxFiles";
  }
  return { query: rawQuery, matches, scannedFiles, truncated, truncatedReason };
}
async function replaceWorkspace(bridge2, options) {
  const rawQuery = typeof options.query === "string" ? options.query.trim() : "";
  if (!rawQuery) {
    throw new Error("Search query cannot be empty.");
  }
  const replacement = typeof options.replacement === "string" ? options.replacement : "";
  const caseSensitive = Boolean(options.caseSensitive);
  const useRegex = Boolean(options.regex);
  const wholeWord = Boolean(options.wholeWord);
  const maxFileBytes = 256 * 1024;
  const singleMatch = options.singleMatch && typeof options.singleMatch === "object" ? options.singleMatch : null;
  if (singleMatch && (!Array.isArray(options.paths) || options.paths.length !== 1)) {
    throw new Error('singleMatch replacement requires exactly one target path in "paths".');
  }
  buildSearchRegex({ query: rawQuery, caseSensitive, regex: useRegex, wholeWord });
  const skipSet = new Set(
    Array.isArray(options.skipPaths) ? options.skipPaths.filter((p) => typeof p === "string" && p.trim().length > 0).map((p) => normalizeRelativePath(p, "skipPaths")) : []
  );
  let targetPaths = [];
  let truncated = false;
  let truncatedReason = null;
  if (Array.isArray(options.paths) && options.paths.length > 0) {
    const seen = /* @__PURE__ */ new Set();
    for (const rawPath of options.paths) {
      const normalized = normalizeRelativePath(rawPath, "paths");
      if (!seen.has(normalized)) {
        seen.add(normalized);
        targetPaths.push(normalized);
      }
    }
  } else {
    const scan = await searchWorkspace(bridge2, {
      query: rawQuery,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      include: options.include,
      exclude: options.exclude,
      maxMatches: 200,
      maxFiles: Number(options.maxFiles) || 400
    });
    targetPaths = [...new Set(scan.matches.map((m) => m.path))];
    truncated = Boolean(scan.truncated);
    truncatedReason = scan.truncatedReason ?? null;
  }
  const replacedFiles = [];
  const skippedFiles = [];
  let totalReplacements = 0;
  for (const relPath of targetPaths) {
    if (skipSet.has(relPath)) {
      skippedFiles.push({ path: relPath, reason: "dirty-tab" });
      continue;
    }
    const baseName = relPath.split("/").pop() || relPath;
    if (hasBinaryExt(baseName)) {
      skippedFiles.push({ path: relPath, reason: "binary" });
      continue;
    }
    let stat;
    try {
      stat = await bridge2.hostCall("fs", "stat", { path: relPath });
    } catch {
      skippedFiles.push({ path: relPath, reason: "unreadable" });
      continue;
    }
    if (!stat?.isFile) {
      skippedFiles.push({ path: relPath, reason: "not-file" });
      continue;
    }
    if (Number(stat.size || 0) > maxFileBytes) {
      skippedFiles.push({ path: relPath, reason: "too-large" });
      continue;
    }
    let original;
    try {
      original = String(await bridge2.hostCall("fs", "readFile", { path: relPath }));
    } catch {
      skippedFiles.push({ path: relPath, reason: "unreadable" });
      continue;
    }
    if (original.includes("\0")) {
      skippedFiles.push({ path: relPath, reason: "binary" });
      continue;
    }
    const res = replaceInContent(original, {
      query: rawQuery,
      replacement,
      caseSensitive,
      regex: useRegex,
      wholeWord,
      singleMatch
    });
    if (!res.changed || res.replacements === 0) {
      continue;
    }
    await bridge2.hostCall("fs", "writeFile", { path: relPath, content: res.content });
    const afterStat = await statIfExists(bridge2, relPath);
    replacedFiles.push({
      path: relPath,
      replacements: res.replacements,
      content: res.content,
      mtimeMs: typeof afterStat?.mtimeMs === "number" ? afterStat.mtimeMs : void 0,
      fileSize: typeof afterStat?.size === "number" ? afterStat.size : Buffer.byteLength(res.content, "utf8")
    });
    totalReplacements += res.replacements;
  }
  return {
    replacedFiles,
    totalReplacements,
    skippedFiles,
    truncated,
    truncatedReason
  };
}

// examples/plugins/code-explorer-ide/src/worker/dir-tree.ts
var DEFAULT_MAX_EXPAND_DIRS = 500;
var MAX_EXPAND_DIRS_LIMIT = 2e3;
var DEFAULT_MAX_EXPAND_DEPTH = 20;
var MAX_EXPAND_DEPTH_LIMIT = 50;
var BFS_CONCURRENCY = 8;
function clampInt(raw, fallback, min, max) {
  if (raw === null || raw === void 0 || typeof raw === "boolean") return fallback;
  if (typeof raw === "string" && raw.trim() === "") return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}
function isSafeEntryName(name) {
  return name.length > 0 && name !== "." && name !== ".." && !name.includes("/") && !name.includes("\\");
}
async function listDirTree(bridge2, options) {
  const rawDir = typeof options.dir === "string" ? options.dir.trim() : "";
  const rootDir = rawDir ? normalizeRelativePath(rawDir, "dir") : "";
  const maxDirs = clampInt(options.maxDirs, DEFAULT_MAX_EXPAND_DIRS, 1, MAX_EXPAND_DIRS_LIMIT);
  const maxDepth = clampInt(options.maxDepth, DEFAULT_MAX_EXPAND_DEPTH, 1, MAX_EXPAND_DEPTH_LIMIT);
  const dirs = {};
  const expandedPaths = [];
  const visited = /* @__PURE__ */ new Set([rootDir]);
  const queue = [{ path: rootDir, depth: 0 }];
  let truncated = false;
  while (queue.length > 0 && expandedPaths.length < maxDirs) {
    const remainingBudget = maxDirs - expandedPaths.length;
    const batchSize = Math.min(BFS_CONCURRENCY, remainingBudget, queue.length);
    const batch = queue.splice(0, batchSize);
    const results = await Promise.all(
      batch.map(async (item) => {
        try {
          const rawEntries = await bridge2.hostCall("fs", "readdir", {
            path: item.path
          });
          return { item, entries: rawEntries, err: null };
        } catch (err) {
          return { item, entries: null, err };
        }
      })
    );
    for (const { item, entries, err } of results) {
      if (err) {
        if (item.path === rootDir) {
          throw err instanceof Error ? err : new Error(String(err));
        }
        continue;
      }
      const sorted = sortDirEntries(entries).filter((entry) => entry?.name !== ".git");
      dirs[item.path] = sorted;
      expandedPaths.push(item.path);
      if (item.depth >= maxDepth) {
        const hasDeeperDir = sorted.some((entry) => {
          const name = String(entry?.name || "");
          const isDir = Boolean(entry?.isDirectory || entry?.kind === "directory");
          return isDir && isSafeEntryName(name) && !IGNORED_DIRS.has(name);
        });
        if (hasDeeperDir) {
          truncated = true;
        }
        continue;
      }
      for (const entry of sorted) {
        const name = String(entry?.name || "");
        if (!isSafeEntryName(name)) continue;
        const isDir = Boolean(entry?.isDirectory || entry?.kind === "directory");
        if (!isDir || IGNORED_DIRS.has(name)) continue;
        const childPath = item.path ? `${item.path}/${name}` : name;
        if (visited.has(childPath)) continue;
        if (expandedPaths.length + queue.length >= maxDirs) {
          truncated = true;
          continue;
        }
        visited.add(childPath);
        queue.push({ path: childPath, depth: item.depth + 1 });
      }
    }
  }
  if (!truncated && queue.length > 0) {
    truncated = true;
  }
  return {
    dir: rootDir,
    dirs,
    expandedPaths,
    truncated,
    dirCount: expandedPaths.length
  };
}

// examples/plugins/code-explorer-ide/src/worker/rpc-handlers.ts
async function handleRpc(method, params) {
  const input = params && typeof params === "object" && !Array.isArray(params) ? params : {};
  switch (method) {
    case "ping":
      return {
        ok: true,
        pluginId: "community.code-explorer-ide",
        recentToolCalls: getRecentToolCalls()
      };
    case "fs.listAllFiles":
      return await listAllFiles(bridge, input);
    case "fs.listDirTree":
      return await listDirTree(bridge, input);
    case "fs.listDir":
    case "tools.listFiles": {
      const rawDir = typeof input.dir === "string" ? input.dir.trim() : "";
      const dir = rawDir ? normalizeRelativePath(rawDir, "dir") : "";
      const rawEntries = await bridge.hostCall("fs", "readdir", { path: dir });
      const entries = sortDirEntries(rawEntries).filter((e) => e?.name !== ".git");
      return { dir, entries };
    }
    case "fs.readFile": {
      const filePath = normalizeRelativePath(input.path, "path");
      const content = await bridge.hostCall("fs", "readFile", { path: filePath });
      return { path: filePath, content };
    }
    case "fs.stat": {
      const filePath = normalizeRelativePath(input.path, "path");
      const stat = await bridge.hostCall("fs", "stat", { path: filePath });
      return { path: filePath, ...stat && typeof stat === "object" ? stat : {} };
    }
    case "fs.writeFile": {
      const filePath = normalizeRelativePath(input.path, "path");
      if (typeof input.content !== "string") {
        throw new Error("content must be a string");
      }
      if (typeof input.expectedMtimeMs === "number" && Number.isFinite(input.expectedMtimeMs)) {
        const currentStat = await statIfExists(bridge, filePath);
        if (currentStat && typeof currentStat.mtimeMs === "number" && Math.abs(currentStat.mtimeMs - input.expectedMtimeMs) > 1) {
          throw new Error(`File modified on disk since last read: ${filePath}`);
        }
      }
      const written = await bridge.hostCall("fs", "writeFile", {
        path: filePath,
        content: input.content
      });
      const updatedStat = await statIfExists(bridge, filePath);
      return {
        path: filePath,
        size: Number(
          updatedStat?.size ?? written?.bytesWritten ?? Buffer.byteLength(input.content, "utf8")
        ),
        ...typeof updatedStat?.mtimeMs === "number" ? { mtimeMs: updatedStat.mtimeMs } : {}
      };
    }
    case "fs.createFile": {
      const filePath = normalizeRelativePath(input.path, "path");
      const existing = await statIfExists(bridge, filePath);
      if (existing) {
        throw new Error(`File or directory already exists: ${filePath}`);
      }
      const content = typeof input.content === "string" ? input.content : "";
      const written = await bridge.hostCall("fs", "writeFile", {
        path: filePath,
        content
      });
      return {
        path: filePath,
        created: true,
        bytesWritten: Number(written?.bytesWritten ?? Buffer.byteLength(content, "utf8"))
      };
    }
    case "fs.writeBinaryFile": {
      const filePath = normalizeRelativePath(input.path, "path");
      if (typeof input.contentBase64 !== "string" || input.contentBase64.length === 0) {
        throw new Error("contentBase64 must be a non-empty string");
      }
      const slashIdx = filePath.lastIndexOf("/");
      if (slashIdx > 0) {
        const parentDir = filePath.slice(0, slashIdx);
        const parentStat = await statIfExists(bridge, parentDir);
        if (!parentStat) {
          await bridge.hostCall("fs", "mkdir", { path: parentDir });
        }
      }
      const written = await bridge.hostCall("fs", "writeFile", {
        path: filePath,
        content: input.contentBase64,
        encoding: "base64"
      });
      return {
        path: filePath,
        bytesWritten: Number(written?.bytesWritten ?? 0)
      };
    }
    case "fs.createDir": {
      const dirPath = normalizeRelativePath(input.path, "path");
      const existing = await statIfExists(bridge, dirPath);
      if (existing) {
        throw new Error(`File or directory already exists: ${dirPath}`);
      }
      await bridge.hostCall("fs", "mkdir", { path: dirPath });
      return { path: dirPath, created: true };
    }
    case "fs.rename": {
      const fromPath = normalizeRelativePath(input.fromPath, "fromPath");
      const toPath = normalizeRelativePath(input.toPath, "toPath");
      if (fromPath === toPath) {
        return { fromPath, toPath, unchanged: true };
      }
      const isCaseOnlyRename = fromPath.toLowerCase() === toPath.toLowerCase();
      if (isCaseOnlyRename) {
        const slashIdx = toPath.lastIndexOf("/");
        const parentDir = slashIdx >= 0 ? toPath.slice(0, slashIdx) : "";
        const targetName = slashIdx >= 0 ? toPath.slice(slashIdx + 1) : toPath;
        const siblings = await bridge.hostCall("fs", "readdir", {
          path: parentDir
        });
        if (Array.isArray(siblings) && siblings.some((entry) => entry?.name === targetName)) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      } else {
        const existing = await statIfExists(bridge, toPath);
        if (existing) {
          throw new Error(`Destination already exists: ${toPath}`);
        }
      }
      await bridge.hostCall("fs", "rename", { fromPath, toPath });
      return { fromPath, toPath, unchanged: false };
    }
    case "fs.copy": {
      const fromPath = normalizeRelativePath(input.fromPath, "fromPath");
      const toPath = normalizeRelativePath(input.toPath, "toPath");
      if (fromPath === toPath || toPath.startsWith(`${fromPath}/`)) {
        throw new Error("Cannot copy an item into itself.");
      }
      const res = await bridge.hostCall("fs", "copy", {
        fromPath,
        toPath
      });
      return {
        fromPath,
        toPath,
        kind: res?.kind === "directory" ? "directory" : "file",
        copiedCount: typeof res?.copiedCount === "number" ? res.copiedCount : 1
      };
    }
    case "fs.reveal": {
      const rawPath = typeof input.path === "string" ? input.path.trim() : "";
      const targetPath = rawPath ? normalizeRelativePath(rawPath, "path") : "";
      await bridge.hostCall("fs", "reveal", { path: targetPath });
      return { path: targetPath, revealed: true };
    }
    case "fs.delete": {
      const targetPath = normalizeRelativePath(input.path, "path");
      const info = await bridge.hostCall("fs", "stat", { path: targetPath });
      if (info?.isDirectory) {
        await bridge.hostCall("fs", "rm", {
          path: targetPath,
          recursive: Boolean(input.recursive)
        });
        return { path: targetPath, deleted: true, kind: "directory" };
      }
      await bridge.hostCall("fs", "unlink", { path: targetPath });
      return { path: targetPath, deleted: true, kind: "file" };
    }
    case "git.status":
      return await bridge.hostCall("git", "status", {});
    case "git.diff": {
      const rawPath = typeof input.path === "string" ? input.path.trim() : "";
      const targetPath = rawPath ? normalizeRelativePath(rawPath, "path") : void 0;
      const diff = await bridge.hostCall("git", "diff", {
        path: targetPath,
        staged: Boolean(input.staged)
      });
      return { diff: typeof diff === "string" ? diff : String(diff ?? "") };
    }
    case "git.log": {
      const limit = Math.max(1, Math.min(100, Number(input.limit) || 30));
      const skip = Math.max(0, Math.trunc(Number(input.skip) || 0));
      const targetPath = typeof input.path === "string" && input.path.trim() ? normalizeRelativePath(input.path, "path") : void 0;
      const commits = await bridge.hostCall("git", "log", {
        limit,
        ...skip > 0 ? { skip } : {},
        ...targetPath ? { path: targetPath } : {}
      });
      return { commits: Array.isArray(commits) ? commits : [] };
    }
    case "git.commitDiff": {
      const oid = typeof input.oid === "string" ? input.oid.trim() : "";
      if (!oid) {
        throw new Error("Commit oid is required.");
      }
      if (!/^[0-9a-f]{4,40}$/iu.test(oid)) {
        throw new Error(`Invalid commit oid: ${oid}`);
      }
      const targetPath = typeof input.path === "string" && input.path.trim() ? normalizeRelativePath(input.path, "path") : void 0;
      const compareWithWorkingTree = Boolean(input.compareWithWorkingTree);
      return await bridge.hostCall("git", "commitDiff", {
        oid,
        ...targetPath ? { path: targetPath } : {},
        ...compareWithWorkingTree ? { compareWithWorkingTree: true } : {}
      });
    }
    case "search.grep":
    case "tools.searchCode":
      return await searchWorkspace(bridge, input);
    case "search.replace":
      return await replaceWorkspace(bridge, input);
    case "commands.searchCode": {
      const query = typeof input.args === "string" ? input.args.trim() : String(input.query || "").trim();
      if (!query) {
        return {
          message: "Usage: /search <keyword>",
          detail: "Provide a search term to scan workspace files."
        };
      }
      const res = await searchWorkspace(bridge, { query, maxMatches: 30 });
      const detail = res.matches.length ? res.matches.map((m) => `${m.path}:${m.line}  ${m.preview}`).join("\n") : `No matches found in ${res.scannedFiles} scanned file(s).`;
      return {
        message: `Search "${query}" \xB7 ${res.matches.length} match(es)${res.truncated ? "+" : ""} (${res.scannedFiles} files)`,
        detail
      };
    }
    case "commands.recentCommits": {
      const commits = await bridge.hostCall("git", "log", { limit: 12 });
      const list = Array.isArray(commits) ? commits : [];
      return {
        message: `Recent ${list.length} commit(s)`,
        detail: list.length ? list.map(
          (c) => `${String(c.oid || "").slice(0, 7)}  ${c.summary || ""}  (${c.author || "unknown"})`
        ).join("\n") : "No commits found."
      };
    }
    case "commands.repoSummary": {
      const status = await bridge.hostCall("git", "status", {});
      const branch = status?.branch || "HEAD";
      const files = Array.isArray(status?.files) ? status.files : [];
      return {
        message: `Branch ${branch} \xB7 ${files.length} changed file(s)`,
        detail: files.length ? files.map(
          (f) => `${String(f.indexStatus ?? " ")}${String(f.workingTreeStatus ?? " ")} ${f.path ?? ""}`
        ).join("\n") : "Working tree clean."
      };
    }
    case "terminal.probe": {
      const term = await bridge.hostCall("terminal", "create", {
        cols: 80,
        rows: 24
      });
      if (term?.terminalId) {
        await bridge.hostCall("terminal", "close", { terminalId: term.terminalId });
      }
      return { probed: true, terminalId: term?.terminalId ?? null };
    }
    case "hooks.beforePromptAssemble": {
      try {
        const status = await bridge.hostCall("git", "status", {});
        const branch = status?.branch || "HEAD";
        const files = Array.isArray(status?.files) ? status.files : [];
        const preview = files.slice(0, 8).map((f) => f.path).filter(Boolean).join(", ");
        const suffix = files.length > 8 ? ` (+${files.length - 8} more)` : "";
        return {
          context: preview ? `Workspace Git branch: ${branch} (${files.length} modified: ${preview}${suffix}).` : `Workspace Git branch: ${branch} (clean working tree).`
        };
      } catch {
        return { context: "" };
      }
    }
    case "activity.getAiTouchedFiles":
      return { files: getAiTouchedFiles() };
    case "fs.setWatchedFiles":
      return await reconcileWatchedFiles(input.paths);
    case "activity.clearAiTouchedFiles": {
      setAiTouchedFiles([]);
      pendingAiToolPaths.clear();
      bridge.emitEvent("workspace.aiTouched", { files: getAiTouchedFiles(), latestPaths: [] });
      return { cleared: true };
    }
    case "hooks.beforeToolCall": {
      const toolName = typeof input.toolName === "string" ? input.toolName : "";
      const runId = typeof input.runId === "string" ? input.runId : "";
      const toolCallId = typeof input.toolCallId === "string" ? input.toolCallId.trim() : "";
      const workspacePath = typeof input.workspacePath === "string" ? input.workspacePath : "";
      const touched = extractTouchedPathsFromToolInput(toolName, input.toolInput, workspacePath);
      if (touched.length > 0) {
        const key = toolCallId ? `call:${runId}:${toolCallId}` : `fifo:${runId}:${toolName}`;
        const prev = pendingAiToolPaths.get(key) || [];
        prev.push(touched);
        if (prev.length > 32) {
          prev.splice(0, prev.length - 32);
        }
        pendingAiToolPaths.set(key, prev);
        if (pendingAiToolPaths.size > 128) {
          const oldestKey = pendingAiToolPaths.keys().next().value;
          if (oldestKey !== void 0) pendingAiToolPaths.delete(oldestKey);
        }
      }
      return { action: "allow" };
    }
    case "hooks.afterToolCall": {
      incrementRecentToolCalls();
      const toolName = typeof input.toolName === "string" ? input.toolName : "";
      const runId = typeof input.runId === "string" ? input.runId : "";
      const toolCallId = typeof input.toolCallId === "string" ? input.toolCallId.trim() : "";
      const callKey = toolCallId ? `call:${runId}:${toolCallId}` : "";
      const key = callKey && pendingAiToolPaths.has(callKey) ? callKey : `fifo:${runId}:${toolName}`;
      const queue = pendingAiToolPaths.get(key);
      const batch = queue && queue.length > 0 ? queue.shift() : [];
      if (queue && queue.length === 0) {
        pendingAiToolPaths.delete(key);
      }
      if (input.ok === true && Array.isArray(batch) && batch.length > 0) {
        setAiTouchedFiles(
          mergeAiTouchedFiles(getAiTouchedFiles(), batch, {
            toolName,
            runId: runId || null,
            at: Date.now()
          })
        );
        bridge.emitEvent("workspace.aiTouched", {
          files: getAiTouchedFiles(),
          latestPaths: batch
        });
      }
      bridge.emitEvent("workspace.activity", {
        recentToolCalls: getRecentToolCalls(),
        toolName: toolName || null
      });
      return { recorded: true, recentToolCalls: getRecentToolCalls() };
    }
    case "hooks.onRunCompleted": {
      const completedRunId = typeof input.runId === "string" ? input.runId : "";
      if (completedRunId) {
        for (const pendingKey of Array.from(pendingAiToolPaths.keys())) {
          if (pendingKey.startsWith(`call:${completedRunId}:`) || pendingKey.startsWith(`fifo:${completedRunId}:`)) {
            pendingAiToolPaths.delete(pendingKey);
          }
        }
      }
      bridge.emitEvent("run.completed", {
        runId: input.runId ?? null,
        status: input.status ?? "completed",
        recentToolCalls: getRecentToolCalls()
      });
      return { notified: true };
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

// examples/plugins/code-explorer-ide/src/worker/stream-handlers.ts
async function handleStreamOpen(streamId, method, params) {
  if (method !== "stream.readFileChunks") {
    process.send?.({
      kind: "stream.error",
      streamId,
      error: { code: "UNKNOWN_STREAM", message: `Unknown stream method: ${method}` }
    });
    return;
  }
  const input = params && typeof params === "object" && !Array.isArray(params) ? params : {};
  let filePath = "";
  try {
    filePath = normalizeRelativePath(input.path, "path");
  } catch (error) {
    process.send?.({
      kind: "stream.error",
      streamId,
      error: {
        code: "INVALID_PATH",
        message: error instanceof Error ? error.message : String(error)
      }
    });
    return;
  }
  const chunkSize = Math.max(1024, Math.min(32768, Number(input.chunkSize) || 8192));
  const state = { cancelled: false, sentBytes: 0, ackedBytes: 0, resume: null };
  activeStreams.set(streamId, state);
  try {
    const content = String(await bridge.hostCall("fs", "readFile", { path: filePath }));
    if (state.cancelled) return;
    process.send?.({ kind: "stream.opened", streamId });
    for (let offset = 0; offset < content.length; offset += chunkSize) {
      if (state.cancelled) return;
      const slice = content.slice(offset, offset + chunkSize);
      const bytes = Buffer.byteLength(slice, "utf8");
      process.send?.({ kind: "stream.chunk", streamId, data: slice, bytes });
      state.sentBytes += bytes;
      if (state.sentBytes - state.ackedBytes >= 262144) {
        await new Promise((resolve) => {
          state.resume = resolve;
        });
      }
    }
    if (!state.cancelled) {
      activeStreams.delete(streamId);
      process.send?.({
        kind: "stream.end",
        streamId,
        result: { path: filePath, bytes: state.sentBytes }
      });
    }
  } catch (error) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: "stream.error",
      streamId,
      error: {
        code: "STREAM_READ_FAILED",
        message: error instanceof Error ? error.message : String(error)
      }
    });
  }
}

// examples/plugins/code-explorer-ide/src/worker/index.ts
process.on("disconnect", () => {
  bridge.dispose("Worker IPC channel disconnected.");
});
process.on("message", (rawMsg) => {
  void (async () => {
    if (!rawMsg || typeof rawMsg !== "object") return;
    const msg = rawMsg;
    if (msg.kind === "host-event" && msg.service === "fs.watch") {
      const data = msg.data && typeof msg.data === "object" ? msg.data : null;
      const changedPath = normalizeWatchedRelPath(data?.path);
      if (changedPath && watchedFileSet.has(changedPath)) {
        const eventType = data?.eventType === "rename" ? "rename" : "change";
        pendingWatchChanges.set(changedPath, eventType);
        scheduleFlushWatchChanges();
      }
      return;
    }
    if (msg.kind === "host-result") {
      const hostResult = normalizeHostCallResult(msg);
      if (hostResult) bridge.handleHostResult(hostResult);
      return;
    }
    if (msg.kind === "stream.open" && typeof msg.streamId === "string" && typeof msg.method === "string") {
      void handleStreamOpen(msg.streamId, msg.method, msg.params);
      return;
    }
    if (msg.kind === "stream.ack" && typeof msg.streamId === "string") {
      const state = activeStreams.get(msg.streamId);
      if (state) {
        state.ackedBytes += Number(msg.bytes) || 0;
        if (state.resume && state.sentBytes - state.ackedBytes < 262144) {
          const fn = state.resume;
          state.resume = null;
          fn();
        }
      }
      return;
    }
    if (msg.kind === "stream.cancel" && typeof msg.streamId === "string") {
      const state = activeStreams.get(msg.streamId);
      if (state) {
        state.cancelled = true;
        if (state.resume) {
          const fn = state.resume;
          state.resume = null;
          fn();
        }
        activeStreams.delete(msg.streamId);
      }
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
