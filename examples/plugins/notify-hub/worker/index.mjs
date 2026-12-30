// Built by scripts/build-plugins.mts from src/worker — do not edit worker/index.mjs directly.
import { createRequire as __atelierCreateRequire } from 'node:module';
const require = __atelierCreateRequire(import.meta.url);

// shared/security/url-guard.ts
var CLOUD_METADATA_HOSTNAMES = /* @__PURE__ */ new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
  "instance-data.ec2.internal"
]);
function normalizeHost(rawHost) {
  const trimmed = rawHost.trim().toLowerCase();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed.replace(/\.+$/u, "");
}
function parseIpv4Part(part) {
  if (!part) return null;
  if (/^0x[0-9a-f]+$/iu.test(part)) {
    const value = Number.parseInt(part.slice(2), 16);
    return Number.isSafeInteger(value) ? value : null;
  }
  if (/^0[0-7]+$/u.test(part)) {
    const value = Number.parseInt(part, 8);
    return Number.isSafeInteger(value) ? value : null;
  }
  if (/^\d+$/u.test(part)) {
    const value = Number.parseInt(part, 10);
    return Number.isSafeInteger(value) ? value : null;
  }
  return null;
}
function parseStrictDottedIpv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) return null;
    const value = Number.parseInt(part, 10);
    if (value < 0 || value > 255) return null;
    nums.push(value);
  }
  const [a, b, c, d] = nums;
  if (a === void 0 || b === void 0 || c === void 0 || d === void 0) return null;
  return [a, b, c, d];
}
function parseIpv4Octets(host) {
  if (!host || host.includes(":")) return null;
  const parts = host.split(".");
  if (parts.length < 1 || parts.length > 4) return null;
  const values = [];
  for (const part of parts) {
    const parsed = parseIpv4Part(part);
    if (parsed === null || parsed < 0) return null;
    values.push(parsed);
  }
  const last = values[values.length - 1];
  if (last === void 0) return null;
  if (values.length === 1) {
    if (last > 4294967295) return null;
    return [last >>> 24 & 255, last >>> 16 & 255, last >>> 8 & 255, last & 255];
  }
  for (let index = 0; index < values.length - 1; index++) {
    const octet = values[index];
    if (octet === void 0 || octet > 255) return null;
  }
  if (values.length === 2) {
    const a2 = values[0];
    if (a2 === void 0 || last > 16777215) return null;
    return [a2, last >>> 16 & 255, last >>> 8 & 255, last & 255];
  }
  if (values.length === 3) {
    const a2 = values[0];
    const b2 = values[1];
    if (a2 === void 0 || b2 === void 0 || last > 65535) return null;
    return [a2, b2, last >>> 8 & 255, last & 255];
  }
  const [a, b, c, d] = values;
  if (a === void 0 || b === void 0 || c === void 0 || d === void 0 || d > 255) {
    return null;
  }
  return [a, b, c, d];
}
function parseHextetGroups(segment) {
  if (!segment) return [];
  const rawGroups = segment.split(":");
  const groups = [];
  for (let index = 0; index < rawGroups.length; index++) {
    const group = rawGroups[index];
    if (group === void 0 || group === "") return null;
    if (index === rawGroups.length - 1 && group.includes(".")) {
      const ipv4 = parseStrictDottedIpv4(group);
      if (!ipv4) return null;
      groups.push((ipv4[0] << 8 | ipv4[1]) & 65535);
      groups.push((ipv4[2] << 8 | ipv4[3]) & 65535);
    } else {
      if (!/^[0-9a-f]{1,4}$/iu.test(group)) return null;
      groups.push(Number.parseInt(group, 16));
    }
  }
  return groups;
}
function parseIpv6Hextets(host) {
  const withoutZone = host.split("%")[0] ?? "";
  if (!withoutZone || !withoutZone.includes(":")) return null;
  const halves = withoutZone.split("::");
  if (halves.length > 2) return null;
  let expanded;
  if (halves.length === 2) {
    const left = parseHextetGroups(halves[0] ?? "");
    const right = parseHextetGroups(halves[1] ?? "");
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    expanded = [...left, ...new Array(missing).fill(0), ...right];
  } else {
    const parsed = parseHextetGroups(withoutZone);
    if (!parsed || parsed.length !== 8) return null;
    expanded = parsed;
  }
  const [h0, h1, h2, h3, h4, h5, h6, h7] = expanded;
  if (h0 === void 0 || h1 === void 0 || h2 === void 0 || h3 === void 0 || h4 === void 0 || h5 === void 0 || h6 === void 0 || h7 === void 0) {
    return null;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7];
}
function hextetsToIpv4(hi, lo) {
  return [hi >>> 8 & 255, hi & 255, lo >>> 8 & 255, lo & 255];
}
function extractEmbeddedIpv4(hextets, options) {
  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 65535) {
    return hextetsToIpv4(h6, h7);
  }
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 65535 && h5 === 0) {
    return hextetsToIpv4(h6, h7);
  }
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 !== 0) {
    return hextetsToIpv4(h6, h7);
  }
  if (!options.includeTransitionPrefixes) return null;
  if (h0 === 100 && h1 === 65435 && (h2 === 0 || h2 === 1) && h3 === 0 && h4 === 0 && h5 === 0) {
    return hextetsToIpv4(h6, h7);
  }
  if (h0 === 8194) {
    return hextetsToIpv4(h1, h2);
  }
  return null;
}
function isCloudMetadataIpv4(octets) {
  const [a, b, c, d] = octets;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  return false;
}
function isCloudMetadataIpOrHost(hostOrIp) {
  const host = normalizeHost(hostOrIp);
  if (!host) return false;
  if (CLOUD_METADATA_HOSTNAMES.has(host) || host.endsWith(".metadata.google.internal") || host.endsWith(".metadata.goog")) {
    return true;
  }
  const ipv4 = parseIpv4Octets(host);
  if (ipv4) return isCloudMetadataIpv4(ipv4);
  if (host.includes(":")) {
    const hextets = parseIpv6Hextets(host);
    if (!hextets) return false;
    const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
    if (h0 === 64768 && h1 === 3778 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 === 0 && h7 === 596) {
      return true;
    }
    if ((h0 & 65472) === 65152) return true;
    const embedded = extractEmbeddedIpv4(hextets, { includeTransitionPrefixes: true });
    if (embedded) return isCloudMetadataIpv4(embedded);
  }
  return false;
}
function isIpLiteralHost(hostname) {
  const host = normalizeHost(hostname);
  return parseIpv4Octets(host) !== null || parseIpv6Hextets(host) !== null;
}

