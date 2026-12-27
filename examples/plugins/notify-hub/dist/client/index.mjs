// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/notify-hub/src/client/config-client.ts
var PLUGIN_ID = "community.notify-hub";
var STORAGE_KEY = "notify-hub-config";
function formatTime(iso) {
  if (!iso) return "\u2014";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return String(iso);
  }
}
function stripSecretsForStorage(cfg) {
  return {
    enabled: cfg?.enabled !== false,
    onlyOnError: Boolean(cfg?.onlyOnError),
    channels: Array.isArray(cfg?.channels) ? cfg.channels.map((ch) => ({
      id: String(ch.id || ""),
      provider: String(ch.provider || "custom"),
      label: String(ch.label || ""),
      enabled: ch.enabled !== false,
      maskedUrl: String(ch.maskedUrl || ""),
      hasToken: Boolean(ch.hasToken)
    })) : []
  };
}
function toErrorMessage(err) {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}
function createNotifyConfigClient(sdk) {
  let sharedConfig = { enabled: true, onlyOnError: false, channels: [] };
  let hydratedScope = null;
  const listeners = /* @__PURE__ */ new Set();
  function scopeKey(projectId) {
    return projectId ? `project:${projectId}` : "global";
  }
  function broadcastConfig(next) {
    sharedConfig = {
      enabled: next?.enabled !== false,
      onlyOnError: Boolean(next?.onlyOnError),
      channels: Array.isArray(next?.channels) ? next.channels : []
    };
    for (const fn of listeners) fn(sharedConfig);
  }
  async function persistMetadata(projectId, cfg) {
    try {
      await sdk.storage.put(STORAGE_KEY, stripSecretsForStorage(cfg), scopeKey(projectId));
    } catch {
    }
  }
  async function hydrateConfig(projectId, force = false) {
    const scope = scopeKey(projectId);
    try {
      if (force || hydratedScope !== scope) {
        const stored = await sdk.storage.get(STORAGE_KEY, scope);
        if (stored?.value && typeof stored.value === "object") {
          const synced = await sdk.worker.call(
            "config.save",
            stripSecretsForStorage(stored.value)
          );
          hydratedScope = scope;
          broadcastConfig(synced);
          return synced;
        }
        hydratedScope = scope;
      }
      const live = await sdk.worker.call("config.get", {});
      broadcastConfig(live);
      return live;
    } catch {
      return sharedConfig;
    }
  }
  return {
    getSharedConfig: () => sharedConfig,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    broadcastConfig,
    persistMetadata,
    hydrateConfig
  };
}

// examples/plugins/notify-hub/src/client/console/NotifyConsoleSurface.tsx
import { useCallback, useEffect, useState } from "react";

// node_modules/lucide-react/dist/esm/createLucideIcon.mjs
import { forwardRef as forwardRef2, createElement as createElement3 } from "react";

// node_modules/lucide-react/dist/esm/shared/src/utils/toKebabCase.mjs
var toKebabCase = (string) => string?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

// node_modules/lucide-react/dist/esm/shared/src/utils/toLucideIconData.mjs
function toLucideIconData(iconName, iconNode, aliases = []) {
  if (iconNode == null) {
    throw new Error("[lucide]: iconNode is required when icon name is used");
  }
  return {
    name: toKebabCase(iconName),
    size: 24,
    node: iconNode,
    ...aliases.length > 0 ? { aliases } : {}
  };
}

// node_modules/lucide-react/dist/esm/shared/src/utils/toCamelCase.mjs
var toCamelCase = (string) => {
  let out = "";
  let upperNext = false;
  for (const ch of string) {
    if (ch === "-" || ch === "_" || ch <= " ") {
      upperNext = out.length > 0;
      continue;
    }
    if (out.length === 0) {
      out += ch.toLowerCase();
    } else {
      out += upperNext ? ch.toUpperCase() : ch;
    }
    upperNext = false;
  }
  return out;
};

// node_modules/lucide-react/dist/esm/shared/src/utils/toPascalCase.mjs
var toPascalCase = (string) => {
  const camelCase = toCamelCase(string);
  return camelCase.charAt(0).toUpperCase() + camelCase.slice(1);
};

// node_modules/lucide-react/dist/esm/Icon.mjs
import { forwardRef, createElement as createElement2 } from "react";

// node_modules/lucide-react/dist/esm/shared/src/utils/mergeClasses.mjs
var mergeClasses = (...classes) => {
  const tokens = /* @__PURE__ */ new Set();
  for (const cls of classes) {
    if (typeof cls !== "string") continue;
    for (const token of cls.split(/\s+/)) {
      if (token) tokens.add(token);
    }
  }
  return [...tokens].join(" ");
};

// node_modules/lucide-react/dist/esm/shared/src/build/defaultAttributes.mjs
var defaultAttributes = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": 2,
  "stroke-linecap": "round",
  "stroke-linejoin": "round"
};

