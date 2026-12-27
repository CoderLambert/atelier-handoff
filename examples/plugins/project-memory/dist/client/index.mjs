// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/project-memory/src/client/index.tsx
import { useCallback as useCallback2, useEffect as useEffect2, useMemo as useMemo3, useState as useState2 } from "react";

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

// node_modules/lucide-react/dist/esm/icons/arrow-right.mjs
var __iconData = {
  name: "arrow-right",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "m12 5 7 7-7 7", key: "xquz4c" }]
  ]
};
__iconData.node;
var ArrowRight = createLucideIcon(__iconData);

// node_modules/lucide-react/dist/esm/icons/book-open.mjs
var __iconData2 = {
  name: "book-open",
  size: 24,
  node: [
    ["path", { d: "M12 5v16", key: "1f6ucr" }],
    [
      "path",
      {
        d: "M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z",
        key: "1fyvmf"
      }
    ]
  ]
};
__iconData2.node;
var BookOpen = createLucideIcon(__iconData2);

// node_modules/lucide-react/dist/esm/icons/brain.mjs
var __iconData3 = {
  name: "brain",
  size: 24,
  node: [
    ["path", { d: "M12 18V5", key: "adv99a" }],
    ["path", { d: "M15 13a4.17 4.17 0 01-3-4 4.17 4.17 0 01-3 4", key: "5nuw1p" }],
    ["path", { d: "M17.707 6.294A3 3 0 1012 5a3 3 0 10-5.707 1.294", key: "18ldcf" }],
    ["path", { d: "M17.996 5.125a4 4 0 012.526 5.77", key: "1sdu8q" }],
    ["path", { d: "M18 18a4 4 0 002-7.465", key: "7xqqvr" }],
    ["path", { d: "M19.967 17.482a4 4 0 11-7.967.517 4 4 0 11-7.967-.517", key: "t46ysz" }],
    ["path", { d: "M6 18a4 4 0 01-2-7.465", key: "1y2m15" }],
    ["path", { d: "M6.004 5.125a4 4 0 00-2.526 5.77", key: "3cw1ss" }]
  ]
};
__iconData3.node;
var Brain = createLucideIcon(__iconData3);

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

// node_modules/lucide-react/dist/esm/icons/download.mjs
var __iconData5 = {
  name: "download",
  size: 24,
  node: [
    ["path", { d: "M12 15V3", key: "m9g1x1" }],
    ["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", key: "ih7n3h" }],
    ["path", { d: "m7 10 5 5 5-5", key: "brsn70" }]
  ]
};
__iconData5.node;
var Download = createLucideIcon(__iconData5);

// node_modules/lucide-react/dist/esm/icons/pencil.mjs
var __iconData6 = {
  name: "pencil",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
        key: "1a8usu"
      }
    ],
    ["path", { d: "m15 5 4 4", key: "1mk7zo" }]
  ]
};
__iconData6.node;
var Pencil = createLucideIcon(__iconData6);

// node_modules/lucide-react/dist/esm/icons/pin.mjs
var __iconData7 = {
  name: "pin",
  size: 24,
  node: [
    ["path", { d: "M12 17v5", key: "bb1du9" }],
    [
      "path",
      {
        d: "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
        key: "1nkz8b"
      }
    ]
  ]
};
__iconData7.node;
var Pin = createLucideIcon(__iconData7);

// node_modules/lucide-react/dist/esm/icons/plus.mjs
var __iconData8 = {
  name: "plus",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "M12 5v14", key: "s699le" }]
  ]
};
__iconData8.node;
var Plus = createLucideIcon(__iconData8);

// node_modules/lucide-react/dist/esm/icons/power.mjs
var __iconData9 = {
  name: "power",
  size: 24,
  node: [
    ["path", { d: "M12 2v10", key: "mnfbl" }],
    ["path", { d: "M18.4 6.6a9 9 0 1 1-12.77.04", key: "obofu9" }]
  ]
};
__iconData9.node;
var Power = createLucideIcon(__iconData9);

// node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData10 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData10.node;
var RefreshCw = createLucideIcon(__iconData10);

// node_modules/lucide-react/dist/esm/icons/search.mjs
var __iconData11 = {
  name: "search",
  size: 24,
  node: [
    ["path", { d: "m21 21-4.34-4.34", key: "14j7rj" }],
    ["circle", { cx: "11", cy: "11", r: "8", key: "4ej97u" }]
  ]
};
__iconData11.node;
var Search = createLucideIcon(__iconData11);

// node_modules/lucide-react/dist/esm/icons/trash.mjs
var __iconData12 = {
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
__iconData12.node;
var Trash = createLucideIcon(__iconData12);

// node_modules/lucide-react/dist/esm/icons/x.mjs
var __iconData13 = {
  name: "x",
  size: 24,
  node: [
    ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
    ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
  ]
};
__iconData13.node;
var X = createLucideIcon(__iconData13);

// examples/plugins/project-memory/src/client/MemoryStudioSurface.tsx
import { useCallback, useEffect, useMemo as useMemo2, useState } from "react";

// examples/plugins/project-memory/src/client/types.ts
var PLUGIN_ID = "community.project-memory";
var CATEGORIES = [
  { id: "all", label: "All" },
  { id: "rule", label: "Rule" },
  { id: "adr", label: "ADR" },
  { id: "pitfall", label: "Pitfall" },
  { id: "command", label: "Command" },
  { id: "note", label: "Note" }
];
var FORM_CATEGORIES = [
  { id: "rule", label: "Rule" },
  { id: "adr", label: "ADR" },
  { id: "pitfall", label: "Pitfall" },
  { id: "command", label: "Command" },
  { id: "note", label: "Note" }
];
var CATEGORY_LABELS = {
  rule: "Rule",
  adr: "ADR",
  pitfall: "Pitfall",
  command: "Command",
  note: "Note"
};
function formatShortDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(void 0, { month: "short", day: "numeric" });
}

// examples/plugins/project-memory/src/client/studio/CategoryBadge.tsx
import { jsx } from "react/jsx-runtime";
function CategoryBadge({
  category,
  Badge
}) {
  const safeCategory = category in CATEGORY_LABELS ? category : "note";
  return /* @__PURE__ */ jsx(Badge, { variant: "outline", className: `pm-cat-badge pm-cat-${safeCategory}`, children: CATEGORY_LABELS[safeCategory] });
}

