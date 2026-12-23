// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/agent-guard/src/client/index.tsx
import { useEffect as useEffect2, useState as useState2 } from "react";

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/createLucideIcon.mjs
import { forwardRef as forwardRef2, createElement as createElement3 } from "react";

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/utils/toKebabCase.mjs
var toKebabCase = (string) => string?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/utils/toLucideIconData.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/utils/toCamelCase.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/utils/toPascalCase.mjs
var toPascalCase = (string) => {
  const camelCase = toCamelCase(string);
  return camelCase.charAt(0).toUpperCase() + camelCase.slice(1);
};

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/Icon.mjs
import { forwardRef, createElement as createElement2 } from "react";

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/utils/mergeClasses.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/build/defaultAttributes.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconNode.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconForReact.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/shared/src/utils/hasA11yProp.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/context.mjs
import { createContext, useContext, useMemo, createElement } from "react";
var LucideContext = createContext({});
var useLucideContext = () => useContext(LucideContext);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/Icon.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/createLucideIcon.mjs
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

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/eye.mjs
var __iconData = {
  name: "eye",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
        key: "1nclc0"
      }
    ],
    ["circle", { cx: "12", cy: "12", r: "3", key: "1v7zrd" }]
  ]
};
__iconData.node;
var Eye = createLucideIcon(__iconData);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/lock.mjs
var __iconData2 = {
  name: "lock",
  size: 24,
  node: [
    ["rect", { width: "18", height: "11", x: "3", y: "11", rx: "2", ry: "2", key: "1w4ew1" }],
    ["path", { d: "M7 11V7a5 5 0 0 1 10 0v4", key: "fwvmzm" }]
  ]
};
__iconData2.node;
var Lock = createLucideIcon(__iconData2);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/plus.mjs
var __iconData3 = {
  name: "plus",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "M12 5v14", key: "s699le" }]
  ]
};
__iconData3.node;
var Plus = createLucideIcon(__iconData3);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData4 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData4.node;
var RefreshCw = createLucideIcon(__iconData4);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/shield-check.mjs
var __iconData5 = {
  name: "shield-check",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
        key: "oel41y"
      }
    ],
    ["path", { d: "m9 12 2 2 4-4", key: "dzmm74" }]
  ]
};
__iconData5.node;
var ShieldCheck = createLucideIcon(__iconData5);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/shield-exclamation-point.mjs
var __iconData6 = {
  name: "shield-exclamation-point",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
        key: "oel41y"
      }
    ],
    ["path", { d: "M12 8v4", key: "1got3b" }],
    ["path", { d: "M12 16h.01", key: "1drbdi" }]
  ],
  aliases: ["shield-alert"]
};
__iconData6.node;
var ShieldExclamationPoint = createLucideIcon(__iconData6);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/terminal.mjs
var __iconData7 = {
  name: "terminal",
  size: 24,
  node: [
    ["path", { d: "M12 19h8", key: "baeox8" }],
    ["path", { d: "m4 17 6-6-6-6", key: "1yngyt" }]
  ]
};
__iconData7.node;
var Terminal = createLucideIcon(__iconData7);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/trash.mjs
var __iconData8 = {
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
__iconData8.node;
var Trash = createLucideIcon(__iconData8);

// ../../home/lambert/lambert-workspace/atelier-handoff/node_modules/lucide-react/dist/esm/icons/x.mjs
var __iconData9 = {
  name: "x",
  size: 24,
  node: [
    ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
    ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
  ]
};
__iconData9.node;
var X = createLucideIcon(__iconData9);

// examples/plugins/agent-guard/src/client/styles.css
var styles_default = '[data-plugin-id="community.agent-guard"] {\n  --ag-radius: var(--radius-sm, 6px);\n  --ag-bg: var(--ui-background);\n  --ag-fg: var(--ui-foreground);\n  --ag-card: var(--ui-card, var(--ui-background));\n  --ag-muted: var(--ui-muted);\n  --ag-muted-fg: var(--ui-muted-foreground);\n  --ag-accent: var(--ui-accent);\n  --ag-selected: var(--ui-selected);\n  --ag-primary: var(--ui-primary);\n  --ag-primary-fg: var(--ui-primary-foreground);\n  --ag-border: var(--ui-border);\n  --ag-success: var(--ui-success);\n  --ag-warning: var(--ui-warning);\n  --ag-destructive: var(--ui-destructive);\n  --ag-info: var(--ui-info);\n  --ag-font-body: var(--font-body, system-ui, -apple-system, sans-serif);\n  --ag-font-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n\n  color: var(--ag-fg);\n  font-family: var(--ag-font-body);\n}\n\n/* \u2500\u2500 Slot Controls \u2500\u2500 */\n[data-plugin-id="community.agent-guard"].ag-slot-row {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-pill-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  height: 24px;\n  padding: 0 8px;\n  border-radius: 999px;\n  border: 1px solid var(--ag-border);\n  background: var(--ag-card);\n  color: var(--ag-fg);\n  font-size: 11px;\n  font-weight: 500;\n  line-height: 1;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-pill-btn[data-mode="strict"] {\n  color: var(--ag-destructive);\n  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-pill-btn[data-mode="standard"] {\n  color: var(--ag-success);\n  background: color-mix(in srgb, var(--ag-success) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-pill-btn[data-mode="observe"] {\n  color: var(--ag-warning);\n  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-pill-btn:hover {\n  filter: brightness(0.96);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 2px 6px;\n  border: 1px solid transparent;\n  border-radius: var(--ag-radius);\n  background: transparent;\n  color: inherit;\n  font-size: 11px;\n  line-height: 1.4;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: background-color 120ms ease, color 120ms ease;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-btn:hover {\n  background: var(--ag-accent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-label {\n  font-weight: 500;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-sep {\n  color: var(--ag-muted-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-count {\n  font-family: var(--ag-font-mono);\n  color: var(--ag-muted-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-count[data-alert="true"] {\n  color: var(--ag-destructive);\n  font-weight: 600;\n}\n\n/* \u2500\u2500 Tone Helpers \u2500\u2500 */\n[data-plugin-id="community.agent-guard"] .ag-tone-strict {\n  color: var(--ag-destructive);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-tone-standard {\n  color: var(--ag-success);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-tone-observe {\n  color: var(--ag-warning);\n}\n\n/* \u2500\u2500 Console Surface Layout \u2500\u2500 */\n[data-plugin-id="community.agent-guard"].ag-console {\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 0;\n  background: var(--ag-bg);\n  overflow: hidden;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 10px;\n  padding: 12px 16px;\n  border-bottom: 1px solid var(--ag-border);\n  background: var(--ag-sidebar, var(--ag-muted));\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-left {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  min-width: 0;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-icon {\n  width: 30px;\n  height: 30px;\n  border-radius: 8px;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  flex-shrink: 0;\n  border: 1px solid var(--ag-border);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-icon[data-mode="strict"] {\n  color: var(--ag-destructive);\n  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-icon[data-mode="standard"] {\n  color: var(--ag-success);\n  background: color-mix(in srgb, var(--ag-success) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-icon[data-mode="observe"] {\n  color: var(--ag-warning);\n  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-title-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-title {\n  font-size: 14px;\n  font-weight: 600;\n  color: var(--ag-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-stats {\n  font-size: 11px;\n  color: var(--ag-muted-fg);\n  margin-top: 1px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-header-actions {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-error-banner {\n  padding: 8px 16px;\n  font-size: 12px;\n  color: var(--ag-destructive);\n  background: color-mix(in srgb, var(--ag-destructive) 10%, transparent);\n  border-bottom: 1px solid color-mix(in srgb, var(--ag-destructive) 25%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-body {\n  flex: 1;\n  min-height: 0;\n  overflow-y: auto;\n  padding: 16px;\n  display: flex;\n  flex-direction: column;\n  gap: 16px;\n}\n\n/* \u2500\u2500 Segmented Controls \u2500\u2500 */\n[data-plugin-id="community.agent-guard"] .ag-segmented {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 2px;\n  border-radius: 7px;\n  background: var(--ag-muted);\n  border: 1px solid var(--ag-border);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-seg-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--ag-muted-fg);\n  border-radius: calc(var(--ag-radius) - 1px);\n  padding: 4px 9px;\n  font-size: 11.5px;\n  font-weight: 500;\n  line-height: 1.35;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-seg-btn:hover {\n  background: var(--ag-accent);\n  color: var(--ag-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-seg-btn[data-active="true"] {\n  background: var(--ag-selected);\n  color: var(--ag-fg);\n  border-color: color-mix(in srgb, var(--ag-primary) 28%, transparent);\n  font-weight: 600;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-seg-btn[data-active="true"][data-mode="strict"] {\n  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);\n  color: var(--ag-destructive);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-seg-btn[data-active="true"][data-mode="standard"] {\n  background: color-mix(in srgb, var(--ag-success) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);\n  color: var(--ag-success);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-seg-btn[data-active="true"][data-mode="observe"] {\n  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);\n  color: var(--ag-warning);\n}\n\n/* \u2500\u2500 Cards & Sections \u2500\u2500 */\n[data-plugin-id="community.agent-guard"] .ag-card {\n  border: 1px solid var(--ag-border);\n  border-radius: 8px;\n  background: var(--ag-card);\n  padding: 12px 14px;\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-card-flush {\n  padding: 0;\n  gap: 0;\n  overflow: hidden;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-mode-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 10px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-section-title {\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--ag-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-section-desc {\n  font-size: 11.5px;\n  color: var(--ag-muted-fg);\n  margin-top: 2px;\n  line-height: 1.45;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rules-section {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rules-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-eyebrow {\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--ag-muted-fg);\n  text-transform: uppercase;\n  letter-spacing: 0.04em;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rules-hint {\n  font-size: 11px;\n  color: var(--ag-muted-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rules-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));\n  gap: 10px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-card {\n  gap: 8px;\n  transition: opacity 120ms ease;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-card[data-inactive="true"] {\n  opacity: 0.65;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-top {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 10px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-meta {\n  min-width: 0;\n  flex: 1;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-title-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-title {\n  font-size: 12.5px;\n  font-weight: 600;\n  color: var(--ag-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-desc {\n  font-size: 11.5px;\n  color: var(--ag-muted-fg);\n  margin-top: 4px;\n  line-height: 1.45;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-footer {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding-top: 6px;\n  border-top: 1px solid var(--ag-border);\n  font-size: 11px;\n  font-family: var(--ag-font-mono);\n  color: var(--ag-muted-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-pattern {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-id {\n  flex-shrink: 0;\n  opacity: 0.8;\n}\n\n/* \u2500\u2500 Badges \u2500\u2500 */\n[data-plugin-id="community.agent-guard"] .ag-mode-badge[data-mode="strict"] {\n  color: var(--ag-destructive);\n  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-destructive) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-mode-badge[data-mode="standard"] {\n  color: var(--ag-success);\n  background: color-mix(in srgb, var(--ag-success) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-success) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-mode-badge[data-mode="observe"] {\n  color: var(--ag-warning);\n  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);\n  border-color: color-mix(in srgb, var(--ag-warning) 30%, transparent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-severity-badge[data-severity="critical"] {\n  color: var(--ag-destructive);\n  background: color-mix(in srgb, var(--ag-destructive) 12%, transparent);\n  border-color: transparent;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-severity-badge[data-severity="high"] {\n  color: var(--ag-warning);\n  background: color-mix(in srgb, var(--ag-warning) 12%, transparent);\n  border-color: transparent;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-severity-badge[data-severity="medium"],\n[data-plugin-id="community.agent-guard"] .ag-severity-badge[data-severity="low"] {\n  color: var(--ag-info);\n  background: color-mix(in srgb, var(--ag-info) 12%, transparent);\n  border-color: transparent;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-count-pill {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  border-radius: 999px;\n  padding: 0 5px;\n  font-size: 10px;\n  font-weight: 600;\n  line-height: 1.5;\n  background: var(--ag-accent);\n  color: var(--ag-muted-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-count-pill[data-alert="true"] {\n  background: color-mix(in srgb, var(--ag-destructive) 14%, transparent);\n  color: var(--ag-destructive);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-badge[data-status="blocked"] {\n  color: var(--ag-destructive);\n  background: color-mix(in srgb, var(--ag-destructive) 14%, transparent);\n  border-color: transparent;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-badge[data-status="observed"] {\n  color: var(--ag-warning);\n  background: color-mix(in srgb, var(--ag-warning) 14%, transparent);\n  border-color: transparent;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-status-badge[data-status="allowed"] {\n  color: var(--ag-success);\n  background: color-mix(in srgb, var(--ag-success) 14%, transparent);\n  border-color: transparent;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-rule-chip {\n  font-family: var(--ag-font-mono);\n  margin-right: 6px;\n}\n\n/* \u2500\u2500 Custom Protected Paths \u2500\u2500 */\n[data-plugin-id="community.agent-guard"] .ag-path-form {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-path-input {\n  flex: 1;\n  min-width: 0;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-path-empty {\n  font-size: 11.5px;\n  color: var(--ag-muted-fg);\n  padding: 2px 0;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-path-list {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-path-tag {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  padding: 3px 6px 3px 8px;\n  border-radius: var(--ag-radius);\n  border: 1px solid var(--ag-border);\n  background: var(--ag-muted);\n  color: var(--ag-fg);\n  font-size: 11.5px;\n  font-family: var(--ag-font-mono);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-path-remove {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 16px;\n  height: 16px;\n  padding: 0;\n  border: none;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--ag-muted-fg);\n  cursor: pointer;\n  transition: background-color 120ms ease, color 120ms ease;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-path-remove:hover {\n  background: var(--ag-accent);\n  color: var(--ag-fg);\n}\n\n/* \u2500\u2500 Audit Log \u2500\u2500 */\n[data-plugin-id="community.agent-guard"] .ag-audit-section {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  min-height: 0;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-audit-toolbar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 8px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-audit-empty {\n  padding: 32px 16px;\n  text-align: center;\n  color: var(--ag-muted-fg);\n  font-size: 12px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-table-scroll {\n  overflow-x: auto;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 12px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-table th {\n  text-align: left;\n  font-size: 10px;\n  font-weight: 600;\n  text-transform: uppercase;\n  letter-spacing: 0.04em;\n  color: var(--ag-muted-fg);\n  padding: 8px 10px;\n  border-bottom: 1px solid var(--ag-border);\n  background: var(--ag-muted);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-table td {\n  padding: 8px 10px;\n  border-bottom: 1px solid var(--ag-border);\n  vertical-align: top;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-table tr:last-child td {\n  border-bottom: none;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-table tbody tr:hover {\n  background: var(--ag-accent);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-col-time {\n  width: 92px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-col-tool {\n  width: 160px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-col-status {\n  width: 96px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-cell-time {\n  font-family: var(--ag-font-mono);\n  font-size: 11px;\n  color: var(--ag-muted-fg);\n  white-space: nowrap;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-tool-name {\n  font-family: var(--ag-font-mono);\n  font-weight: 600;\n  font-size: 11.5px;\n  color: var(--ag-fg);\n}\n\n[data-plugin-id="community.agent-guard"] .ag-tool-preview {\n  font-size: 10.5px;\n  color: var(--ag-muted-fg);\n  max-width: 220px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  margin-top: 2px;\n}\n\n[data-plugin-id="community.agent-guard"] .ag-reason-text {\n  font-size: 12px;\n  color: var(--ag-fg);\n}\n';

// examples/plugins/agent-guard/src/client/AuditConsoleSurface.tsx
import { useCallback, useEffect, useMemo as useMemo2, useState } from "react";

// examples/plugins/agent-guard/src/client/types.ts
var PLUGIN_ID = "community.agent-guard";
var STYLE_ATTR = "data-atelier-plugin";
var STORAGE_KEY = "guard-policy";
var MODE_ORDER = ["standard", "strict", "observe"];
var CONSOLE_MODE_ORDER = ["strict", "standard", "observe"];
var MODE_META = {
  strict: {
    label: "Strict",
    shortLabel: "Strict",
    description: "Enforces all standard rules plus strict shell rules (blocks curl|sh pipes and chmod 777)."
  },
  standard: {
    label: "Standard",
    shortLabel: "Standard",
    description: "Blocks destructive deletes, git force pushes, hard resets, secret file writes, and custom protected paths."
  },
  observe: {
    label: "Observe",
    shortLabel: "Observe",
    description: "Audit-only mode: allows all tool calls while logging what would have been blocked."
  }
};
function isGuardMode(value) {
  return value === "strict" || value === "standard" || value === "observe";
}
function formatAuditTime(iso) {
  if (!iso) return "\u2014";
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return String(iso);
  }
}