// shared/plugins/worker-sdk/ssrf.ts
function isBlockedIpAddress(ip) {
  if (!isIpLiteralHost(ip)) return false;
  return isCloudMetadataIpOrHost(ip);
}
function validateRequestUrlSafety(rawUrl, options) {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { allowed: false, reason: "Request URL is required." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: `Invalid URL format: ${trimmed}` };
  }
  const allowedProtocols = options?.allowedProtocols ?? ["http:", "https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    const label = allowedProtocols.map((p) => `${p}//`).join(" and ");
    return {
      allowed: false,
      reason: `Unsupported URL protocol "${parsed.protocol}". Only ${label} are allowed.`
    };
  }
  if (options?.blockCloudMetadata !== false && isCloudMetadataIpOrHost(parsed.hostname)) {
    return {
      allowed: false,
      reason: `Blocked SSRF target "${parsed.hostname}" (link-local / cloud metadata endpoint is restricted).`
    };
  }
  return { allowed: true, parsed };
}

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

// examples/plugins/notify-hub/src/worker/credentials.ts
import { randomUUID } from "node:crypto";

// examples/plugins/notify-hub/src/worker/types.ts
var PLUGIN_ID = "community.notify-hub";
var MAX_HISTORY = 100;
var DELIVERY_TIMEOUT_MS = 4e3;
var VALID_PROVIDERS = /* @__PURE__ */ new Set(["slack", "discord", "feishu", "dingtalk", "custom"]);
var FAILED_STATUSES = /* @__PURE__ */ new Set([
  "failed",
  "error",
  "errored",
  "timeout",
  "timed_out",
  "aborted"
]);
var bridge = createWorkerHostBridge({ idPrefix: "nh-hc", timeoutMs: 15e3 });
var configState = {
  enabled: true,
  onlyOnError: false,
  channels: []
};
var deliveryHistory = [];
function getDeliveryHistory() {
  return deliveryHistory;
}
function setDeliveryHistory(next) {
  deliveryHistory = next;
}

