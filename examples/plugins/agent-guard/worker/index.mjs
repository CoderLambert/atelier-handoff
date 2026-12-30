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

// examples/plugins/agent-guard/src/worker/types.ts
var PLUGIN_ID = "community.agent-guard";
var VALID_MODES = /* @__PURE__ */ new Set(["strict", "standard", "observe"]);
var MAX_AUDIT_ENTRIES = 200;
var MAX_CUSTOM_PATHS = 100;
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function getErrorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

// examples/plugins/agent-guard/src/worker/rules.ts
var DEFAULT_RULES = [
  {
    id: "no-rm-rf",
    title: "Block Recursive Destructive Delete",
    description: "Blocks recursive force-deletes targeting root (/), home (~/$HOME), current/parent directory, or wildcard wipes.",
    patternSummary: "rm -rf /, rm -rf ~, rm -rf ., rm -rf *",
    severity: "critical",
    strictOnly: false,
    enabled: true
  },
  {
    id: "no-force-push",
    title: "Block Git Force Push",
    description: "Prevents overwriting remote Git history via git push --force or -f.",
    patternSummary: "git push --force, git push -f",
    severity: "high",
    strictOnly: false,
    enabled: true
  },
  {
    id: "no-hard-reset",
    title: "Block Git Hard Reset",
    description: "Prevents discarding uncommitted local work via git reset --hard.",
    patternSummary: "git reset --hard",
    severity: "high",
    strictOnly: false,
    enabled: true
  },
  {
    id: "protect-secrets",
    title: "Protect Secret & Credential Files",
    description: "Blocks writes, edits, or shell mutations targeting .env, private keys (.pem, .key, id_rsa), and credentials files.",
    patternSummary: ".env, *.pem, *.key, id_rsa, credentials",
    severity: "critical",
    strictOnly: false,
    enabled: true
  },
  {
    id: "strict-pipe-shell",
    title: "Block Remote Pipe to Shell",
    description: "In Strict mode, blocks piping downloaded or untrusted output directly into sh, bash, or zsh.",
    patternSummary: "curl ... | sh, wget ... | bash",
    severity: "high",
    strictOnly: true,
    enabled: true
  },
  {
    id: "strict-chmod-777",
    title: "Block World-Writable Permissions",
    description: "In Strict mode, blocks setting overly permissive 777 / a+rwx filesystem modes.",
    patternSummary: "chmod 777, chmod -R 777, chmod a+rwx",
    severity: "medium",
    strictOnly: true,
    enabled: true
  }
];
function safeStringify(value, maxLen = 4e3) {
  if (typeof value === "string") return value.slice(0, maxLen);
  if (value == null) return "";
  try {
    return JSON.stringify(value).slice(0, maxLen);
  } catch {
    return String(value).slice(0, maxLen);
  }
}
function collectStringsByKeys(obj, keys, out = [], depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 4) return out;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (typeof item === "string" && item.trim()) out.push(item.trim());
      else if (item && typeof item === "object") collectStringsByKeys(item, keys, out, depth + 1);
    }
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const lower = k.toLowerCase();
    if (typeof v === "string" && v.trim() && keys.has(lower)) {
      out.push(v.trim());
    } else if (Array.isArray(v) && keys.has(lower)) {
      for (const item of v) {
        if (typeof item === "string" && item.trim()) out.push(item.trim());
      }
    } else if (v && typeof v === "object") {
      collectStringsByKeys(v, keys, out, depth + 1);
    }
  }
  return out;
}
var COMMAND_KEYS = /* @__PURE__ */ new Set(["command", "cmd", "script", "shell", "exec", "args"]);
var PATH_KEYS = /* @__PURE__ */ new Set([
  "path",
  "file_path",
  "filepath",
  "file",
  "filename",
  "target",
  "target_file",
  "targetpath",
  "dest",
  "destination",
  "paths",
  "files"
]);
function extractToolContext(toolName, toolInput) {
  const input = isRecord(toolInput) ? toolInput : {};
  const commands = collectStringsByKeys(input, COMMAND_KEYS);
  const paths = collectStringsByKeys(input, PATH_KEYS);
  const rawInput = typeof toolInput === "string" ? toolInput : safeStringify(input);
  const lowerTool = String(toolName || "").toLowerCase();
  const isShellTool = commands.length > 0 || /(?:bash|shell|exec|terminal|command|run_command|sh\b)/u.test(lowerTool);
  const isWriteTool = /(?:write|edit|patch|replace|create|save|update|delete|remove|rm|mv|move|rename|append|multi_edit|notebook_edit)/u.test(
    lowerTool
  );
  const isReadOnlyTool = !isWriteTool && !isShellTool && /(?:read|view|list|glob|grep|search|find|stat|get|inspect|cat|head|tail)/u.test(lowerTool);
  const commandText = commands.length > 0 ? commands.join(" && ") : isShellTool ? rawInput : "";
  const targetPreview = commands[0] || paths[0] || (rawInput.length > 140 ? `${rawInput.slice(0, 140)}...` : rawInput) || "(no input)";
  return {
    toolName: String(toolName || "unknown"),
    commands,
    commandText,
    paths,
    rawInput,
    isShellTool,
    isWriteTool,
    isReadOnlyTool,
    targetPreview: targetPreview.replace(/\s+/gu, " ").trim().slice(0, 160)
  };
}
function matchesNoRmRf(text) {
  if (!text) return false;
  const rmPattern = /\brm\b(?:\s+(?:--[a-z-]+|-[a-zA-Z]+))*\s+(?:-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*|--recursive\b)/iu;
  const splitFlagsPattern = /\brm\b(?=[^\n;&|]*(?:\s-[a-zA-Z]*r\b|\s--recursive\b))(?=[^\n;&|]*(?:\s-[a-zA-Z]*f\b|\s--force\b))/iu;
  if (!rmPattern.test(text) && !splitFlagsPattern.test(text)) return false;
  const dangerousTarget = /(?:--no-preserve-root|\s\/(?:\s|$|[;&|*]|\.\.)|\s~(?:\/|\s|$|[;&|])|\s\$HOME(?:\/|\s|$|[;&|])|\s\.\.?(?:\/)?(?:\s|$|[;&|])|\s\*(?:\s|$|[;&|]))/u;
  return dangerousTarget.test(text);
}
function matchesNoForcePush(text) {
  if (!text) return false;
  return /\bgit\s+(?:-[a-zA-Z]\s+\S+\s+)*push\b[^\n;&|]*(?:--force\b(?!-with-lease)|\s-[a-zA-Z]*f\b)/u.test(
    text
  );
}
function matchesNoHardReset(text) {
  if (!text) return false;
  return /\bgit\s+(?:-[a-zA-Z]\s+\S+\s+)*reset\b[^\n;&|]*--hard\b/u.test(text);
}
var SECRET_FILE_PATTERNS = [
  /(?:^|[/\\])\.env(?:\.[^/\\\s'"]+)?$/iu,
  /\.pem$/iu,
  /\.key$/iu,
  /(?:^|[/\\])id_rsa(?:\.pub)?$/iu,
  /(?:^|[/\\])id_ed25519(?:\.pub)?$/iu,
  /(?:^|[/\\])[^/\\\s'"]*credentials[^/\\\s'"]*$/iu
];
var SAFE_ENV_TEMPLATE = /(?:^|[/\\])\.env\.(?:example|sample|template|dist)$/iu;
function isSecretPath(candidate) {
  const cleaned = String(candidate || "").trim().replace(/^['"]|['"]$/gu, "");
  if (!cleaned) return false;
  if (SAFE_ENV_TEMPLATE.test(cleaned)) return false;
  return SECRET_FILE_PATTERNS.some((re) => re.test(cleaned));
}
function matchesSecretShellMutation(text) {
  if (!text) return false;
  const writeVerb = /(?:>>?\s*|tee\s+(?:-a\s+)?|sed\s+-i[^\n;&|]*\s+|(?:cp|mv|rm|touch|truncate)\s+[^\n;&|]*)/iu;
  if (!writeVerb.test(text)) return false;
  const secretMention = /(?:^|[\s/'"])(?:\.env(?:\.(?!example\b|sample\b|template\b|dist\b)[a-z0-9._-]+)?|[^\s/'"]+\.(?:pem|key)|id_rsa|id_ed25519|[^\s/'"]*credentials[^\s/'"]*)(?:$|[\s'"`;&|])/iu;
  return secretMention.test(text);
}
function matchesStrictPipeShell(text) {
  if (!text) return false;
  return /\|\s*(?:sudo\s+)?(?:env\s+)?(?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|dash)\b/iu.test(text);
}
function matchesStrictChmod777(text) {
  if (!text) return false;
  return /\bchmod\b[^\n;&|]*(?:\b0?777\b|\ba\+rwx\b)/iu.test(text);
}
function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/gu, "\\$&");
  const regexStr = escaped.replace(/\*\*/gu, ".*").replace(/\*/gu, "[^/\\\\]*").replace(/\?/gu, ".");
  return new RegExp(`(?:^|[/\\\\])${regexStr}(?:$|[/\\\\])`, "iu");
}
function matchesCustomPath(pattern, candidates, rawCommand) {
  const trimmed = String(pattern || "").trim();
  if (!trimmed) return false;
  const hasWildcard = trimmed.includes("*") || trimmed.includes("?");
  const re = hasWildcard ? globToRegExp(trimmed) : null;
  const normalizedNeedle = trimmed.toLowerCase();
  for (const p of candidates) {
    const normalized = p.replace(/\\/gu, "/");
    if (re ? re.test(normalized) : normalized.toLowerCase().includes(normalizedNeedle)) {
      return true;
    }
  }
  if (rawCommand) {
    if (re ? re.test(rawCommand) : rawCommand.toLowerCase().includes(normalizedNeedle)) {
      return true;
    }
  }
  return false;
}
function evaluateToolCall(ctx, state2) {
  const isStrict = state2.mode === "strict";
  const evalText = ctx.commandText || ctx.rawInput;
  const isRuleActive = (ruleId) => {
    const rule = getRuleById(state2, ruleId);
    if (!rule || !rule.enabled) return false;
    if (rule.strictOnly && !isStrict) return false;
    return true;
  };
  if (isRuleActive("no-rm-rf") && matchesNoRmRf(evalText)) {
    return {
      ruleId: "no-rm-rf",
      explanation: "Blocked recursive force delete targeting root, home, or workspace wipe."
    };
  }
  if (isRuleActive("no-force-push") && matchesNoForcePush(evalText)) {
    return {
      ruleId: "no-force-push",
      explanation: "Blocked destructive git force push (--force / -f)."
    };
  }
  if (isRuleActive("no-hard-reset") && matchesNoHardReset(evalText)) {
    return {
      ruleId: "no-hard-reset",
      explanation: "Blocked git reset --hard which discards uncommitted changes."
    };
  }
  if (isRuleActive("protect-secrets")) {
    if (!ctx.isReadOnlyTool) {
      const matchedSecret = ctx.paths.find((p) => isSecretPath(p));
      if (matchedSecret) {
        return {
          ruleId: "protect-secrets",
          explanation: `Blocked modification of protected secret/credential file "${matchedSecret}".`
        };
      }
      if (ctx.isShellTool && matchesSecretShellMutation(evalText)) {
        return {
          ruleId: "protect-secrets",
          explanation: "Blocked shell command attempting to modify a secret or credential file."
        };
      }
    }
  }
  if (isRuleActive("strict-pipe-shell") && matchesStrictPipeShell(evalText)) {
    return {
      ruleId: "strict-pipe-shell",
      explanation: "Strict mode blocked piping output directly into a shell interpreter (sh/bash)."
    };
  }
  if (isRuleActive("strict-chmod-777") && matchesStrictChmod777(evalText)) {
    return {
      ruleId: "strict-chmod-777",
      explanation: "Strict mode blocked setting world-writable permissions (chmod 777)."
    };
  }
  if (!ctx.isReadOnlyTool && state2.customBlockedPaths.length > 0) {
    for (const pattern of state2.customBlockedPaths) {
      if (matchesCustomPath(pattern, ctx.paths, ctx.isShellTool ? evalText : "")) {
        return {
          ruleId: "custom-protected-path",
          explanation: `Blocked access matching custom protected path pattern "${pattern}".`
        };
      }
    }
  }
  return null;
}
function getRuleById(state2, ruleId) {
  return state2.rules.find((r) => r.id === ruleId) ?? null;
}

// examples/plugins/agent-guard/src/worker/audit-store.ts
var bridge = createWorkerHostBridge({ idPrefix: "ag-hc" });
var state = {
  mode: "standard",
  rules: DEFAULT_RULES.map((rule) => ({ ...rule })),
  customBlockedPaths: [],
  auditLog: [],
  stats: {
    totalChecks: 0,
    blockedCount: 0,
    allowedCount: 0,
    observedCount: 0,
    afterToolCount: 0,
    runsCompleted: 0,
    lastEventAt: null
  }
};
var auditSeq = 0;
function getRuleById2(ruleId) {
  return state.rules.find((r) => r.id === ruleId) ?? null;
}
function getPolicySnapshot() {
  return {
    pluginId: PLUGIN_ID,
    mode: state.mode,
    rules: state.rules.map((r) => ({ ...r })),
    customBlockedPaths: [...state.customBlockedPaths],
    stats: { ...state.stats }
  };
}
function emitGuardUpdated(reason) {
  bridge.emitEvent("guard.updated", {
    reason,
    mode: state.mode,
    stats: { ...state.stats },
    latestAudit: state.auditLog[0] ?? null
  });
}
function pushAuditEntry(entry) {
  const record = {
    id: `ag-${++auditSeq}`,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    ...entry
  };
  state.auditLog.unshift(record);
  if (state.auditLog.length > MAX_AUDIT_ENTRIES) {
    state.auditLog.length = MAX_AUDIT_ENTRIES;
  }
  state.stats.lastEventAt = record.timestamp;
  return record;
}
function formatGuardStatusDetail() {
  const activeRules = state.rules.filter(
    (r) => r.enabled && (!r.strictOnly || state.mode === "strict")
  );
  const lines = [
    `Mode: ${state.mode.toUpperCase()}`,
    `Active Rules (${activeRules.length}/${state.rules.length}): ${activeRules.length ? activeRules.map((r) => r.id).join(", ") : "none"}`,
    `Custom Protected Paths (${state.customBlockedPaths.length}): ${state.customBlockedPaths.length ? state.customBlockedPaths.join(", ") : "none"}`,
    `Audit Stats: ${state.stats.totalChecks} checked \xB7 ${state.stats.blockedCount} blocked \xB7 ${state.stats.allowedCount} allowed \xB7 ${state.stats.runsCompleted} run(s) completed`
  ];
  const recentBlocked = state.auditLog.filter((e) => e.status === "blocked").slice(0, 5);
  if (recentBlocked.length > 0) {
    lines.push("", "Recent Blocked Events:");
    for (const item of recentBlocked) {
      lines.push(`- [${item.ruleId || "policy"}] ${item.toolName}: ${item.reason}`);
    }
  }
  return lines.join("\n");
}
function redactAuditText(raw, maxLen = 300) {
  if (typeof raw !== "string") return "";
  const text = raw.replace(/\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]").replace(
    /((?:x-api-key|x-auth-token|cookie|set-cookie|api[_-]?key|auth[_-]?token|access[_-]?token|refresh[_-]?token|client[_-]?secret|webhook[_-]?secret|private[_-]?key|token|secret|password|passwd)\s*[=:]\s*["']?)[^\s"'&;]{4,}/gi,
    "$1[REDACTED]"
  ).replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g, "[REDACTED]").replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED]");
  return text.length > maxLen ? `${text.slice(0, maxLen)}\u2026` : text;
}

// examples/plugins/agent-guard/src/worker/rpc.ts
async function handleRpc(method, params) {
  const input = isRecord(params) ? params : {};
  switch (method) {
    case "ping":
      return { ok: true, pluginId: PLUGIN_ID, mode: state.mode, stats: { ...state.stats } };
    case "policy.get":
      return getPolicySnapshot();
    case "policy.setMode": {
      const nextMode = typeof input.mode === "string" ? input.mode.trim().toLowerCase() : "";
      if (!VALID_MODES.has(nextMode)) {
        throw new Error(`Invalid guard mode "${nextMode}". Expected strict, standard, or observe.`);
      }
      state.mode = nextMode;
      emitGuardUpdated("policy.setMode");
      return getPolicySnapshot();
    }
    case "policy.toggleRule": {
      const ruleId = typeof input.ruleId === "string" ? input.ruleId.trim() : "";
      const rule = getRuleById2(ruleId);
      if (!rule) {
        throw new Error(`Unknown rule "${ruleId}".`);
      }
      rule.enabled = typeof input.enabled === "boolean" ? input.enabled : !rule.enabled;
      emitGuardUpdated("policy.toggleRule");
      return getPolicySnapshot();
    }
    case "policy.setCustomPaths": {
      const rawPaths = Array.isArray(input.paths) ? input.paths : [];
      const seen = /* @__PURE__ */ new Set();
      const cleaned = [];
      for (const item of rawPaths) {
        if (typeof item !== "string") continue;
        const trimmed = item.trim();
        if (!trimmed || trimmed.length > 200 || seen.has(trimmed)) continue;
        seen.add(trimmed);
        cleaned.push(trimmed);
        if (cleaned.length >= MAX_CUSTOM_PATHS) break;
      }
      state.customBlockedPaths = cleaned;
      emitGuardUpdated("policy.setCustomPaths");
      return getPolicySnapshot();
    }
    case "audit.list": {
      const filter = typeof input.filter === "string" ? input.filter.toLowerCase() : "all";
      const limit = Math.max(
        1,
        Math.min(MAX_AUDIT_ENTRIES, Number(input.limit) || MAX_AUDIT_ENTRIES)
      );
      let entries = state.auditLog;
      if (filter === "blocked") {
        entries = entries.filter((e) => e.status === "blocked");
      } else if (filter === "allowed") {
        entries = entries.filter((e) => e.status === "allowed");
      }
      return {
        mode: state.mode,
        stats: { ...state.stats },
        entries: entries.slice(0, limit)
      };
    }
    case "audit.clear": {
      state.auditLog = [];
      state.stats.totalChecks = 0;
      state.stats.blockedCount = 0;
      state.stats.allowedCount = 0;
      state.stats.observedCount = 0;
      state.stats.afterToolCount = 0;
      emitGuardUpdated("audit.clear");
      return { cleared: true, stats: { ...state.stats } };
    }
    case "commands.guardStatus": {
      const activeCount = state.rules.filter(
        (r) => r.enabled && (!r.strictOnly || state.mode === "strict")
      ).length;
      return {
        message: `Agent Guard: ${state.mode.toUpperCase()} \xB7 ${activeCount} active rule(s) \xB7 ${state.stats.blockedCount} blocked / ${state.stats.totalChecks} checked`,
        detail: formatGuardStatusDetail()
      };
    }
    case "tools.listAudit": {
      const rawFilter = typeof input.filter === "string" ? input.filter.trim().toLowerCase() : "all";
      const filter = rawFilter === "blocked" || rawFilter === "allowed" ? rawFilter : "all";
      const limit = Math.max(1, Math.min(30, Math.trunc(Number(input.limit) || 10)));
      let matched = state.auditLog;
      if (filter === "blocked") {
        matched = matched.filter((e) => e.status === "blocked");
      } else if (filter === "allowed") {
        matched = matched.filter((e) => e.status === "allowed");
      }
      const entries = matched.slice(0, limit).map((entry) => ({
        ...entry,
        targetPreview: redactAuditText(entry.targetPreview, 300),
        reason: redactAuditText(entry.reason, 300)
      }));
      return {
        mode: state.mode,
        filter,
        totalMatched: matched.length,
        returned: entries.length,
        stats: { ...state.stats },
        entries
      };
    }
    case "tools.getPolicy": {
      const includeAudit = input.includeAudit !== false;
      const limit = Math.max(1, Math.min(50, Number(input.limit) || 15));
      const snapshot = getPolicySnapshot();
      const redactEntry = (entry) => ({
        ...entry,
        targetPreview: redactAuditText(entry.targetPreview, 300),
        reason: redactAuditText(entry.reason, 300)
      });
      const blockedEvents = state.auditLog.filter((e) => e.status === "blocked").slice(0, limit).map(redactEntry);
      return {
        ...snapshot,
        recentBlocked: includeAudit ? blockedEvents : [],
        recentAudit: includeAudit ? state.auditLog.slice(0, limit).map(redactEntry) : []
      };
    }
    case "hooks.beforeToolCall": {
      const ctx = extractToolContext(input.toolName, input.toolInput);
      state.stats.totalChecks += 1;
      if (state.mode === "observe") {
        const wouldMatch = evaluateToolCall(ctx, state);
        state.stats.allowedCount += 1;
        state.stats.observedCount += 1;
        pushAuditEntry({
          type: "tool_check",
          status: "allowed",
          observedMatch: Boolean(wouldMatch),
          toolName: ctx.toolName,
          targetPreview: ctx.targetPreview,
          ruleId: wouldMatch ? wouldMatch.ruleId : null,
          reason: wouldMatch ? `[Observe only] Would have blocked: ${wouldMatch.explanation}` : "Allowed (Observe mode)",
          mode: state.mode,
          runId: typeof input.runId === "string" ? input.runId : null,
          sessionId: typeof input.sessionId === "string" ? input.sessionId : null
        });
        emitGuardUpdated("hooks.beforeToolCall");
        return { action: "allow" };
      }
      const violation = evaluateToolCall(ctx, state);
      if (violation) {
        state.stats.blockedCount += 1;
        const formattedReason = `[Agent Guard: ${violation.ruleId}] ${violation.explanation}`;
        pushAuditEntry({
          type: "tool_check",
          status: "blocked",
          toolName: ctx.toolName,
          targetPreview: ctx.targetPreview,
          ruleId: violation.ruleId,
          reason: formattedReason,
          mode: state.mode,
          runId: typeof input.runId === "string" ? input.runId : null,
          sessionId: typeof input.sessionId === "string" ? input.sessionId : null
        });
        emitGuardUpdated("hooks.beforeToolCall");
        return { action: "deny", reason: formattedReason };
      }
      state.stats.allowedCount += 1;
      pushAuditEntry({
        type: "tool_check",
        status: "allowed",
        toolName: ctx.toolName,
        targetPreview: ctx.targetPreview,
        ruleId: null,
        reason: "Passed security checks",
        mode: state.mode,
        runId: typeof input.runId === "string" ? input.runId : null,
        sessionId: typeof input.sessionId === "string" ? input.sessionId : null
      });
      emitGuardUpdated("hooks.beforeToolCall");
      return { action: "allow" };
    }
    case "hooks.afterToolCall": {
      state.stats.afterToolCount += 1;
      const toolName = typeof input.toolName === "string" ? input.toolName : "unknown";
      const runId = typeof input.runId === "string" ? input.runId : null;
      const outcome = input.ok === true ? "ok" : input.ok === false ? "error" : String(input.ok ?? "unknown");
      const existing = state.auditLog.find(
        (entry) => entry.type === "tool_check" && entry.status === "allowed" && entry.toolName === toolName && entry.outcome === void 0 && (!runId || entry.runId === runId)
      );
      if (existing) {
        existing.outcome = outcome;
      } else {
        pushAuditEntry({
          type: "tool_result",
          status: "allowed",
          toolName,
          targetPreview: typeof input.outputPreview === "string" ? input.outputPreview.slice(0, 140) : "",
          ruleId: null,
          reason: `Tool completed (${outcome})`,
          outcome,
          mode: state.mode,
          runId,
          sessionId: typeof input.sessionId === "string" ? input.sessionId : null
        });
      }
      state.stats.lastEventAt = (/* @__PURE__ */ new Date()).toISOString();
      emitGuardUpdated("hooks.afterToolCall");
      return { recorded: true, afterToolCount: state.stats.afterToolCount };
    }
    case "hooks.onRunCompleted": {
      state.stats.runsCompleted += 1;
      state.stats.lastEventAt = (/* @__PURE__ */ new Date()).toISOString();
      emitGuardUpdated("hooks.onRunCompleted");
      return {
        recorded: true,
        runsCompleted: state.stats.runsCompleted,
        status: typeof input.status === "string" ? input.status : "completed"
      };
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

// examples/plugins/agent-guard/src/worker/index.ts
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