// node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconNode.mjs
function isDefined(value) {
  return value !== null && value !== void 0;
}
function buildLucideIconNode(icon, params = {}) {
  const attributeNames = params.attributeNames ?? {};
  const getAttributeName = (attributeName) => attributeNames[attributeName] ?? attributeName;
  const viewBoxWidth = icon.size ?? icon.width ?? defaultAttributes["width"];
  const viewBoxHeight = icon.size ?? icon.height ?? defaultAttributes["height"];
  const aliasClassNames = icon.aliases?.filter((alias) => typeof alias === "string" && alias.trim() !== "").map((alias) => `lucide-${alias}`) ?? [];
  const iconClassNames = [...icon.name ? [`lucide-${icon.name}`] : [], ...aliasClassNames];
  const classNamesFromClassName = params.className?.split(" ").filter(Boolean) ?? [];
  const className = params.includeDefaultClasses === false ? mergeClasses(...classNamesFromClassName) : mergeClasses("lucide", ...iconClassNames, ...classNamesFromClassName);
  const calculatedStrokeWidth = params.absoluteStrokeWidth ? Number(params.strokeWidth ?? defaultAttributes["stroke-width"]) * Number(icon.size ?? icon.width ?? defaultAttributes["width"]) / Number(params.size ?? params.width ?? defaultAttributes["width"]) : params.strokeWidth ?? defaultAttributes["stroke-width"];
  const attributes = {
    ...Object.entries(defaultAttributes).reduce((attrs, [attrName, value]) => {
      attrs[getAttributeName(attrName)] = value;
      return attrs;
    }, {}),
    ..."color" in params && params.color && {
      [getAttributeName("stroke")]: params.color
    },
    ..."size" in params && isDefined(params.size) && {
      [getAttributeName("width")]: params.size,
      [getAttributeName("height")]: params.size
    },
    ..."width" in params && isDefined(params.width) && {
      [getAttributeName("width")]: params.width
    },
    ..."height" in params && isDefined(params.height) && {
      [getAttributeName("height")]: params.height
    },
    [getAttributeName("stroke-width")]: calculatedStrokeWidth,
    ...className && {
      [getAttributeName("class")]: className
    },
    [getAttributeName("viewBox")]: `0 0 ${viewBoxWidth} ${viewBoxHeight}`,
    ...params.hasA11yProp === false ? {
      [getAttributeName("aria-hidden")]: "true"
    } : {},
    ..."attributes" in params && params.attributes
  };
  return [
    "svg",
    attributes,
    icon.node.map((child) => {
      const [name, attrs, children] = child;
      const nextAttrs = params.nonScalingStroke ? { [getAttributeName("vector-effect")]: "non-scaling-stroke", ...attrs } : attrs;
      return children ? [name, nextAttrs, children] : [name, nextAttrs];
    })
  ];
}

// node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconForReact.mjs
function buildLucideIconForReact(icon, params = {}) {
  return buildLucideIconNode(icon, {
    ...params,
    attributeNames: {
      ...params.attributeNames,
      class: "className",
      "stroke-width": "strokeWidth",
      "stroke-linecap": "strokeLinecap",
      "stroke-linejoin": "strokeLinejoin",
      "vector-effect": "vectorEffect"
    }
  });
}

// node_modules/lucide-react/dist/esm/shared/src/utils/hasA11yProp.mjs
var hasA11yProp = (props) => {
  if (props == null || typeof props !== "object") {
    return false;
  }
  for (const prop in props) {
    if (Object.prototype.hasOwnProperty.call(props, prop) && (prop.startsWith("aria-") || prop === "role" || prop === "title") && props[prop] != null) {
      return true;
    }
  }
  return false;
};

// node_modules/lucide-react/dist/esm/context.mjs
import { createContext, useContext, useMemo, createElement } from "react";
var LucideContext = createContext({});
var useLucideContext = () => useContext(LucideContext);

// node_modules/lucide-react/dist/esm/Icon.mjs
var Icon = forwardRef(
  ({
    color,
    size,
    width,
    height,
    strokeWidth,
    absoluteStrokeWidth,
    nonScalingStroke,
    className = "",
    children,
    iconNode = [],
    icon = {
      node: iconNode,
      aliases: [],
      size: 24
    },
    ...rest
  }, ref) => {
    const {
      size: contextSize = 24,
      strokeWidth: contextStrokeWidth = 2,
      absoluteStrokeWidth: contextAbsoluteStrokeWidth = false,
      nonScalingStroke: contextNonScalingStroke = false,
      color: contextColor = "currentColor",
      className: contextClass = ""
    } = useLucideContext() ?? {};
    const hasAccessibleProp = Boolean(children) || hasA11yProp(rest);
    const [name, svgAttributes, builtIconNode = []] = buildLucideIconForReact(icon, {
      color: color ?? contextColor,
      width: width ?? size ?? contextSize,
      height: height ?? size ?? contextSize,
      strokeWidth: strokeWidth ?? contextStrokeWidth,
      absoluteStrokeWidth: absoluteStrokeWidth ?? contextAbsoluteStrokeWidth,
      nonScalingStroke: nonScalingStroke ?? contextNonScalingStroke,
      className: mergeClasses(contextClass, className),
      hasA11yProp: hasAccessibleProp,
      attributes: rest
    });
    return createElement2(
      name,
      {
        ref,
        ...svgAttributes
      },
      [
        ...builtIconNode.map(([tag, attrs]) => createElement2(tag, attrs)),
        ...Array.isArray(children) ? children : [children]
      ]
    );
  }
);

// node_modules/lucide-react/dist/esm/createLucideIcon.mjs
function createLucideIcon(iconDataOrName, iconNode = [], aliases = []) {
  const iconData = typeof iconDataOrName === "string" ? toLucideIconData(iconDataOrName, iconNode, aliases) : iconDataOrName;
  const Component = forwardRef2(
    ({ className, ...props }, ref) => createElement3(Icon, {
      ref,
      icon: iconData,
      className,
      ...props
    })
  );
  if (iconData.name) {
    Component.displayName = toPascalCase(iconData.name);
  }
  return Component;
}

// node_modules/lucide-react/dist/esm/icons/bell-ring.mjs
var __iconData = {
  name: "bell-ring",
  size: 24,
  node: [
    ["path", { d: "M10.268 21a2 2 0 0 0 3.464 0", key: "vwvbt9" }],
    ["path", { d: "M22 8c0-2.3-.8-4.3-2-6", key: "5bb3ad" }],
    [
      "path",
      {
        d: "M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",
        key: "11g9vi"
      }
    ],
    ["path", { d: "M4 2C2.8 3.7 2 5.7 2 8", key: "tap9e0" }]
  ]
};
__iconData.node;
var BellRing = createLucideIcon(__iconData);

// node_modules/lucide-react/dist/esm/icons/bell.mjs
var __iconData2 = {
  name: "bell",
  size: 24,
  node: [
    ["path", { d: "M10.268 21a2 2 0 0 0 3.464 0", key: "vwvbt9" }],
    [
      "path",
      {
        d: "M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",
        key: "11g9vi"
      }
    ]
  ]
};
__iconData2.node;
var Bell = createLucideIcon(__iconData2);