// examples/plugins/notify-hub/src/worker/credentials.ts
function urlCredentialKey(channelId) {
  return `channel:${channelId}:url`;
}
function tokenCredentialKey(channelId) {
  return `channel:${channelId}:token`;
}
function normalizeProvider(raw) {
  const value = String(raw || "").trim().toLowerCase();
  return VALID_PROVIDERS.has(value) ? value : "custom";
}
function normalizeChannelId(raw) {
  const value = String(raw || "").trim();
  if (/^[a-zA-Z0-9._-]{2,64}$/u.test(value)) return value;
  return `ch-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}
function validateWebhookUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    throw new Error("Webhook URL is required.");
  }
  const safety = validateRequestUrlSafety(trimmed, {
    blockCloudMetadata: true,
    allowedProtocols: ["https:", "http:"]
  });
  if (!safety.allowed || !safety.parsed) {
    throw new Error(safety.reason || "Invalid webhook URL.");
  }
  return safety.parsed.toString();
}
function maskWebhookUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    const segments = parsed.pathname.split("/").filter(Boolean);
    const prefix = segments.length > 0 ? `/${segments[0]}/` : "/";
    return `${parsed.protocol}//${parsed.host}${prefix}\u2022\u2022\u2022`;
  } catch {
    return "https://\u2022\u2022\u2022";
  }
}
function redactSecretsFromText(text, secrets) {
  let clean = String(text || "");
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      clean = clean.split(secret).join("\u2022\u2022\u2022");
    }
  }
  return clean.slice(0, 300);
}
function normalizeChannelMetadata(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const rec = entry;
  const id = typeof rec.id === "string" && /^[a-zA-Z0-9._-]{2,64}$/u.test(rec.id.trim()) ? rec.id.trim() : null;
  if (!id) return null;
  const provider = normalizeProvider(rec.provider);
  const label = String(rec.label || "").trim().slice(0, 64) || `${provider.toUpperCase()} channel`;
  const enabled = rec.enabled !== false;
  const maskedUrl = typeof rec.maskedUrl === "string" && rec.maskedUrl.trim() ? rec.maskedUrl.trim().slice(0, 160) : "";
  const hasToken = Boolean(rec.hasToken);
  return { id, provider, label, enabled, maskedUrl, hasToken };
}
async function listCredentialKeySet() {
  try {
    const keys = await bridge.hostCall("credentials", "listKeys", {});
    return new Set(
      Array.isArray(keys) ? keys.filter((k) => typeof k === "string") : []
    );
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
async function buildSafeConfigSnapshot() {
  const keySet = await listCredentialKeySet();
  const channels = [];
  for (const ch of configState.channels) {
    const urlKey = urlCredentialKey(ch.id);
    const tokKey = tokenCredentialKey(ch.id);
    const configured = keySet.has(urlKey);
    const hasToken = keySet.has(tokKey);
    let maskedUrl = ch.maskedUrl;
    if (configured && !maskedUrl) {
      try {
        const storedUrl = await bridge.hostCall("credentials", "get", { key: urlKey });
        if (typeof storedUrl === "string" && storedUrl) {
          maskedUrl = maskWebhookUrl(storedUrl);
          ch.maskedUrl = maskedUrl;
        }
      } catch {
      }
    }
    channels.push({
      id: ch.id,
      provider: ch.provider,
      label: ch.label,
      enabled: ch.enabled,
      maskedUrl: configured ? maskedUrl || "https://\u2022\u2022\u2022" : "",
      hasToken,
      configured
    });
  }
  return {
    enabled: configState.enabled,
    onlyOnError: configState.onlyOnError,
    channels
  };
}

// examples/plugins/notify-hub/src/worker/providers.ts
import { createHmac } from "node:crypto";
function isFailedStatus(status, errorText) {
  if (typeof errorText === "string" && errorText.trim().length > 0) return true;
  return FAILED_STATUSES.has(
    String(status || "").trim().toLowerCase()
  );
}
function buildRunSummary(event) {
  const status = String(event.status || "completed");
  const runId = event.runId ? String(event.runId).slice(0, 16) : "unknown";
  const detail = String(event.error || event.reason || "").trim();
  if (event.trigger === "test") {
    return detail || "Test notification from Atelier Notify Hub.";
  }
  const base = `Run ${runId} finished with status "${status}"`;
  return detail ? `${base}: ${detail.slice(0, 180)}` : base;
}
function formatProviderRequest(provider, rawUrl, token, event) {
  const isError = isFailedStatus(event.status, event.error);
  const title = event.trigger === "test" ? "Atelier Notify Hub \u2014 Test Notification" : isError ? `Atelier Run Failed (${event.status || "error"})` : `Atelier Run Completed (${event.status || "completed"})`;
  const summary = event.summary || buildRunSummary(event);
  const metaLines = [
    event.runId ? `Run ID: ${String(event.runId)}` : null,
    event.status ? `Status: ${event.status}` : null,
    event.reason ? `Reason: ${event.reason}` : null,
    event.error ? `Error: ${event.error}` : null,
    `Time: ${event.timestamp}`
  ].filter((line) => Boolean(line));
  let targetUrl = rawUrl;
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "user-agent": "Atelier-Notify-Hub/1.0"
  };
  if (provider === "slack") {
    if (token) headers.authorization = `Bearer ${token}`;
    return {
      url: targetUrl,
      headers,
      body: {
        text: `${title} \u2014 ${summary}`,
        blocks: [
          {
            type: "header",
            text: { type: "plain_text", text: title.slice(0, 150) }
          },
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*${summary}*
${metaLines.map((l) => `\u2022 ${l}`).join("\n")}`
            }
          }
        ]
      }
    };
  }
  if (provider === "discord") {
    if (token) headers.authorization = `Bearer ${token}`;
    return {
      url: targetUrl,
      headers,
      body: {
        content: `**${title}**`,
        embeds: [
          {
            title: title.slice(0, 256),
            description: summary.slice(0, 2048),
            color: event.trigger === "test" ? 3108686 : isError ? 14427686 : 1483594,
            fields: [
              ...event.runId ? [
                {
                  name: "Run ID",
                  value: `\`${String(event.runId).slice(0, 64)}\``,
                  inline: true
                }
              ] : [],
              { name: "Status", value: String(event.status || "completed"), inline: true },
              ...event.error ? [{ name: "Error", value: String(event.error).slice(0, 512), inline: false }] : event.reason ? [{ name: "Reason", value: String(event.reason).slice(0, 512), inline: false }] : []
            ],
            timestamp: event.timestamp
          }
        ]
      }
    };
  }
  if (provider === "feishu") {
    const body = {
      msg_type: "interactive",
      card: {
        header: {
          title: { tag: "plain_text", content: title.slice(0, 120) },
          template: event.trigger === "test" ? "blue" : isError ? "red" : "green"
        },
        elements: [
          {
            tag: "markdown",
            content: `**${summary}**

${metaLines.map((l) => `- ${l}`).join("\n")}`
          }
        ]
      }
    };
    if (token) {
      const ts = String(Math.floor(Date.now() / 1e3));
      const sign = createHmac("sha256", `${ts}
${token}`).digest("base64");
      body.timestamp = ts;
      body.sign = sign;
    }
    return { url: targetUrl, headers, body };
  }
  if (provider === "dingtalk") {
    if (token) {
      if (token.startsWith("SEC")) {
        const ts = String(Date.now());
        const sign = encodeURIComponent(
          createHmac("sha256", token).update(`${ts}
${token}`).digest("base64")
        );
        const parsed = new URL(targetUrl);
        parsed.searchParams.set("timestamp", ts);
        parsed.searchParams.set("sign", sign);
        targetUrl = parsed.toString();
      } else {
        headers.authorization = `Bearer ${token}`;
      }
    }
    return {
      url: targetUrl,
      headers,
      body: {
        msgtype: "markdown",
        markdown: {
          title: title.slice(0, 120),
          text: `### ${title}

${summary}

${metaLines.map((l) => `- ${l}`).join("\n")}`
        }
      }
    };
  }
  if (token) {
    headers.authorization = token.startsWith("Bearer ") ? token : `Bearer ${token}`;
  }
  return {
    url: targetUrl,
    headers,
    body: {
      source: PLUGIN_ID,
      trigger: event.trigger,
      title,
      summary,
      status: event.status ?? null,
      runId: event.runId ?? null,
      sessionId: event.sessionId ?? null,
      projectId: event.projectId ?? null,
      reason: event.reason ?? null,
      error: event.error ?? null,
      timestamp: event.timestamp
    }
  };
}