// examples/plugins/agent-guard/src/client/AuditConsoleSurface.tsx
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
function ModeIcon({
  mode,
  size = 13,
  className
}) {
  if (mode === "strict") return /* @__PURE__ */ jsx(ShieldExclamationPoint, { size, className, "aria-hidden": "true" });
  if (mode === "observe") return /* @__PURE__ */ jsx(Eye, { size, className, "aria-hidden": "true" });
  return /* @__PURE__ */ jsx(ShieldCheck, { size, className, "aria-hidden": "true" });
}
function AuditConsoleSurface({
  sdk,
  snap,
  actions,
  refreshSeq
}) {
  const [activeTab, setActiveTab] = useState("policy");
  const [auditFilter, setAuditFilter] = useState("all");
  const [newPath, setNewPath] = useState("");
  const HostButton = sdk.ui.components.Button;
  const HostBadge = sdk.ui.components.Badge;
  const HostInput = sdk.ui.components.Input;
  const HostSwitch = sdk.ui.components.Switch;
  useEffect(() => {
    void actions.refreshFromWorker();
  }, [actions, refreshSeq]);
  const meta = MODE_META[snap.mode] ?? MODE_META.standard;
  const filteredAudit = useMemo2(() => {
    if (auditFilter === "blocked") {
      return snap.auditEntries.filter((entry) => entry.status === "blocked");
    }
    if (auditFilter === "allowed") {
      return snap.auditEntries.filter((entry) => entry.status === "allowed");
    }
    return snap.auditEntries;
  }, [snap.auditEntries, auditFilter]);
  const blockedTotal = useMemo2(
    () => snap.auditEntries.filter((entry) => entry.status === "blocked").length,
    [snap.auditEntries]
  );
  const allowedTotal = useMemo2(
    () => snap.auditEntries.filter((entry) => entry.status === "allowed").length,
    [snap.auditEntries]
  );
  const handleAddPath = useCallback(
    (event) => {
      event?.preventDefault();
      const trimmed = newPath.trim();
      if (!trimmed) return;
      if (snap.customBlockedPaths.includes(trimmed)) {
        setNewPath("");
        return;
      }
      void actions.setCustomPaths([...snap.customBlockedPaths, trimmed]);
      setNewPath("");
    },
    [actions, newPath, snap.customBlockedPaths]
  );
  const handleRemovePath = useCallback(
    (target) => {
      void actions.setCustomPaths(snap.customBlockedPaths.filter((p) => p !== target));
    },
    [actions, snap.customBlockedPaths]
  );
  const filterItems = [
    { key: "all", label: `All (${snap.auditEntries.length})` },
    { key: "blocked", label: `Blocked (${blockedTotal})` },
    { key: "allowed", label: `Allowed (${allowedTotal})` }
  ];
  return /* @__PURE__ */ jsxs("div", { "data-plugin-id": PLUGIN_ID, className: "ag-console", children: [
    /* @__PURE__ */ jsxs("div", { className: "ag-header", children: [
      /* @__PURE__ */ jsxs("div", { className: "ag-header-left", children: [
        /* @__PURE__ */ jsx("div", { className: "ag-header-icon", "data-mode": snap.mode, children: /* @__PURE__ */ jsx(ModeIcon, { mode: snap.mode, size: 16 }) }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsxs("div", { className: "ag-header-title-row", children: [
            /* @__PURE__ */ jsx("span", { className: "ag-header-title", children: "Agent Guard Console" }),
            /* @__PURE__ */ jsx(HostBadge, { variant: "outline", className: "ag-mode-badge", ...{ "data-mode": snap.mode }, children: meta.label })
          ] }),
          /* @__PURE__ */ jsx("div", { className: "ag-header-stats", children: `${snap.stats.totalChecks} checked \xB7 ${snap.stats.blockedCount} blocked \xB7 ${snap.stats.allowedCount} allowed \xB7 ${snap.stats.runsCompleted} run(s)` })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ag-header-actions", children: [
        /* @__PURE__ */ jsxs("div", { className: "ag-segmented", children: [
          /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: "ag-seg-btn",
              "data-active": activeTab === "policy",
              onClick: () => setActiveTab("policy"),
              children: [
                /* @__PURE__ */ jsx(Lock, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx("span", { children: "Policy & Rules" })
              ]
            }
          ),
          /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: "ag-seg-btn",
              "data-active": activeTab === "audit",
              onClick: () => setActiveTab("audit"),
              children: [
                /* @__PURE__ */ jsx(Terminal, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx("span", { children: "Audit Log" }),
                snap.auditEntries.length > 0 && /* @__PURE__ */ jsx("span", { className: "ag-count-pill", "data-alert": blockedTotal > 0, children: snap.auditEntries.length })
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsx(
          HostButton,
          {
            type: "button",
            variant: "ghost",
            size: "icon-xs",
            title: "Refresh from worker",
            "aria-label": "Refresh from worker",
            onClick: () => void actions.refreshFromWorker(),
            children: /* @__PURE__ */ jsx(RefreshCw, { size: 13, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    snap.error && /* @__PURE__ */ jsx("div", { className: "ag-error-banner", children: snap.error }),
    /* @__PURE__ */ jsx("div", { className: "ag-body", children: activeTab === "policy" ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx("div", { className: "ag-card", children: /* @__PURE__ */ jsxs("div", { className: "ag-mode-row", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("div", { className: "ag-section-title", children: "Enforcement Mode" }),
          /* @__PURE__ */ jsx("div", { className: "ag-section-desc", children: meta.description })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "ag-segmented", children: CONSOLE_MODE_ORDER.map((modeKey) => {
          const m = MODE_META[modeKey];
          const isCurrent = snap.mode === modeKey;
          return /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              className: "ag-seg-btn",
              "data-active": isCurrent,
              "data-mode": modeKey,
              onClick: () => void actions.setMode(modeKey, true),
              children: [
                /* @__PURE__ */ jsx(ModeIcon, { mode: modeKey, size: 12 }),
                /* @__PURE__ */ jsx("span", { children: m.label })
              ]
            },
            modeKey
          );
        }) })
      ] }) }),
      /* @__PURE__ */ jsxs("div", { className: "ag-rules-section", children: [
        /* @__PURE__ */ jsxs("div", { className: "ag-rules-header", children: [
          /* @__PURE__ */ jsx("span", { className: "ag-eyebrow", children: "Built-in Protection Rules" }),
          /* @__PURE__ */ jsx("span", { className: "ag-rules-hint", children: "Evaluated on fail-closed beforeToolCall hook" })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "ag-rules-grid", children: snap.rules.map((rule) => {
          const inactiveInMode = rule.strictOnly && snap.mode !== "strict";
          const severityKey = rule.severity === "critical" || rule.severity === "high" ? rule.severity : "medium";
          return /* @__PURE__ */ jsxs(
            "div",
            {
              className: "ag-card ag-rule-card",
              "data-inactive": !rule.enabled || inactiveInMode,
              children: [
                /* @__PURE__ */ jsxs("div", { className: "ag-rule-top", children: [
                  /* @__PURE__ */ jsxs("div", { className: "ag-rule-meta", children: [
                    /* @__PURE__ */ jsxs("div", { className: "ag-rule-title-row", children: [
                      /* @__PURE__ */ jsx("span", { className: "ag-rule-title", children: rule.title }),
                      /* @__PURE__ */ jsx(
                        HostBadge,
                        {
                          variant: "secondary",
                          className: "ag-severity-badge",
                          ...{ "data-severity": severityKey },
                          children: rule.severity
                        }
                      ),
                      rule.strictOnly && /* @__PURE__ */ jsx(HostBadge, { variant: "outline", children: "Strict only" })
                    ] }),
                    /* @__PURE__ */ jsx("div", { className: "ag-rule-desc", children: rule.description })
                  ] }),
                  /* @__PURE__ */ jsx(
                    HostSwitch,
                    {
                      checked: Boolean(rule.enabled),
                      "aria-label": `Toggle ${rule.title}`,
                      onCheckedChange: (checked) => void actions.toggleRule(rule.id, checked)
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs("div", { className: "ag-rule-footer", children: [
                  /* @__PURE__ */ jsx("span", { className: "ag-rule-pattern", children: rule.patternSummary }),
                  /* @__PURE__ */ jsx("span", { className: "ag-rule-id", children: rule.id })
                ] })
              ]
            },
            rule.id
          );
        }) })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ag-card", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("div", { className: "ag-section-title", children: "Custom Protected Paths" }),
          /* @__PURE__ */ jsx("div", { className: "ag-section-desc", children: "Add file paths, directory prefixes, or glob patterns (e.g. secrets/, *.prod.json, infra/terraform.tfstate) to block writes and shell mutations." })
        ] }),
        /* @__PURE__ */ jsxs("form", { className: "ag-path-form", onSubmit: handleAddPath, children: [
          /* @__PURE__ */ jsx(
            HostInput,
            {
              type: "text",
              className: "ag-path-input",
              value: newPath,
              "aria-label": "Custom protected path pattern",
              onChange: (e) => setNewPath(e.target.value),
              placeholder: "e.g. secrets/, *.prod.json, config/keys/*"
            }
          ),
          /* @__PURE__ */ jsxs(HostButton, { type: "submit", size: "sm", disabled: !newPath.trim(), children: [
            /* @__PURE__ */ jsx(Plus, { size: 13, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx("span", { children: "Add" })
          ] })
        ] }),
        snap.customBlockedPaths.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ag-path-empty", children: "No custom protected paths configured yet." }) : /* @__PURE__ */ jsx("div", { className: "ag-path-list", children: snap.customBlockedPaths.map((pattern) => /* @__PURE__ */ jsxs("span", { className: "ag-path-tag", children: [
          /* @__PURE__ */ jsx(Lock, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx("span", { children: pattern }),
          /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "ag-path-remove",
              title: `Remove ${pattern}`,
              "aria-label": `Remove ${pattern}`,
              onClick: () => handleRemovePath(pattern),
              children: /* @__PURE__ */ jsx(X, { size: 11, "aria-hidden": "true" })
            }
          )
        ] }, pattern)) })
      ] })
    ] }) : /* @__PURE__ */ jsxs("div", { className: "ag-audit-section", children: [
      /* @__PURE__ */ jsxs("div", { className: "ag-audit-toolbar", children: [
        /* @__PURE__ */ jsx("div", { className: "ag-segmented", children: filterItems.map((item) => /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ag-seg-btn",
            "data-active": auditFilter === item.key,
            onClick: () => setAuditFilter(item.key),
            children: item.label
          },
          item.key
        )) }),
        /* @__PURE__ */ jsxs(
          HostButton,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            onClick: () => void actions.clearAudit(),
            disabled: snap.auditEntries.length === 0,
            children: [
              /* @__PURE__ */ jsx(Trash, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx("span", { children: "Clear Log" })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsx("div", { className: "ag-card ag-card-flush", children: filteredAudit.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ag-audit-empty", children: snap.auditEntries.length === 0 ? "No tool calls audited yet. Events appear here in real time as agents run." : "No audit entries match the selected filter." }) : /* @__PURE__ */ jsx("div", { className: "ag-table-scroll", children: /* @__PURE__ */ jsxs("table", { className: "ag-table", children: [
        /* @__PURE__ */ jsx("thead", { children: /* @__PURE__ */ jsxs("tr", { children: [
          /* @__PURE__ */ jsx("th", { className: "ag-col-time", children: "Time" }),
          /* @__PURE__ */ jsx("th", { className: "ag-col-tool", children: "Tool" }),
          /* @__PURE__ */ jsx("th", { children: "Rule / Reason" }),
          /* @__PURE__ */ jsx("th", { className: "ag-col-status", children: "Status" })
        ] }) }),
        /* @__PURE__ */ jsx("tbody", { children: filteredAudit.map((entry) => {
          const isBlocked = entry.status === "blocked";
          const isObservedMatch = !isBlocked && Boolean(entry.observedMatch);
          const statusKey = isBlocked ? "blocked" : isObservedMatch ? "observed" : "allowed";
          const statusLabel = isBlocked ? "Blocked" : isObservedMatch ? "Observed" : "Allowed";
          return /* @__PURE__ */ jsxs("tr", { children: [
            /* @__PURE__ */ jsx("td", { className: "ag-cell-time", children: formatAuditTime(entry.timestamp) }),
            /* @__PURE__ */ jsxs("td", { children: [
              /* @__PURE__ */ jsx("div", { className: "ag-tool-name", children: entry.toolName }),
              entry.targetPreview && /* @__PURE__ */ jsx("div", { className: "ag-tool-preview", title: entry.targetPreview, children: entry.targetPreview })
            ] }),
            /* @__PURE__ */ jsxs("td", { children: [
              entry.ruleId && /* @__PURE__ */ jsx(HostBadge, { variant: "outline", className: "ag-rule-chip", children: entry.ruleId }),
              /* @__PURE__ */ jsx("span", { className: "ag-reason-text", children: entry.reason || "\u2014" })
            ] }),
            /* @__PURE__ */ jsx("td", { children: /* @__PURE__ */ jsx(
              HostBadge,
              {
                variant: "secondary",
                className: "ag-status-badge",
                ...{ "data-status": statusKey },
                children: statusLabel
              }
            ) })
          ] }, entry.id);
        }) })
      ] }) }) })
    ] }) })
  ] });
}

// examples/plugins/agent-guard/src/client/index.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function injectStyles() {
  if (typeof document === "undefined") return () => {
  };
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector(selector);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = styles_default;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector(selector);
    existing?.remove();
  };
}
var cleanupStyles = null;
var cleanupDisposables = [];
function activate(sdk) {
  cleanupStyles = injectStyles();
  cleanupDisposables = [];
  const listeners = /* @__PURE__ */ new Set();
  const store = {
    mode: "standard",
    rules: [],
    customBlockedPaths: [],
    stats: {
      totalChecks: 0,
      blockedCount: 0,
      allowedCount: 0,
      observedCount: 0,
      afterToolCount: 0,
      runsCompleted: 0,
      lastEventAt: null
    },
    auditEntries: [],
    loading: true,
    error: ""
  };
  function createSnapshot() {
    return {
      mode: store.mode,
      rules: store.rules,
      customBlockedPaths: store.customBlockedPaths,
      stats: { ...store.stats },
      auditEntries: store.auditEntries,
      loading: store.loading,
      error: store.error
    };
  }
  function notify() {
    const snapshot = createSnapshot();
    for (const fn of listeners) fn(snapshot);
  }
  function scopeKey(projectId) {
    return projectId ? `project:${projectId}` : "global";
  }
  function applyPolicySnapshot(policy) {
    if (!policy || typeof policy !== "object") return;
    if (isGuardMode(policy.mode)) {
      store.mode = policy.mode;
    }
    if (Array.isArray(policy.rules)) {
      store.rules = policy.rules;
    }
    if (Array.isArray(policy.customBlockedPaths)) {
      store.customBlockedPaths = policy.customBlockedPaths;
    }
    if (policy.stats && typeof policy.stats === "object") {
      store.stats = { ...store.stats, ...policy.stats };
    }
  }
  async function persistPolicy(projectId) {
    const scope = scopeKey(projectId ?? sdk.context.getActiveProjectId());
    const ruleStates = {};
    for (const rule of store.rules) {
      if (rule?.id) ruleStates[rule.id] = Boolean(rule.enabled);
    }
    try {
      await sdk.storage.put(
        STORAGE_KEY,
        {
          mode: store.mode,
          ruleStates,
          customBlockedPaths: store.customBlockedPaths
        },
        scope
      );
    } catch {
    }
  }
  async function refreshFromWorker(projectId) {
    const pid = projectId ?? sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : void 0;
    try {
      const [policy, audit] = await Promise.all([
        sdk.worker.call("policy.get", {}, callOpts),
        sdk.worker.call("audit.list", { filter: "all", limit: 200 }, callOpts)
      ]);
      applyPolicySnapshot(policy);
      if (Array.isArray(audit?.entries)) {
        store.auditEntries = audit.entries;
      }
      if (audit?.stats && typeof audit.stats === "object") {
        store.stats = { ...store.stats, ...audit.stats };
      }
      store.error = "";
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
    } finally {
      store.loading = false;
      notify();
    }
  }
  async function hydrateAndSync(projectId) {
    const pid = projectId ?? sdk.context.getActiveProjectId();
    const scope = scopeKey(pid);
    const callOpts = pid ? { projectId: pid } : void 0;
    try {
      const saved = await sdk.storage.get(STORAGE_KEY, scope);
      const val = saved?.value && typeof saved.value === "object" ? saved.value : null;
      if (val) {
        if (isGuardMode(val.mode)) {
          await sdk.worker.call("policy.setMode", { mode: val.mode }, callOpts);
        }
        if (val.ruleStates && typeof val.ruleStates === "object") {
          for (const [ruleId, enabled] of Object.entries(val.ruleStates)) {
            if (typeof enabled === "boolean") {
              try {
                await sdk.worker.call("policy.toggleRule", { ruleId, enabled }, callOpts);
              } catch {
              }
            }
          }
        }
        if (Array.isArray(val.customBlockedPaths)) {
          await sdk.worker.call(
            "policy.setCustomPaths",
            { paths: val.customBlockedPaths.filter((p) => typeof p === "string") },
            callOpts
          );
        }
      }
    } catch {
    }
    await refreshFromWorker(pid);
  }
  async function setMode(nextMode, showToast = false) {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : void 0;
    try {
      const policy = await sdk.worker.call(
        "policy.setMode",
        { mode: nextMode },
        callOpts
      );
      applyPolicySnapshot(policy);
      store.error = "";
      notify();
      await persistPolicy(pid);
      if (showToast) {
        const meta = MODE_META[nextMode] ?? MODE_META.standard;
        sdk.ui.toast({
          message: `Agent Guard: ${meta.label} mode`,
          detail: meta.description,
          tone: nextMode === "strict" ? "warning" : nextMode === "observe" ? "info" : "success",
          durationMs: 2200
        });
      }
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
      sdk.ui.toast({
        message: "Failed to update Agent Guard mode",
        detail: store.error,
        tone: "error",
        durationMs: 2600
      });
    }
  }
  async function cycleMode() {
    const idx = MODE_ORDER.indexOf(store.mode);
    const nextMode = MODE_ORDER[(idx + 1) % MODE_ORDER.length] ?? "standard";
    await setMode(nextMode, true);
  }
  async function toggleRule(ruleId, enabled) {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : void 0;
    try {
      const policy = await sdk.worker.call(
        "policy.toggleRule",
        { ruleId, enabled },
        callOpts
      );
      applyPolicySnapshot(policy);
      store.error = "";
      notify();
      await persistPolicy(pid);
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  }
  async function setCustomPaths(paths) {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : void 0;
    try {
      const policy = await sdk.worker.call(
        "policy.setCustomPaths",
        { paths },
        callOpts
      );
      applyPolicySnapshot(policy);
      store.error = "";
      notify();
      await persistPolicy(pid);
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  }
  async function clearAudit() {
    const pid = sdk.context.getActiveProjectId();
    const callOpts = pid ? { projectId: pid } : void 0;
    try {
      const res = await sdk.worker.call("audit.clear", {}, callOpts);
      store.auditEntries = [];
      if (res?.stats) store.stats = { ...store.stats, ...res.stats };
      store.error = "";
      notify();
      sdk.ui.toast({ message: "Agent Guard audit log cleared", tone: "info", durationMs: 1800 });
    } catch (err) {
      store.error = err instanceof Error ? err.message : String(err);
      notify();
    }
  }
  function openAuditConsole() {
    sdk.ui.openSurface({
      surfaceId: "audit-console",
      resourceKey: "audit-console",
      title: "Agent Guard Console"
    });
  }
  const actions = {
    refreshFromWorker,
    setMode,
    toggleRule,
    setCustomPaths,
    clearAudit
  };
  function useGuardState() {
    const [snap, setSnap] = useState2(() => createSnapshot());
    useEffect2(() => {
      listeners.add(setSnap);
      return () => {
        listeners.delete(setSnap);
      };
    }, []);
    return snap;
  }
  let unsubWorkerEvent = null;
  let active = true;
  function subscribeWorkerEvents(projectId) {
    unsubWorkerEvent?.();
    unsubWorkerEvent = null;
    const opts = projectId ? { projectId } : void 0;
    void sdk.worker.onEvent((evt) => {
      if (!active) return;
      if (evt?.event === "guard.updated") {
        void refreshFromWorker(projectId);
      }
    }, opts).then((fn) => {
      if (active) unsubWorkerEvent = fn;
      else fn?.();
    }).catch(() => void 0);
  }
  const initialProjectId = sdk.context.getActiveProjectId();
  void hydrateAndSync(initialProjectId);
  subscribeWorkerEvents(initialProjectId);
  const unsubProject = sdk.context.onActiveProjectChange((nextProjectId) => {
    void hydrateAndSync(nextProjectId);
    subscribeWorkerEvents(nextProjectId);
  });
  cleanupDisposables.push(unsubProject);
  cleanupDisposables.push(() => {
    active = false;
    unsubWorkerEvent?.();
    unsubWorkerEvent = null;
  });
  const HostButton = sdk.ui.components.Button;
  function GuardModeToggleSlot(_props) {
    const snap = useGuardState();
    const meta = MODE_META[snap.mode] ?? MODE_META.standard;
    return /* @__PURE__ */ jsxs2("div", { "data-plugin-id": PLUGIN_ID, className: "ag-slot-row", children: [
      /* @__PURE__ */ jsxs2(
        "button",
        {
          type: "button",
          className: "ag-pill-btn",
          "data-mode": snap.mode,
          onClick: () => void cycleMode(),
          title: `Agent Guard (${meta.label}) \u2014 click to cycle mode`,
          children: [
            /* @__PURE__ */ jsx2(ModeIcon, { mode: snap.mode, size: 12 }),
            /* @__PURE__ */ jsx2("span", { children: `Guard: ${meta.shortLabel}` })
          ]
        }
      ),
      /* @__PURE__ */ jsx2(
        HostButton,
        {
          type: "button",
          variant: "ghost",
          size: "icon-xs",
          onClick: openAuditConsole,
          title: "Open Agent Guard Console",
          "aria-label": "Open Agent Guard Console",
          children: /* @__PURE__ */ jsx2(Terminal, { size: 12, "aria-hidden": "true" })
        }
      )
    ] });
  }
  function GuardStatusBarSlot(_props) {
    const snap = useGuardState();
    const meta = MODE_META[snap.mode] ?? MODE_META.standard;
    const blocked = snap.stats?.blockedCount || 0;
    return /* @__PURE__ */ jsx2("div", { "data-plugin-id": PLUGIN_ID, className: "ag-slot-row", children: /* @__PURE__ */ jsxs2(
      "button",
      {
        type: "button",
        className: "ag-status-btn",
        onClick: openAuditConsole,
        title: `Agent Guard (${meta.label}) \xB7 ${blocked} blocked tool call(s). Click to open Audit Console.`,
        children: [
          blocked > 0 ? /* @__PURE__ */ jsx2(ShieldExclamationPoint, { size: 12, className: "ag-tone-strict", "aria-hidden": "true" }) : /* @__PURE__ */ jsx2(ModeIcon, { mode: snap.mode, size: 12, className: `ag-tone-${snap.mode}` }),
          /* @__PURE__ */ jsx2("span", { className: "ag-status-label", children: `Shield \xB7 ${meta.shortLabel}` }),
          /* @__PURE__ */ jsx2("span", { className: "ag-status-sep", children: "\xB7" }),
          /* @__PURE__ */ jsx2("span", { className: "ag-status-count", "data-alert": blocked > 0, children: `${blocked} blocked` })
        ]
      }
    ) });
  }
  function AuditConsoleSurfaceWrapper(props) {
    const snap = useGuardState();
    return /* @__PURE__ */ jsx2(AuditConsoleSurface, { ...props, sdk, snap, actions });
  }
  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: "guard-mode-toggle",
      slot: "composer-toolbar",
      title: "Agent Guard Mode",
      order: 10,
      render: GuardModeToggleSlot
    })
  );
  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: "guard-status",
      slot: "status-bar",
      title: "Agent Guard Status",
      order: 15,
      render: GuardStatusBarSlot
    })
  );
  cleanupDisposables.push(
    sdk.ui.registerSurface({
      id: "audit-console",
      title: "Agent Guard Console",
      icon: "wrench",
      singleton: true,
      render: AuditConsoleSurfaceWrapper
    })
  );
  cleanupDisposables.push(
    sdk.ui.registerCommand({
      id: "open-console",
      title: "Agent Guard: Open Security & Audit Console",
      run: openAuditConsole
    })
  );
}
function deactivate() {
  for (const dispose of cleanupDisposables) {
    try {
      dispose?.();
    } catch {
    }
  }
  cleanupDisposables = [];
  cleanupStyles?.();
  cleanupStyles = null;
}
export {
  activate,
  deactivate
};