// node_modules/lucide-react/dist/esm/icons/circle-check.mjs
var __iconData3 = {
  name: "circle-check",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "m16 9-5.5 5.5L8 12", key: "xofnsj" }]
  ],
  aliases: ["check-circle-2"]
};
__iconData3.node;
var CircleCheck = createLucideIcon(__iconData3);

// node_modules/lucide-react/dist/esm/icons/circle-exclamation-point.mjs
var __iconData4 = {
  name: "circle-exclamation-point",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["line", { x1: "12", x2: "12", y1: "8", y2: "12", key: "1pkeuh" }],
    ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16", key: "4dfq90" }]
  ],
  aliases: ["alert-circle", "circle-alert"]
};
__iconData4.node;
var CircleExclamationPoint = createLucideIcon(__iconData4);

// node_modules/lucide-react/dist/esm/icons/circle-x.mjs
var __iconData5 = {
  name: "circle-x",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "m15 9-6 6", key: "1uzhvr" }],
    ["path", { d: "m9 9 6 6", key: "z0biqf" }]
  ],
  aliases: ["x-circle"]
};
__iconData5.node;
var CircleX = createLucideIcon(__iconData5);

// node_modules/lucide-react/dist/esm/icons/lock.mjs
var __iconData6 = {
  name: "lock",
  size: 24,
  node: [
    ["rect", { width: "18", height: "11", x: "3", y: "11", rx: "2", ry: "2", key: "1w4ew1" }],
    ["path", { d: "M7 11V7a5 5 0 0 1 10 0v4", key: "fwvmzm" }]
  ]
};
__iconData6.node;
var Lock = createLucideIcon(__iconData6);

// node_modules/lucide-react/dist/esm/icons/plus.mjs
var __iconData7 = {
  name: "plus",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "M12 5v14", key: "s699le" }]
  ]
};
__iconData7.node;
var Plus = createLucideIcon(__iconData7);

// node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData8 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData8.node;
var RefreshCw = createLucideIcon(__iconData8);

// node_modules/lucide-react/dist/esm/icons/send.mjs
var __iconData9 = {
  name: "send",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z",
        key: "1ffxy3"
      }
    ],
    ["path", { d: "m21.854 2.147-10.94 10.939", key: "12cjpa" }]
  ]
};
__iconData9.node;
var Send = createLucideIcon(__iconData9);

// node_modules/lucide-react/dist/esm/icons/trash.mjs
var __iconData10 = {
  name: "trash",
  size: 24,
  node: [
    ["path", { d: "M10 11v6", key: "nco0om" }],
    ["path", { d: "M14 11v6", key: "outv1u" }],
    ["path", { d: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", key: "miytrc" }],
    ["path", { d: "M3 6h18", key: "d0wm0j" }],
    ["path", { d: "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", key: "e791ji" }]
  ],
  aliases: ["trash-2"]
};
__iconData10.node;
var Trash = createLucideIcon(__iconData10);

// examples/plugins/notify-hub/src/client/types.ts
var PROVIDERS = [
  {
    id: "slack",
    label: "Slack",
    placeholder: "https://hooks.slack.com/services/T000/B000/XXX",
    tokenHint: "Optional Bearer token"
  },
  {
    id: "discord",
    label: "Discord",
    placeholder: "https://discord.com/api/webhooks/123456/token",
    tokenHint: "Optional Bearer token"
  },
  {
    id: "feishu",
    label: "Feishu (Lark)",
    placeholder: "https://open.feishu.cn/open-apis/bot/v2/hook/xxx",
    tokenHint: "Optional signing secret"
  },
  {
    id: "dingtalk",
    label: "DingTalk",
    placeholder: "https://oapi.dingtalk.com/robot/send?access_token=xxx",
    tokenHint: "Optional SEC... signing secret"
  },
  {
    id: "custom",
    label: "Custom JSON",
    placeholder: "https://example.com/webhooks/atelier",
    tokenHint: "Optional Bearer token"
  }
];
var PROVIDER_LABELS = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p.label])
);