// examples/plugins/notify-hub/src/worker/delivery.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// server/infra/net/safe-http.ts
import { lookup as dnsLookupDefault } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

// shared/utils/async.ts
function cancelQuietly(stream) {
  if (!stream) return Promise.resolve();
  return stream.cancel().then(
    () => void 0,
    () => void 0
  );
}

// server/infra/net/safe-http.ts
var NULL_BODY_STATUSES = /* @__PURE__ */ new Set([101, 204, 205, 304]);
var REDIRECT_STATUSES = /* @__PURE__ */ new Set([301, 302, 303, 307, 308]);
var MAX_WEBHOOK_RESPONSE_BODY_BYTES = 8 * 1024;
function buildSafeLookup(blockCloudMetadata, customDnsLookup) {
  return ((hostname, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    const opts = typeof options === "object" && options !== null ? options : typeof options === "number" ? { family: options } : {};
    if (!cb) return;
    const lookupImpl = customDnsLookup ?? (async (host, o) => {
      const raw = await dnsLookupDefault(host, o);
      return Array.isArray(raw) ? raw : [raw];
    });
    void lookupImpl(hostname, { all: true }).then((records) => {
      if (!records || records.length === 0) {
        const err = new Error(`ENOTFOUND ${hostname}`);
        err.code = "ENOTFOUND";
        cb(err);
        return;
      }
      if (blockCloudMetadata) {
        for (const rec of records) {
          if (isBlockedIpAddress(rec.address)) {
            const err = new Error(
              `Blocked SSRF target "${hostname}" (resolved to restricted IP ${rec.address}).`
            );
            err.code = "ERR_SSRF_BLOCKED";
            cb(err);
            return;
          }
        }
      }
      const filtered = opts.family === 4 || opts.family === 6 ? records.filter((r) => r.family === opts.family) : records;
      if (filtered.length === 0) {
        if (opts.all) {
          cb(null, []);
        } else {
          const err = new Error(`ENOTFOUND ${hostname}`);
          err.code = "ENOTFOUND";
          cb(err);
        }
        return;
      }
      if (opts.all) {
        cb(null, filtered);
      } else {
        const first = filtered[0];
        if (!first) {
          const err = new Error(`ENOTFOUND ${hostname}`);
          err.code = "ENOTFOUND";
          cb(err);
          return;
        }
        cb(null, first.address, first.family);
      }
    }).catch((err) => {
      cb(err instanceof Error ? err : new Error(String(err)));
    });
  });
}
function normalizeInitHeaders(rawHeaders) {
  const out = {};
  if (!rawHeaders) return out;
  if (rawHeaders instanceof Headers) {
    rawHeaders.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(rawHeaders)) {
    for (const pair of rawHeaders) {
      const k = pair[0];
      const v = pair[1];
      if (typeof k === "string" && typeof v === "string") {
        out[k] = v;
      }
    }
    return out;
  }
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}
async function serializeBodyForNodeRequest(body, headers) {
  if (body === void 0 || body === null) return void 0;
  if (typeof body === "string") {
    return Buffer.from(body, "utf8");
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(body);
  }
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (body instanceof URLSearchParams) {
    return Buffer.from(body.toString(), "utf8");
  }
  const temp = new Response(body);
  const generatedContentType = temp.headers.get("content-type");
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
  if (generatedContentType && !hasContentType) {
    headers["Content-Type"] = generatedContentType;
  }
  const ab = await temp.arrayBuffer();
  return Buffer.from(ab);
}
function toWebResponse(res) {
  const status = res.statusCode ?? 200;
  const statusText = res.statusMessage ?? "";
  const headers = new Headers();
  for (const [key, val] of Object.entries(res.headers)) {
    if (val === void 0) continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, val);
    }
  }
  if (NULL_BODY_STATUSES.has(status)) {
    res.resume();
    return new Response(null, { status, statusText, headers });
  }
  const webStream = Readable.toWeb(res);
  return new Response(webStream, { status, statusText, headers });
}
async function pinnedFetch(rawUrl, init, options) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported protocol "${parsed.protocol}" in pinnedFetch.`);
  }
  const isHttps = parsed.protocol === "https:";
  const transport = isHttps ? https : http;
  const headers = normalizeInitHeaders(init.headers);
  const bodyBuf = await serializeBodyForNodeRequest(init.body, headers);
  if (bodyBuf !== void 0 && !Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) {
    headers["Content-Length"] = String(bodyBuf.byteLength);
  }
  const safeLookup = buildSafeLookup(options.blockCloudMetadata, options.dnsLookup);
  return await new Promise((resolve, reject) => {
    const signal = init.signal ?? void 0;
    if (signal?.aborted) {
      const reason = signal.reason;
      if (reason instanceof Error) {
        reject(reason);
      } else {
        const abortErr = new Error("The operation was aborted.");
        abortErr.name = "AbortError";
        reject(abortErr);
      }
      return;
    }
    let settled = false;
    const req = transport.request(
      parsed,
      {
        method: init.method ?? "GET",
        headers,
        lookup: safeLookup,
        agent: false,
        signal
      },
      (res) => {
        if (settled) {
          res.destroy();
          return;
        }
        settled = true;
        resolve(toWebResponse(res));
      }
    );
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    if (bodyBuf !== void 0 && bodyBuf.byteLength > 0) {
      req.write(bodyBuf);
    }
    req.end();
  });
}
function stripCrossOriginSensitiveHeaders(headers) {
  const next = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (lower === "authorization" || lower === "cookie" || lower === "proxy-authorization") {
      continue;
    }
    next[k] = v;
  }
  return next;
}
async function readCappedResponseText(res, maxBytes) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - totalBytes;
      chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
      totalBytes += Math.min(value.byteLength, remaining);
    }
  } finally {
    await cancelQuietly(reader);
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function safeWebhookPost(options) {
  const maxRedirects = options.maxRedirects ?? 3;
  const signal = AbortSignal.timeout(options.timeoutMs);
  let currentUrl = options.url;
  let method = "POST";
  let headers = { ...options.headers };
  let body = options.body;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const safety = validateRequestUrlSafety(currentUrl, {
      blockCloudMetadata: true,
      allowedProtocols: ["https:", "http:"]
    });
    if (!safety.allowed || !safety.parsed) {
      const err = new Error(
        safety.reason || `Blocked SSRF target "${currentUrl}".`
      );
      err.code = "ERR_SSRF_BLOCKED";
      throw err;
    }
    const res = await pinnedFetch(
      safety.parsed.toString(),
      {
        method,
        headers,
        body,
        signal
      },
      {
        blockCloudMetadata: true,
        dnsLookup: options.dnsLookup
      }
    );
    const location = res.headers.get("location");
    if (REDIRECT_STATUSES.has(res.status) && location) {
      await cancelQuietly(res.body);
      if (hop >= maxRedirects) {
        throw new Error(`Too many redirects (exceeded ${maxRedirects}).`);
      }
      let nextParsed;
      try {
        nextParsed = new URL(location, safety.parsed);
      } catch {
        throw new Error(`Invalid redirect location: ${location}`);
      }
      if (nextParsed.origin !== safety.parsed.origin) {
        headers = stripCrossOriginSensitiveHeaders(headers);
      }
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        method = "GET";
        body = void 0;
        const cleaned = {};
        for (const [k, v] of Object.entries(headers)) {
          const lower = k.toLowerCase();
          if (lower === "content-type" || lower === "content-length") continue;
          cleaned[k] = v;
        }
        headers = cleaned;
      }
      currentUrl = nextParsed.toString();
      continue;
    }
    const bodyText = await readCappedResponseText(res, MAX_WEBHOOK_RESPONSE_BODY_BYTES);
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      bodyText
    };
  }
  throw new Error(`Too many redirects (exceeded ${maxRedirects}).`);
}

// examples/plugins/notify-hub/src/worker/delivery.ts
function pushHistory(record) {
  getDeliveryHistory().unshift(record);
  if (getDeliveryHistory().length > MAX_HISTORY) {
    setDeliveryHistory(getDeliveryHistory().slice(0, MAX_HISTORY));
  }
}
async function deliverToChannel(channel, event) {
  const start = Date.now();
  const timestamp = event.timestamp || (/* @__PURE__ */ new Date()).toISOString();
  const rawUrl = await bridge.hostCall("credentials", "get", {
    key: urlCredentialKey(channel.id)
  });
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    const record = {
      id: `dlv-${randomUUID2().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: false,
      statusCode: null,
      latencyMs: Date.now() - start,
      summary: event.summary,
      error: "Webhook credential not found in host vault."
    };
    pushHistory(record);
    return record;
  }
  const rawToken = await bridge.hostCall("credentials", "get", {
    key: tokenCredentialKey(channel.id)
  });
  const token = typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : "";
  let req;
  try {
    const validUrl = validateWebhookUrl(rawUrl);
    req = formatProviderRequest(channel.provider, validUrl, token, { ...event, timestamp });
  } catch (err) {
    const record = {
      id: `dlv-${randomUUID2().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: false,
      statusCode: null,
      latencyMs: Date.now() - start,
      summary: event.summary,
      error: redactSecretsFromText(err instanceof Error ? err.message : err, [rawUrl, token])
    };
    pushHistory(record);
    return record;
  }
  try {
    const response = await safeWebhookPost({
      url: req.url,
      headers: req.headers,
      body: JSON.stringify(req.body),
      timeoutMs: DELIVERY_TIMEOUT_MS
    });
    const latencyMs = Date.now() - start;
    let errorDetail = null;
    if (!response.ok) {
      const snippet = response.bodyText.trim().slice(0, 140);
      errorDetail = snippet ? `HTTP ${response.status}: ${redactSecretsFromText(snippet, [rawUrl, req.url, token])}` : `HTTP ${response.status} ${response.statusText || ""}`.trim();
    }
    const record = {
      id: `dlv-${randomUUID2().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: response.ok,
      statusCode: response.status,
      latencyMs,
      summary: event.summary,
      error: errorDetail
    };
    pushHistory(record);
    return record;
  } catch (err) {
    const latencyMs = Date.now() - start;
    const errName = err instanceof Error ? err.name : "";
    const isTimeout = errName === "TimeoutError" || errName === "AbortError";
    const message = isTimeout ? `Request timed out after ${DELIVERY_TIMEOUT_MS}ms` : redactSecretsFromText(err instanceof Error ? err.message : err, [rawUrl, req.url, token]);
    const record = {
      id: `dlv-${randomUUID2().slice(0, 12)}`,
      timestamp,
      channelId: channel.id,
      channelLabel: channel.label,
      provider: channel.provider,
      trigger: event.trigger,
      ok: false,
      statusCode: null,
      latencyMs,
      summary: event.summary,
      error: message
    };
    pushHistory(record);
    return record;
  }
}
async function deliverToChannels(channels, event) {
  const settled = await Promise.allSettled(channels.map((ch) => deliverToChannel(ch, event)));
  const results = [];
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      results.push(outcome.value);
    }
  }
  const delivered = results.filter((r) => r.ok).length;
  const failed = results.length - delivered;
  return { delivered, failed, results };
}