// examples/plugins/project-memory/src/client/studio/MemoryCardList.tsx
import { Fragment, jsx as jsx2, jsxs } from "react/jsx-runtime";
function MemoryCardList({
  filteredItems,
  totalItemsCount,
  formOpen,
  ui,
  onOpenNewForm,
  onTogglePin,
  onEdit,
  onDelete
}) {
  const { Badge, Button } = ui;
  const state = { items: { length: totalItemsCount } };
  const openNewForm = onOpenNewForm;
  const handleTogglePin = onTogglePin;
  const openEditForm = onEdit;
  const handleDelete = onDelete;
  return /* @__PURE__ */ jsx2(Fragment, { children: filteredItems.length === 0 ? /* @__PURE__ */ jsxs("div", { className: "pm-empty-state", children: [
    /* @__PURE__ */ jsx2(BookOpen, { size: 22, "aria-hidden": "true" }),
    /* @__PURE__ */ jsx2("div", { children: state.items.length === 0 ? "No project memories yet. Add rules, ADRs, pitfalls, or commands\u2014or use /remember in chat." : "No memories match the current filter." }),
    state.items.length === 0 && !formOpen && /* @__PURE__ */ jsxs(
      Button,
      {
        type: "button",
        variant: "default",
        size: "sm",
        className: "pm-btn-sm",
        onClick: openNewForm,
        children: [
          /* @__PURE__ */ jsx2(Plus, { size: 12, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx2("span", { children: "Create First Memory" })
        ]
      }
    )
  ] }) : filteredItems.map((item) => /* @__PURE__ */ jsxs("article", { className: "pm-card", "data-pinned": item.pinned ? "true" : "false", children: [
    /* @__PURE__ */ jsxs("div", { className: "pm-card-top", children: [
      /* @__PURE__ */ jsxs("div", { className: "pm-card-heading", children: [
        /* @__PURE__ */ jsx2(CategoryBadge, { category: item.category, Badge }),
        /* @__PURE__ */ jsx2("span", { className: "pm-card-title", children: item.title }),
        item.pinned && /* @__PURE__ */ jsxs("span", { className: "pm-pinned-pill", title: "Pinned for automatic prompt injection", children: [
          /* @__PURE__ */ jsx2(Pin, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx2("span", { children: "Pinned" })
        ] })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "pm-card-actions", children: [
        /* @__PURE__ */ jsx2(
          "button",
          {
            type: "button",
            className: "pm-icon-btn",
            title: item.pinned ? "Unpin memory" : "Pin memory",
            "aria-label": item.pinned ? "Unpin memory" : "Pin memory",
            onClick: () => void handleTogglePin(item),
            children: /* @__PURE__ */ jsx2(
              Pin,
              {
                size: 13,
                className: item.pinned ? "pm-icon-active" : void 0,
                "aria-hidden": "true"
              }
            )
          }
        ),
        /* @__PURE__ */ jsx2(
          "button",
          {
            type: "button",
            className: "pm-icon-btn",
            title: "Edit memory",
            "aria-label": "Edit memory",
            onClick: () => openEditForm(item),
            children: /* @__PURE__ */ jsx2(Pencil, { size: 13, "aria-hidden": "true" })
          }
        ),
        /* @__PURE__ */ jsx2(
          "button",
          {
            type: "button",
            className: "pm-icon-btn pm-icon-btn-danger",
            title: "Delete memory",
            "aria-label": "Delete memory",
            onClick: () => void handleDelete(item),
            children: /* @__PURE__ */ jsx2(Trash, { size: 13, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    item.category === "command" ? /* @__PURE__ */ jsx2("pre", { className: "pm-code-block", children: item.content }) : /* @__PURE__ */ jsx2("div", { className: "pm-card-content", children: item.content }),
    /* @__PURE__ */ jsxs("div", { className: "pm-card-footer", children: [
      /* @__PURE__ */ jsx2("div", { className: "pm-tags-row", children: item.tags.map((tag) => /* @__PURE__ */ jsxs(Badge, { variant: "secondary", className: "pm-tag", children: [
        "#",
        tag
      ] }, tag)) }),
      /* @__PURE__ */ jsx2("span", { className: "pm-updated-at", children: formatShortDate(item.updatedAt) })
    ] })
  ] }, item.id)) });
}

// examples/plugins/project-memory/src/client/studio/MemoryForm.tsx
import { jsx as jsx3, jsxs as jsxs2 } from "react/jsx-runtime";
function MemoryForm({
  editingId,
  title,
  category,
  content,
  tagsInput,
  pinned,
  saving,
  ui,
  setTitle,
  setCategory,
  setContent,
  setTagsInput,
  setPinned,
  onClose,
  onSubmit
}) {
  const { Button, Input } = ui;
  const handleSubmit = onSubmit;
  const setFormOpen = (_open) => onClose();
  const resetForm = () => {
  };
  return /* @__PURE__ */ jsxs2("form", { className: "pm-card pm-form-card", onSubmit: (e) => void handleSubmit(e), children: [
    /* @__PURE__ */ jsxs2("div", { className: "pm-form-header", children: [
      /* @__PURE__ */ jsx3("span", { className: "pm-form-heading", children: editingId ? "Edit Memory" : "New Project Memory" }),
      /* @__PURE__ */ jsx3(
        "button",
        {
          type: "button",
          className: "pm-icon-btn",
          onClick: () => {
            setFormOpen(false);
            resetForm();
          },
          title: "Close form",
          "aria-label": "Close form",
          children: /* @__PURE__ */ jsx3(X, { size: 13, "aria-hidden": "true" })
        }
      )
    ] }),
    /* @__PURE__ */ jsxs2("div", { className: "pm-form-row", children: [
      /* @__PURE__ */ jsx3(
        Input,
        {
          type: "text",
          className: "pm-form-title-input",
          value: title,
          "aria-label": "Memory title",
          onChange: (e) => setTitle(e.target.value),
          placeholder: 'Title (e.g. "ESM Relative Imports" or "ADR-04: Auth Tokens")'
        }
      ),
      /* @__PURE__ */ jsx3("div", { className: "pm-tabs", role: "radiogroup", "aria-label": "Memory category", children: FORM_CATEGORIES.map((cat) => /* @__PURE__ */ jsx3(
        "button",
        {
          type: "button",
          role: "radio",
          "aria-checked": category === cat.id,
          className: "pm-tab-btn",
          "data-active": category === cat.id ? "true" : "false",
          onClick: () => setCategory(cat.id),
          children: cat.label
        },
        cat.id
      )) })
    ] }),
    /* @__PURE__ */ jsx3(
      "textarea",
      {
        className: "pm-textarea",
        value: content,
        "aria-label": "Memory content",
        onChange: (e) => setContent(e.target.value),
        placeholder: category === "command" ? "Enter shell command and brief explanation..." : "Write the durable rule, decision, pitfall, or note..."
      }
    ),
    /* @__PURE__ */ jsxs2("div", { className: "pm-form-footer", children: [
      /* @__PURE__ */ jsxs2("div", { className: "pm-form-meta-inputs", children: [
        /* @__PURE__ */ jsx3(
          Input,
          {
            type: "text",
            className: "pm-tags-input",
            value: tagsInput,
            "aria-label": "Memory tags",
            onChange: (e) => setTagsInput(e.target.value),
            placeholder: "Tags (comma-separated)"
          }
        ),
        /* @__PURE__ */ jsxs2("label", { className: "pm-checkbox-label", children: [
          /* @__PURE__ */ jsx3("input", { type: "checkbox", checked: pinned, onChange: (e) => setPinned(e.target.checked) }),
          /* @__PURE__ */ jsx3("span", { children: "Pin for auto-inject" })
        ] })
      ] }),
      /* @__PURE__ */ jsxs2("div", { className: "pm-form-actions", children: [
        /* @__PURE__ */ jsx3(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "sm",
            className: "pm-btn-sm",
            onClick: () => {
              setFormOpen(false);
              resetForm();
            },
            children: "Cancel"
          }
        ),
        /* @__PURE__ */ jsx3(Button, { type: "submit", variant: "default", size: "sm", className: "pm-btn-sm", disabled: saving, children: saving ? "Saving..." : editingId ? "Save Changes" : "Save Memory" })
      ] })
    ] })
  ] });
}

// examples/plugins/project-memory/src/client/MemoryStudioSurface.tsx
import { jsx as jsx4, jsxs as jsxs3 } from "react/jsx-runtime";
function MemoryStudioSurface({
  projectId,
  params,
  refreshSeq,
  sdk,
  ui,
  state,
  onRefresh,
  onToggleAutoInject,
  onSaveMemory,
  onDeleteMemory
}) {
  const { Button, Badge, Input, Switch } = ui;
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [formOpen, setFormOpen] = useState(() => Boolean(params?.compose));
  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("rule");
  const [pinned, setPinned] = useState(true);
  const [tagsInput, setTagsInput] = useState("");
  const [saving, setSaving] = useState(false);
  const resetForm = useCallback(() => {
    setEditingId(null);
    setTitle("");
    setContent("");
    setCategory("rule");
    setPinned(true);
    setTagsInput("");
  }, []);
  const openNewForm = useCallback(() => {
    resetForm();
    setFormOpen(true);
  }, [resetForm]);
  const openEditForm = useCallback((item) => {
    setEditingId(item.id);
    setTitle(item.title || "");
    setContent(item.content || "");
    setCategory(item.category || "note");
    setPinned(Boolean(item.pinned));
    setTagsInput(Array.isArray(item.tags) ? item.tags.join(", ") : "");
    setFormOpen(true);
  }, []);
  useEffect(() => {
    if (params?.compose) {
      openNewForm();
    } else if (typeof params?.editId === "string" && state.items.length > 0) {
      const target = state.items.find((item) => item.id === params.editId);
      if (target) openEditForm(target);
    }
  }, [params?.compose, params?.editId, state.items, openNewForm, openEditForm]);
  useEffect(() => {
    if (refreshSeq > 0) {
      void onRefresh(projectId);
    }
  }, [refreshSeq, projectId, onRefresh]);
  const categoryCounts = useMemo2(() => {
    const counts = {
      all: state.items.length,
      rule: 0,
      adr: 0,
      pitfall: 0,
      command: 0,
      note: 0
    };
    for (const item of state.items) {
      if (item.category in counts) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }, [state.items]);
  const filteredItems = useMemo2(() => {
    const needle = search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) return false;
      if (!needle) return true;
      return item.title.toLowerCase().includes(needle) || item.content.toLowerCase().includes(needle) || item.tags.some((t) => t.toLowerCase().includes(needle));
    });
  }, [state.items, activeCategory, search]);
  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh(projectId);
    } finally {
      setRefreshing(false);
    }
  };
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      sdk.ui.toast({
        message: "Title and content are required",
        tone: "warning",
        durationMs: 2e3
      });
      return;
    }
    setSaving(true);
    try {
      await onSaveMemory(projectId, {
        ...editingId ? { id: editingId } : {},
        title: title.trim(),
        content: content.trim(),
        category,
        pinned,
        tags: tagsInput
      });
      sdk.ui.toast({
        message: editingId ? "Memory updated" : "Memory saved",
        tone: "success",
        durationMs: 1800
      });
      setFormOpen(false);
      resetForm();
    } catch (err) {
      sdk.ui.toast({
        message: "Failed to save memory",
        detail: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setSaving(false);
    }
  };
  const handleTogglePin = async (item) => {
    try {
      await onSaveMemory(projectId, {
        id: item.id,
        title: item.title,
        content: item.content,
        category: item.category,
        pinned: !item.pinned,
        tags: item.tags
      });
    } catch (err) {
      sdk.ui.toast({
        message: "Failed to update pin state",
        detail: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    }
  };
  const handleDelete = async (item) => {
    try {
      await onDeleteMemory(projectId, item.id);
      if (editingId === item.id) {
        setFormOpen(false);
        resetForm();
      }
      sdk.ui.toast({
        message: `Deleted "${item.title}"`,
        tone: "info",
        durationMs: 1800
      });
    } catch (err) {
      sdk.ui.toast({
        message: "Failed to delete memory",
        detail: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    }
  };
  const handleExportMarkdown = async () => {
    setExporting(true);
    try {
      const res = await sdk.worker.call(
        "memory.exportMarkdown",
        {},
        projectId ? { projectId } : void 0
      );
      if (res?.written) {
        const count = res.count ?? 0;
        sdk.ui.toast({
          message: `Exported ${count} memor${count === 1 ? "y" : "ies"} to ${res.path ?? "docs/PROJECT_MEMORY.md"}`,
          tone: "success",
          durationMs: 2600
        });
      } else {
        sdk.ui.toast({
          message: "Could not write docs/PROJECT_MEMORY.md",
          detail: res?.error || "Workspace filesystem is read-only or unavailable.",
          tone: "warning",
          durationMs: 3200
        });
      }
    } catch (err) {
      sdk.ui.toast({
        message: "Export failed",
        detail: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setExporting(false);
    }
  };
  return /* @__PURE__ */ jsxs3("div", { className: "pm-studio", children: [
    /* @__PURE__ */ jsxs3("header", { className: "pm-studio-header", children: [
      /* @__PURE__ */ jsxs3("div", { className: "pm-studio-brand", children: [
        /* @__PURE__ */ jsx4(Brain, { size: 17, className: "pm-icon-active", "aria-hidden": "true" }),
        /* @__PURE__ */ jsxs3("div", { className: "pm-studio-title-wrap", children: [
          /* @__PURE__ */ jsx4("div", { className: "pm-studio-title", children: "Project Memory Studio" }),
          /* @__PURE__ */ jsxs3("div", { className: "pm-studio-subtitle", children: [
            state.items.length,
            " entries \xB7 ",
            state.pinnedCount,
            " pinned",
            state.storageMode === "memory" ? " \xB7 in-memory fallback" : " \xB7 .atelier/project-memory.json"
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsxs3("div", { className: "pm-studio-actions", children: [
        /* @__PURE__ */ jsxs3(
          "label",
          {
            className: "pm-switch-label",
            title: "Automatically inject pinned and relevant memories into prompts",
            children: [
              /* @__PURE__ */ jsx4(
                Switch,
                {
                  checked: state.autoInject,
                  "aria-label": "Auto-Inject project memories",
                  onCheckedChange: (checked) => void onToggleAutoInject(projectId, checked)
                }
              ),
              /* @__PURE__ */ jsx4("span", { children: "Auto-Inject" })
            ]
          }
        ),
        /* @__PURE__ */ jsx4(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "icon-sm",
            disabled: refreshing,
            title: "Refresh memories",
            "aria-label": "Refresh memories",
            onClick: () => void handleManualRefresh(),
            children: /* @__PURE__ */ jsx4(
              RefreshCw,
              {
                size: 13,
                className: refreshing ? "pm-spin" : void 0,
                "aria-hidden": "true"
              }
            )
          }
        ),
        /* @__PURE__ */ jsxs3(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "sm",
            className: "pm-btn-sm",
            disabled: exporting,
            title: "Write docs/PROJECT_MEMORY.md",
            onClick: () => void handleExportMarkdown(),
            children: [
              /* @__PURE__ */ jsx4(Download, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx4("span", { children: exporting ? "Exporting..." : "Export Markdown" })
            ]
          }
        ),
        /* @__PURE__ */ jsxs3(
          Button,
          {
            type: "button",
            variant: "default",
            size: "sm",
            className: "pm-btn-sm",
            onClick: () => formOpen && !editingId ? setFormOpen(false) : openNewForm(),
            children: [
              /* @__PURE__ */ jsx4(Plus, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx4("span", { children: "Add Memory" })
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs3("div", { className: "pm-toolbar", children: [
      /* @__PURE__ */ jsx4("div", { className: "pm-tabs", role: "tablist", "aria-label": "Filter by category", children: CATEGORIES.map((cat) => /* @__PURE__ */ jsxs3(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": activeCategory === cat.id,
          className: "pm-tab-btn",
          "data-active": activeCategory === cat.id ? "true" : "false",
          onClick: () => setActiveCategory(cat.id),
          children: [
            /* @__PURE__ */ jsx4("span", { children: cat.label }),
            categoryCounts[cat.id] > 0 && /* @__PURE__ */ jsx4("span", { className: "pm-tab-count", children: categoryCounts[cat.id] })
          ]
        },
        cat.id
      )) }),
      /* @__PURE__ */ jsxs3("div", { className: "pm-search-wrap", children: [
        /* @__PURE__ */ jsx4("span", { className: "pm-search-icon", "aria-hidden": "true", children: /* @__PURE__ */ jsx4(Search, { size: 12 }) }),
        /* @__PURE__ */ jsx4(
          Input,
          {
            type: "text",
            className: "pm-search-input",
            value: search,
            "aria-label": "Search memories",
            onChange: (e) => setSearch(e.target.value),
            placeholder: "Search title, content, or #tag..."
          }
        ),
        search && /* @__PURE__ */ jsx4(
          "button",
          {
            type: "button",
            className: "pm-icon-btn pm-search-clear",
            onClick: () => setSearch(""),
            title: "Clear search",
            "aria-label": "Clear search",
            children: /* @__PURE__ */ jsx4(X, { size: 11, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs3("div", { className: "pm-studio-main", children: [
      state.error && /* @__PURE__ */ jsxs3("div", { className: "pm-error-banner", role: "alert", children: [
        /* @__PURE__ */ jsx4(CircleExclamationPoint, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx4("span", { children: state.error })
      ] }),
      formOpen && /* @__PURE__ */ jsx4(
        MemoryForm,
        {
          editingId,
          title,
          category,
          content,
          tagsInput,
          pinned,
          saving,
          ui,
          setTitle,
          setCategory,
          setContent,
          setTagsInput,
          setPinned,
          onClose: () => {
            setFormOpen(false);
            resetForm();
          },
          onSubmit: (e) => void handleSubmit(e)
        }
      ),
      /* @__PURE__ */ jsx4(
        MemoryCardList,
        {
          filteredItems,
          totalItemsCount: state.items.length,
          formOpen,
          ui,
          onOpenNewForm: openNewForm,
          onTogglePin: handleTogglePin,
          onEdit: openEditForm,
          onDelete: handleDelete
        }
      )
    ] })
  ] });
}

// examples/plugins/project-memory/src/client/styles.css
var styles_default = "/**\n * @file examples/plugins/project-memory/src/client/styles.css\n * @implementation Project Memory \u6839\u4F5C\u7528\u57DF\u3001\u8F93\u5165\u5DE5\u5177\u680F\u5FBD\u7AE0\u3001\u4FA7\u8FB9\u680F\u901F\u89C8\u4E0E\u5206\u7C7B\u6807\u7B7E\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* Project Memory \u2014 Scoped Styles (Atelier --ui-* design tokens) */\n\n[data-plugin-id='community.project-memory'] {\n  --pm-radius: var(--radius-sm, 6px);\n  --pm-bg: var(--ui-background, #f4f5f8);\n  --pm-fg: var(--ui-foreground, #141518);\n  --pm-card: var(--ui-card, #ffffff);\n  --pm-sidebar: var(--ui-sidebar, #f8f9fb);\n  --pm-surface: var(--ui-muted, #eceef3);\n  --pm-muted: var(--ui-muted-foreground, #595d66);\n  --pm-hover: var(--ui-accent, #e9ebef);\n  --pm-active: var(--ui-selected, #e2e4ea);\n  --pm-primary: var(--ui-primary, #18181b);\n  --pm-primary-fg: var(--ui-primary-foreground, #ffffff);\n  --pm-border: var(--ui-border, #e4e5e9);\n  --pm-success: var(--ui-success, #16a34a);\n  --pm-warning: var(--ui-warning, #d97706);\n  --pm-danger: var(--ui-destructive, #dc2626);\n  --pm-info: var(--ui-info, #2563eb);\n\n  color: var(--pm-fg);\n  font-family: var(--font-body, system-ui, -apple-system, sans-serif);\n}\n\n/* \u2500\u2500 Composer Toolbar Pill \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-pill-group {\n  display: inline-flex;\n  align-items: center;\n  border-radius: 999px;\n  border: 1px solid var(--pm-border);\n  background: var(--pm-bg);\n  overflow: hidden;\n  transition:\n    border-color 120ms ease,\n    background-color 120ms ease,\n    opacity 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-pill-group[data-enabled='true'] {\n  border-color: color-mix(in srgb, var(--pm-primary) 35%, var(--pm-border));\n  background: color-mix(in srgb, var(--pm-primary) 8%, var(--pm-bg));\n}\n\n[data-plugin-id='community.project-memory'] .pm-pill-group[data-enabled='false'] {\n  opacity: 0.68;\n}\n\n[data-plugin-id='community.project-memory'] .pm-pill-main {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 2px 8px;\n  border: none;\n  background: transparent;\n  color: var(--pm-fg);\n  font-size: 11px;\n  font-weight: 500;\n  line-height: 1.4;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: background-color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-pill-main:hover {\n  background: var(--pm-hover);\n}\n\n[data-plugin-id='community.project-memory'] .pm-pill-toggle {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  padding: 2px 6px;\n  border: none;\n  border-left: 1px solid var(--pm-border);\n  background: transparent;\n  color: var(--pm-muted);\n  cursor: pointer;\n  height: 22px;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-pill-toggle:hover {\n  background: var(--pm-hover);\n  color: var(--pm-fg);\n}\n\n[data-plugin-id='community.project-memory'] .pm-icon-active {\n  color: var(--pm-primary);\n}\n\n[data-plugin-id='community.project-memory'] .pm-icon-muted {\n  color: var(--pm-muted);\n}\n\n/* \u2500\u2500 Sidebar Quick List (no redundant outer chrome; host wraps sidebar-section) \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-sidebar-body {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-sidebar-meta {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 0 2px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-sidebar-stats {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  font-size: 11px;\n  color: var(--pm-muted);\n  min-width: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-status-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  flex-shrink: 0;\n  background: var(--pm-muted);\n  opacity: 0.45;\n}\n\n[data-plugin-id='community.project-memory'] .pm-status-dot[data-active='true'] {\n  background: var(--pm-success);\n  opacity: 1;\n}\n\n[data-plugin-id='community.project-memory'] .pm-sidebar-list {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-sidebar-empty {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 8px;\n  border-radius: var(--pm-radius);\n  border: 1px dashed var(--pm-border);\n  font-size: 11px;\n  line-height: 1.4;\n  color: var(--pm-muted);\n}\n\n[data-plugin-id='community.project-memory'] .pm-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  width: 100%;\n  min-width: 0;\n  padding: 4px 6px;\n  border: none;\n  border-radius: var(--pm-radius);\n  background: transparent;\n  color: var(--pm-fg);\n  font-size: 12px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-row:hover {\n  background: var(--pm-hover);\n}\n\n[data-plugin-id='community.project-memory'] .pm-row-title {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.project-memory'] .pm-view-all-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  align-self: flex-start;\n  padding: 3px 6px;\n  border: none;\n  border-radius: var(--pm-radius);\n  background: transparent;\n  color: var(--pm-muted);\n  font-size: 11px;\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-view-all-btn:hover {\n  background: var(--pm-hover);\n  color: var(--pm-fg);\n}\n\n/* \u2500\u2500 Category Badges & Tags \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-cat-badge {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  border-radius: 999px;\n  padding: 1px 6px;\n  font-size: 10px;\n  font-weight: 600;\n  letter-spacing: 0.02em;\n  text-transform: uppercase;\n  flex-shrink: 0;\n  line-height: 1.4;\n  border: 1px solid transparent;\n}\n\n[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-rule {\n  color: var(--pm-success);\n  background: color-mix(in srgb, var(--pm-success) 14%, transparent);\n  border-color: color-mix(in srgb, var(--pm-success) 24%, transparent);\n}\n\n[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-adr {\n  color: var(--pm-info);\n  background: color-mix(in srgb, var(--pm-info) 14%, transparent);\n  border-color: color-mix(in srgb, var(--pm-info) 24%, transparent);\n}\n\n[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-pitfall {\n  color: var(--pm-warning);\n  background: color-mix(in srgb, var(--pm-warning) 15%, transparent);\n  border-color: color-mix(in srgb, var(--pm-warning) 26%, transparent);\n}\n\n[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-command {\n  color: color-mix(in srgb, var(--pm-info) 65%, var(--pm-danger));\n  background: color-mix(\n    in srgb,\n    color-mix(in srgb, var(--pm-info) 65%, var(--pm-danger)) 14%,\n    transparent\n  );\n  border-color: color-mix(\n    in srgb,\n    color-mix(in srgb, var(--pm-info) 65%, var(--pm-danger)) 24%,\n    transparent\n  );\n}\n\n[data-plugin-id='community.project-memory'] .pm-cat-badge.pm-cat-note {\n  color: var(--pm-muted);\n  background: var(--pm-surface);\n  border-color: var(--pm-border);\n}\n\n[data-plugin-id='community.project-memory'] .pm-tag {\n  display: inline-flex;\n  align-items: center;\n  border-radius: 4px;\n  padding: 1px 6px;\n  font-size: 10.5px;\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);\n  background: var(--pm-surface);\n  color: var(--pm-muted);\n  border: 1px solid var(--pm-border);\n}\n";

// examples/plugins/project-memory/src/client/styles/studio.css
var studio_default = "/**\n * @file examples/plugins/project-memory/src/client/styles/studio.css\n * @implementation Project Memory \u7BA1\u7406\u53F0\u5E03\u5C40\u3001\u7B5B\u9009\u641C\u7D22\u680F\u4E0E\u5185\u8054\u8868\u5355\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* \u2500\u2500 Studio Surface Layout \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-studio {\n  display: flex;\n  flex-direction: column;\n  height: 100%;\n  min-height: 0;\n  overflow: hidden;\n  background: var(--pm-bg);\n}\n\n[data-plugin-id='community.project-memory'] .pm-studio-header {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 12px 16px;\n  border-bottom: 1px solid var(--pm-border);\n  background: var(--pm-card);\n}\n\n[data-plugin-id='community.project-memory'] .pm-studio-brand {\n  display: flex;\n  align-items: center;\n  gap: 9px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-studio-title-wrap {\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n  min-width: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-studio-title {\n  font-size: 14px;\n  font-weight: 600;\n  color: var(--pm-fg);\n  line-height: 1.3;\n}\n\n[data-plugin-id='community.project-memory'] .pm-studio-subtitle {\n  font-size: 11px;\n  color: var(--pm-muted);\n  line-height: 1.3;\n}\n\n[data-plugin-id='community.project-memory'] .pm-studio-actions {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.project-memory'] .pm-switch-label {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  font-size: 11.5px;\n  color: var(--pm-muted);\n  cursor: pointer;\n  user-select: none;\n}\n\n/* \u2500\u2500 Filter & Search Bar \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-toolbar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 10px 16px;\n  border-bottom: 1px solid var(--pm-border);\n  background: var(--pm-card);\n}\n\n[data-plugin-id='community.project-memory'] .pm-tabs {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 2px;\n  padding: 2px;\n  border-radius: calc(var(--pm-radius) + 1px);\n  background: var(--pm-surface);\n  border: 1px solid var(--pm-border);\n}\n\n[data-plugin-id='community.project-memory'] .pm-tab-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  padding: 3px 8px;\n  border: 1px solid transparent;\n  border-radius: var(--pm-radius);\n  background: transparent;\n  color: var(--pm-muted);\n  font-size: 11.5px;\n  line-height: 1.35;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease,\n    border-color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-tab-btn:hover {\n  background: var(--pm-hover);\n  color: var(--pm-fg);\n}\n\n[data-plugin-id='community.project-memory'] .pm-tab-btn[data-active='true'] {\n  background: var(--pm-card);\n  border-color: var(--pm-border);\n  color: var(--pm-fg);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.project-memory'] .pm-tab-count {\n  font-size: 10px;\n  color: var(--pm-muted);\n}\n\n[data-plugin-id='community.project-memory'] .pm-search-wrap {\n  position: relative;\n  min-width: 200px;\n  flex: 0 1 280px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-search-icon {\n  position: absolute;\n  left: 9px;\n  top: 50%;\n  transform: translateY(-50%);\n  color: var(--pm-muted);\n  pointer-events: none;\n  display: inline-flex;\n}\n\n[data-plugin-id='community.project-memory'] .pm-search-input {\n  height: 28px;\n  font-size: 12px;\n  padding-left: 28px;\n  padding-right: 26px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-search-clear {\n  position: absolute;\n  right: 4px;\n  top: 50%;\n  transform: translateY(-50%);\n  width: 20px;\n  height: 20px;\n}\n\n/* \u2500\u2500 Main Scroll Area \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-studio-main {\n  flex: 1;\n  min-height: 0;\n  overflow-y: auto;\n  padding: 14px 16px;\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-error-banner {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  padding: 8px 10px;\n  border-radius: var(--pm-radius);\n  border: 1px solid color-mix(in srgb, var(--pm-danger) 35%, transparent);\n  background: color-mix(in srgb, var(--pm-danger) 9%, transparent);\n  color: var(--pm-danger);\n  font-size: 12px;\n}\n\n/* \u2500\u2500 Cards & Inline Form \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-card {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 12px 14px;\n  border-radius: calc(var(--pm-radius) + 2px);\n  border: 1px solid var(--pm-border);\n  background: var(--pm-card);\n  transition: border-color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-card:hover {\n  border-color: color-mix(in srgb, var(--pm-primary) 28%, var(--pm-border));\n}\n\n[data-plugin-id='community.project-memory'] .pm-card[data-pinned='true'] {\n  border-left: 3px solid var(--pm-primary);\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-card {\n  border-color: color-mix(in srgb, var(--pm-primary) 40%, var(--pm-border));\n  background: color-mix(in srgb, var(--pm-primary) 3%, var(--pm-card));\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-heading {\n  font-size: 12.5px;\n  font-weight: 600;\n  color: var(--pm-fg);\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-row {\n  display: flex;\n  gap: 8px;\n  flex-wrap: wrap;\n  align-items: center;\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-title-input {\n  flex: 1 1 240px;\n  min-width: 0;\n  height: 30px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-textarea {\n  width: 100%;\n  min-width: 0;\n  min-height: 84px;\n  padding: 8px 10px;\n  border-radius: var(--pm-radius);\n  border: 1px solid var(--pm-border);\n  background: var(--pm-bg);\n  color: var(--pm-fg);\n  font-size: 12px;\n  font-family: inherit;\n  line-height: 1.45;\n  resize: vertical;\n  outline: none;\n  box-sizing: border-box;\n  transition: border-color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-textarea:focus {\n  border-color: var(--pm-primary);\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-footer {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-meta-inputs {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  flex: 1 1 240px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.project-memory'] .pm-tags-input {\n  max-width: 240px;\n  height: 28px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-checkbox-label {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  font-size: 11.5px;\n  color: var(--pm-fg);\n  cursor: pointer;\n  user-select: none;\n}\n\n[data-plugin-id='community.project-memory'] .pm-form-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n";

// examples/plugins/project-memory/src/client/styles/cards.css
var cards_default = "/**\n * @file examples/plugins/project-memory/src/client/styles/cards.css\n * @implementation Project Memory \u5361\u7247\u5185\u5BB9\u3001\u7A7A\u72B6\u6001\u3001\u7D27\u51D1\u6309\u94AE\u4E0E\u52A8\u753B\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* \u2500\u2500 Card Internals \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-card-top {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-card-heading {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  flex-wrap: wrap;\n  min-width: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-card-title {\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--pm-fg);\n  word-break: break-word;\n}\n\n[data-plugin-id='community.project-memory'] .pm-pinned-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  font-size: 10.5px;\n  color: var(--pm-primary);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.project-memory'] .pm-card-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.project-memory'] .pm-icon-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 24px;\n  height: 24px;\n  border: none;\n  background: transparent;\n  color: var(--pm-muted);\n  border-radius: 5px;\n  cursor: pointer;\n  padding: 0;\n  flex-shrink: 0;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.project-memory'] .pm-icon-btn:hover {\n  background: var(--pm-hover);\n  color: var(--pm-fg);\n}\n\n[data-plugin-id='community.project-memory'] .pm-icon-btn-danger:hover {\n  background: color-mix(in srgb, var(--pm-danger) 12%, transparent);\n  color: var(--pm-danger);\n}\n\n[data-plugin-id='community.project-memory'] .pm-card-content {\n  font-size: 12.5px;\n  line-height: 1.5;\n  color: var(--pm-fg);\n  white-space: pre-wrap;\n  word-break: break-word;\n}\n\n[data-plugin-id='community.project-memory'] .pm-code-block {\n  margin: 0;\n  padding: 7px 10px;\n  border-radius: var(--pm-radius);\n  background: var(--pm-surface);\n  border: 1px solid var(--pm-border);\n  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);\n  font-size: 11.5px;\n  line-height: 1.45;\n  color: var(--pm-fg);\n  white-space: pre-wrap;\n  word-break: break-word;\n}\n\n[data-plugin-id='community.project-memory'] .pm-card-footer {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n  margin-top: 2px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-tags-row {\n  display: flex;\n  align-items: center;\n  gap: 5px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.project-memory'] .pm-updated-at {\n  font-size: 10.5px;\n  color: var(--pm-muted);\n}\n\n/* \u2500\u2500 Empty State \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-empty-state {\n  padding: 32px 16px;\n  text-align: center;\n  color: var(--pm-muted);\n  font-size: 12.5px;\n  border: 1px dashed var(--pm-border);\n  border-radius: calc(var(--pm-radius) + 2px);\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 10px;\n  background: var(--pm-card);\n}\n\n/* \u2500\u2500 Compact Host Button Overrides \u2500\u2500 */\n[data-plugin-id='community.project-memory'] .pm-btn-xs {\n  height: 22px;\n  padding: 0 7px;\n  font-size: 11px;\n  gap: 4px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-btn-sm {\n  height: 28px;\n  padding: 0 10px;\n  font-size: 11.5px;\n  gap: 5px;\n}\n\n[data-plugin-id='community.project-memory'] .pm-spin {\n  animation: pm-spin-anim 900ms linear infinite;\n}\n\n@keyframes pm-spin-anim {\n  from {\n    transform: rotate(0deg);\n  }\n  to {\n    transform: rotate(360deg);\n  }\n}\n";

// examples/plugins/project-memory/src/client/index.tsx
import { jsx as jsx5, jsxs as jsxs4 } from "react/jsx-runtime";
var stylesText = [styles_default, studio_default, cards_default].join("\n\n");
var STYLE_SELECTOR = `style[data-atelier-plugin="${PLUGIN_ID}"]`;
function injectStyles() {
  if (typeof document === "undefined") return () => {
  };
  let styleEl = document.head.querySelector(STYLE_SELECTOR);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.setAttribute("data-atelier-plugin", PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector(STYLE_SELECTOR);
    if (existing) existing.remove();
  };
}
var cleanupStyles = null;
function activate(sdk) {
  cleanupStyles = injectStyles();
  const hostUi = {
    Button: sdk.ui.components.Button,
    Badge: sdk.ui.components.Badge,
    Input: sdk.ui.components.Input,
    Switch: sdk.ui.components.Switch
  };
  const listeners = /* @__PURE__ */ new Set();
  const stateByProject = /* @__PURE__ */ new Map();
  function getProjectKey(projectId) {
    return projectId || "__global__";
  }
  function getSnapshot(projectId) {
    const key = getProjectKey(projectId);
    return stateByProject.get(key) || {
      autoInject: true,
      items: [],
      pinnedCount: 0,
      storageMode: "fs",
      loading: true,
      error: ""
    };
  }
  function setSnapshot(projectId, next) {
    const key = getProjectKey(projectId);
    stateByProject.set(key, next);
    for (const fn of listeners) fn(key, next);
  }
  function snapshotFromResponse(res, fallbackItems = [], autoInjectDefault = true) {
    const items = Array.isArray(res?.items) ? res.items : fallbackItems;
    return {
      autoInject: res?.autoInject !== void 0 ? Boolean(res.autoInject) : autoInjectDefault,
      items,
      pinnedCount: typeof res?.pinnedCount === "number" ? res.pinnedCount : items.filter((item) => item.pinned).length,
      storageMode: res?.storageMode === "memory" ? "memory" : "fs",
      loading: false,
      error: ""
    };
  }
  async function refreshMemories(projectId) {
    const prev = getSnapshot(projectId);
    try {
      const res = await sdk.worker.call(
        "memory.list",
        {},
        projectId ? { projectId } : void 0
      );
      setSnapshot(projectId, snapshotFromResponse(res));
    } catch (err) {
      setSnapshot(projectId, {
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }
  async function toggleAutoInject(projectId, nextValue) {
    try {
      const res = await sdk.worker.call(
        "memory.setAutoInject",
        { enabled: nextValue },
        projectId ? { projectId } : void 0
      );
      setSnapshot(
        projectId,
        snapshotFromResponse(res, getSnapshot(projectId).items, Boolean(res?.autoInject))
      );
      sdk.ui.toast({
        message: nextValue ? "Project Memory auto-inject enabled" : "Project Memory auto-inject paused",
        tone: "info",
        durationMs: 1800
      });
    } catch (err) {
      sdk.ui.toast({
        message: "Failed to update auto-inject",
        detail: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    }
  }
  async function saveMemory(projectId, payload) {
    const res = await sdk.worker.call(
      "memory.upsert",
      payload,
      projectId ? { projectId } : void 0
    );
    setSnapshot(projectId, snapshotFromResponse(res));
    return res;
  }
  async function deleteMemory(projectId, id) {
    const res = await sdk.worker.call(
      "memory.delete",
      { id },
      projectId ? { projectId } : void 0
    );
    setSnapshot(projectId, snapshotFromResponse(res));
    return res;
  }
  function useProjectMemory(projectId) {
    const key = getProjectKey(projectId);
    const [state, setState] = useState2(() => getSnapshot(projectId));
    useEffect2(() => {
      let alive = true;
      setState(getSnapshot(projectId));
      const onChange = (changedKey, nextState) => {
        if (alive && changedKey === key) setState(nextState);
      };
      listeners.add(onChange);
      void refreshMemories(projectId);
      let unsubEvent = null;
      void sdk.worker.onEvent(
        (evt) => {
          if (evt?.event === "memory.updated") {
            void refreshMemories(projectId);
          }
        },
        projectId ? { projectId } : void 0
      ).then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      }).catch(() => void 0);
      return () => {
        alive = false;
        listeners.delete(onChange);
        unsubEvent?.();
      };
    }, [projectId, key]);
    return state;
  }
  const openStudio = (params = {}) => {
    sdk.ui.openSurface({
      surfaceId: "memory-studio",
      resourceKey: "memory-studio",
      title: "Project Memory",
      params
    });
  };
  function ComposerMemoryIndicator({ projectId }) {
    const state = useProjectMemory(projectId);
    const enabled = state.autoInject;
    const pinnedCount = state.pinnedCount;
    return /* @__PURE__ */ jsxs4(
      "div",
      {
        className: "pm-pill-group",
        "data-enabled": enabled ? "true" : "false",
        title: enabled ? `${pinnedCount} pinned project memor${pinnedCount === 1 ? "y" : "ies"} auto-injected into prompts` : "Project Memory auto-inject is paused (click toggle to enable)",
        children: [
          /* @__PURE__ */ jsxs4("button", { type: "button", className: "pm-pill-main", onClick: () => openStudio(), children: [
            /* @__PURE__ */ jsx5(
              Brain,
              {
                size: 12,
                className: enabled ? "pm-icon-active" : "pm-icon-muted",
                "aria-hidden": "true"
              }
            ),
            /* @__PURE__ */ jsxs4("span", { children: [
              "Memory: ",
              pinnedCount
            ] })
          ] }),
          /* @__PURE__ */ jsx5(
            "button",
            {
              type: "button",
              className: "pm-pill-toggle",
              title: enabled ? "Disable auto-inject" : "Enable auto-inject",
              "aria-label": enabled ? "Disable auto-inject" : "Enable auto-inject",
              onClick: (e) => {
                e.stopPropagation();
                void toggleAutoInject(projectId, !enabled);
              },
              children: /* @__PURE__ */ jsx5(
                Power,
                {
                  size: 11,
                  className: enabled ? "pm-icon-active" : "pm-icon-muted",
                  "aria-hidden": "true"
                }
              )
            }
          )
        ]
      }
    );
  }
  function SidebarMemoryQuickList({ projectId }) {
    const state = useProjectMemory(projectId);
    const { Button, Badge } = hostUi;
    const pinnedItems = useMemo3(
      () => state.items.filter((item) => item.pinned).slice(0, 6),
      [state.items]
    );
    return /* @__PURE__ */ jsxs4("div", { className: "pm-sidebar-body", children: [
      /* @__PURE__ */ jsxs4("div", { className: "pm-sidebar-meta", children: [
        /* @__PURE__ */ jsxs4("div", { className: "pm-sidebar-stats", children: [
          /* @__PURE__ */ jsx5(
            "span",
            {
              className: "pm-status-dot",
              "data-active": state.autoInject ? "true" : "false",
              title: state.autoInject ? "Auto-inject active" : "Auto-inject paused"
            }
          ),
          /* @__PURE__ */ jsxs4("span", { children: [
            state.pinnedCount,
            " pinned \xB7 ",
            state.items.length,
            " total"
          ] })
        ] }),
        /* @__PURE__ */ jsxs4(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "pm-btn-xs",
            title: "Add a new project memory",
            onClick: () => openStudio({ compose: true }),
            children: [
              /* @__PURE__ */ jsx5(Plus, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: "Add" })
            ]
          }
        )
      ] }),
      pinnedItems.length === 0 ? /* @__PURE__ */ jsxs4("div", { className: "pm-sidebar-empty", children: [
        /* @__PURE__ */ jsx5("span", { children: state.loading ? "Loading project memories..." : "No pinned memories yet. Pin rules or ADRs to auto-inject them into every session." }),
        !state.loading && /* @__PURE__ */ jsx5("div", { children: /* @__PURE__ */ jsxs4(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            className: "pm-btn-xs",
            onClick: () => openStudio({ compose: true }),
            children: [
              /* @__PURE__ */ jsx5(Plus, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: "Add Memory" })
            ]
          }
        ) })
      ] }) : /* @__PURE__ */ jsxs4("div", { className: "pm-sidebar-list", children: [
        pinnedItems.map((item) => /* @__PURE__ */ jsxs4(
          "button",
          {
            type: "button",
            className: "pm-row",
            title: `${item.title}
${item.content}`,
            onClick: () => openStudio({ editId: item.id }),
            children: [
              /* @__PURE__ */ jsx5(CategoryBadge, { category: item.category, Badge }),
              /* @__PURE__ */ jsx5("span", { className: "pm-row-title", children: item.title })
            ]
          },
          item.id
        )),
        state.items.length > pinnedItems.length && /* @__PURE__ */ jsxs4("button", { type: "button", className: "pm-view-all-btn", onClick: () => openStudio(), children: [
          /* @__PURE__ */ jsxs4("span", { children: [
            "View all ",
            state.items.length,
            " memories"
          ] }),
          /* @__PURE__ */ jsx5(ArrowRight, { size: 11, "aria-hidden": "true" })
        ] })
      ] })
    ] });
  }
  function MemoryStudioSurfaceHost(props) {
    const state = useProjectMemory(props.projectId);
    const stableRefresh = useCallback2((pid) => refreshMemories(pid), []);
    const stableToggle = useCallback2(
      (pid, next) => toggleAutoInject(pid, next),
      []
    );
    const stableSave = useCallback2(
      (pid, payload) => saveMemory(pid, payload),
      []
    );
    const stableDelete = useCallback2((pid, id) => deleteMemory(pid, id), []);
    return /* @__PURE__ */ jsx5(
      MemoryStudioSurface,
      {
        ...props,
        sdk,
        ui: hostUi,
        state,
        onRefresh: stableRefresh,
        onToggleAutoInject: stableToggle,
        onSaveMemory: stableSave,
        onDeleteMemory: stableDelete
      }
    );
  }
  const disposables = [
    sdk.ui.registerSlot({
      id: "memory-indicator",
      slot: "composer-toolbar",
      order: 20,
      render: ComposerMemoryIndicator
    }),
    sdk.ui.registerSlot({
      id: "memory-quick-list",
      slot: "sidebar-section",
      order: 25,
      render: SidebarMemoryQuickList
    }),
    sdk.ui.registerSurface({
      id: "memory-studio",
      title: "Project Memory",
      icon: "sparkles",
      singleton: true,
      render: MemoryStudioSurfaceHost
    }),
    sdk.ui.registerCommand({
      id: "open-studio",
      title: "Project Memory: Open Memory Studio",
      run: () => openStudio()
    })
  ];
  return () => {
    for (const dispose of disposables) {
      try {
        dispose?.();
      } catch {
      }
    }
    listeners.clear();
    stateByProject.clear();
    cleanupStyles?.();
    cleanupStyles = null;
  };
}
function deactivate() {
  cleanupStyles?.();
  cleanupStyles = null;
}
export {
  activate,
  deactivate
};