// examples/plugins/notify-hub/src/client/console/AddChannelForm.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function AddChannelForm({
  HostButton,
  HostInput,
  provider,
  selectedProviderMeta,
  label,
  webhookUrl,
  token,
  busy,
  setProvider,
  setLabel,
  setWebhookUrl,
  setToken,
  handleAddChannel
}) {
  return /* @__PURE__ */ jsxs("form", { className: "nh-form", onSubmit: (e) => void handleAddChannel(e), children: [
    /* @__PURE__ */ jsxs("div", { className: "nh-field nh-field-full", children: [
      /* @__PURE__ */ jsx("span", { id: "nh-provider-label", children: "Provider" }),
      /* @__PURE__ */ jsx("div", { className: "nh-provider-group", role: "radiogroup", "aria-labelledby": "nh-provider-label", children: PROVIDERS.map((p, index) => {
        const active = provider === p.id;
        return /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": active,
            tabIndex: active ? 0 : -1,
            className: `nh-provider-pill${active ? " is-active" : ""}`,
            onClick: () => setProvider(p.id),
            onKeyDown: (event) => {
              let nextIndex = -1;
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                nextIndex = (index + 1) % PROVIDERS.length;
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                nextIndex = (index - 1 + PROVIDERS.length) % PROVIDERS.length;
              } else if (event.key === "Home") {
                nextIndex = 0;
              } else if (event.key === "End") {
                nextIndex = PROVIDERS.length - 1;
              }
              if (nextIndex >= 0) {
                event.preventDefault();
                const next = PROVIDERS[nextIndex];
                if (next) {
                  setProvider(next.id);
                  const radios = event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll('[role="radio"]');
                  radios?.[nextIndex]?.focus();
                }
              }
            },
            children: p.label
          },
          p.id
        );
      }) })
    ] }),
    /* @__PURE__ */ jsxs("label", { className: "nh-field", children: [
      /* @__PURE__ */ jsx("span", { children: "Label" }),
      /* @__PURE__ */ jsx(
        HostInput,
        {
          type: "text",
          className: "nh-input",
          value: label,
          placeholder: "#dev-alerts",
          "aria-label": "Channel label",
          onChange: (e) => setLabel(e.target.value.slice(0, 64))
        }
      )
    ] }),
    /* @__PURE__ */ jsxs("label", { className: "nh-field nh-field-full", children: [
      /* @__PURE__ */ jsx("span", { children: "Webhook URL (stored encrypted in host vault)" }),
      /* @__PURE__ */ jsx(
        HostInput,
        {
          type: "password",
          className: "nh-input nh-mono",
          value: webhookUrl,
          placeholder: selectedProviderMeta.placeholder,
          "aria-label": "Webhook URL",
          onChange: (e) => setWebhookUrl(e.target.value)
        }
      )
    ] }),
    /* @__PURE__ */ jsxs("label", { className: "nh-field nh-field-full", children: [
      /* @__PURE__ */ jsxs("span", { children: [
        "Signing / Bearer Token (",
        selectedProviderMeta.tokenHint,
        ")"
      ] }),
      /* @__PURE__ */ jsx(
        HostInput,
        {
          type: "password",
          className: "nh-input nh-mono",
          value: token,
          placeholder: "Leave blank if not required",
          "aria-label": "Signing or Bearer token",
          onChange: (e) => setToken(e.target.value)
        }
      )
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "nh-form-footer", children: [
      /* @__PURE__ */ jsxs("span", { className: "nh-vault-note", children: [
        /* @__PURE__ */ jsx(Lock, { size: 11, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx("span", { children: "Raw secrets never leave the worker process." })
      ] }),
      /* @__PURE__ */ jsxs(HostButton, { type: "submit", variant: "default", size: "xs", disabled: busy, children: [
        /* @__PURE__ */ jsx(Plus, { size: 12, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx("span", { children: "Add Channel" })
      ] })
    ] })
  ] });
}

// examples/plugins/notify-hub/src/client/console/DeliveryHistorySection.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function DeliveryHistorySection({
  HostBadge,
  HostButton,
  history,
  loading,
  busy,
  testingId,
  hasEnabledChannels,
  refreshAll,
  handleTestChannel,
  handleClearHistory
}) {
  return /* @__PURE__ */ jsxs2("section", { className: "nh-section", children: [
    /* @__PURE__ */ jsxs2("div", { className: "nh-section-header", children: [
      /* @__PURE__ */ jsxs2("div", { children: [
        /* @__PURE__ */ jsx2("div", { className: "nh-section-title", children: "Delivery History" }),
        /* @__PURE__ */ jsxs2("div", { className: "nh-section-meta", children: [
          history.length,
          " recent notification",
          history.length === 1 ? "" : "s"
        ] })
      ] }),
      /* @__PURE__ */ jsxs2("div", { className: "nh-actions", children: [
        /* @__PURE__ */ jsxs2(
          HostButton,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            disabled: loading || busy,
            title: "Refresh channels and delivery history",
            onClick: () => void refreshAll(),
            children: [
              /* @__PURE__ */ jsx2(RefreshCw, { size: 12, className: loading ? "nh-spin" : void 0, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: "Refresh" })
            ]
          }
        ),
        /* @__PURE__ */ jsxs2(
          HostButton,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            disabled: busy || Boolean(testingId) || !hasEnabledChannels,
            onClick: () => void handleTestChannel(""),
            children: [
              /* @__PURE__ */ jsx2(Send, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: testingId === "__all__" ? "Sending..." : "Test All" })
            ]
          }
        ),
        /* @__PURE__ */ jsxs2(
          HostButton,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            disabled: busy || history.length === 0,
            onClick: () => void handleClearHistory(),
            children: [
              /* @__PURE__ */ jsx2(Trash, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: "Clear" })
            ]
          }
        )
      ] })
    ] }),
    history.length === 0 ? /* @__PURE__ */ jsx2("div", { className: "nh-empty", children: "No notifications delivered yet in this worker session." }) : /* @__PURE__ */ jsx2("div", { className: "nh-table-wrap", children: /* @__PURE__ */ jsxs2("table", { className: "nh-table", children: [
      /* @__PURE__ */ jsx2("thead", { children: /* @__PURE__ */ jsxs2("tr", { children: [
        /* @__PURE__ */ jsx2("th", { children: "Time" }),
        /* @__PURE__ */ jsx2("th", { children: "Channel" }),
        /* @__PURE__ */ jsx2("th", { children: "Trigger" }),
        /* @__PURE__ */ jsx2("th", { children: "Status" }),
        /* @__PURE__ */ jsx2("th", { className: "nh-col-right", children: "Latency" })
      ] }) }),
      /* @__PURE__ */ jsx2("tbody", { children: history.map((item) => /* @__PURE__ */ jsxs2("tr", { children: [
        /* @__PURE__ */ jsx2("td", { className: "nh-mono nh-cell-time", children: formatTime(item.timestamp) }),
        /* @__PURE__ */ jsxs2("td", { children: [
          /* @__PURE__ */ jsx2("div", { className: "nh-cell-channel", children: item.channelLabel }),
          /* @__PURE__ */ jsx2("div", { className: "nh-cell-provider", children: PROVIDER_LABELS[item.provider] || item.provider })
        ] }),
        /* @__PURE__ */ jsx2("td", { children: /* @__PURE__ */ jsx2(
          HostBadge,
          {
            variant: "secondary",
            className: item.trigger === "run-completed" ? "nh-badge nh-badge-trigger-run" : "nh-badge",
            children: item.trigger
          }
        ) }),
        /* @__PURE__ */ jsxs2("td", { children: [
          /* @__PURE__ */ jsx2("span", { title: item.error || item.summary || "", children: /* @__PURE__ */ jsxs2(
            HostBadge,
            {
              variant: "outline",
              className: `nh-badge nh-mono ${item.ok ? "nh-badge-success" : "nh-badge-danger"}`,
              children: [
                item.ok ? /* @__PURE__ */ jsx2(CircleCheck, { size: 10, "aria-hidden": "true" }) : /* @__PURE__ */ jsx2(CircleX, { size: 10, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx2("span", { children: item.ok ? `HTTP ${item.statusCode ?? 200}` : item.statusCode ? `HTTP ${item.statusCode}` : "ERROR" })
              ]
            }
          ) }),
          item.error && /* @__PURE__ */ jsx2("div", { className: "nh-cell-error", title: item.error, children: item.error })
        ] }),
        /* @__PURE__ */ jsxs2("td", { className: "nh-mono nh-col-right nh-cell-latency", children: [
          item.latencyMs,
          " ms"
        ] })
      ] }, item.id)) })
    ] }) })
  ] });
}

