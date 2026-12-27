// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/task-runner/src/client/index.tsx
import { useState as useState4 } from "react";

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

// node_modules/lucide-react/dist/esm/icons/check.mjs
var __iconData = {
  name: "check",
  size: 24,
  node: [["path", { d: "M20 6 9 17l-5-5", key: "1gmf2c" }]]
};
__iconData.node;
var Check = createLucideIcon(__iconData);

// node_modules/lucide-react/dist/esm/icons/circle-check.mjs
var __iconData2 = {
  name: "circle-check",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "m16 9-5.5 5.5L8 12", key: "xofnsj" }]
  ],
  aliases: ["check-circle-2"]
};
__iconData2.node;
var CircleCheck = createLucideIcon(__iconData2);

// node_modules/lucide-react/dist/esm/icons/circle-x.mjs
var __iconData3 = {
  name: "circle-x",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "m15 9-6 6", key: "1uzhvr" }],
    ["path", { d: "m9 9 6 6", key: "z0biqf" }]
  ],
  aliases: ["x-circle"]
};
__iconData3.node;
var CircleX = createLucideIcon(__iconData3);

// node_modules/lucide-react/dist/esm/icons/clock.mjs
var __iconData4 = {
  name: "clock",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "M12 6v6l4 2", key: "mmk7yg" }]
  ]
};
__iconData4.node;
var Clock = createLucideIcon(__iconData4);

// node_modules/lucide-react/dist/esm/icons/copy.mjs
var __iconData5 = {
  name: "copy",
  size: 24,
  node: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2", key: "17jyea" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", key: "zix9uf" }]
  ]
};
__iconData5.node;
var Copy = createLucideIcon(__iconData5);

// node_modules/lucide-react/dist/esm/icons/loader-circle.mjs
var __iconData6 = {
  name: "loader-circle",
  size: 24,
  node: [["path", { d: "M21 12a9 9 0 1 1-6.219-8.56", key: "13zald" }]],
  aliases: ["loader-2"]
};
__iconData6.node;
var LoaderCircle = createLucideIcon(__iconData6);

// node_modules/lucide-react/dist/esm/icons/maximize-2.mjs
var __iconData7 = {
  name: "maximize-2",
  size: 24,
  node: [
    ["path", { d: "M15 3h6v6", key: "1q9fwt" }],
    ["path", { d: "m21 3-7 7", key: "1l2asr" }],
    ["path", { d: "m3 21 7-7", key: "tjx5ai" }],
    ["path", { d: "M9 21H3v-6", key: "wtvkvv" }]
  ]
};
__iconData7.node;
var Maximize2 = createLucideIcon(__iconData7);

// node_modules/lucide-react/dist/esm/icons/message-square-plus.mjs
var __iconData8 = {
  name: "message-square-plus",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z",
        key: "18887p"
      }
    ],
    ["path", { d: "M12 8v6", key: "1ib9pf" }],
    ["path", { d: "M9 11h6", key: "1fldmi" }]
  ]
};
__iconData8.node;
var MessageSquarePlus = createLucideIcon(__iconData8);

// node_modules/lucide-react/dist/esm/icons/play.mjs
var __iconData9 = {
  name: "play",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z",
        key: "10ikf1"
      }
    ]
  ]
};
__iconData9.node;
var Play = createLucideIcon(__iconData9);

// node_modules/lucide-react/dist/esm/icons/plus.mjs
var __iconData10 = {
  name: "plus",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "M12 5v14", key: "s699le" }]
  ]
};
__iconData10.node;
var Plus = createLucideIcon(__iconData10);

// node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData11 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData11.node;
var RefreshCw = createLucideIcon(__iconData11);