// examples/plugins/notify-hub/src/worker/rpc.ts
async function handleRpc(method, params) {
  const input = params && typeof params === "object" && !Array.isArray(params) ? params : {};
  switch (method) {
    case "ping":
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        enabled: configState.enabled,
        channelCount: configState.channels.length,
        historyCount: getDeliveryHistory().length
      };
    case "config.get":
      return await buildSafeConfigSnapshot();
    case "config.save": {
      if (typeof input.enabled === "boolean") {
        configState.enabled = input.enabled;
      }
      if (typeof input.onlyOnError === "boolean") {
        configState.onlyOnError = input.onlyOnError;
      }
      if (Array.isArray(input.channels)) {
        const deduped = [];
        const seen = /* @__PURE__ */ new Set();
        for (const item of input.channels) {
          const normalized = normalizeChannelMetadata(item);
          if (!normalized || seen.has(normalized.id)) continue;
          seen.add(normalized.id);
          deduped.push(normalized);
        }
        configState.channels = deduped.slice(0, 32);
      }
      const snapshot = await buildSafeConfigSnapshot();
      bridge.emitEvent("notify.updated", {
        reason: "config.save",
        enabled: snapshot.enabled,
        onlyOnError: snapshot.onlyOnError,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: getDeliveryHistory().length
      });
      return snapshot;
    }
    case "credentials.setChannel": {
      const id = normalizeChannelId(input.id);
      const provider = normalizeProvider(input.provider);
      const label = String(input.label || "").trim().slice(0, 64) || `${provider.toUpperCase()} Webhook`;
      const enabled = input.enabled !== false;
      const validUrl = validateWebhookUrl(input.webhookUrl);
      const maskedUrl = maskWebhookUrl(validUrl);
      await bridge.hostCall("credentials", "set", {
        key: urlCredentialKey(id),
        value: validUrl
      });
      const hasExplicitToken = typeof input.token === "string";
      let hasToken = false;
      if (hasExplicitToken) {
        const trimmedToken = input.token.trim();
        if (trimmedToken) {
          await bridge.hostCall("credentials", "set", {
            key: tokenCredentialKey(id),
            value: trimmedToken
          });
          hasToken = true;
        } else {
          await bridge.hostCall("credentials", "delete", { key: tokenCredentialKey(id) });
          hasToken = false;
        }
      } else {
        const existingKeys = await listCredentialKeySet();
        hasToken = existingKeys.has(tokenCredentialKey(id));
      }
      const nextChannel = { id, provider, label, enabled, maskedUrl, hasToken };
      const existingIdx = configState.channels.findIndex((c) => c.id === id);
      if (existingIdx >= 0) {
        configState.channels[existingIdx] = nextChannel;
      } else {
        configState.channels.push(nextChannel);
      }
      const snapshot = await buildSafeConfigSnapshot();
      const savedChannel = snapshot.channels.find((c) => c.id === id) || {
        ...nextChannel,
        configured: true
      };
      bridge.emitEvent("notify.updated", {
        reason: "credentials.setChannel",
        channelId: id,
        enabled: snapshot.enabled,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: getDeliveryHistory().length
      });
      return { channel: savedChannel, config: snapshot };
    }
    case "credentials.removeChannel": {
      const id = typeof input.id === "string" ? input.id.trim() : "";
      if (!id) {
        throw new Error("Channel id is required.");
      }
      await bridge.hostCall("credentials", "delete", { key: urlCredentialKey(id) });
      await bridge.hostCall("credentials", "delete", { key: tokenCredentialKey(id) }).catch(() => false);
      configState.channels = configState.channels.filter((c) => c.id !== id);
      const snapshot = await buildSafeConfigSnapshot();
      bridge.emitEvent("notify.updated", {
        reason: "credentials.removeChannel",
        channelId: id,
        enabled: snapshot.enabled,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: getDeliveryHistory().length
      });
      return { removed: true, id, config: snapshot };
    }
    case "notify.sendTest": {
      const targetId = typeof input.channelId === "string" ? input.channelId.trim() : "";
      const customMsg = typeof input.message === "string" ? input.message.trim() : "";
      const targets = targetId ? configState.channels.filter((c) => c.id === targetId) : configState.channels.filter((c) => c.enabled);
      if (targets.length === 0) {
        throw new Error(
          targetId ? `Channel "${targetId}" not found.` : "No enabled webhook channels configured."
        );
      }
      const event = {
        trigger: "test",
        status: "ok",
        runId: null,
        sessionId: null,
        projectId: null,
        reason: customMsg || "Manual test notification from Notify Hub",
        error: null,
        summary: customMsg || "Test notification from Atelier Notify Hub.",
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
      const outcome = await deliverToChannels(targets, event);
      bridge.emitEvent("notify.updated", {
        reason: "test",
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: getDeliveryHistory().length
      });
      return outcome;
    }
    case "history.list": {
      const limit = Math.max(1, Math.min(MAX_HISTORY, Number(input.limit) || 50));
      return {
        items: getDeliveryHistory().slice(0, limit),
        total: getDeliveryHistory().length
      };
    }
    case "history.clear": {
      setDeliveryHistory([]);
      bridge.emitEvent("notify.updated", {
        reason: "history.clear",
        historyCount: 0
      });
      return { cleared: true };
    }
    case "commands.testNotify": {
      const customMsg = typeof input.args === "string" ? input.args.trim() : "";
      const snapshot = await buildSafeConfigSnapshot();
      const targets = snapshot.channels.filter((c) => c.enabled && c.configured);
      if (targets.length === 0) {
        return {
          message: "Notify Hub: no configured channels",
          detail: "Open Notify Hub from the status bar or command palette to add an encrypted webhook channel first."
        };
      }
      const event = {
        trigger: "test",
        status: "ok",
        runId: null,
        sessionId: null,
        projectId: null,
        reason: customMsg || "Slash command /notify-test",
        error: null,
        summary: customMsg || "Test notification triggered via /notify-test.",
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
      const outcome = await deliverToChannels(targets, event);
      bridge.emitEvent("notify.updated", {
        reason: "command.testNotify",
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: getDeliveryHistory().length
      });
      const detailLines = outcome.results.map((r) => {
        const code = r.statusCode !== null ? `HTTP ${r.statusCode}` : "ERR";
        const suffix = r.error ? ` \u2014 ${r.error}` : "";
        return `[${r.ok ? "OK" : "FAIL"}] ${r.channelLabel} (${r.provider}) \xB7 ${code} \xB7 ${r.latencyMs}ms${suffix}`;
      });
      return {
        message: `Notify Hub test \xB7 ${outcome.delivered}/${outcome.results.length} delivered`,
        detail: detailLines.join("\n")
      };
    }
    case "hooks.onRunCompleted": {
      if (!configState.enabled) {
        return { delivered: 0, failed: 0, skipped: "disabled" };
      }
      const status = String(input.status || "completed");
      const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.trim() : null;
      const error = typeof input.error === "string" && input.error.trim() ? input.error.trim() : null;
      const failedRun = isFailedStatus(status, error);
      if (configState.onlyOnError && !failedRun) {
        return { delivered: 0, failed: 0, skipped: "only-on-error" };
      }
      const activeChannels = configState.channels.filter((c) => c.enabled);
      if (activeChannels.length === 0) {
        return { delivered: 0, failed: 0, skipped: "no-channels" };
      }
      const event = {
        trigger: "run-completed",
        status,
        runId: input.runId ?? null,
        sessionId: input.sessionId ?? null,
        projectId: input.projectId ?? null,
        reason,
        error,
        summary: "",
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      };
      event.summary = buildRunSummary(event);
      const outcome = await deliverToChannels(activeChannels, event);
      bridge.emitEvent("notify.updated", {
        reason: "run-completed",
        runId: event.runId,
        status: event.status,
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: getDeliveryHistory().length
      });
      return outcome;
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

// examples/plugins/notify-hub/src/worker/index.ts
process.on("disconnect", () => {
  bridge.dispose("Worker IPC channel disconnected.");
});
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