// examples/plugins/notify-hub/src/client/console/NotifyConsoleSurface.tsx
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function NotifyConsoleSurface({
  projectId,
  refreshSeq,
  sdk,
  configClient,
  HostButton,
  HostBadge,
  HostInput,
  HostSwitch
}) {
  const sharedConfig = configClient.getSharedConfig();
  const { broadcastConfig, persistMetadata, hydrateConfig } = configClient;
  const [cfg, setCfg] = useState(sharedConfig);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState("");
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("slack");
  const [label, setLabel] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [token, setToken] = useState("");
  const refreshHistory = useCallback(async () => {
    try {
      const res = await sdk.worker.call("history.list", { limit: 50 });
      setHistory(Array.isArray(res?.items) ? res.items : []);
    } catch {
      setHistory([]);
    }
  }, []);
  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      await hydrateConfig(projectId);
      await refreshHistory();
      setError("");
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, refreshHistory]);
  useEffect(() => {
    let alive = true;
    const onUpdate = (next) => {
      if (alive) setCfg(next);
    };
    const unsubStore = configClient.subscribe(onUpdate);
    void refreshAll();
    let unsubEvent = null;
    void sdk.worker.onEvent((evt) => {
      if (!alive || evt?.event !== "notify.updated") return;
      void sdk.worker.call("config.get", {}).then((next) => {
        if (alive) broadcastConfig(next);
      }).catch(() => void 0);
      void refreshHistory();
    }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubStore();
      unsubEvent?.();
    };
  }, [refreshAll, refreshHistory]);
  const saveConfigPatch = async (patch) => {
    setBusy(true);
    setError("");
    try {
      const nextPayload = {
        enabled: patch.enabled ?? cfg.enabled,
        onlyOnError: patch.onlyOnError ?? cfg.onlyOnError,
        channels: patch.channels ?? cfg.channels
      };
      const saved = await sdk.worker.call("config.save", nextPayload);
      broadcastConfig(saved);
      await persistMetadata(projectId, saved);
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const handleAddChannel = async (e) => {
    e.preventDefault();
    const trimmedUrl = webhookUrl.trim();
    if (!trimmedUrl) {
      setError("Please enter a webhook URL.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await sdk.worker.call("credentials.setChannel", {
        provider,
        label: label.trim() || `${PROVIDER_LABELS[provider] || provider} Webhook`,
        webhookUrl: trimmedUrl,
        token: token.trim() || void 0,
        enabled: true
      });
      if (res?.config) {
        broadcastConfig(res.config);
        await persistMetadata(projectId, res.config);
      }
      setLabel("");
      setWebhookUrl("");
      setToken("");
      sdk.ui.toast({
        message: `Saved encrypted channel "${res?.channel?.label || label || provider}"`,
        tone: "success",
        durationMs: 2400
      });
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const handleToggleChannel = async (channelId, nextEnabled) => {
    const nextChannels = cfg.channels.map(
      (ch) => ch.id === channelId ? { ...ch, enabled: nextEnabled } : ch
    );
    await saveConfigPatch({ channels: nextChannels });
  };
  const handleRemoveChannel = async (channel) => {
    setBusy(true);
    setError("");
    try {
      const res = await sdk.worker.call("credentials.removeChannel", {
        id: channel.id
      });
      if (res?.config) {
        broadcastConfig(res.config);
        await persistMetadata(projectId, res.config);
      }
      sdk.ui.toast({
        message: `Removed channel "${channel.label}"`,
        tone: "info",
        durationMs: 2e3
      });
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const handleTestChannel = async (channelId = "") => {
    setTestingId(channelId || "__all__");
    setError("");
    try {
      const res = await sdk.worker.call(
        "notify.sendTest",
        channelId ? { channelId } : {}
      );
      await refreshHistory();
      const okCount = Number(res?.delivered || 0);
      const failCount = Number(res?.failed || 0);
      sdk.ui.toast({
        message: failCount === 0 ? `Test notification delivered (${okCount})` : `Test finished: ${okCount} delivered, ${failCount} failed`,
        tone: failCount === 0 ? "success" : "error",
        durationMs: 2600
      });
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setTestingId("");
    }
  };
  const handleClearHistory = async () => {
    setBusy(true);
    try {
      await sdk.worker.call("history.clear", {});
      setHistory([]);
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const selectedProviderMeta = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
  const hasEnabledChannels = cfg.channels.some((c) => c.enabled);
  return /* @__PURE__ */ jsxs3("div", { className: "nh-console", children: [
    /* @__PURE__ */ jsxs3("header", { className: "nh-header", children: [
      /* @__PURE__ */ jsxs3("div", { className: "nh-header-lead", children: [
        /* @__PURE__ */ jsx3("div", { className: "nh-header-icon", children: /* @__PURE__ */ jsx3(Bell, { size: 16, "aria-hidden": "true" }) }),
        /* @__PURE__ */ jsxs3("div", { children: [
          /* @__PURE__ */ jsx3("div", { className: "nh-title", children: "Notify Hub" }),
          /* @__PURE__ */ jsx3("div", { className: "nh-subtitle", children: "Encrypted webhook delivery for Atelier run completions & slash commands" })
        ] })
      ] }),
      /* @__PURE__ */ jsxs3(HostBadge, { variant: "outline", className: "nh-badge nh-badge-vault", children: [
        /* @__PURE__ */ jsx3(Lock, { size: 11, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx3("span", { children: "AES-256-GCM Host Vault" })
      ] })
    ] }),
    error && /* @__PURE__ */ jsxs3("div", { className: "nh-error", role: "alert", children: [
      /* @__PURE__ */ jsx3(CircleExclamationPoint, { size: 14, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx3("span", { children: error })
    ] }),
    /* @__PURE__ */ jsxs3("section", { className: "nh-section", children: [
      /* @__PURE__ */ jsxs3("div", { className: "nh-section-header", children: [
        /* @__PURE__ */ jsx3("div", { className: "nh-section-title", children: "Channels & Triggers" }),
        /* @__PURE__ */ jsxs3("span", { className: "nh-section-meta", children: [
          cfg.channels.length,
          " channel",
          cfg.channels.length === 1 ? "" : "s",
          " configured"
        ] })
      ] }),
      /* @__PURE__ */ jsxs3("div", { className: "nh-triggers", children: [
        /* @__PURE__ */ jsxs3("div", { className: "nh-toggle-row", children: [
          /* @__PURE__ */ jsxs3("div", { className: "nh-toggle-text", children: [
            /* @__PURE__ */ jsx3("div", { className: "nh-toggle-label", children: "Enable notifications" }),
            /* @__PURE__ */ jsx3("div", { className: "nh-toggle-desc", children: "Dispatch webhook alerts when agent runs complete." })
          ] }),
          /* @__PURE__ */ jsx3(
            HostSwitch,
            {
              checked: cfg.enabled,
              disabled: busy,
              "aria-label": "Enable notifications",
              onCheckedChange: (val) => void saveConfigPatch({ enabled: val })
            }
          )
        ] }),
        /* @__PURE__ */ jsxs3("div", { className: "nh-toggle-row", children: [
          /* @__PURE__ */ jsxs3("div", { className: "nh-toggle-text", children: [
            /* @__PURE__ */ jsx3("div", { className: "nh-toggle-label", children: "Only notify on failed runs" }),
            /* @__PURE__ */ jsx3("div", { className: "nh-toggle-desc", children: "Skip notifications for successful completions and alert only on errors or timeouts." })
          ] }),
          /* @__PURE__ */ jsx3(
            HostSwitch,
            {
              checked: cfg.onlyOnError,
              disabled: busy || !cfg.enabled,
              "aria-label": "Only notify on failed runs",
              onCheckedChange: (val) => void saveConfigPatch({ onlyOnError: val })
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsx3(
        AddChannelForm,
        {
          HostButton,
          HostInput,
          provider,
          selectedProviderMeta,
          label,
          webhookUrl,
          token,
          busy,
          setProvider,
          setLabel,
          setWebhookUrl,
          setToken,
          handleAddChannel
        }
      ),
      loading && cfg.channels.length === 0 ? /* @__PURE__ */ jsx3("div", { className: "nh-empty", children: "Loading channels..." }) : cfg.channels.length === 0 ? /* @__PURE__ */ jsx3("div", { className: "nh-empty", children: "No webhook channels configured yet. Add a channel above or test with /notify-test." }) : /* @__PURE__ */ jsx3("div", { className: "nh-channel-list", children: cfg.channels.map((ch) => /* @__PURE__ */ jsxs3("div", { className: "nh-channel-row", children: [
        /* @__PURE__ */ jsxs3("div", { className: "nh-channel-info", children: [
          /* @__PURE__ */ jsxs3("div", { className: "nh-channel-heading", children: [
            /* @__PURE__ */ jsx3("span", { className: "nh-channel-name", children: ch.label }),
            /* @__PURE__ */ jsx3(HostBadge, { variant: "secondary", className: "nh-badge", children: PROVIDER_LABELS[ch.provider] || ch.provider }),
            ch.configured !== false ? /* @__PURE__ */ jsxs3(HostBadge, { variant: "outline", className: "nh-badge nh-badge-success", children: [
              /* @__PURE__ */ jsx3(CircleCheck, { size: 10, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx3("span", { children: "Encrypted" })
            ] }) : /* @__PURE__ */ jsxs3(HostBadge, { variant: "outline", className: "nh-badge nh-badge-danger", children: [
              /* @__PURE__ */ jsx3(CircleX, { size: 10, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx3("span", { children: "Missing Secret" })
            ] })
          ] }),
          /* @__PURE__ */ jsxs3("div", { className: "nh-channel-url nh-mono", children: [
            /* @__PURE__ */ jsx3(Lock, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsxs3("span", { children: [
              ch.maskedUrl || "https://\u2022\u2022\u2022",
              ch.hasToken ? " \xB7 token set" : ""
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsxs3("div", { className: "nh-actions", children: [
          /* @__PURE__ */ jsx3(
            HostSwitch,
            {
              checked: ch.enabled,
              disabled: busy,
              "aria-label": ch.enabled ? `Disable ${ch.label}` : `Enable ${ch.label}`,
              onCheckedChange: (val) => void handleToggleChannel(ch.id, val)
            }
          ),
          /* @__PURE__ */ jsxs3(
            HostButton,
            {
              type: "button",
              variant: "outline",
              size: "xs",
              disabled: busy || Boolean(testingId) || ch.configured === false,
              onClick: () => void handleTestChannel(ch.id),
              children: [
                /* @__PURE__ */ jsx3(Send, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx3("span", { children: testingId === ch.id ? "Sending..." : "Test" })
              ]
            }
          ),
          /* @__PURE__ */ jsxs3(
            HostButton,
            {
              type: "button",
              variant: "outline",
              size: "xs",
              className: "nh-btn-danger-ghost",
              disabled: busy,
              title: "Remove channel and delete encrypted secret",
              onClick: () => void handleRemoveChannel(ch),
              children: [
                /* @__PURE__ */ jsx3(Trash, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx3("span", { children: "Remove" })
              ]
            }
          )
        ] })
      ] }, ch.id)) })
    ] }),
    /* @__PURE__ */ jsx3(
      DeliveryHistorySection,
      {
        HostBadge,
        HostButton,
        history,
        loading,
        busy,
        testingId,
        hasEnabledChannels,
        refreshAll,
        handleTestChannel,
        handleClearHistory
      }
    )
  ] });
}

// examples/plugins/notify-hub/src/client/NotifyStatusItem.tsx
import { useEffect as useEffect2, useState as useState2 } from "react";
import { jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
function NotifyStatusItem({
  projectId,
  sdk,
  configClient,
  onOpenConsole
}) {
  const [cfg, setCfg] = useState2(() => configClient.getSharedConfig());
  useEffect2(() => {
    let alive = true;
    const unsubStore = configClient.subscribe((next) => {
      if (alive) setCfg(next);
    });
    void configClient.hydrateConfig(projectId);
    let unsubEvent = null;
    void sdk.worker.onEvent((evt) => {
      if (!alive || evt?.event !== "notify.updated") return;
      void sdk.worker.call("config.get", {}).then((next) => {
        if (alive) configClient.broadcastConfig(next);
      }).catch(() => void 0);
    }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubStore();
      unsubEvent?.();
    };
  }, [projectId, sdk, configClient]);
  const activeCount = cfg.channels.filter((c) => c.enabled && c.configured !== false).length;
  const isOn = cfg.enabled;
  const dotState = !isOn ? "off" : activeCount > 0 ? "active" : "idle";
  return /* @__PURE__ */ jsxs4(
    "button",
    {
      type: "button",
      className: "nh-status-btn",
      onClick: onOpenConsole,
      title: "Open Notify Hub \u2014 Configure Webhooks & Notifications",
      children: [
        isOn && activeCount > 0 ? /* @__PURE__ */ jsx4(BellRing, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx4(Bell, { size: 12, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx4("span", { className: "nh-status-dot", "data-state": dotState }),
        /* @__PURE__ */ jsx4("span", { className: "nh-status-label", "data-muted": !isOn, children: isOn ? `Notify: On (${activeCount})` : "Notify: Off" })
      ]
    }
  );
}

// examples/plugins/notify-hub/src/client/styles.css
var styles_default = "[data-plugin-id='community.notify-hub'] {\n  --nh-radius: var(--radius-sm, 6px);\n  --nh-bg: var(--ui-background, #f4f5f8);\n  --nh-fg: var(--ui-foreground, #141518);\n  --nh-card: var(--ui-card, #ffffff);\n  --nh-sidebar: var(--ui-sidebar, #f4f5f8);\n  --nh-muted: var(--ui-muted, #eceef3);\n  --nh-muted-fg: var(--ui-muted-foreground, #595d66);\n  --nh-accent: var(--ui-accent, #e9ebef);\n  --nh-selected: var(--ui-selected, #e2e4ea);\n  --nh-primary: var(--ui-primary, #18181b);\n  --nh-primary-fg: var(--ui-primary-foreground, #ffffff);\n  --nh-border: var(--ui-border, #e4e5e9);\n  --nh-success: var(--ui-success, #16a34a);\n  --nh-warning: var(--ui-warning, #d97706);\n  --nh-danger: var(--ui-destructive, #b91c1c);\n  --nh-info: var(--ui-info, #2563eb);\n  color: var(--nh-fg);\n  font-family: var(--font-body, system-ui, -apple-system, sans-serif);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-mono {\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n}\n\n/* \u2500\u2500 Status Bar Indicator \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-status-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: inherit;\n  border-radius: 5px;\n  padding: 2px 6px;\n  font-size: 11px;\n  line-height: 1.35;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-btn:hover {\n  background: var(--nh-accent);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-dot[data-state='active'] {\n  background: var(--nh-success);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-dot[data-state='idle'] {\n  background: var(--nh-warning);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-dot[data-state='off'] {\n  background: var(--nh-muted-fg);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-label {\n  font-weight: 500;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-status-label[data-muted='true'] {\n  color: var(--nh-muted-fg);\n}\n\n/* \u2500\u2500 Console Layout \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-console {\n  height: 100%;\n  overflow: auto;\n  padding: 16px 20px;\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n  max-width: 920px;\n  margin: 0 auto;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-header-lead {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-header-icon {\n  width: 32px;\n  height: 32px;\n  border-radius: 8px;\n  background: var(--nh-selected);\n  color: var(--nh-primary);\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-title {\n  font-size: 15px;\n  font-weight: 600;\n  line-height: 1.25;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-subtitle {\n  font-size: 12px;\n  color: var(--nh-muted-fg);\n}\n\n/* \u2500\u2500 Error Banner \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-error {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 8px 12px;\n  border-radius: 8px;\n  font-size: 12px;\n  color: var(--nh-danger);\n  background: color-mix(in srgb, var(--nh-danger) 10%, transparent);\n  border: 1px solid color-mix(in srgb, var(--nh-danger) 28%, transparent);\n}\n\n/* \u2500\u2500 Section Cards \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-section {\n  border: 1px solid var(--nh-border);\n  border-radius: 10px;\n  background: var(--nh-card);\n  padding: 14px 16px;\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-section-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-section-title {\n  font-size: 13px;\n  font-weight: 600;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-section-meta {\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  flex-shrink: 0;\n}\n\n/* \u2500\u2500 Trigger Toggles Box \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-triggers {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  padding: 10px 12px;\n  border-radius: 8px;\n  background: var(--nh-muted);\n  border: 1px solid var(--nh-border);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-toggle-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-toggle-text {\n  min-width: 0;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-toggle-label {\n  font-size: 12px;\n  font-weight: 500;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-toggle-desc {\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n  margin-top: 1px;\n}\n\n/* \u2500\u2500 Add Channel Form \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-form {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));\n  gap: 8px;\n  padding: 12px;\n  border-radius: 8px;\n  border: 1px dashed var(--nh-border);\n  background: var(--nh-bg);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-field-full {\n  grid-column: 1 / -1;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-provider-group {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-provider-pill {\n  height: 28px;\n  padding: 0 10px;\n  border-radius: var(--nh-radius);\n  border: 1px solid var(--nh-border);\n  background: var(--nh-card);\n  color: var(--nh-fg);\n  font-size: 12px;\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-provider-pill:hover {\n  background: var(--nh-accent);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-provider-pill.is-active {\n  background: var(--nh-primary);\n  color: var(--nh-primary-fg);\n  border-color: var(--nh-primary);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-provider-pill:focus-visible {\n  outline: 2px solid var(--nh-primary);\n  outline-offset: 2px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-input {\n  height: 30px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-form-footer {\n  grid-column: 1 / -1;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  margin-top: 2px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-vault-note {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n}\n\n/* \u2500\u2500 Channel Rows \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-empty {\n  font-size: 12px;\n  color: var(--nh-muted-fg);\n  padding: 8px 4px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-channel-list {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-channel-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 9px 12px;\n  border-radius: 8px;\n  border: 1px solid var(--nh-border);\n  background: var(--nh-bg);\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-channel-info {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n  flex: 1 1 240px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-channel-heading {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-channel-name {\n  font-size: 12px;\n  font-weight: 600;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-channel-url {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n/* \u2500\u2500 Semantic Badges \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-badge {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  font-size: 11px;\n  line-height: 1.25;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-badge-success {\n  background: color-mix(in srgb, var(--nh-success) 14%, transparent);\n  color: var(--nh-success);\n  border-color: color-mix(in srgb, var(--nh-success) 26%, transparent);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-badge-danger {\n  background: color-mix(in srgb, var(--nh-danger) 14%, transparent);\n  color: var(--nh-danger);\n  border-color: color-mix(in srgb, var(--nh-danger) 26%, transparent);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-badge-trigger-run {\n  background: var(--nh-selected);\n  color: var(--nh-primary);\n  border-color: transparent;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-badge-vault {\n  background: var(--nh-muted);\n  color: var(--nh-muted-fg);\n  border-color: var(--nh-border);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-btn-danger-ghost {\n  color: var(--nh-danger);\n  border-color: color-mix(in srgb, var(--nh-danger) 28%, transparent);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-btn-danger-ghost:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--nh-danger) 10%, transparent);\n  color: var(--nh-danger);\n}\n\n/* \u2500\u2500 Delivery History Table \u2500\u2500 */\n[data-plugin-id='community.notify-hub'] .nh-table-wrap {\n  overflow-x: auto;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-table th {\n  text-align: left;\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--nh-muted-fg);\n  padding: 6px 8px;\n  border-bottom: 1px solid var(--nh-border);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-table td {\n  padding: 7px 8px;\n  border-bottom: 1px solid color-mix(in srgb, var(--nh-border) 60%, transparent);\n  vertical-align: middle;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-table tr:last-child td {\n  border-bottom: none;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-col-right {\n  text-align: right;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-cell-time,\n[data-plugin-id='community.notify-hub'] .nh-cell-latency {\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-cell-channel {\n  font-weight: 500;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-cell-provider {\n  font-size: 11px;\n  color: var(--nh-muted-fg);\n}\n\n[data-plugin-id='community.notify-hub'] .nh-cell-error {\n  font-size: 11px;\n  color: var(--nh-danger);\n  margin-top: 2px;\n  max-width: 280px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.notify-hub'] .nh-spin {\n  animation: nh-spin 900ms linear infinite;\n}\n\n@keyframes nh-spin {\n  from {\n    transform: rotate(0deg);\n  }\n  to {\n    transform: rotate(360deg);\n  }\n}\n";

// examples/plugins/notify-hub/src/client/index.tsx
import { jsx as jsx5 } from "react/jsx-runtime";
function injectStyles() {
  if (typeof document === "undefined") return () => {
  };
  const attr = "data-atelier-plugin";
  const selector = `style[${attr}="${PLUGIN_ID}"]`;
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement("style");
    el.setAttribute(attr, PLUGIN_ID);
    el.textContent = styles_default;
    document.head.appendChild(el);
  }
  return () => {
    const existing = document.head.querySelector(selector);
    if (existing) existing.remove();
  };
}
var cleanupStyles = null;
function activate(sdk) {
  cleanupStyles = injectStyles();
  const HostButton = sdk.ui.components.Button;
  const HostBadge = sdk.ui.components.Badge;
  const HostInput = sdk.ui.components.Input;
  const HostSwitch = sdk.ui.components.Switch;
  const configClient = createNotifyConfigClient(sdk);
  const openConsoleSurface = () => {
    sdk.ui.openSurface({
      surfaceId: "notify-console",
      resourceKey: "notify-console",
      title: "Notify Hub"
    });
  };
  sdk.ui.registerSlot({
    id: "notify-status",
    slot: "status-bar",
    order: 40,
    render: (props) => /* @__PURE__ */ jsx5(
      NotifyStatusItem,
      {
        ...props,
        sdk,
        configClient,
        onOpenConsole: openConsoleSurface
      }
    )
  });
  sdk.ui.registerSurface({
    id: "notify-console",
    title: "Notify Hub",
    singleton: true,
    render: (props) => /* @__PURE__ */ jsx5(
      NotifyConsoleSurface,
      {
        ...props,
        sdk,
        configClient,
        HostButton,
        HostBadge,
        HostInput,
        HostSwitch
      }
    )
  });
  sdk.ui.registerCommand({
    id: "open-hub",
    title: "Notify Hub: Configure Webhooks & Notifications",
    run: () => openConsoleSurface()
  });
}
function deactivate() {
  cleanupStyles?.();
  cleanupStyles = null;
}
export {
  activate,
  deactivate
};