// node_modules/lucide-react/dist/esm/icons/square.mjs
var __iconData12 = {
  name: "square",
  size: 24,
  node: [["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }]]
};
__iconData12.node;
var Square = createLucideIcon(__iconData12);

// node_modules/lucide-react/dist/esm/icons/terminal.mjs
var __iconData13 = {
  name: "terminal",
  size: 24,
  node: [
    ["path", { d: "M12 19h8", key: "baeox8" }],
    ["path", { d: "m4 17 6-6-6-6", key: "1yngyt" }]
  ]
};
__iconData13.node;
var Terminal = createLucideIcon(__iconData13);

// node_modules/lucide-react/dist/esm/icons/x.mjs
var __iconData14 = {
  name: "x",
  size: 24,
  node: [
    ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
    ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
  ]
};
__iconData14.node;
var X = createLucideIcon(__iconData14);

// examples/plugins/task-runner/src/client/styles.css
var styles_default = "/**\n * @file examples/plugins/task-runner/src/client/styles.css\n * @implementation Task Runner \u6839\u5BB9\u5668\u3001\u72B6\u6001\u680F\u89E6\u53D1\u5668\u3001\u52A8\u6548\u4E0E\u5DE5\u4F5C\u53F0\u5E95\u90E8\u63D2\u69FD\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n[data-plugin-id='community.task-runner'].tr-scope,\n[data-plugin-id='community.task-runner'] .tr-scope {\n  color: var(--ui-foreground, #141518);\n  font-family: var(--font-body, system-ui, -apple-system, sans-serif);\n  font-size: 12px;\n  line-height: 1.4;\n}\n\n/* \u2500\u2500 Layout Containers \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-drawer-root {\n  display: flex;\n  gap: 10px;\n  height: 100%;\n  min-height: 196px;\n  min-width: 0;\n  padding: 6px 8px;\n  box-sizing: border-box;\n}\n\n[data-plugin-id='community.task-runner'] .tr-console-root {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  height: 100%;\n  min-height: 360px;\n  min-width: 0;\n  padding: 12px 14px;\n  box-sizing: border-box;\n  background: var(--ui-background, #f4f5f8);\n}\n\n[data-plugin-id='community.task-runner'] .tr-console-topbar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.task-runner'] .tr-console-split {\n  display: flex;\n  gap: 12px;\n  flex: 1;\n  min-height: 0;\n  min-width: 0;\n}\n\n[data-plugin-id='community.task-runner'] .tr-error-banner {\n  font-size: 11.5px;\n  color: var(--ui-destructive, #b91c1c);\n  background: color-mix(in srgb, var(--ui-destructive, #b91c1c) 10%, transparent);\n  border: 1px solid color-mix(in srgb, var(--ui-destructive, #b91c1c) 28%, transparent);\n  border-radius: var(--radius-sm, 6px);\n  padding: 6px 8px;\n}\n\n/* \u2500\u2500 Status Bar Trigger \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-status-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  border: none;\n  background: transparent;\n  color: var(--ui-muted-foreground, #595d66);\n  border-radius: var(--radius-sm, 6px);\n  padding: 2px 7px;\n  font-size: 11px;\n  line-height: 1.4;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 110ms ease,\n    color 110ms ease;\n}\n\n[data-plugin-id='community.task-runner'] .tr-status-btn:hover {\n  background: var(--ui-accent, #e9ebef);\n}\n\n[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='running'] {\n  color: var(--ui-info, #2563eb);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='passed'] {\n  color: var(--ui-success, #16a34a);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='failed'] {\n  color: var(--ui-destructive, #dc2626);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.task-runner'] .tr-status-btn[data-tone='stopped'] {\n  color: var(--ui-warning, #d97706);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.task-runner'] .tr-status-label {\n  max-width: 180px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n/* \u2500\u2500 Animations \u2500\u2500 */\n\n@keyframes tr-spin {\n  from {\n    transform: rotate(0deg);\n  }\n  to {\n    transform: rotate(360deg);\n  }\n}\n\n[data-plugin-id='community.task-runner'] .tr-spin {\n  animation: tr-spin 1s linear infinite;\n}\n\n/* \u2500\u2500 Workbench ide-bottom-panel Slot \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'].tr-workbench-panel-root,\n[data-plugin-id='community.task-runner'] .tr-workbench-panel-root {\n  display: flex;\n  gap: 8px;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  padding: 6px 8px;\n  box-sizing: border-box;\n  overflow: hidden;\n  background: transparent;\n}\n\n[data-plugin-id='community.task-runner'] .tr-list-pane-panel {\n  width: clamp(200px, 32%, 272px);\n}\n\n[data-plugin-id='community.task-runner'] .tr-duration,\n[data-plugin-id='community.task-runner'] .tr-history-row-meta {\n  font-variant-numeric: tabular-nums;\n}\n";

// examples/plugins/task-runner/src/client/styles/panes.css
var panes_default = "/**\n * @file examples/plugins/task-runner/src/client/styles/panes.css\n * @implementation Task Runner \u5206\u6BB5\u6807\u7B7E\u3001\u4EFB\u52A1\u5217\u8868\u4E0E\u5386\u53F2\u5217\u8868\u9762\u677F\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* \u2500\u2500 Segmented Tabs (Console) \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-tabs {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 2px;\n  border-radius: var(--radius-sm, 6px);\n  background: var(--ui-muted, #eceef3);\n  border: 1px solid var(--ui-border, #e4e5e9);\n}\n\n[data-plugin-id='community.task-runner'] .tr-tab-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 3px 9px;\n  border: 1px solid transparent;\n  border-radius: calc(var(--radius-sm, 6px) - 2px);\n  background: transparent;\n  color: var(--ui-muted-foreground, #595d66);\n  font-size: 11.5px;\n  font-weight: 500;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease,\n    border-color 120ms ease;\n}\n\n[data-plugin-id='community.task-runner'] .tr-tab-btn:hover {\n  color: var(--ui-foreground, #141518);\n  background: var(--ui-accent, #e9ebef);\n}\n\n[data-plugin-id='community.task-runner'] .tr-tab-btn[data-active='true'] {\n  background: var(--ui-card, #ffffff);\n  color: var(--ui-foreground, #141518);\n  border-color: var(--ui-border, #e4e5e9);\n  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));\n}\n\n/* \u2500\u2500 Left Task / History Pane \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-list-pane {\n  flex-shrink: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  min-height: 0;\n  border-right: 1px solid var(--ui-border, #e4e5e9);\n  padding-right: 10px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-list-pane-drawer {\n  width: 268px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-list-pane-console {\n  width: 300px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-list {\n  gap: 4px;\n  overflow-y: auto;\n}\n\n[data-plugin-id='community.task-runner'] .tr-toolbar-row {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-compact-input {\n  height: 26px !important;\n  font-size: 11.5px !important;\n  padding: 0 8px !important;\n  flex: 1;\n  min-width: 0;\n}\n\n[data-plugin-id='community.task-runner'] .tr-mono-input {\n  font-family: var(\n    --font-mono,\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Monaco,\n    Consolas,\n    monospace\n  ) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-icon-action {\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.task-runner'] .tr-source-filters {\n  display: flex;\n  align-items: center;\n  gap: 3px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.task-runner'] .tr-filter-chip {\n  display: inline-flex;\n  align-items: center;\n  padding: 1px 7px;\n  border-radius: var(--radius-sm, 6px);\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--ui-muted-foreground, #595d66);\n  font-size: 10.5px;\n  line-height: 1.5;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 110ms ease,\n    color 110ms ease,\n    border-color 110ms ease;\n}\n\n[data-plugin-id='community.task-runner'] .tr-filter-chip:hover {\n  background: var(--ui-accent, #e9ebef);\n  color: var(--ui-foreground, #141518);\n}\n\n[data-plugin-id='community.task-runner'] .tr-filter-chip[data-active='true'] {\n  background: var(--ui-selected, #e2e4ea);\n  color: var(--ui-foreground, #141518);\n  border-color: color-mix(in srgb, var(--ui-primary, #18181b) 28%, transparent);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.task-runner'] .tr-scroll-list {\n  flex: 1;\n  min-height: 0;\n  overflow-y: auto;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-empty-hint {\n  font-size: 11.5px;\n  color: var(--ui-muted-foreground, #595d66);\n  padding: 8px 4px;\n}\n\n/* \u2500\u2500 Task & History Rows \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-task-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  width: 100%;\n  min-width: 0;\n  padding: 4px 6px;\n  border-radius: var(--radius-sm, 6px);\n  background: transparent;\n  color: inherit;\n  cursor: pointer;\n  box-sizing: border-box;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.task-runner'] .tr-task-row:hover {\n  background: var(--ui-accent, #e9ebef);\n}\n\n[data-plugin-id='community.task-runner'] .tr-task-row:focus-visible {\n  outline: 1.5px solid var(--ui-primary, #18181b);\n  outline-offset: -1px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-task-name {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-row-icon-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 22px;\n  height: 22px;\n  border: none;\n  border-radius: calc(var(--radius-sm, 6px) - 1px);\n  background: transparent;\n  color: var(--ui-muted-foreground, #595d66);\n  cursor: pointer;\n  padding: 0;\n  flex-shrink: 0;\n  transition:\n    background-color 100ms ease,\n    color 100ms ease;\n}\n\n[data-plugin-id='community.task-runner'] .tr-row-icon-btn:hover {\n  background: var(--ui-selected, #e2e4ea);\n  color: var(--ui-foreground, #141518);\n}\n\n[data-plugin-id='community.task-runner'] .tr-play-btn {\n  color: var(--ui-primary, #18181b);\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-row {\n  display: flex;\n  flex-direction: column;\n  align-items: stretch;\n  gap: 3px;\n  width: 100%;\n  min-width: 0;\n  padding: 6px 8px;\n  border: 1px solid transparent;\n  border-radius: var(--radius-sm, 6px);\n  background: transparent;\n  color: inherit;\n  text-align: left;\n  cursor: pointer;\n  transition:\n    background-color 100ms ease,\n    border-color 100ms ease;\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-row:hover {\n  background: var(--ui-accent, #e9ebef);\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-row[data-active='true'] {\n  background: var(--ui-selected, #e2e4ea);\n  border-color: var(--ui-border, #e4e5e9);\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-row-top {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-name {\n  font-weight: 500;\n}\n\n[data-plugin-id='community.task-runner'] .tr-history-row-meta {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  font-size: 10.5px;\n  color: var(--ui-muted-foreground, #595d66);\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n}\n";

// examples/plugins/task-runner/src/client/styles/output.css
var output_default = "/**\n * @file examples/plugins/task-runner/src/client/styles/output.css\n * @implementation Task Runner \u8F93\u51FA\u89C6\u53E3\u4E0E\u72B6\u6001\u6765\u6E90\u5FBD\u7AE0\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* \u2500\u2500 Output Viewport \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-output-pane {\n  flex: 1;\n  min-width: 0;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n\n[data-plugin-id='community.task-runner'] .tr-output-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.task-runner'] .tr-output-meta {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n  flex: 1;\n}\n\n[data-plugin-id='community.task-runner'] .tr-run-title {\n  font-size: 12px;\n  font-weight: 600;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.task-runner'] .tr-muted-label {\n  font-size: 12px;\n  color: var(--ui-muted-foreground, #595d66);\n}\n\n[data-plugin-id='community.task-runner'] .tr-duration {\n  font-size: 11px;\n  color: var(--ui-muted-foreground, #595d66);\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.task-runner'] .tr-output-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.task-runner'] .tr-compact-btn {\n  gap: 4px !important;\n  font-size: 11px !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-command-line {\n  font-size: 11px;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n  color: var(--ui-muted-foreground, #595d66);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.task-runner'] .tr-log {\n  margin: 0;\n  padding: 10px 12px;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n  font-size: 11.5px;\n  line-height: 1.5;\n  white-space: pre-wrap;\n  word-break: break-word;\n  overflow: auto;\n  flex: 1;\n  min-height: 0;\n  color: var(--ui-foreground, #141518);\n  background: var(--ui-card, #ffffff);\n  border: 1px solid var(--ui-border, #e4e5e9);\n  border-radius: var(--radius-sm, 6px);\n}\n\n/* \u2500\u2500 Badges (Status & Source) \u2500\u2500 */\n\n[data-plugin-id='community.task-runner'] .tr-status-badge {\n  display: inline-flex !important;\n  align-items: center !important;\n  gap: 4px !important;\n  height: 18px !important;\n  padding: 0 7px !important;\n  font-size: 10px !important;\n  font-family: var(\n    --font-mono,\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Monaco,\n    Consolas,\n    monospace\n  ) !important;\n  font-weight: 600 !important;\n  flex-shrink: 0;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.task-runner'] .tr-tone-running {\n  color: var(--ui-info, #2563eb) !important;\n  background: color-mix(in srgb, var(--ui-info, #2563eb) 14%, transparent) !important;\n  border-color: color-mix(in srgb, var(--ui-info, #2563eb) 32%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-tone-passed {\n  color: var(--ui-success, #16a34a) !important;\n  background: color-mix(in srgb, var(--ui-success, #16a34a) 14%, transparent) !important;\n  border-color: color-mix(in srgb, var(--ui-success, #16a34a) 32%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-tone-failed {\n  color: var(--ui-destructive, #dc2626) !important;\n  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 14%, transparent) !important;\n  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 32%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-tone-stopped {\n  color: var(--ui-warning, #d97706) !important;\n  background: color-mix(in srgb, var(--ui-warning, #d97706) 14%, transparent) !important;\n  border-color: color-mix(in srgb, var(--ui-warning, #d97706) 32%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-tone-idle {\n  color: var(--ui-muted-foreground, #595d66) !important;\n  background: var(--ui-muted, #eceef3) !important;\n  border-color: var(--ui-border, #e4e5e9) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-source-badge {\n  height: 17px !important;\n  padding: 0 6px !important;\n  font-size: 10px !important;\n  font-family: var(\n    --font-mono,\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Monaco,\n    Consolas,\n    monospace\n  ) !important;\n  font-weight: 600 !important;\n  flex-shrink: 0;\n  border: none !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-src-npm {\n  color: var(--ui-destructive, #dc2626) !important;\n  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 13%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-src-make {\n  color: var(--ui-info, #2563eb) !important;\n  background: color-mix(in srgb, var(--ui-info, #2563eb) 13%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-src-python {\n  color: var(--ui-success, #059669) !important;\n  background: color-mix(in srgb, var(--ui-success, #059669) 13%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-src-cargo {\n  color: var(--ui-warning, #d97706) !important;\n  background: color-mix(in srgb, var(--ui-warning, #d97706) 13%, transparent) !important;\n}\n\n[data-plugin-id='community.task-runner'] .tr-src-custom {\n  color: var(--ui-primary, #18181b) !important;\n  background: color-mix(in srgb, var(--ui-primary, #18181b) 12%, transparent) !important;\n}\n";

// examples/plugins/task-runner/src/client/styles/reduced-motion.css
var reduced_motion_default = "/**\n * @file Task Runner \u51CF\u5F31\u52A8\u6001\u6548\u679C\u8986\u76D6\u6837\u5F0F\uFF08\u5FC5\u987B\u4F4D\u4E8E\u6240\u6709\u7EC4\u4EF6\u6837\u5F0F\u4E4B\u540E\u4EE5\u4FDD\u8BC1\u5C42\u53E0\u4F18\u5148\u7EA7\uFF09\u3002\n * @implementation \u5728 prefers-reduced-motion: reduce \u4E0B\u7981\u7528\u65CB\u8F6C\u52A8\u753B\u4E0E\u8FC7\u6E21\u3002\n * @updated 2026-12-26\n */\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.task-runner'] .tr-spin {\n    animation: none;\n  }\n\n  [data-plugin-id='community.task-runner'] .tr-tab-btn,\n  [data-plugin-id='community.task-runner'] .tr-filter-chip,\n  [data-plugin-id='community.task-runner'] .tr-task-row,\n  [data-plugin-id='community.task-runner'] .tr-row-icon-btn,\n  [data-plugin-id='community.task-runner'] .tr-history-row,\n  [data-plugin-id='community.task-runner'] .tr-status-btn {\n    transition: none;\n  }\n}\n";

// examples/plugins/task-runner/src/client/types.ts
function getStatusDisplay(status, exitCode) {
  switch (status) {
    case "running":
      return { label: "Running", tone: "running" };
    case "passed":
      return { label: "Passed", tone: "passed" };
    case "failed":
      return {
        label: exitCode !== null && exitCode !== void 0 ? `Failed (${exitCode})` : "Failed",
        tone: "failed"
      };
    case "stopped":
      return { label: "Stopped", tone: "stopped" };
    default:
      return { label: "Idle", tone: "idle" };
  }
}
function getSourceTone(source) {
  switch (source) {
    case "npm":
    case "make":
    case "python":
    case "cargo":
    case "custom":
      return source;
    default:
      return "custom";
  }
}
function formatDuration(ms) {
  const n = Number(ms || 0);
  if (!Number.isFinite(n) || n <= 0) return "0ms";
  if (n < 1e3) return `${Math.round(n)}ms`;
  if (n < 6e4) return `${(n / 1e3).toFixed(1)}s`;
  const m = Math.floor(n / 6e4);
  const s = Math.round(n % 6e4 / 1e3);
  return `${m}m ${s}s`;
}
function formatTime(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return String(iso).slice(11, 19);
  }
}
function tailText(text, maxLines = 80) {
  const s = String(text || "");
  if (!s) return "";
  const lines = s.split("\n");
  return lines.length > maxLines ? lines.slice(-maxLines).join("\n") : s;
}
function copyText(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error("Clipboard unavailable"));
}

// examples/plugins/task-runner/src/client/components/HistoryListPane.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function HistoryListPane({
  runs,
  selectedRunId,
  onSelectRun,
  ui
}) {
  const { Badge } = ui;
  return /* @__PURE__ */ jsx("div", { className: "tr-list-pane tr-list-pane-console tr-history-list", children: runs.length === 0 ? /* @__PURE__ */ jsx("div", { className: "tr-empty-hint", children: "No runs recorded yet." }) : runs.map((run) => {
    const statusInfo = getStatusDisplay(run.status, run.exitCode);
    const active = selectedRunId === run.runId;
    return /* @__PURE__ */ jsxs(
      "button",
      {
        type: "button",
        className: "tr-history-row",
        "data-active": active,
        onClick: () => onSelectRun(run.runId),
        children: [
          /* @__PURE__ */ jsxs("div", { className: "tr-history-row-top", children: [
            /* @__PURE__ */ jsx("span", { className: "tr-task-name tr-history-name", children: run.name }),
            /* @__PURE__ */ jsx(Badge, { variant: "outline", className: `tr-status-badge tr-tone-${statusInfo.tone}`, children: statusInfo.label })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "tr-history-row-meta", children: [
            /* @__PURE__ */ jsx("span", { children: formatTime(run.startedAt) }),
            /* @__PURE__ */ jsx("span", { children: formatDuration(run.durationMs) })
          ] })
        ]
      },
      run.runId
    );
  }) });
}

// examples/plugins/task-runner/src/client/components/OutputViewport.tsx
import { useEffect, useRef, useState } from "react";
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function OutputViewport({
  run,
  compact,
  onExpand,
  actions,
  ui,
  sdk
}) {
  const { Button, Badge } = ui;
  const logRef = useRef(null);
  const copyTimerRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [liveElapsed, setLiveElapsed] = useState(0);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (!run || run.status !== "running") {
      setLiveElapsed(run?.durationMs || 0);
      return;
    }
    const startMs = Date.parse(run.startedAt) || Date.now();
    const update = () => setLiveElapsed(Math.max(0, Date.now() - startMs));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [run?.runId, run?.status, run?.startedAt, run?.durationMs]);
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [run?.runId, run?.output]);
  const buildErrorSummary = () => {
    if (!run) return "";
    const tail = tailText(run.output, 80) || "(no output)";
    const exitPart = run.exitCode !== null && run.exitCode !== void 0 ? ` (exit code ${run.exitCode})` : "";
    return [
      `Task: ${run.name}`,
      `Command: ${run.command}`,
      `Status: ${run.status}${exitPart}`,
      `Duration: ${formatDuration(run.status === "running" ? liveElapsed : run.durationMs)}`,
      "",
      "```text",
      tail,
      "```"
    ].join("\n");
  };
  const handleCopyError = () => {
    if (!run) return;
    const payload = buildErrorSummary();
    void copyText(payload).then(() => {
      setCopied(true);
      sdk.ui.toast({
        message: "Copied command, exit code & output tail to clipboard",
        tone: "success",
        durationMs: 2e3
      });
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1600);
    }).catch(() => {
      sdk.ui.toast({ message: "Clipboard unavailable", tone: "error", durationMs: 1800 });
    });
  };
  const handleSendToChat = async () => {
    if (!run || !sdk.workbench?.chat) return;
    const text = `Please help diagnose this task output:

${buildErrorSummary()}`;
    const res = await sdk.workbench.chat.insertToComposer({ text, mode: "append", focus: true });
    if (res.ok) {
      sdk.ui.toast({
        message: "Inserted task output into chat composer",
        tone: "success",
        durationMs: 2e3
      });
    } else {
      sdk.ui.toast({
        message: res.message || "Could not insert into chat composer",
        tone: "warning",
        durationMs: 2200
      });
    }
  };
  const statusInfo = getStatusDisplay(run?.status, run?.exitCode);
  const isRunning = run?.status === "running";
  return /* @__PURE__ */ jsxs2("div", { className: "tr-output-pane", children: [
    /* @__PURE__ */ jsxs2("div", { className: "tr-output-header", children: [
      /* @__PURE__ */ jsxs2("div", { className: "tr-output-meta", children: [
        /* @__PURE__ */ jsxs2(Badge, { variant: "outline", className: `tr-status-badge tr-tone-${statusInfo.tone}`, children: [
          statusInfo.tone === "running" && /* @__PURE__ */ jsx2(LoaderCircle, { size: 10, className: "tr-spin", "aria-hidden": "true" }),
          statusInfo.tone === "passed" && /* @__PURE__ */ jsx2(CircleCheck, { size: 10, "aria-hidden": "true" }),
          statusInfo.tone === "failed" && /* @__PURE__ */ jsx2(CircleX, { size: 10, "aria-hidden": "true" }),
          statusInfo.tone === "stopped" && /* @__PURE__ */ jsx2(Square, { size: 9, "aria-hidden": "true" }),
          statusInfo.tone === "idle" && /* @__PURE__ */ jsx2(Clock, { size: 10, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx2("span", { children: statusInfo.label })
        ] }),
        run ? /* @__PURE__ */ jsx2("span", { className: "tr-run-title", title: run.command, children: run.name }) : /* @__PURE__ */ jsx2("span", { className: "tr-muted-label", children: "Select a task to run" }),
        run && /* @__PURE__ */ jsx2("span", { className: "tr-duration", children: formatDuration(isRunning ? liveElapsed : run.durationMs) })
      ] }),
      /* @__PURE__ */ jsxs2("div", { className: "tr-output-actions", children: [
        isRunning && run && /* @__PURE__ */ jsxs2(
          Button,
          {
            type: "button",
            variant: "destructive",
            size: "xs",
            className: "tr-compact-btn",
            onClick: () => void actions.stopTask(run.runId),
            title: "Stop running task",
            children: [
              /* @__PURE__ */ jsx2(Square, { size: 10, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: "Stop" })
            ]
          }
        ),
        run && /* @__PURE__ */ jsxs2(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "tr-compact-btn",
            onClick: () => void actions.runTask({ name: run.name, command: run.command }),
            title: `Rerun "${run.command}"`,
            children: [
              /* @__PURE__ */ jsx2(RefreshCw, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: "Rerun" })
            ]
          }
        ),
        run && sdk.workbench?.terminal.isAvailable() && /* @__PURE__ */ jsxs2(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "tr-compact-btn",
            onClick: () => void actions.runTask({
              name: run.name,
              command: run.command,
              mode: "workbench-terminal"
            }),
            title: "Run in built-in xterm Terminal",
            children: [
              /* @__PURE__ */ jsx2(Terminal, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: "Terminal" })
            ]
          }
        ),
        run && /* @__PURE__ */ jsxs2(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "tr-compact-btn",
            onClick: () => void handleSendToChat(),
            title: "Insert command and output tail into chat composer",
            children: [
              /* @__PURE__ */ jsx2(MessageSquarePlus, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: "Ask AI" })
            ]
          }
        ),
        run && /* @__PURE__ */ jsxs2(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "tr-compact-btn",
            onClick: handleCopyError,
            title: "Copy command, exit code, and output tail to clipboard",
            children: [
              copied ? /* @__PURE__ */ jsx2(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx2(Copy, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: copied ? "Copied" : "Copy Error" })
            ]
          }
        ),
        compact && onExpand && /* @__PURE__ */ jsx2(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "icon-xs",
            className: "tr-icon-action",
            onClick: onExpand,
            title: "Open full Task Runner Console",
            "aria-label": "Open full Task Runner Console",
            children: /* @__PURE__ */ jsx2(Maximize2, { size: 12, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    run && /* @__PURE__ */ jsxs2("div", { className: "tr-command-line", title: run.command, children: [
      "$ ",
      run.command
    ] }),
    /* @__PURE__ */ jsx2("pre", { ref: logRef, className: "tr-log", children: run ? run.output || (isRunning ? "Starting process\u2026" : "(no output captured)") : "Click any discovered task on the left, or enter a custom command to run in a live PTY session." })
  ] });
}

// examples/plugins/task-runner/src/client/components/TaskListPane.tsx
import { useMemo as useMemo2, useState as useState2 } from "react";
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function TaskListPane({
  projectId,
  store,
  actions,
  ui,
  widthClass = "tr-list-pane-drawer"
}) {
  const { Button, Badge, Input } = ui;
  const [filter, setFilter] = useState2("");
  const [sourceFilter, setSourceFilter] = useState2("all");
  const [customCmd, setCustomCmd] = useState2("");
  const allTasks = useMemo2(
    () => [...store.pinnedCommands, ...store.tasks],
    [store.pinnedCommands, store.tasks]
  );
  const availableSources = useMemo2(() => {
    const set = /* @__PURE__ */ new Set(["all"]);
    for (const t of allTasks) {
      if (t.source) set.add(t.source);
    }
    return [...set];
  }, [allTasks]);
  const filteredTasks = useMemo2(() => {
    const q = filter.trim().toLowerCase();
    return allTasks.filter((t) => {
      if (sourceFilter !== "all" && t.source !== sourceFilter) return false;
      if (!q) return true;
      return String(t.name || "").toLowerCase().includes(q) || String(t.command || "").toLowerCase().includes(q) || String(t.source || "").toLowerCase().includes(q);
    });
  }, [allTasks, filter, sourceFilter]);
  const handleCustomSubmit = (e) => {
    e.preventDefault();
    const cmd = customCmd.trim();
    if (!cmd) return;
    void actions.addPinnedCommand(projectId, cmd, cmd);
    void actions.runTask({ name: cmd, command: cmd });
    setCustomCmd("");
  };
  const handlePinOnly = () => {
    const cmd = customCmd.trim();
    if (!cmd) return;
    void actions.addPinnedCommand(projectId, cmd, cmd);
    setCustomCmd("");
  };
  return /* @__PURE__ */ jsxs3("div", { className: `tr-list-pane ${widthClass}`, children: [
    /* @__PURE__ */ jsxs3("div", { className: "tr-toolbar-row", children: [
      /* @__PURE__ */ jsx3(
        Input,
        {
          type: "text",
          className: "tr-compact-input",
          value: filter,
          onChange: (e) => setFilter(e.target.value),
          placeholder: "Filter tasks by name or source...",
          "aria-label": "Filter tasks"
        }
      ),
      /* @__PURE__ */ jsx3(
        Button,
        {
          type: "button",
          variant: "ghost",
          size: "icon-xs",
          className: "tr-icon-action",
          onClick: () => void actions.refreshTasks(),
          title: "Rediscover workspace tasks",
          "aria-label": "Rediscover workspace tasks",
          children: /* @__PURE__ */ jsx3(
            RefreshCw,
            {
              size: 12,
              className: store.discovering ? "tr-spin" : void 0,
              "aria-hidden": "true"
            }
          )
        }
      )
    ] }),
    availableSources.length > 2 && /* @__PURE__ */ jsx3("div", { className: "tr-source-filters", children: availableSources.map((src) => /* @__PURE__ */ jsx3(
      "button",
      {
        type: "button",
        className: "tr-filter-chip",
        "data-active": sourceFilter === src,
        onClick: () => setSourceFilter(src),
        children: src === "all" ? `All (${allTasks.length})` : src
      },
      src
    )) }),
    /* @__PURE__ */ jsxs3("form", { className: "tr-toolbar-row", onSubmit: handleCustomSubmit, children: [
      /* @__PURE__ */ jsx3(
        Input,
        {
          type: "text",
          className: "tr-compact-input tr-mono-input",
          value: customCmd,
          onChange: (e) => setCustomCmd(e.target.value),
          placeholder: "Custom command (Enter to pin & run)...",
          "aria-label": "Custom command"
        }
      ),
      /* @__PURE__ */ jsx3(
        Button,
        {
          type: "button",
          variant: "ghost",
          size: "icon-xs",
          className: "tr-icon-action",
          onClick: handlePinOnly,
          title: "Pin custom command without running",
          "aria-label": "Pin custom command",
          children: /* @__PURE__ */ jsx3(Plus, { size: 12, "aria-hidden": "true" })
        }
      )
    ] }),
    /* @__PURE__ */ jsx3("div", { className: "tr-scroll-list", children: store.discovering && allTasks.length === 0 ? /* @__PURE__ */ jsx3("div", { className: "tr-empty-hint", children: "Discovering tasks\u2026" }) : filteredTasks.length === 0 ? /* @__PURE__ */ jsx3("div", { className: "tr-empty-hint", children: allTasks.length === 0 ? "No package.json, Makefile, pyproject.toml, or Cargo.toml tasks found." : "No tasks match your filter." }) : filteredTasks.map((task) => {
      const sourceTone = getSourceTone(task.source);
      return /* @__PURE__ */ jsxs3(
        "div",
        {
          className: "tr-task-row",
          role: "button",
          tabIndex: 0,
          onClick: () => void actions.runTask({ name: task.name, command: task.command }),
          onKeyDown: (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              void actions.runTask({ name: task.name, command: task.command });
            }
          },
          title: `${task.command}${task.detail ? ` \u2014 ${task.detail}` : ""}`,
          children: [
            /* @__PURE__ */ jsx3(Badge, { variant: "secondary", className: `tr-source-badge tr-src-${sourceTone}`, children: task.source }),
            /* @__PURE__ */ jsx3("span", { className: "tr-task-name", children: task.name }),
            task.source === "custom" && /* @__PURE__ */ jsx3(
              "button",
              {
                type: "button",
                className: "tr-row-icon-btn",
                title: "Remove pinned command",
                "aria-label": `Remove pinned command ${task.name}`,
                onClick: (e) => {
                  e.stopPropagation();
                  void actions.removePinnedCommand(projectId, task.command);
                },
                children: /* @__PURE__ */ jsx3(X, { size: 11, "aria-hidden": "true" })
              }
            ),
            /* @__PURE__ */ jsx3(
              "button",
              {
                type: "button",
                className: "tr-row-icon-btn tr-play-btn",
                title: `Run ${task.name}`,
                "aria-label": `Run ${task.name}`,
                onClick: (e) => {
                  e.stopPropagation();
                  void actions.runTask({ name: task.name, command: task.command });
                },
                children: /* @__PURE__ */ jsx3(Play, { size: 11, "aria-hidden": "true" })
              }
            )
          ]
        },
        task.id
      );
    }) })
  ] });
}

// examples/plugins/task-runner/src/client/store.ts
import { useEffect as useEffect2, useState as useState3 } from "react";
var MAX_LOCAL_OUTPUT_CHARS = 42e3;
var MAX_HISTORY_RUNS = 20;
var MAX_PINNED_COMMANDS = 20;
function scopeKey(projectId) {
  return projectId ? `project:${projectId}` : "global";
}
function toErrorMessage(err) {
  if (err instanceof Error && err.message) return err.message;
  return String(err ?? "Unknown error");
}
function createTaskStore(sdk) {
  const storeListeners = /* @__PURE__ */ new Set();
  const state = {
    projectId: null,
    tasks: [],
    discovering: false,
    runs: [],
    activeRunId: null,
    selectedRunId: null,
    pinnedCommands: [],
    error: ""
  };
  let aliveGlobal = true;
  let projectGen = 0;
  let cleanupWorkerEvents = null;
  function emitStore() {
    for (const fn of storeListeners) fn();
  }
  function upsertRun(partial, options) {
    if (!partial?.runId) return;
    const runId = partial.runId;
    const idx = state.runs.findIndex((r) => r.runId === runId);
    if (idx >= 0) {
      const next = [...state.runs];
      next[idx] = { ...next[idx], ...partial, runId };
      state.runs = next;
    } else {
      const entry = {
        runId,
        name: partial.name || partial.command || "Task",
        command: partial.command || "",
        status: partial.status || "running",
        exitCode: partial.exitCode ?? null,
        startedAt: partial.startedAt || (/* @__PURE__ */ new Date()).toISOString(),
        durationMs: partial.durationMs || 0,
        output: partial.output || ""
      };
      state.runs = [entry, ...state.runs].slice(0, MAX_HISTORY_RUNS);
      if (options?.selectIfNew || !state.selectedRunId) {
        state.selectedRunId = entry.runId;
      }
    }
    if (partial.status === "running") {
      state.activeRunId = runId;
    } else if (state.activeRunId === runId && partial.status) {
      state.activeRunId = null;
    }
    emitStore();
  }
  function appendRunChunk(runId, chunk, meta) {
    if (!runId || !chunk) return;
    const idx = state.runs.findIndex((r) => r.runId === runId);
    if (idx < 0) {
      upsertRun(
        {
          runId,
          name: meta?.name || meta?.command || "Task",
          command: meta?.command || "",
          status: "running",
          output: chunk.slice(-MAX_LOCAL_OUTPUT_CHARS)
        },
        { selectIfNew: true }
      );
      return;
    }
    const current = state.runs[idx];
    let combined = (current.output || "") + chunk;
    if (combined.length > MAX_LOCAL_OUTPUT_CHARS) {
      combined = combined.slice(-MAX_LOCAL_OUTPUT_CHARS);
    }
    const next = [...state.runs];
    next[idx] = { ...current, output: combined };
    state.runs = next;
    emitStore();
  }
  async function refreshTasks() {
    const gen = projectGen;
    state.discovering = true;
    emitStore();
    try {
      const res = await sdk.worker.call("tasks.discover", {});
      if (!aliveGlobal || gen !== projectGen) return;
      state.tasks = Array.isArray(res?.tasks) ? res.tasks : [];
      state.error = "";
    } catch (err) {
      if (!aliveGlobal || gen !== projectGen) return;
      state.error = toErrorMessage(err);
    } finally {
      if (aliveGlobal && gen === projectGen) {
        state.discovering = false;
        emitStore();
      }
    }
  }
  async function refreshHistory() {
    const gen = projectGen;
    try {
      const res = await sdk.worker.call("tasks.history", {
        limit: MAX_HISTORY_RUNS
      });
      if (!aliveGlobal || gen !== projectGen) return;
      const runs = Array.isArray(res?.runs) ? res.runs : [];
      state.runs = runs;
      state.activeRunId = res?.activeRunId ?? null;
      if (!state.selectedRunId && runs.length > 0) {
        state.selectedRunId = runs[0].runId;
      }
      emitStore();
    } catch {
    }
  }
  async function loadPinnedCommands(projectId) {
    const gen = projectGen;
    try {
      const item = await sdk.storage.get("pinned-commands", scopeKey(projectId));
      if (!aliveGlobal || gen !== projectGen) return;
      const raw = item?.value;
      const list = Array.isArray(raw) ? raw.filter(
        (x) => Boolean(x) && typeof x === "object" && typeof x.command === "string" && x.command.trim().length > 0
      ) : [];
      state.pinnedCommands = list;
      emitStore();
    } catch {
      if (!aliveGlobal || gen !== projectGen) return;
      state.pinnedCommands = [];
      emitStore();
    }
  }
  async function addPinnedCommand(projectId, commandText, labelText) {
    const command = String(commandText || "").trim();
    if (!command) return;
    const name = String(labelText || command).trim();
    const id = `custom:${command}`;
    const next = [
      { id, name, command, source: "custom", detail: "Pinned custom command" },
      ...state.pinnedCommands.filter((c) => c.command !== command)
    ].slice(0, MAX_PINNED_COMMANDS);
    state.pinnedCommands = next;
    emitStore();
    try {
      await sdk.storage.put("pinned-commands", next, scopeKey(projectId));
      sdk.ui.toast({ message: `Pinned "${name}"`, tone: "info", durationMs: 1600 });
    } catch {
    }
  }
  async function removePinnedCommand(projectId, command) {
    const next = state.pinnedCommands.filter((c) => c.command !== command);
    state.pinnedCommands = next;
    emitStore();
    try {
      await sdk.storage.put("pinned-commands", next, scopeKey(projectId));
    } catch {
    }
  }
  async function runTask(spec) {
    const cleanCmd = String(spec.command || "").trim();
    if (!cleanCmd) return;
    const cleanName = String(spec.name || cleanCmd).trim();
    const gen = projectGen;
    state.error = "";
    emitStore();
    const preferTerminal = spec.mode !== "background";
    if (preferTerminal && sdk.workbench?.terminal.isAvailable()) {
      const result = await sdk.workbench.terminal.runInTab({
        command: cleanCmd,
        title: cleanName.slice(0, 128),
        reuseByTitle: true,
        clearBeforeRun: true,
        focus: true
      });
      if (result.ok) {
        sdk.ui.toast({
          message: result.data.reused ? `Reused Terminal tab "${cleanName}"` : `Running "${cleanName}" in built-in Terminal`,
          tone: "info",
          durationMs: 1800
        });
        return;
      }
      if (result.reason === "limit-reached") {
        sdk.ui.toast({
          message: "Terminal tab limit reached; close a tab or run in background.",
          tone: "warning",
          durationMs: 2600
        });
        return;
      }
      if (result.reason === "aborted") {
        return;
      }
    }
    try {
      const started = await sdk.worker.call("tasks.run", {
        name: cleanName,
        command: cleanCmd
      });
      if (!aliveGlobal || gen !== projectGen) return;
      if (started?.runId) {
        upsertRun(started, { selectIfNew: true });
        state.selectedRunId = started.runId;
        emitStore();
        if (typeof sdk.worker.openStream === "function") {
          void sdk.worker.openStream(
            "stream.runTask",
            { runId: started.runId },
            {
              onChunk: () => {
              },
              onEnd: (finalRun) => {
                if (!aliveGlobal || gen !== projectGen) return;
                if (finalRun?.runId) upsertRun(finalRun);
              },
              onError: () => void 0
            }
          ).catch(() => void 0);
        }
      }
    } catch (err) {
      if (!aliveGlobal || gen !== projectGen) return;
      state.error = toErrorMessage(err);
      emitStore();
      sdk.ui.toast({ message: state.error, tone: "error", durationMs: 2600 });
    }
  }
  async function stopTask(runId) {
    const gen = projectGen;
    try {
      const res = await sdk.worker.call("tasks.stop", runId ? { runId } : {});
      if (!aliveGlobal || gen !== projectGen) return;
      if (res?.run) upsertRun(res.run);
    } catch (err) {
      if (!aliveGlobal || gen !== projectGen) return;
      sdk.ui.toast({ message: toErrorMessage(err), tone: "error", durationMs: 2200 });
    }
  }
  function selectRun(runId) {
    state.selectedRunId = runId;
    emitStore();
  }
  function ensureProjectLoaded(projectId) {
    const normalized = projectId || null;
    if (state.projectId !== normalized) {
      projectGen += 1;
      state.projectId = normalized;
      state.tasks = [];
      state.runs = [];
      state.activeRunId = null;
      state.selectedRunId = null;
      state.pinnedCommands = [];
      state.error = "";
      emitStore();
      void refreshTasks();
      void refreshHistory();
      void loadPinnedCommands(normalized);
    }
  }
  void sdk.worker.onEvent((evt) => {
    if (!aliveGlobal || !evt) return;
    if (evt.event === "task.status") {
      const payload = evt.payload;
      if (payload?.runId) {
        upsertRun(payload, { selectIfNew: payload.status === "running" });
      }
    } else if (evt.event === "task.output") {
      const payload = evt.payload;
      if (payload?.runId) {
        appendRunChunk(payload.runId, String(payload.chunk || ""), {
          name: payload.name,
          command: payload.command
        });
      }
    }
  }).then((unsub) => {
    if (aliveGlobal) cleanupWorkerEvents = unsub;
    else unsub?.();
  }).catch(() => void 0);
  function useTaskStore(projectId) {
    const [, setTick] = useState3(0);
    useEffect2(() => {
      const listener = () => setTick((t) => t + 1);
      storeListeners.add(listener);
      ensureProjectLoaded(projectId);
      return () => {
        storeListeners.delete(listener);
      };
    }, [projectId]);
    return state;
  }
  function dispose() {
    aliveGlobal = false;
    cleanupWorkerEvents?.();
    cleanupWorkerEvents = null;
    storeListeners.clear();
  }
  return {
    actions: {
      refreshTasks,
      refreshHistory,
      addPinnedCommand,
      removePinnedCommand,
      runTask,
      stopTask,
      selectRun
    },
    useTaskStore,
    dispose
  };
}

// examples/plugins/task-runner/src/client/index.tsx
import { jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
var stylesText = [
  styles_default,
  panes_default,
  output_default,
  reduced_motion_default
].join("\n\n");
var PLUGIN_ID = "community.task-runner";
var STYLE_ATTR = "data-atelier-plugin";
var cleanupStyles = null;
var activeStore = null;
function injectStyles() {
  if (typeof document === "undefined") return () => {
  };
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector(selector);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  } else {
    styleEl.textContent = stylesText;
  }
  return () => {
    const existing = document.head.querySelector(selector);
    if (existing) existing.remove();
  };
}
function activate(sdk) {
  cleanupStyles = injectStyles();
  const storeController = createTaskStore(sdk);
  activeStore = storeController;
  const { actions, useTaskStore } = storeController;
  const ui = {
    Button: sdk.ui.components.Button,
    Badge: sdk.ui.components.Badge,
    Input: sdk.ui.components.Input
  };
  const openConsoleSurface = () => {
    sdk.ui.openSurface({
      surfaceId: "task-console",
      resourceKey: "task-console",
      title: "Task Runner"
    });
  };
  function TaskDrawerSlot({ projectId }) {
    const store = useTaskStore(projectId);
    const selectedRun = store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;
    return /* @__PURE__ */ jsxs4("div", { className: "tr-scope tr-drawer-root", children: [
      /* @__PURE__ */ jsx4(
        TaskListPane,
        {
          projectId,
          store,
          actions,
          ui,
          widthClass: "tr-list-pane-drawer"
        }
      ),
      /* @__PURE__ */ jsx4(
        OutputViewport,
        {
          run: selectedRun,
          compact: true,
          onExpand: openConsoleSurface,
          actions,
          ui,
          sdk
        }
      )
    ] });
  }
  function TaskStatusSlot({ projectId }) {
    const store = useTaskStore(projectId);
    const latestRun = store.runs.find((r) => r.runId === store.activeRunId) || store.runs[0] || null;
    let label = "Tasks: Idle";
    let tone = "idle";
    if (latestRun) {
      if (latestRun.status === "running") {
        label = `Running ${latestRun.name}\u2026`;
        tone = "running";
      } else if (latestRun.status === "passed") {
        label = latestRun.name;
        tone = "passed";
      } else if (latestRun.status === "failed") {
        label = latestRun.name;
        tone = "failed";
      } else if (latestRun.status === "stopped") {
        label = `Stopped ${latestRun.name}`;
        tone = "stopped";
      }
    }
    return /* @__PURE__ */ jsxs4(
      "button",
      {
        type: "button",
        className: "tr-scope tr-status-btn",
        "data-tone": tone,
        onClick: openConsoleSurface,
        title: latestRun ? `Open Task Runner Console (${latestRun.command})` : "Open Task Runner Console",
        children: [
          tone === "running" && /* @__PURE__ */ jsx4(LoaderCircle, { size: 12, className: "tr-spin", "aria-hidden": "true" }),
          tone === "passed" && /* @__PURE__ */ jsx4(CircleCheck, { size: 12, "aria-hidden": "true" }),
          tone === "failed" && /* @__PURE__ */ jsx4(CircleX, { size: 12, "aria-hidden": "true" }),
          tone === "stopped" && /* @__PURE__ */ jsx4(Square, { size: 10, "aria-hidden": "true" }),
          tone === "idle" && /* @__PURE__ */ jsx4(Terminal, { size: 12, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx4("span", { className: "tr-status-label", children: label })
        ]
      }
    );
  }
  function TaskConsoleSurface({ projectId }) {
    const { Button } = ui;
    const store = useTaskStore(projectId);
    const [tab, setTab] = useState4("tasks");
    const selectedRun = store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;
    return /* @__PURE__ */ jsxs4("div", { className: "tr-scope tr-console-root", children: [
      /* @__PURE__ */ jsxs4("div", { className: "tr-console-topbar", children: [
        /* @__PURE__ */ jsxs4("div", { className: "tr-tabs", role: "tablist", "aria-label": "Task Runner Views", children: [
          /* @__PURE__ */ jsxs4(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": tab === "tasks",
              className: "tr-tab-btn",
              "data-active": tab === "tasks",
              onClick: () => setTab("tasks"),
              children: [
                /* @__PURE__ */ jsx4(Terminal, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsxs4("span", { children: [
                  "Tasks (",
                  store.tasks.length + store.pinnedCommands.length,
                  ")"
                ] })
              ]
            }
          ),
          /* @__PURE__ */ jsxs4(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": tab === "history",
              className: "tr-tab-btn",
              "data-active": tab === "history",
              onClick: () => {
                setTab("history");
                void actions.refreshHistory();
              },
              children: [
                /* @__PURE__ */ jsx4(Clock, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsxs4("span", { children: [
                  "History (",
                  store.runs.length,
                  ")"
                ] })
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsxs4(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "tr-compact-btn",
            onClick: () => {
              void actions.refreshTasks();
              void actions.refreshHistory();
            },
            children: [
              /* @__PURE__ */ jsx4(
                RefreshCw,
                {
                  size: 12,
                  className: store.discovering ? "tr-spin" : void 0,
                  "aria-hidden": "true"
                }
              ),
              /* @__PURE__ */ jsx4("span", { children: "Refresh" })
            ]
          }
        )
      ] }),
      store.error && /* @__PURE__ */ jsx4("div", { className: "tr-error-banner", children: store.error }),
      /* @__PURE__ */ jsxs4("div", { className: "tr-console-split", children: [
        tab === "tasks" ? /* @__PURE__ */ jsx4(
          TaskListPane,
          {
            projectId,
            store,
            actions,
            ui,
            widthClass: "tr-list-pane-console"
          }
        ) : /* @__PURE__ */ jsx4(
          HistoryListPane,
          {
            runs: store.runs,
            selectedRunId: selectedRun?.runId ?? null,
            onSelectRun: actions.selectRun,
            ui
          }
        ),
        /* @__PURE__ */ jsx4(OutputViewport, { run: selectedRun, compact: false, actions, ui, sdk })
      ] })
    ] });
  }
  function TerminalTasksSidebarSlot({ projectId }) {
    const store = useTaskStore(projectId);
    return /* @__PURE__ */ jsx4("div", { className: "tr-scope flex min-h-0 flex-col", children: /* @__PURE__ */ jsx4(
      TaskListPane,
      {
        projectId,
        store,
        actions,
        ui,
        widthClass: "w-full border-r-0"
      }
    ) });
  }
  sdk.ui.registerSlot({
    id: "terminal-tasks",
    slot: "terminal-sidebar",
    title: "Tasks",
    order: 10,
    render: TerminalTasksSidebarSlot
  });
  function WorkbenchTasksPanelSlot({ projectId }) {
    const store = useTaskStore(projectId);
    const selectedRun = store.runs.find((r) => r.runId === store.selectedRunId) || store.runs[0] || null;
    return /* @__PURE__ */ jsxs4("div", { "data-plugin-id": PLUGIN_ID, className: "tr-scope tr-workbench-panel-root", children: [
      /* @__PURE__ */ jsx4(
        TaskListPane,
        {
          projectId,
          store,
          actions,
          ui,
          widthClass: "tr-list-pane-panel"
        }
      ),
      /* @__PURE__ */ jsx4(
        OutputViewport,
        {
          run: selectedRun,
          compact: true,
          onExpand: openConsoleSurface,
          actions,
          ui,
          sdk
        }
      )
    ] });
  }
  sdk.ui.registerSlot({
    id: "workbench-tasks",
    slot: "ide-bottom-panel",
    title: "Tasks",
    label: "Tasks",
    icon: "clipboard-list",
    order: 40,
    keepAlive: true,
    projectScoped: true,
    render: WorkbenchTasksPanelSlot
  });
  sdk.ui.registerSlot({
    id: "task-drawer",
    slot: "bottom-drawer",
    title: "Task Runner",
    order: 10,
    render: TaskDrawerSlot
  });
  sdk.ui.registerSlot({
    id: "task-status",
    slot: "status-bar",
    order: 25,
    render: TaskStatusSlot
  });
  sdk.ui.registerSurface({
    id: "task-console",
    title: "Task Runner",
    singleton: true,
    render: TaskConsoleSurface
  });
  sdk.ui.registerCommand({
    id: "open-console",
    title: "Task Runner: Open Task & Test Console",
    run: () => openConsoleSurface()
  });
  return () => {
    storeController.dispose();
    if (activeStore === storeController) activeStore = null;
    cleanupStyles?.();
    cleanupStyles = null;
  };
}
function deactivate() {
  activeStore?.dispose();
  activeStore = null;
  cleanupStyles?.();
  cleanupStyles = null;
}
export {
  activate,
  deactivate
};
