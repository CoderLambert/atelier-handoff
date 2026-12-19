// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/api-studio/src/client/index.tsx
import { useCallback as useCallback2, useEffect as useEffect15, useRef as useRef14, useState as useState17 } from "react";

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/createLucideIcon.mjs
import { forwardRef as forwardRef2, createElement as createElement3 } from "react";

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toKebabCase.mjs
var toKebabCase = (string2) => string2?.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toLucideIconData.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toCamelCase.mjs
var toCamelCase = (string2) => {
  let out = "";
  let upperNext = false;
  for (const ch of string2) {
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/toPascalCase.mjs
var toPascalCase = (string2) => {
  const camelCase = toCamelCase(string2);
  return camelCase.charAt(0).toUpperCase() + camelCase.slice(1);
};

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/Icon.mjs
import { forwardRef, createElement as createElement2 } from "react";

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/mergeClasses.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/build/defaultAttributes.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconNode.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/build/buildLucideIconForReact.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/shared/src/utils/hasA11yProp.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/context.mjs
import { createContext, useContext, useMemo, createElement } from "react";
var LucideContext = createContext({});
var useLucideContext = () => useContext(LucideContext);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/Icon.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/createLucideIcon.mjs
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

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/activity.mjs
var __iconData = {
  name: "activity",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2",
        key: "169zse"
      }
    ]
  ]
};
__iconData.node;
var Activity = createLucideIcon(__iconData);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/arrow-down-left.mjs
var __iconData2 = {
  name: "arrow-down-left",
  size: 24,
  node: [
    ["path", { d: "M17 7 7 17", key: "15tmo1" }],
    ["path", { d: "M17 17H7V7", key: "1org7z" }]
  ]
};
__iconData2.node;
var ArrowDownLeft = createLucideIcon(__iconData2);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/arrow-down.mjs
var __iconData3 = {
  name: "arrow-down",
  size: 24,
  node: [
    ["path", { d: "M12 5v14", key: "s699le" }],
    ["path", { d: "m19 12-7 7-7-7", key: "1idqje" }]
  ]
};
__iconData3.node;
var ArrowDown = createLucideIcon(__iconData3);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/arrow-left.mjs
var __iconData4 = {
  name: "arrow-left",
  size: 24,
  node: [
    ["path", { d: "m12 19-7-7 7-7", key: "1l729n" }],
    ["path", { d: "M19 12H5", key: "x3x0zl" }]
  ]
};
__iconData4.node;
var ArrowLeft = createLucideIcon(__iconData4);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/arrow-right.mjs
var __iconData5 = {
  name: "arrow-right",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "m12 5 7 7-7 7", key: "xquz4c" }]
  ]
};
__iconData5.node;
var ArrowRight = createLucideIcon(__iconData5);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/arrow-up-right.mjs
var __iconData6 = {
  name: "arrow-up-right",
  size: 24,
  node: [
    ["path", { d: "M7 7h10v10", key: "1tivn9" }],
    ["path", { d: "M7 17 17 7", key: "1vkiza" }]
  ]
};
__iconData6.node;
var ArrowUpRight = createLucideIcon(__iconData6);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/arrow-up.mjs
var __iconData7 = {
  name: "arrow-up",
  size: 24,
  node: [
    ["path", { d: "m5 12 7-7 7 7", key: "hav0vg" }],
    ["path", { d: "M12 19V5", key: "x0mq9r" }]
  ]
};
__iconData7.node;
var ArrowUp = createLucideIcon(__iconData7);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/book-open.mjs
var __iconData8 = {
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
__iconData8.node;
var BookOpen = createLucideIcon(__iconData8);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/bookmark-plus.mjs
var __iconData9 = {
  name: "bookmark-plus",
  size: 24,
  node: [
    ["path", { d: "M12 7v6", key: "lw1j43" }],
    ["path", { d: "M15 10H9", key: "o6yqo3" }],
    [
      "path",
      {
        d: "M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z",
        key: "oz39mx"
      }
    ]
  ]
};
__iconData9.node;
var BookmarkPlus = createLucideIcon(__iconData9);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/braces.mjs
var __iconData10 = {
  name: "braces",
  size: 24,
  node: [
    [
      "path",
      { d: "M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1", key: "ezmyqa" }
    ],
    [
      "path",
      {
        d: "M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1",
        key: "e1hn23"
      }
    ]
  ],
  aliases: ["curly-braces"]
};
__iconData10.node;
var Braces = createLucideIcon(__iconData10);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/check.mjs
var __iconData11 = {
  name: "check",
  size: 24,
  node: [["path", { d: "M20 6 9 17l-5-5", key: "1gmf2c" }]]
};
__iconData11.node;
var Check = createLucideIcon(__iconData11);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/chevron-down.mjs
var __iconData12 = {
  name: "chevron-down",
  size: 24,
  node: [["path", { d: "m6 9 6 6 6-6", key: "qrunsl" }]]
};
__iconData12.node;
var ChevronDown = createLucideIcon(__iconData12);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/chevron-right.mjs
var __iconData13 = {
  name: "chevron-right",
  size: 24,
  node: [["path", { d: "m9 18 6-6-6-6", key: "mthhwq" }]]
};
__iconData13.node;
var ChevronRight = createLucideIcon(__iconData13);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/chevrons-down-up.mjs
var __iconData14 = {
  name: "chevrons-down-up",
  size: 24,
  node: [
    ["path", { d: "m7 20 5-5 5 5", key: "13a0gw" }],
    ["path", { d: "m7 4 5 5 5-5", key: "1kwcof" }]
  ]
};
__iconData14.node;
var ChevronsDownUp = createLucideIcon(__iconData14);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/chevrons-up-down.mjs
var __iconData15 = {
  name: "chevrons-up-down",
  size: 24,
  node: [
    ["path", { d: "m7 15 5 5 5-5", key: "1hf1tw" }],
    ["path", { d: "m7 9 5-5 5 5", key: "sgt6xg" }]
  ]
};
__iconData15.node;
var ChevronsUpDown = createLucideIcon(__iconData15);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/circle-check.mjs
var __iconData16 = {
  name: "circle-check",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "m16 9-5.5 5.5L8 12", key: "xofnsj" }]
  ],
  aliases: ["check-circle-2"]
};
__iconData16.node;
var CircleCheck = createLucideIcon(__iconData16);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/circle-x.mjs
var __iconData17 = {
  name: "circle-x",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "m15 9-6 6", key: "1uzhvr" }],
    ["path", { d: "m9 9 6 6", key: "z0biqf" }]
  ],
  aliases: ["x-circle"]
};
__iconData17.node;
var CircleX = createLucideIcon(__iconData17);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/clock.mjs
var __iconData18 = {
  name: "clock",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "M12 6v6l4 2", key: "mmk7yg" }]
  ]
};
__iconData18.node;
var Clock = createLucideIcon(__iconData18);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/cloud-download.mjs
var __iconData19 = {
  name: "cloud-download",
  size: 24,
  node: [
    ["path", { d: "M12 13v8l-4-4", key: "1f5nwf" }],
    ["path", { d: "m12 21 4-4", key: "1lfcce" }],
    [
      "path",
      { d: "M4.393 15.269A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.436 8.284", key: "ui1hmy" }
    ]
  ],
  aliases: ["download-cloud"]
};
__iconData19.node;
var CloudDownload = createLucideIcon(__iconData19);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/code-xml.mjs
var __iconData20 = {
  name: "code-xml",
  size: 24,
  node: [
    ["path", { d: "m18 16 4-4-4-4", key: "1inbqp" }],
    ["path", { d: "m6 8-4 4 4 4", key: "15zrgr" }],
    ["path", { d: "m14.5 4-5 16", key: "e7oirm" }]
  ],
  aliases: ["code-2"]
};
__iconData20.node;
var CodeXml = createLucideIcon(__iconData20);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/columns-2.mjs
var __iconData21 = {
  name: "columns-2",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M12 3v18", key: "108xh3" }]
  ],
  aliases: ["columns"]
};
__iconData21.node;
var Columns2 = createLucideIcon(__iconData21);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/cookie.mjs
var __iconData22 = {
  name: "cookie",
  size: 24,
  node: [
    ["path", { d: "M11 17h.01", key: "dukryu" }],
    [
      "path",
      {
        d: "M11.496 2c.324-.016.558.292.529.615a4 4 0 004.235 4.368.713.713 0 01.758.757 4 4 0 004.366 4.237c.323-.03.63.204.614.527a10 10 0 01-2.915 6.566A1 1 0 114.93 4.918 10 10 0 0111.496 2",
        key: "1x76et"
      }
    ],
    ["path", { d: "M12 12h.01", key: "1mp3jc" }],
    ["path", { d: "M16 16h.01", key: "1f9h7w" }],
    ["path", { d: "M16 3h.01", key: "ll0zb8" }],
    ["path", { d: "M21 4h.01", key: "uw58yv" }],
    ["path", { d: "M21 8h.01", key: "17axm7" }],
    ["path", { d: "M7 14h.01", key: "1qa3f1" }],
    ["path", { d: "M9 8h.01", key: "1jwowd" }]
  ]
};
__iconData22.node;
var Cookie = createLucideIcon(__iconData22);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/copy.mjs
var __iconData23 = {
  name: "copy",
  size: 24,
  node: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2", key: "17jyea" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", key: "zix9uf" }]
  ]
};
__iconData23.node;
var Copy = createLucideIcon(__iconData23);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/download.mjs
var __iconData24 = {
  name: "download",
  size: 24,
  node: [
    ["path", { d: "M12 15V3", key: "m9g1x1" }],
    ["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", key: "ih7n3h" }],
    ["path", { d: "m7 10 5 5 5-5", key: "brsn70" }]
  ]
};
__iconData24.node;
var Download = createLucideIcon(__iconData24);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/eye-off.mjs
var __iconData25 = {
  name: "eye-off",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49",
        key: "ct8e1f"
      }
    ],
    ["path", { d: "M14.084 14.158a3 3 0 0 1-4.242-4.242", key: "151rxh" }],
    [
      "path",
      {
        d: "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143",
        key: "13bj9a"
      }
    ],
    ["path", { d: "m2 2 20 20", key: "1ooewy" }]
  ]
};
__iconData25.node;
var EyeOff = createLucideIcon(__iconData25);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/eye.mjs
var __iconData26 = {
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
__iconData26.node;
var Eye = createLucideIcon(__iconData26);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/file-braces.mjs
var __iconData27 = {
  name: "file-braces",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
        key: "1oefj6"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    [
      "path",
      { d: "M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1", key: "1oajmo" }
    ],
    [
      "path",
      { d: "M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1", key: "mpwhp6" }
    ]
  ],
  aliases: ["file-json"]
};
__iconData27.node;
var FileBraces = createLucideIcon(__iconData27);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/file-code-corner.mjs
var __iconData28 = {
  name: "file-code-corner",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M4 12.15V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.706.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2h-3.35",
        key: "1wthlu"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    ["path", { d: "m5 16-3 3 3 3", key: "331omg" }],
    ["path", { d: "m9 22 3-3-3-3", key: "lsp7cz" }]
  ],
  aliases: ["file-code-2"]
};
__iconData28.node;
var FileCodeCorner = createLucideIcon(__iconData28);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/file-text.mjs
var __iconData29 = {
  name: "file-text",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
        key: "1oefj6"
      }
    ],
    ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5", key: "wfsgrz" }],
    ["path", { d: "M10 9H8", key: "b1mrlr" }],
    ["path", { d: "M16 13H8", key: "t4e002" }],
    ["path", { d: "M16 17H8", key: "z1uh3a" }]
  ]
};
__iconData29.node;
var FileText = createLucideIcon(__iconData29);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/folder-open.mjs
var __iconData30 = {
  name: "folder-open",
  size: 24,
  node: [
    [
      "path",
      {
        d: "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
        key: "usdka0"
      }
    ]
  ]
};
__iconData30.node;
var FolderOpen = createLucideIcon(__iconData30);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/folder-plus.mjs
var __iconData31 = {
  name: "folder-plus",
  size: 24,
  node: [
    ["path", { d: "M12 10v6", key: "1bos4e" }],
    ["path", { d: "M9 13h6", key: "1uhe8q" }],
    [
      "path",
      {
        d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
        key: "1kt360"
      }
    ]
  ]
};
__iconData31.node;
var FolderPlus = createLucideIcon(__iconData31);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/folder-search.mjs
var __iconData32 = {
  name: "folder-search",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M10.7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v4.1",
        key: "1bw5m7"
      }
    ],
    ["path", { d: "m21 21-1.9-1.9", key: "1g2n9r" }],
    ["circle", { cx: "17", cy: "17", r: "3", key: "18b49y" }]
  ]
};
__iconData32.node;
var FolderSearch = createLucideIcon(__iconData32);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/folder.mjs
var __iconData33 = {
  name: "folder",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
        key: "1kt360"
      }
    ]
  ]
};
__iconData33.node;
var Folder = createLucideIcon(__iconData33);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/funnel.mjs
var __iconData34 = {
  name: "funnel",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z",
        key: "sc7q7i"
      }
    ]
  ],
  aliases: ["filter"]
};
__iconData34.node;
var Funnel = createLucideIcon(__iconData34);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/globe.mjs
var __iconData35 = {
  name: "globe",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20", key: "13o1zl" }],
    ["path", { d: "M2 12h20", key: "9i4pu4" }]
  ]
};
__iconData35.node;
var Globe = createLucideIcon(__iconData35);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/info.mjs
var __iconData36 = {
  name: "info",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "10", key: "1mglay" }],
    ["path", { d: "M12 16v-4", key: "1dtifu" }],
    ["path", { d: "M12 8h.01", key: "e9boi3" }]
  ]
};
__iconData36.node;
var Info = createLucideIcon(__iconData36);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/layers.mjs
var __iconData37 = {
  name: "layers",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z",
        key: "zw3jo"
      }
    ],
    [
      "path",
      {
        d: "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",
        key: "1wduqc"
      }
    ],
    [
      "path",
      {
        d: "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",
        key: "kqbvx6"
      }
    ]
  ],
  aliases: ["layers-3"]
};
__iconData37.node;
var Layers = createLucideIcon(__iconData37);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/library.mjs
var __iconData38 = {
  name: "library",
  size: 24,
  node: [
    ["path", { d: "m16 6 4 14", key: "ji33uf" }],
    ["path", { d: "M12 6v14", key: "1n7gus" }],
    ["path", { d: "M8 8v12", key: "1gg7y9" }],
    ["path", { d: "M4 4v16", key: "6qkkli" }]
  ]
};
__iconData38.node;
var Library = createLucideIcon(__iconData38);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/link-2.mjs
var __iconData39 = {
  name: "link-2",
  size: 24,
  node: [
    ["path", { d: "M9 17H7A5 5 0 0 1 7 7h2", key: "8i5ue5" }],
    ["path", { d: "M15 7h2a5 5 0 1 1 0 10h-2", key: "1b9ql8" }],
    ["line", { x1: "8", x2: "16", y1: "12", y2: "12", key: "1jonct" }]
  ]
};
__iconData39.node;
var Link2 = createLucideIcon(__iconData39);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/loader-circle.mjs
var __iconData40 = {
  name: "loader-circle",
  size: 24,
  node: [["path", { d: "M21 12a9 9 0 1 1-6.219-8.56", key: "13zald" }]],
  aliases: ["loader-2"]
};
__iconData40.node;
var LoaderCircle = createLucideIcon(__iconData40);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/lock.mjs
var __iconData41 = {
  name: "lock",
  size: 24,
  node: [
    ["rect", { width: "18", height: "11", x: "3", y: "11", rx: "2", ry: "2", key: "1w4ew1" }],
    ["path", { d: "M7 11V7a5 5 0 0 1 10 0v4", key: "fwvmzm" }]
  ]
};
__iconData41.node;
var Lock = createLucideIcon(__iconData41);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/panel-left-close.mjs
var __iconData42 = {
  name: "panel-left-close",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M9 3v18", key: "fh3hqa" }],
    ["path", { d: "m16 15-3-3 3-3", key: "14y99z" }]
  ],
  aliases: ["sidebar-close"]
};
__iconData42.node;
var PanelLeftClose = createLucideIcon(__iconData42);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/panel-left-open.mjs
var __iconData43 = {
  name: "panel-left-open",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M9 3v18", key: "fh3hqa" }],
    ["path", { d: "m14 9 3 3-3 3", key: "8010ee" }]
  ],
  aliases: ["sidebar-open"]
};
__iconData43.node;
var PanelLeftOpen = createLucideIcon(__iconData43);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/panel-right-close.mjs
var __iconData44 = {
  name: "panel-right-close",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M15 3v18", key: "14nvp0" }],
    ["path", { d: "m8 9 3 3-3 3", key: "12hl5m" }]
  ]
};
__iconData44.node;
var PanelRightClose = createLucideIcon(__iconData44);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/panel-right-open.mjs
var __iconData45 = {
  name: "panel-right-open",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M15 3v18", key: "14nvp0" }],
    ["path", { d: "m10 15-3-3 3-3", key: "1pgupc" }]
  ]
};
__iconData45.node;
var PanelRightOpen = createLucideIcon(__iconData45);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/pause.mjs
var __iconData46 = {
  name: "pause",
  size: 24,
  node: [
    ["rect", { x: "14", y: "3", width: "5", height: "18", rx: "1", key: "kaeet6" }],
    ["rect", { x: "5", y: "3", width: "5", height: "18", rx: "1", key: "1wsw3u" }]
  ]
};
__iconData46.node;
var Pause = createLucideIcon(__iconData46);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/play.mjs
var __iconData47 = {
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
__iconData47.node;
var Play = createLucideIcon(__iconData47);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/plug-zap.mjs
var __iconData48 = {
  name: "plug-zap",
  size: 24,
  node: [
    [
      "path",
      { d: "M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z", key: "goz73y" }
    ],
    ["path", { d: "m2 22 3-3", key: "19mgm9" }],
    ["path", { d: "M7.5 13.5 10 11", key: "7xgeeb" }],
    ["path", { d: "M10.5 16.5 13 14", key: "10btkg" }],
    ["path", { d: "m18 3-4 4h6l-4 4", key: "16psg9" }]
  ],
  aliases: ["plug-zap-2"]
};
__iconData48.node;
var PlugZap = createLucideIcon(__iconData48);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/plug.mjs
var __iconData49 = {
  name: "plug",
  size: 24,
  node: [
    ["path", { d: "M12 22v-5", key: "1ega77" }],
    ["path", { d: "M15 8V2", key: "18g5xt" }],
    [
      "path",
      { d: "M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z", key: "1xoxul" }
    ],
    ["path", { d: "M9 8V2", key: "14iosj" }]
  ]
};
__iconData49.node;
var Plug = createLucideIcon(__iconData49);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/plus.mjs
var __iconData50 = {
  name: "plus",
  size: 24,
  node: [
    ["path", { d: "M5 12h14", key: "1ays0h" }],
    ["path", { d: "M12 5v14", key: "s699le" }]
  ]
};
__iconData50.node;
var Plus = createLucideIcon(__iconData50);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/radio.mjs
var __iconData51 = {
  name: "radio",
  size: 24,
  node: [
    ["path", { d: "M16.247 7.761a6 6 0 0 1 0 8.478", key: "1fwjs5" }],
    ["path", { d: "M19.075 4.933a10 10 0 0 1 0 14.134", key: "ehdyv1" }],
    ["path", { d: "M4.925 19.067a10 10 0 0 1 0-14.134", key: "1q22gi" }],
    ["path", { d: "M7.753 16.239a6 6 0 0 1 0-8.478", key: "r2q7qm" }],
    ["circle", { cx: "12", cy: "12", r: "2", key: "1c9p78" }]
  ]
};
__iconData51.node;
var Radio = createLucideIcon(__iconData51);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData52 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData52.node;
var RefreshCw = createLucideIcon(__iconData52);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/rotate-ccw.mjs
var __iconData53 = {
  name: "rotate-ccw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", key: "1357e3" }],
    ["path", { d: "M3 3v5h5", key: "1xhq8a" }]
  ]
};
__iconData53.node;
var RotateCcw = createLucideIcon(__iconData53);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/rows-2.mjs
var __iconData54 = {
  name: "rows-2",
  size: 24,
  node: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }],
    ["path", { d: "M3 12h18", key: "1i2n21" }]
  ],
  aliases: ["rows"]
};
__iconData54.node;
var Rows2 = createLucideIcon(__iconData54);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/save.mjs
var __iconData55 = {
  name: "save",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
        key: "1c8476"
      }
    ],
    ["path", { d: "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7", key: "1ydtos" }],
    ["path", { d: "M7 3v4a1 1 0 0 0 1 1h7", key: "t51u73" }]
  ]
};
__iconData55.node;
var Save = createLucideIcon(__iconData55);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/search.mjs
var __iconData56 = {
  name: "search",
  size: 24,
  node: [
    ["path", { d: "m21 21-4.34-4.34", key: "14j7rj" }],
    ["circle", { cx: "11", cy: "11", r: "8", key: "4ej97u" }]
  ]
};
__iconData56.node;
var Search = createLucideIcon(__iconData56);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/send.mjs
var __iconData57 = {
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
__iconData57.node;
var Send = createLucideIcon(__iconData57);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/settings.mjs
var __iconData58 = {
  name: "settings",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915",
        key: "1i5ecw"
      }
    ],
    ["circle", { cx: "12", cy: "12", r: "3", key: "1v7zrd" }]
  ]
};
__iconData58.node;
var Settings = createLucideIcon(__iconData58);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/shield-check.mjs
var __iconData59 = {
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
__iconData59.node;
var ShieldCheck = createLucideIcon(__iconData59);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/shield-exclamation-point.mjs
var __iconData60 = {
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
__iconData60.node;
var ShieldExclamationPoint = createLucideIcon(__iconData60);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/sliders-vertical.mjs
var __iconData61 = {
  name: "sliders-vertical",
  size: 24,
  node: [
    ["path", { d: "M10 8h4", key: "1sr2af" }],
    ["path", { d: "M12 21v-9", key: "17s77i" }],
    ["path", { d: "M12 8V3", key: "13r4qs" }],
    ["path", { d: "M17 16h4", key: "h1uq16" }],
    ["path", { d: "M19 12V3", key: "o1uvq1" }],
    ["path", { d: "M19 21v-5", key: "qua636" }],
    ["path", { d: "M3 14h4", key: "bcjad9" }],
    ["path", { d: "M5 10V3", key: "cb8scm" }],
    ["path", { d: "M5 21v-7", key: "1w1uti" }]
  ],
  aliases: ["sliders"]
};
__iconData61.node;
var SlidersVertical = createLucideIcon(__iconData61);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/sparkles.mjs
var __iconData62 = {
  name: "sparkles",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z",
        key: "1s2grr"
      }
    ],
    ["path", { d: "M20 2v4", key: "1rf3ol" }],
    ["path", { d: "M22 4h-4", key: "gwowj6" }],
    ["circle", { cx: "4", cy: "20", r: "2", key: "6kqj1y" }]
  ],
  aliases: ["stars"]
};
__iconData62.node;
var Sparkles = createLucideIcon(__iconData62);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/square.mjs
var __iconData63 = {
  name: "square",
  size: 24,
  node: [["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", key: "afitv7" }]]
};
__iconData63.node;
var Square = createLucideIcon(__iconData63);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/terminal.mjs
var __iconData64 = {
  name: "terminal",
  size: 24,
  node: [
    ["path", { d: "M12 19h8", key: "baeox8" }],
    ["path", { d: "m4 17 6-6-6-6", key: "1yngyt" }]
  ]
};
__iconData64.node;
var Terminal = createLucideIcon(__iconData64);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/trash.mjs
var __iconData65 = {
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
__iconData65.node;
var Trash = createLucideIcon(__iconData65);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/triangle-exclamation-point.mjs
var __iconData66 = {
  name: "triangle-exclamation-point",
  size: 24,
  node: [
    [
      "path",
      {
        d: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",
        key: "wmoenq"
      }
    ],
    ["path", { d: "M12 9v4", key: "juzpu7" }],
    ["path", { d: "M12 17h.01", key: "p32p05" }]
  ],
  aliases: ["alert-triangle", "triangle-alert"]
};
__iconData66.node;
var TriangleExclamationPoint = createLucideIcon(__iconData66);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/unlink-2.mjs
var __iconData67 = {
  name: "unlink-2",
  size: 24,
  node: [["path", { d: "M15 7h2a5 5 0 0 1 0 10h-2m-6 0H7A5 5 0 0 1 7 7h2", key: "1re2ne" }]]
};
__iconData67.node;
var Unlink2 = createLucideIcon(__iconData67);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/upload.mjs
var __iconData68 = {
  name: "upload",
  size: 24,
  node: [
    ["path", { d: "M12 3v12", key: "1x0j5s" }],
    ["path", { d: "m17 8-5-5-5 5", key: "7q97r8" }],
    ["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", key: "ih7n3h" }]
  ]
};
__iconData68.node;
var Upload = createLucideIcon(__iconData68);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/variable.mjs
var __iconData69 = {
  name: "variable",
  size: 24,
  node: [
    ["path", { d: "M8 21s-4-3-4-9 4-9 4-9", key: "uto9ud" }],
    ["path", { d: "M16 3s4 3 4 9-4 9-4 9", key: "4w2vsq" }],
    ["line", { x1: "15", x2: "9", y1: "9", y2: "15", key: "f7djnv" }],
    ["line", { x1: "9", x2: "15", y1: "9", y2: "15", key: "1shsy8" }]
  ]
};
__iconData69.node;
var Variable = createLucideIcon(__iconData69);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/wand-sparkles.mjs
var __iconData70 = {
  name: "wand-sparkles",
  size: 24,
  node: [
    [
      "path",
      {
        d: "m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72",
        key: "ul74o6"
      }
    ],
    ["path", { d: "m14 7 3 3", key: "1r5n42" }],
    ["path", { d: "M5 6v4", key: "ilb8ba" }],
    ["path", { d: "M19 14v4", key: "blhpug" }],
    ["path", { d: "M10 2v2", key: "7u0qdc" }],
    ["path", { d: "M7 8H3", key: "zfb6yr" }],
    ["path", { d: "M21 16h-4", key: "1cnmox" }],
    ["path", { d: "M11 3H9", key: "1obp7u" }]
  ],
  aliases: ["wand-2"]
};
__iconData70.node;
var WandSparkles = createLucideIcon(__iconData70);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/webhook.mjs
var __iconData71 = {
  name: "webhook",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2",
        key: "q3hayz"
      }
    ],
    ["path", { d: "m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06", key: "1go1hn" }],
    ["path", { d: "m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8", key: "qlwsc0" }]
  ]
};
__iconData71.node;
var Webhook = createLucideIcon(__iconData71);

// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/icons/x.mjs
var __iconData72 = {
  name: "x",
  size: 24,
  node: [
    ["path", { d: "M18 6 6 18", key: "1bl5f8" }],
    ["path", { d: "m6 6 12 12", key: "d8bk6v" }]
  ]
};
__iconData72.node;
var X = createLucideIcon(__iconData72);

// examples/plugins/api-studio/src/shared/types.ts
var PLUGIN_ID = "community.api-studio";
var STORAGE_STATE_KEY = "api-studio:state:v1";
var STORAGE_HISTORY_KEY = "api-studio:history:v1";
var MAX_HISTORY_ENTRIES = 50;
var MAX_RESPONSE_BYTES = 512 * 1024;
var MAX_WS_MESSAGES = 200;
var MAX_SSE_EVENTS = 500;
var MAX_SSE_AGGREGATED_CHARS = 2e5;
var REDACTED_VALUE = "***REDACTED***";
var HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS"
];
var PARAM_VALUE_TYPES = ["string", "integer", "number", "boolean", "array"];
function createEmptyEndpoint(overrides) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: overrides?.id ?? `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: overrides?.name ?? "New Request",
    folderId: overrides?.folderId ?? null,
    method: overrides?.method ?? "GET",
    url: overrides?.url ?? "",
    description: overrides?.description,
    ...overrides?.pathParams ? { pathParams: overrides.pathParams } : {},
    params: overrides?.params ?? [],
    headers: overrides?.headers ?? [],
    ...overrides?.cookies ? { cookies: overrides.cookies } : {},
    ...overrides?.preProcessors ? { preProcessors: overrides.preProcessors } : {},
    ...overrides?.settings ? { settings: overrides.settings } : {},
    auth: overrides?.auth ?? { type: "none" },
    body: overrides?.body ?? { mode: "none", content: "" },
    extractions: overrides?.extractions ?? [],
    assertions: overrides?.assertions ?? [],
    requestSchema: overrides?.requestSchema,
    responseSchema: overrides?.responseSchema,
    ...overrides?.validationEnabled !== void 0 ? { validationEnabled: overrides.validationEnabled } : {},
    ...overrides?.expectedResponseStatus !== void 0 ? { expectedResponseStatus: overrides.expectedResponseStatus } : {},
    docMeta: overrides?.docMeta,
    source: overrides?.source ?? { kind: "manual" },
    updatedAt: overrides?.updatedAt ?? now
  };
}

// examples/plugins/api-studio/src/shared/graphql.ts
var GRAPHQL_INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      description
      fields(includeDeprecated: true) {
        name
        description
        isDeprecated
        deprecationReason
        args {
          name
          description
          type { ...TypeRef }
          defaultValue
        }
        type { ...TypeRef }
      }
      inputFields {
        name
        description
        type { ...TypeRef }
        defaultValue
      }
      interfaces { ...TypeRef }
      enumValues(includeDeprecated: true) {
        name
        description
        isDeprecated
        deprecationReason
      }
      possibleTypes { ...TypeRef }
    }
  }
}

fragment TypeRef on __Type {
  kind
  name
  ofType {
    kind
    name
    ofType {
      kind
      name
      ofType {
        kind
        name
        ofType {
          kind
          name
          ofType {
            kind
            name
            ofType {
              kind
              name
              ofType {
                kind
                name
              }
            }
          }
        }
      }
    }
  }
}`;
function isTemplatePlaceholder(value) {
  return /^\s*\{\{[^{}]+\}\}\s*$/u.test(value);
}
function isSensitiveGraphqlKey(key) {
  return isSensitiveEnvKey(key) || isSensitiveQueryKey(key) || isSensitiveHeaderName(key);
}
function redactJsonValueRecursive(value, secretValues, depth = 0) {
  if (depth > 12) return value;
  if (typeof value === "string") {
    return redactSecretsInString(value, secretValues);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonValueRecursive(item, secretValues, depth + 1));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSensitiveGraphqlKey(k)) {
        if (typeof v === "string" && isTemplatePlaceholder(v)) {
          out[k] = v;
        } else if (v !== null && v !== void 0 && v !== "") {
          out[k] = REDACTED_VALUE;
        } else {
          out[k] = v;
        }
      } else {
        out[k] = redactJsonValueRecursive(v, secretValues, depth + 1);
      }
    }
    return out;
  }
  return value;
}
var RAW_JSON_SENSITIVE_PAIR_RE = /("(?:[^"\\]*(?:\\.[^"\\]*)*)"\s*:\s*")((?:[^"\\]|\\.)*)("|$)/gu;
function collectJsonSecretsRecursive(value, out, depth = 0) {
  if (depth > 12 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectJsonSecretsRecursive(item, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveGraphqlKey(k) && typeof v === "string") {
      const t = v.trim();
      if (t && !isTemplatePlaceholder(t)) out.push(t);
    } else if (v && typeof v === "object") {
      collectJsonSecretsRecursive(v, out, depth + 1);
    }
  }
}
function extractGraphqlVariableSecrets(rawVariables) {
  if (!rawVariables || !rawVariables.trim()) return [];
  const out = [];
  try {
    const parsed = JSON.parse(rawVariables);
    collectJsonSecretsRecursive(parsed, out);
    return out;
  } catch {
    for (const m of rawVariables.matchAll(RAW_JSON_SENSITIVE_PAIR_RE)) {
      const prefix = m[1] ?? "";
      const val = (m[2] ?? "").trim();
      const keyMatch = /^"([^"]+)"/u.exec(prefix);
      const key = keyMatch?.[1] ?? "";
      if (key && isSensitiveGraphqlKey(key) && val && !isTemplatePlaceholder(val)) {
        out.push(val);
      }
    }
    return out;
  }
}
function redactGraphqlVariablesString(rawVariables, secretValues = []) {
  const trimmed = rawVariables.trim();
  if (!trimmed) return "";
  const preRedacted = redactSecretsInString(rawVariables, secretValues);
  try {
    const parsed = JSON.parse(preRedacted);
    const redactedObj = redactJsonValueRecursive(parsed, secretValues);
    return JSON.stringify(redactedObj, null, 2);
  } catch {
    return preRedacted.replace(
      RAW_JSON_SENSITIVE_PAIR_RE,
      (full, prefix, val, suffix) => {
        const keyMatch = /^"([^"]+)"/u.exec(prefix);
        const key = keyMatch?.[1] ?? "";
        if (!key || !isSensitiveGraphqlKey(key)) return full;
        if (!val || isTemplatePlaceholder(val)) return full;
        return `${prefix}${REDACTED_VALUE}${suffix}`;
      }
    );
  }
}
function redactGraphqlBodyConfig(config, secretValues = []) {
  const query = redactSecretsInString(config?.query ?? "", secretValues);
  const variables = config?.variables ? redactGraphqlVariablesString(config.variables, secretValues) : "";
  const operationName = config?.operationName ? redactSecretsInString(config.operationName, secretValues) : void 0;
  return {
    query,
    ...variables ? { variables } : {},
    ...operationName ? { operationName } : {}
  };
}
function buildRedactedGraphqlPayload(config, fallbackContent = "", secretValues = []) {
  const safeQuery = redactSecretsInString(config?.query ?? fallbackContent ?? "", secretValues);
  const safeOpName = config?.operationName ? redactSecretsInString(config.operationName.trim(), secretValues) : "";
  const safeVarsRaw = config?.variables ? redactGraphqlVariablesString(config.variables, secretValues) : "";
  const payload = { query: safeQuery };
  if (safeVarsRaw.trim()) {
    try {
      const parsed = JSON.parse(safeVarsRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload.variables = parsed;
      } else {
        payload.variables = safeVarsRaw;
      }
    } catch {
      payload.variables = safeVarsRaw;
    }
  }
  if (safeOpName) {
    payload.operationName = safeOpName;
  }
  return JSON.stringify(payload);
}
var MAX_SCHEMA_TYPES = 2e3;
var MAX_FIELDS_PER_TYPE = 500;
var MAX_ARGS_PER_FIELD = 100;
var MAX_TYPE_REF_DEPTH = 8;
var MAX_GENERATED_NODES = 80;
var VALID_NAMED_KINDS = /* @__PURE__ */ new Set([
  "SCALAR",
  "OBJECT",
  "INTERFACE",
  "UNION",
  "ENUM",
  "INPUT_OBJECT"
]);
var VALID_ALL_KINDS = /* @__PURE__ */ new Set([
  "SCALAR",
  "OBJECT",
  "INTERFACE",
  "UNION",
  "ENUM",
  "INPUT_OBJECT",
  "LIST",
  "NON_NULL"
]);
function normalizeTypeRef(raw, depth = 0) {
  if (depth >= MAX_TYPE_REF_DEPTH || !raw || typeof raw !== "object") return null;
  const obj = raw;
  const rawKind = typeof obj.kind === "string" ? obj.kind : "";
  if (!VALID_ALL_KINDS.has(rawKind)) return null;
  const kind = rawKind;
  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : null;
  const ofType = obj.ofType ? normalizeTypeRef(obj.ofType, depth + 1) : null;
  if ((kind === "LIST" || kind === "NON_NULL") && !ofType) {
    return { kind: "SCALAR", name: "Unknown" };
  }
  return { kind, name, ...ofType ? { ofType } : {} };
}
function normalizeInputValue(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name) return null;
  const type = normalizeTypeRef(obj.type);
  if (!type) return null;
  const description = typeof obj.description === "string" && obj.description.trim() ? obj.description.trim() : void 0;
  const defaultValue = typeof obj.defaultValue === "string" ? obj.defaultValue : obj.defaultValue === null ? null : void 0;
  return {
    name,
    type,
    ...description ? { description } : {},
    ...defaultValue !== void 0 ? { defaultValue } : {}
  };
}
function normalizeField(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name) return null;
  const type = normalizeTypeRef(obj.type);
  if (!type) return null;
  const rawArgs = Array.isArray(obj.args) ? obj.args.slice(0, MAX_ARGS_PER_FIELD) : [];
  const args = [];
  for (const a of rawArgs) {
    const parsed = normalizeInputValue(a);
    if (parsed) args.push(parsed);
  }
  const description = typeof obj.description === "string" && obj.description.trim() ? obj.description.trim() : void 0;
  const isDeprecated = Boolean(obj.isDeprecated);
  const deprecationReason = isDeprecated && typeof obj.deprecationReason === "string" && obj.deprecationReason.trim() ? obj.deprecationReason.trim() : void 0;
  return {
    name,
    type,
    args,
    ...description ? { description } : {},
    ...isDeprecated ? { isDeprecated: true } : {},
    ...deprecationReason ? { deprecationReason } : {}
  };
}
function formatGraphqlTypeRef(ref, depth = 0) {
  if (!ref || depth >= MAX_TYPE_REF_DEPTH) return "Unknown";
  if (ref.kind === "NON_NULL") {
    return `${formatGraphqlTypeRef(ref.ofType, depth + 1)}!`;
  }
  if (ref.kind === "LIST") {
    return `[${formatGraphqlTypeRef(ref.ofType, depth + 1)}]`;
  }
  return ref.name ?? "Unknown";
}
function unwrapGraphqlTypeRef(ref, depth = 0) {
  if (!ref || depth >= MAX_TYPE_REF_DEPTH) {
    return { name: "Unknown", kind: "SCALAR", isList: false, isNonNull: false };
  }
  if (ref.kind === "NON_NULL") {
    const inner = unwrapGraphqlTypeRef(ref.ofType, depth + 1);
    return { ...inner, isNonNull: depth === 0 ? true : inner.isNonNull };
  }
  if (ref.kind === "LIST") {
    const inner = unwrapGraphqlTypeRef(ref.ofType, depth + 1);
    return { ...inner, isList: true };
  }
  return {
    name: ref.name ?? "Unknown",
    kind: ref.kind,
    isList: false,
    isNonNull: false
  };
}
function hasGraphqlIntrospectionSchema(raw) {
  if (!raw) return false;
  let obj = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || trimmed.length > 8e6 || !trimmed.startsWith("{") || !trimmed.includes('"__schema"') || !trimmed.includes('"types"')) {
      return false;
    }
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return false;
    }
  }
  if (!obj || typeof obj !== "object") return false;
  const rec = obj;
  const data = rec.data && typeof rec.data === "object" ? rec.data : rec;
  const schema4 = data.__schema;
  return Boolean(schema4 && typeof schema4 === "object" && Array.isArray(schema4.types));
}
function getSchemaType(schema4, name) {
  if (!schema4 || !name) return void 0;
  return Object.prototype.hasOwnProperty.call(schema4.typeMap, name) ? schema4.typeMap[name] : void 0;
}
function parseGraphqlIntrospection(input) {
  let root = input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) {
      return { ok: false, error: "Empty GraphQL introspection response." };
    }
    try {
      root = JSON.parse(trimmed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: `Invalid introspection JSON: ${msg}` };
    }
  }
  if (!root || typeof root !== "object") {
    return { ok: false, error: "Introspection payload must be a JSON object." };
  }
  const record = root;
  const dataObj = record.data && typeof record.data === "object" ? record.data : record;
  const rawSchema = dataObj.__schema;
  if (!rawSchema || typeof rawSchema !== "object") {
    if (Array.isArray(record.errors) && record.errors.length > 0) {
      const firstErr = record.errors[0];
      const msg = typeof firstErr?.message === "string" ? firstErr.message : "Introspection query returned errors.";
      return { ok: false, error: `GraphQL introspection error: ${msg}` };
    }
    return {
      ok: false,
      error: 'Response does not contain a GraphQL "__schema" object (introspection may be disabled on this endpoint).'
    };
  }
  const schemaObj = rawSchema;
  if (!Array.isArray(schemaObj.types)) {
    return { ok: false, error: 'Invalid GraphQL "__schema": missing "types" array.' };
  }
  const extractNamed = (val) => {
    if (!val || typeof val !== "object") return null;
    const n = val.name;
    return typeof n === "string" && n.trim() ? n.trim() : null;
  };
  const queryTypeName = extractNamed(schemaObj.queryType);
  const mutationTypeName = extractNamed(schemaObj.mutationType);
  const subscriptionTypeName = extractNamed(schemaObj.subscriptionType);
  let truncated = schemaObj.types.length > MAX_SCHEMA_TYPES;
  const rawTypes = schemaObj.types.slice(0, MAX_SCHEMA_TYPES);
  const typeMap = /* @__PURE__ */ Object.create(null);
  const userTypes = [];
  for (const rt of rawTypes) {
    if (!rt || typeof rt !== "object") continue;
    const obj = rt;
    const rawKind = typeof obj.kind === "string" ? obj.kind : "";
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    if (!name || name === "__proto__" || name === "constructor" || name === "prototype" || !VALID_NAMED_KINDS.has(rawKind)) {
      continue;
    }
    const kind = rawKind;
    const description = typeof obj.description === "string" && obj.description.trim() ? obj.description.trim() : void 0;
    const rawFields = Array.isArray(obj.fields) ? obj.fields : [];
    if (rawFields.length > MAX_FIELDS_PER_TYPE) truncated = true;
    const fields = [];
    for (const f of rawFields.slice(0, MAX_FIELDS_PER_TYPE)) {
      const parsed = normalizeField(f);
      if (parsed) fields.push(parsed);
    }
    const rawInputFields = Array.isArray(obj.inputFields) ? obj.inputFields : [];
    if (rawInputFields.length > MAX_FIELDS_PER_TYPE) truncated = true;
    const inputFields = [];
    for (const f of rawInputFields.slice(0, MAX_FIELDS_PER_TYPE)) {
      const parsed = normalizeInputValue(f);
      if (parsed) inputFields.push(parsed);
    }
    const rawEnumValues = Array.isArray(obj.enumValues) ? obj.enumValues : [];
    const enumValues = [];
    for (const ev of rawEnumValues.slice(0, MAX_FIELDS_PER_TYPE)) {
      if (!ev || typeof ev !== "object") continue;
      const eObj = ev;
      const eName = typeof eObj.name === "string" ? eObj.name.trim() : "";
      if (!eName) continue;
      const eDesc = typeof eObj.description === "string" && eObj.description.trim() ? eObj.description.trim() : void 0;
      const eDep = Boolean(eObj.isDeprecated);
      const eReason = eDep && typeof eObj.deprecationReason === "string" && eObj.deprecationReason.trim() ? eObj.deprecationReason.trim() : void 0;
      enumValues.push({
        name: eName,
        ...eDesc ? { description: eDesc } : {},
        ...eDep ? { isDeprecated: true } : {},
        ...eReason ? { deprecationReason: eReason } : {}
      });
    }
    const collectNamedRefs = (arr) => {
      if (!Array.isArray(arr)) return [];
      const names = [];
      for (const item of arr.slice(0, MAX_ARGS_PER_FIELD)) {
        const n = extractNamed(item);
        if (n) names.push(n);
      }
      return names;
    };
    const parsedType = {
      kind,
      name,
      ...description ? { description } : {},
      fields,
      inputFields,
      enumValues,
      interfaces: collectNamedRefs(obj.interfaces),
      possibleTypes: collectNamedRefs(obj.possibleTypes)
    };
    typeMap[name] = parsedType;
    if (!name.startsWith("__")) {
      userTypes.push(parsedType);
    }
  }
  userTypes.sort((a, b) => a.name.localeCompare(b.name));
  const queries = queryTypeName && Object.prototype.hasOwnProperty.call(typeMap, queryTypeName) ? [...typeMap[queryTypeName]?.fields ?? []] : [];
  const mutations = mutationTypeName && Object.prototype.hasOwnProperty.call(typeMap, mutationTypeName) ? [...typeMap[mutationTypeName]?.fields ?? []] : [];
  const subscriptions = subscriptionTypeName && Object.prototype.hasOwnProperty.call(typeMap, subscriptionTypeName) ? [...typeMap[subscriptionTypeName]?.fields ?? []] : [];
  const stats = {
    totalTypes: userTypes.length,
    queries: queries.length,
    mutations: mutations.length,
    subscriptions: subscriptions.length,
    objects: userTypes.filter((t) => t.kind === "OBJECT").length,
    inputs: userTypes.filter((t) => t.kind === "INPUT_OBJECT").length,
    enums: userTypes.filter((t) => t.kind === "ENUM").length,
    interfaces: userTypes.filter((t) => t.kind === "INTERFACE").length,
    unions: userTypes.filter((t) => t.kind === "UNION").length,
    scalars: userTypes.filter((t) => t.kind === "SCALAR").length
  };
  return {
    ok: true,
    schema: {
      queryTypeName,
      mutationTypeName,
      subscriptionTypeName,
      queries,
      mutations,
      subscriptions,
      types: userTypes,
      typeMap,
      stats,
      ...truncated ? { truncated: true } : {}
    }
  };
}
function toPascalCase2(name) {
  const parts = name.split(/[^A-Za-z0-9]+/u).filter(Boolean);
  if (parts.length === 0) return "Operation";
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
}
function buildSampleValueForTypeRef(schema4, ref, visitedInputs, depth = 0) {
  if (depth > 4) return null;
  if (ref.kind === "NON_NULL") {
    return ref.ofType ? buildSampleValueForTypeRef(schema4, ref.ofType, visitedInputs, depth) : null;
  }
  if (ref.kind === "LIST") {
    const inner = ref.ofType ? buildSampleValueForTypeRef(schema4, ref.ofType, visitedInputs, depth + 1) : "";
    return [inner];
  }
  const typeName = ref.name ?? "";
  const namedType = getSchemaType(schema4, typeName);
  if (ref.kind === "SCALAR" || !namedType) {
    switch (typeName) {
      case "Int":
        return 0;
      case "Float":
        return 0;
      case "Boolean":
        return false;
      case "ID":
        return "1";
      case "String":
        return "";
      default:
        return "";
    }
  }
  if (namedType.kind === "ENUM") {
    return namedType.enumValues[0]?.name ?? "";
  }
  if (namedType.kind === "INPUT_OBJECT") {
    if (visitedInputs.has(typeName) || depth >= 3) {
      return {};
    }
    const nextVisited = new Set(visitedInputs);
    nextVisited.add(typeName);
    const obj = {};
    for (const field of namedType.inputFields.slice(0, 20)) {
      obj[field.name] = parseDefaultOrSample(schema4, field, nextVisited, depth + 1);
    }
    return obj;
  }
  return "";
}
function parseDefaultOrSample(schema4, inputVal, visitedInputs, depth = 0) {
  if (typeof inputVal.defaultValue === "string" && inputVal.defaultValue.trim()) {
    const raw = inputVal.defaultValue.trim();
    try {
      return JSON.parse(raw);
    } catch {
      const unwrapped = unwrapGraphqlTypeRef(inputVal.type);
      const named = getSchemaType(schema4, unwrapped.name);
      if (named?.kind === "ENUM" && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(raw)) {
        return raw;
      }
    }
  }
  return buildSampleValueForTypeRef(schema4, inputVal.type, visitedInputs, depth);
}
function buildSelectionSetLines(schema4, typeName, indentLevel, maxDepth, visitedTypes, budget) {
  const named = getSchemaType(schema4, typeName);
  if (!named) return [];
  if (named.kind === "SCALAR" || named.kind === "ENUM") return [];
  const pad = "  ".repeat(indentLevel);
  if (named.kind === "UNION") {
    const lines2 = [`${pad}__typename`];
    for (const possibleName of named.possibleTypes.slice(0, 4)) {
      if (budget.remaining <= 0) break;
      if (visitedTypes.has(possibleName)) continue;
      const nextVisited = new Set(visitedTypes);
      nextVisited.add(possibleName);
      const subLines = buildSelectionSetLines(
        schema4,
        possibleName,
        indentLevel + 1,
        maxDepth,
        nextVisited,
        budget
      );
      if (subLines.length > 0) {
        budget.remaining -= 1;
        lines2.push(`${pad}... on ${possibleName} {`);
        lines2.push(...subLines);
        lines2.push(`${pad}}`);
      }
    }
    return lines2;
  }
  if (named.kind !== "OBJECT" && named.kind !== "INTERFACE") return [];
  const scalarFields = [];
  const compositeFields = [];
  for (const field of named.fields) {
    const leaf = unwrapGraphqlTypeRef(field.type);
    const target = getSchemaType(schema4, leaf.name);
    if (!target || target.kind === "SCALAR" || target.kind === "ENUM") {
      scalarFields.push(field);
    } else if (field.args.length === 0) {
      compositeFields.push(field);
    }
  }
  const lines = [];
  for (const sf of scalarFields.slice(0, 14)) {
    if (budget.remaining <= 0) break;
    budget.remaining -= 1;
    lines.push(`${pad}${sf.name}`);
  }
  if (indentLevel - 1 < maxDepth) {
    for (const cf of compositeFields.slice(0, 5)) {
      if (budget.remaining <= 0) break;
      const leaf = unwrapGraphqlTypeRef(cf.type);
      if (visitedTypes.has(leaf.name)) continue;
      const nextVisited = new Set(visitedTypes);
      nextVisited.add(leaf.name);
      const subLines = buildSelectionSetLines(
        schema4,
        leaf.name,
        indentLevel + 1,
        maxDepth,
        nextVisited,
        budget
      );
      if (subLines.length > 0) {
        budget.remaining -= 1;
        lines.push(`${pad}${cf.name} {`);
        lines.push(...subLines);
        lines.push(`${pad}}`);
      }
    }
  }
  if (lines.length === 0) {
    lines.push(`${pad}__typename`);
  }
  return lines;
}
function generateGraphqlFieldSnippet(schema4, field, options) {
  const maxDepth = Math.min(Math.max(options?.maxDepth ?? 2, 1), 4);
  const argsList = field.args.length > 0 ? `(${field.args.map((a) => `${a.name}: $${a.name}`).join(", ")})` : "";
  const leaf = unwrapGraphqlTypeRef(field.type);
  const target = getSchemaType(schema4, leaf.name);
  if (!target || target.kind === "SCALAR" || target.kind === "ENUM") {
    return `${field.name}${argsList}`;
  }
  const budget = { remaining: MAX_GENERATED_NODES };
  const visited = /* @__PURE__ */ new Set([leaf.name]);
  const subLines = buildSelectionSetLines(schema4, leaf.name, 1, maxDepth, visited, budget);
  return `${field.name}${argsList} {
${subLines.join("\n")}
}`;
}
function insertGraphqlFieldSnippet(existingQuery, snippet, rootKind = "query", field) {
  const indented = snippet.split("\n").map((line) => `  ${line}`).join("\n");
  const trimmed = existingQuery.trim();
  if (!trimmed) {
    const varDecls = field?.args?.length ? `(${field.args.map((a) => `$${a.name}: ${formatGraphqlTypeRef(a.type)}`).join(", ")})` : "";
    const opName = field?.name ? ` ${toPascalCase2(field.name)}` : "";
    return `${rootKind}${opName}${varDecls} {
${indented}
}`;
  }
  const lastBrace = trimmed.lastIndexOf("}");
  if (lastBrace > 0) {
    const before = trimmed.slice(0, lastBrace).trimEnd();
    const after = trimmed.slice(lastBrace);
    return `${before}
${indented}
${after}`;
  }
  return `${rootKind} {
${indented}
}`;
}
function generateGraphqlOperation(schema4, rootKind, fieldName, options) {
  const list = rootKind === "query" ? schema4.queries : rootKind === "mutation" ? schema4.mutations : schema4.subscriptions;
  const field = list.find((f) => f.name === fieldName);
  if (!field) return null;
  const maxDepth = Math.min(Math.max(options?.maxDepth ?? 2, 1), 4);
  const operationName = toPascalCase2(field.name);
  const varDecls = [];
  const argBindings = [];
  const sampleVars = {};
  for (const arg of field.args) {
    varDecls.push(`$${arg.name}: ${formatGraphqlTypeRef(arg.type)}`);
    argBindings.push(`${arg.name}: $${arg.name}`);
    sampleVars[arg.name] = parseDefaultOrSample(schema4, arg, /* @__PURE__ */ new Set(), 0);
  }
  const headerVars = varDecls.length > 0 ? `(${varDecls.join(", ")})` : "";
  const callArgs = argBindings.length > 0 ? `(${argBindings.join(", ")})` : "";
  const leaf = unwrapGraphqlTypeRef(field.type);
  const target = getSchemaType(schema4, leaf.name);
  let query;
  if (!target || target.kind === "SCALAR" || target.kind === "ENUM") {
    query = `${rootKind} ${operationName}${headerVars} {
  ${field.name}${callArgs}
}`;
  } else {
    const budget = { remaining: MAX_GENERATED_NODES };
    const visited = /* @__PURE__ */ new Set([leaf.name]);
    const subLines = buildSelectionSetLines(schema4, leaf.name, 2, maxDepth, visited, budget);
    query = `${rootKind} ${operationName}${headerVars} {
  ${field.name}${callArgs} {
${subLines.join("\n")}
  }
}`;
  }
  const variables = Object.keys(sampleVars).length > 0 ? JSON.stringify(sampleVars, null, 2) : "";
  return { operationName, query, variables };
}
function searchGraphqlSchema(schema4, rawQuery, limit = 60) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const hits = [];
  const matchText = (...parts) => parts.some((p) => Boolean(p && p.toLowerCase().includes(q)));
  const pushRootFields = (category, fields) => {
    for (const f of fields) {
      if (hits.length >= limit) return;
      if (matchText(f.name, f.description, formatGraphqlTypeRef(f.type))) {
        hits.push({
          category,
          name: f.name,
          signature: `${f.name}(${f.args.map((a) => `${a.name}: ${formatGraphqlTypeRef(a.type)}`).join(", ")}): ${formatGraphqlTypeRef(f.type)}`,
          ...f.description ? { description: f.description } : {}
        });
      }
    }
  };
  pushRootFields("query", schema4.queries);
  pushRootFields("mutation", schema4.mutations);
  pushRootFields("subscription", schema4.subscriptions);
  for (const t of schema4.types) {
    if (hits.length >= limit) break;
    if (matchText(t.name, t.description)) {
      hits.push({
        category: "type",
        name: t.name,
        kind: t.kind,
        signature: `${t.kind} ${t.name}`,
        ...t.description ? { description: t.description } : {}
      });
    }
    if (t.name !== schema4.queryTypeName && t.name !== schema4.mutationTypeName && t.name !== schema4.subscriptionTypeName) {
      for (const f of t.fields) {
        if (hits.length >= limit) break;
        if (matchText(f.name, f.description)) {
          hits.push({
            category: "field",
            name: f.name,
            parentType: t.name,
            signature: `${t.name}.${f.name}: ${formatGraphqlTypeRef(f.type)}`,
            ...f.description ? { description: f.description } : {}
          });
        }
      }
    }
  }
  return hits;
}

// examples/plugins/api-studio/src/shared/redaction.ts
var SENSITIVE_HEADER_NAMES = /* @__PURE__ */ new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "x-auth-token",
  "x-access-token",
  "x-apifox-token"
]);
var SENSITIVE_QUERY_KEYS = /* @__PURE__ */ new Set([
  "api_key",
  "apikey",
  "token",
  "access_token",
  "secret",
  "password",
  "passwd",
  "auth",
  "key"
]);
function shellQuote(value) {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}
function isSensitiveHeaderName(name) {
  const lower = name.trim().toLowerCase();
  if (SENSITIVE_HEADER_NAMES.has(lower)) return true;
  return lower.includes("token") || lower.includes("secret") || lower.includes("api-key");
}
function isSensitiveQueryKey(name) {
  return SENSITIVE_QUERY_KEYS.has(name.trim().toLowerCase());
}
var SENSITIVE_ENV_KEY_RE = /(?:^|[_-])(token|secret|password|passwd|pwd|api[_-]?key|private[_-]?key|access[_-]?key|credential|auth|bearer|cookie|jwt|signing[_-]?key)(?:$|[_-])/i;
function isSensitiveEnvKey(name) {
  const trimmed = name.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return isSensitiveQueryKey(trimmed) || SENSITIVE_ENV_KEY_RE.test(normalized);
}
function redactSecretsInString(text, secretValues) {
  let clean = text;
  const sorted = [...secretValues].map((v) => v.trim()).filter((v) => v.length >= 4).sort((a, b) => b.length - a.length);
  for (const secret of sorted) {
    clean = clean.split(secret).join(REDACTED_VALUE);
  }
  return clean;
}
function redactKeyValuePairs(segment) {
  return segment.split("&").map((part) => {
    const eq = part.indexOf("=");
    if (eq <= 0) return part;
    const k = part.slice(0, eq);
    const v = part.slice(eq + 1);
    if (/^\{\{[^{}]+\}\}$/.test(v.trim())) return part;
    let decodedKey = k;
    try {
      decodedKey = decodeURIComponent(k);
    } catch {
    }
    if (isSensitiveQueryKey(decodedKey) || isSensitiveQueryKey(k)) {
      return `${k}=${REDACTED_VALUE}`;
    }
    return part;
  }).join("&");
}
function redactUrl(rawUrl, secretValues = []) {
  let result = redactSecretsInString(rawUrl, secretValues);
  try {
    const parsed = new URL(result);
    let mutated = false;
    for (const [k, v] of parsed.searchParams.entries()) {
      if (isSensitiveQueryKey(k) && !/^\{\{[^{}]+\}\}$/.test(v.trim())) {
        parsed.searchParams.set(k, REDACTED_VALUE);
        mutated = true;
      }
    }
    if (parsed.password) {
      parsed.password = REDACTED_VALUE;
      mutated = true;
    } else if (parsed.username && !/^\{\{[^{}]+\}\}$/.test(parsed.username)) {
      parsed.username = REDACTED_VALUE;
      mutated = true;
    }
    if (parsed.hash && parsed.hash.length > 1) {
      const rawHash = parsed.hash.slice(1);
      const safeHash = redactKeyValuePairs(rawHash);
      if (safeHash !== rawHash) {
        parsed.hash = `#${safeHash}`;
        mutated = true;
      }
    }
    if (mutated) {
      result = parsed.toString();
    }
  } catch {
    let fallback = result.replace(
      /(^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/|^\/\/)([^\/?#@]+)@/,
      (_m, scheme, userinfo) => {
        const colonIdx = userinfo.indexOf(":");
        if (colonIdx >= 0) {
          const user = userinfo.slice(0, colonIdx);
          return `${scheme}${user}:${REDACTED_VALUE}@`;
        }
        if (/^\{\{[^{}]+\}\}$/.test(userinfo.trim())) {
          return `${scheme}${userinfo}@`;
        }
        return `${scheme}${REDACTED_VALUE}@`;
      }
    );
    const hashIdx = fallback.indexOf("#");
    let hashPart = "";
    if (hashIdx >= 0) {
      hashPart = "#" + redactKeyValuePairs(fallback.slice(hashIdx + 1));
      fallback = fallback.slice(0, hashIdx);
    }
    const queryIdx = fallback.indexOf("?");
    if (queryIdx >= 0) {
      const queryPart = redactKeyValuePairs(fallback.slice(queryIdx + 1));
      fallback = `${fallback.slice(0, queryIdx)}?${queryPart}`;
    }
    result = `${fallback}${hashPart}`;
  }
  return result;
}
function redactHeadersRecord(headers, secretValues = []) {
  const out = {};
  for (const [key, val] of Object.entries(headers)) {
    if (isSensitiveHeaderName(key)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactSecretsInString(val, secretValues);
    }
  }
  return out;
}
function redactAssertions(assertions, secretValues = []) {
  return assertions.map((a) => ({
    ...a,
    expected: redactSecretsInString(a.expected, secretValues),
    actual: redactSecretsInString(a.actual, secretValues),
    message: redactSecretsInString(a.message, secretValues)
  }));
}
function redactSchemaViolations(violations, secretValues = []) {
  return violations.map((v) => ({
    ...v,
    expected: redactSecretsInString(v.expected, secretValues),
    actual: redactSecretsInString(v.actual, secretValues),
    message: redactSecretsInString(v.message, secretValues)
  }));
}
function redactExecutionResponse(response, secretValues = []) {
  return {
    ...response,
    resolvedUrl: redactUrl(response.resolvedUrl, secretValues),
    redactedCurl: response.redactedCurl ? redactSecretsInString(response.redactedCurl, secretValues) : void 0,
    headers: redactHeadersRecord(response.headers, secretValues),
    body: redactSecretsInString(response.body, secretValues),
    error: response.error ? redactSecretsInString(response.error, secretValues) : void 0,
    assertions: redactAssertions(response.assertions, secretValues),
    schemaValidation: response.schemaValidation ? {
      ...response.schemaValidation,
      violations: redactSchemaViolations(response.schemaValidation.violations, secretValues)
    } : void 0,
    actualRequest: response.actualRequest ? redactActualRequestSnapshot(response.actualRequest, secretValues) : void 0
  };
}
function buildRedactedCurl(endpoint, resolvedUrl, secretValues = []) {
  const safeUrl = redactUrl(resolvedUrl || endpoint.url, secretValues);
  const parts = ["curl", "-X", endpoint.method, shellQuote(safeUrl)];
  const headerMap = /* @__PURE__ */ new Map();
  for (const h of endpoint.headers) {
    if (!h.enabled || !h.key.trim()) continue;
    headerMap.set(
      h.key.trim(),
      isSensitiveHeaderName(h.key) ? REDACTED_VALUE : redactSecretsInString(h.value, secretValues)
    );
  }
  if (endpoint.auth.type === "bearer" && (endpoint.auth.token || endpoint.auth.hasStoredSecret)) {
    headerMap.set("Authorization", REDACTED_VALUE);
  } else if (endpoint.auth.type === "basic" && (endpoint.auth.username || endpoint.auth.password || endpoint.auth.hasStoredSecret)) {
    headerMap.set("Authorization", REDACTED_VALUE);
  } else if (endpoint.auth.type === "apikey" && endpoint.auth.in === "header" && endpoint.auth.key) {
    headerMap.set(endpoint.auth.key, REDACTED_VALUE);
  }
  for (const [key, val] of headerMap.entries()) {
    parts.push("-H", shellQuote(`${key}: ${val}`));
  }
  if (endpoint.body.mode === "graphql") {
    const safeGql = buildRedactedGraphqlPayload(
      endpoint.body.graphql,
      endpoint.body.content,
      secretValues
    );
    if (![...headerMap.keys()].some((k) => k.toLowerCase() === "content-type")) {
      parts.push("-H", shellQuote("Content-Type: application/json"));
    }
    parts.push("--data-raw", shellQuote(safeGql));
  } else if (endpoint.body.mode === "json" || endpoint.body.mode === "text" || endpoint.body.mode === "raw") {
    if (endpoint.body.content) {
      if (endpoint.body.mode === "json" && ![...headerMap.keys()].some((k) => k.toLowerCase() === "content-type")) {
        parts.push("-H", shellQuote("Content-Type: application/json"));
      }
      const safeBody = redactSecretsInString(endpoint.body.content, secretValues);
      parts.push("--data-raw", shellQuote(safeBody));
    }
  } else if (endpoint.body.mode === "form-urlencoded" && endpoint.body.formRows?.length) {
    const enabled = endpoint.body.formRows.filter((r) => r.enabled && r.key.trim());
    if (enabled.length > 0) {
      const encoded = enabled.map(
        (r) => `${encodeURIComponent(r.key)}=${encodeURIComponent(
          isSensitiveQueryKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secretValues)
        )}`
      ).join("&");
      parts.push("-H", shellQuote("Content-Type: application/x-www-form-urlencoded"));
      parts.push("--data-raw", shellQuote(encoded));
    }
  }
  return parts.join(" ");
}
function buildAskAiDiagnosticPrompt(input) {
  const isEn = input.locale === "en";
  const secrets = input.secretValues ?? [];
  const safeResp = redactExecutionResponse(input.response, secrets);
  const safeUrl = redactUrl(safeResp.resolvedUrl || input.endpoint.url, secrets);
  const safeHeaders = safeResp.headers;
  const safeBody = safeResp.body.slice(0, 4e3);
  const safeReqBody = (input.endpoint.body.mode === "graphql" ? buildRedactedGraphqlPayload(input.endpoint.body.graphql, input.endpoint.body.content, secrets) : redactSecretsInString(input.endpoint.body.content || "", secrets)).slice(0, 2e3);
  const lines = [
    isEn ? `Please help diagnose the following API request issue (sensitive credentials redacted as ${REDACTED_VALUE}):` : `\u8BF7\u5E2E\u6211\u6392\u67E5\u4EE5\u4E0B API \u8BF7\u6C42\u5F02\u5E38\uFF08\u654F\u611F\u51ED\u636E\u5DF2\u81EA\u52A8\u8131\u654F\u4E3A ${REDACTED_VALUE}\uFF09\uFF1A`,
    "",
    `- **${isEn ? "Endpoint" : "\u63A5\u53E3"}**: \`${input.endpoint.method} ${safeUrl}\`${input.endpoint.name ? ` (${input.endpoint.name})` : ""}`,
    `- **${isEn ? "Status" : "\u72B6\u6001"}**: ${safeResp.status !== null ? `HTTP ${safeResp.status} ${safeResp.statusText}` : "Network / Execution Error"} \xB7 ${safeResp.durationMs}ms`
  ];
  if (safeResp.error) {
    lines.push(`- **${isEn ? "Error" : "\u9519\u8BEF"}**: ${safeResp.error}`);
  }
  const failedAssertions = safeResp.assertions.filter((a) => !a.passed);
  if (failedAssertions.length > 0) {
    lines.push("", isEn ? "### Failed Assertions" : "### \u5931\u8D25\u65AD\u8A00");
    for (const a of failedAssertions) {
      lines.push(`- [${a.type}] ${a.message} (expected: \`${a.expected}\`, actual: \`${a.actual}\`)`);
    }
  }
  if (safeResp.schemaValidation && !safeResp.schemaValidation.valid) {
    lines.push("", isEn ? "### OpenAPI Schema Violations" : "### OpenAPI \u54CD\u5E94\u5951\u7EA6\u4E0D\u7B26");
    for (const v of safeResp.schemaValidation.violations.slice(0, 20)) {
      lines.push(`- \`${v.path}\` (${v.kind}): ${v.message}`);
    }
  }
  if (safeReqBody) {
    lines.push("", isEn ? "### Request Body (Redacted)" : "### \u8BF7\u6C42\u4F53\uFF08\u8131\u654F\uFF09", "```json", safeReqBody, "```");
  }
  const headerLines = Object.entries(safeHeaders).slice(0, 15).map(([k, v]) => `${k}: ${v}`);
  if (headerLines.length > 0) {
    lines.push("", isEn ? "### Response Headers (Redacted)" : "### \u54CD\u5E94\u5934\uFF08\u8131\u654F\uFF09", "```", headerLines.join("\n"), "```");
  }
  if (safeBody) {
    lines.push("", isEn ? "### Response Body (Redacted Excerpt)" : "### \u54CD\u5E94\u4F53\uFF08\u8131\u654F\u622A\u53D6\uFF09", "```", safeBody, "```");
  }
  lines.push(
    "",
    isEn ? "Please locate the root cause in this project codebase and suggest a fix." : "\u8BF7\u7ED3\u5408\u5F53\u524D\u9879\u76EE\u4EE3\u7801\u5B9A\u4F4D\u6839\u56E0\u5E76\u7ED9\u51FA\u4FEE\u590D\u5EFA\u8BAE\u3002"
  );
  return lines.join("\n");
}
function buildCollectionFailurePrompt(summary, locale = "zh") {
  const isEn = locale === "en";
  const failedItems = summary.items.filter((i) => !i.passed);
  const lines = [
    isEn ? `Please help diagnose the failed API Studio collection run (Collection: ${summary.collectionName}${summary.folderName ? ` / ${summary.folderName}` : ""}, ${summary.passed}/${summary.total} passed):` : `\u8BF7\u5E2E\u6211\u6392\u67E5 API Studio \u6279\u91CF\u8FD0\u884C\u5931\u8D25\u7684\u63A5\u53E3\uFF08\u96C6\u5408\uFF1A${summary.collectionName}${summary.folderName ? ` / ${summary.folderName}` : ""}\uFF0C\u5171 ${summary.passed}/${summary.total} \u901A\u8FC7\uFF09\uFF1A`,
    ""
  ];
  for (const item of failedItems.slice(0, 20)) {
    lines.push(
      `- **${item.method} ${item.url}** (${item.endpointName}) \u2192 ${item.status !== null ? `HTTP ${item.status}` : "Error"} \xB7 ${item.durationMs}ms${item.error ? ` \xB7 ${item.error}` : ""}`
    );
    for (const a of item.failedAssertions.slice(0, 5)) {
      lines.push(`  - ${isEn ? "Assertion failed" : "\u65AD\u8A00\u5931\u8D25"}: ${a.message}`);
    }
    if (item.schemaViolations?.length) {
      for (const v of item.schemaViolations.slice(0, 5)) {
        lines.push(`  - ${isEn ? "Schema mismatch" : "\u5951\u7EA6\u4E0D\u7B26"}: \`${v.path}\` ${v.message}`);
      }
    }
  }
  lines.push(
    "",
    isEn ? "Please analyze the likely root causes in the backend routes or schemas." : "\u8BF7\u5206\u6790\u53EF\u80FD\u539F\u56E0\u5E76\u5B9A\u4F4D\u5230\u9879\u76EE\u540E\u7AEF\u8DEF\u7531\u6216\u6570\u636E\u6A21\u578B\u4EE3\u7801\u3002"
  );
  return lines.join("\n");
}
var MAX_ACTUAL_REQUEST_BODY_CHARS = 64 * 1024;
function isSensitiveBodyKey(key) {
  return isSensitiveHeaderName(key) || isSensitiveQueryKey(key) || isSensitiveEnvKey(key);
}
function redactOutboundJsonValue(value, depth = 0) {
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[Truncated]";
  if (Array.isArray(value)) {
    return value.map((item) => redactOutboundJsonValue(item, depth + 1));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveBodyKey(k)) {
      out[k] = REDACTED_VALUE;
    } else {
      out[k] = redactOutboundJsonValue(v, depth + 1);
    }
  }
  return out;
}
function redactActualRequestBody(body, contentType, secretValues) {
  if (body === void 0) return {};
  let safe = redactSecretsInString(body, secretValues);
  if (contentType && contentType.toLowerCase().includes("application/x-www-form-urlencoded")) {
    safe = redactKeyValuePairs(safe);
  } else {
    const trimmed = safe.trim();
    let parsedOk = false;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(safe);
        safe = JSON.stringify(redactOutboundJsonValue(parsed), null, 2);
        parsedOk = true;
      } catch {
        parsedOk = false;
      }
    }
    if (!parsedOk) {
      safe = safe.replace(
        /(^|[&\s])([a-zA-Z0-9_.-]+)=([^&\s]+)/gu,
        (full, prefix, key) => isSensitiveBodyKey(key) ? `${prefix}${key}=${REDACTED_VALUE}` : full
      );
      safe = safe.replace(
        /"([a-zA-Z0-9_.-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
        (full, key, sep) => isSensitiveBodyKey(key) ? `"${key}"${sep}"${REDACTED_VALUE}"` : full
      );
      safe = safe.replace(
        /"([a-zA-Z0-9_.-]+)"(\s*:\s*)"([^"\r\n]*)$/gu,
        (full, key, sep) => isSensitiveBodyKey(key) ? `"${key}"${sep}"${REDACTED_VALUE}` : full
      );
    }
  }
  if (safe.length > MAX_ACTUAL_REQUEST_BODY_CHARS) {
    return {
      body: safe.slice(0, MAX_ACTUAL_REQUEST_BODY_CHARS),
      bodyTruncated: true
    };
  }
  return { body: safe };
}
function redactActualRequestSnapshot(snapshot, secretValues = []) {
  const contentType = Object.entries(snapshot.headers).find(
    ([k]) => k.toLowerCase() === "content-type"
  )?.[1];
  const redactedBody = redactActualRequestBody(snapshot.body, contentType, secretValues);
  return {
    method: snapshot.method,
    url: redactUrl(snapshot.url, secretValues),
    headers: redactHeadersRecord(snapshot.headers, secretValues),
    cookies: snapshot.cookies.map((c) => ({
      name: c.name,
      value: REDACTED_VALUE
    })),
    ...redactedBody.body !== void 0 ? { body: redactedBody.body } : {},
    ...snapshot.bodyTruncated || redactedBody.bodyTruncated ? { bodyTruncated: true } : {}
  };
}

// examples/plugins/api-studio/src/shared/template.ts
var VAR_PATTERN = /\{\{\s*([a-zA-Z0-9_$.-]+)\s*\}\}/gu;
var MAX_TEMPLATE_DEPTH = 5;
function defaultUuid() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/gu, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : r & 3 | 8;
    return v.toString(16);
  });
}
function resolveBuiltin(name, ctx) {
  const now = ctx.nowMs ? ctx.nowMs() : Date.now();
  switch (name) {
    case "$timestamp":
      return String(Math.floor(now / 1e3));
    case "$timestampMs":
      return String(now);
    case "$isoTimestamp":
      return new Date(now).toISOString();
    case "$uuid":
    case "$guid":
      return ctx.uuid ? ctx.uuid() : defaultUuid();
    case "$randomInt":
      return String(Math.floor(Math.random() * 1e4));
    default:
      return null;
  }
}
function resolveTemplateString(input, ctx, maxDepth = MAX_TEMPLATE_DEPTH) {
  if (!input || !input.includes("{{")) return input;
  function expand(text, depth, stack) {
    if (depth >= maxDepth || !text.includes("{{")) return text;
    return text.replace(VAR_PATTERN, (fullMatch, rawName) => {
      const name = rawName.trim();
      const builtin = resolveBuiltin(name, ctx);
      if (builtin !== null) return builtin;
      if (stack.has(name)) {
        return fullMatch;
      }
      if (!Object.prototype.hasOwnProperty.call(ctx.variables, name)) {
        return fullMatch;
      }
      const nextVal = ctx.variables[name] ?? "";
      if (!nextVal.includes("{{")) return nextVal;
      const nextStack = new Set(stack);
      nextStack.add(name);
      return expand(nextVal, depth + 1, nextStack);
    });
  }
  return expand(input, 0, /* @__PURE__ */ new Set());
}
function extractTemplateTokens(input, ctx) {
  if (!input || !input.includes("{{")) return [];
  const seen = /* @__PURE__ */ new Set();
  const tokens = [];
  for (const match of input.matchAll(VAR_PATTERN)) {
    const raw = match[0];
    const name = (match[1] ?? "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const isBuiltin = name.startsWith("$");
    const isSecret = Boolean(ctx.secretKeys?.has(name));
    if (isBuiltin) {
      const preview = resolveBuiltin(name, ctx);
      tokens.push({
        raw,
        name,
        isBuiltin: true,
        isSecret: false,
        resolved: preview !== null,
        preview: preview ?? "unknown builtin"
      });
      continue;
    }
    const exists = Object.prototype.hasOwnProperty.call(ctx.variables, name) || isSecret;
    const resolvedVal = exists && !isSecret ? resolveTemplateString(ctx.variables[name] ?? "", ctx) : "";
    tokens.push({
      raw,
      name,
      isBuiltin: false,
      isSecret,
      resolved: exists,
      preview: isSecret ? "\u2022\u2022\u2022 (encrypted secret)" : exists ? resolvedVal || "(empty)" : "undefined"
    });
  }
  return tokens;
}
var BRACE_PATH_PARAM_RE = /(?<!\{)\{([a-zA-Z_][a-zA-Z0-9_.-]*)\}(?!\})/gu;
var COLON_PATH_PARAM_RE = /(?<=\/):([a-zA-Z_][a-zA-Z0-9_.-]*)(?=\/|$)/gu;
function splitUrlParts(url) {
  if (!url) return { origin: "", path: "", suffix: "" };
  let suffixIdx = url.length;
  const qIdx = url.indexOf("?");
  const hIdx = url.indexOf("#");
  if (qIdx >= 0 && qIdx < suffixIdx) suffixIdx = qIdx;
  if (hIdx >= 0 && hIdx < suffixIdx) suffixIdx = hIdx;
  const beforeSuffix = url.slice(0, suffixIdx);
  const suffix = url.slice(suffixIdx);
  const schemeIdx = beforeSuffix.indexOf("://");
  if (schemeIdx >= 0) {
    const slashIdx = beforeSuffix.indexOf("/", schemeIdx + 3);
    if (slashIdx < 0) {
      return { origin: beforeSuffix, path: "", suffix };
    }
    return {
      origin: beforeSuffix.slice(0, slashIdx),
      path: beforeSuffix.slice(slashIdx),
      suffix
    };
  }
  const leadingVarMatch = beforeSuffix.match(/^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u);
  if (leadingVarMatch) {
    const prefixLen = leadingVarMatch[0].length;
    return {
      origin: beforeSuffix.slice(0, prefixLen),
      path: beforeSuffix.slice(prefixLen),
      suffix
    };
  }
  return { origin: "", path: beforeSuffix, suffix };
}
function extractPathParamNames(url) {
  const { path } = splitUrlParts(url);
  if (!path) return [];
  const matches = [];
  for (const m of path.matchAll(BRACE_PATH_PARAM_RE)) {
    if (m[1] && typeof m.index === "number") {
      matches.push({ index: m.index, name: m[1] });
    }
  }
  for (const m of path.matchAll(COLON_PATH_PARAM_RE)) {
    if (m[1] && typeof m.index === "number") {
      matches.push({ index: m.index, name: m[1] });
    }
  }
  matches.sort((a, b) => a.index - b.index);
  const seen = /* @__PURE__ */ new Set();
  const names = [];
  for (const item of matches) {
    if (!seen.has(item.name)) {
      seen.add(item.name);
      names.push(item.name);
    }
  }
  return names;
}
function syncPathParams(url, existing, docParams) {
  const names = extractPathParamNames(url);
  if (names.length === 0) return [];
  const existingByKey = /* @__PURE__ */ new Map();
  if (existing) {
    for (const row of existing) {
      if (row.key && !existingByKey.has(row.key)) {
        existingByKey.set(row.key, row);
      }
    }
  }
  const docByKey = /* @__PURE__ */ new Map();
  if (docParams) {
    for (const p of docParams) {
      if (p.in === "path" && p.name && !docByKey.has(p.name)) {
        docByKey.set(p.name, p);
      }
    }
  }
  const normalizeParamType = (raw) => {
    if (!raw) return void 0;
    const lower = raw.trim().toLowerCase();
    return PARAM_VALUE_TYPES.includes(lower) ? lower : void 0;
  };
  return names.map((name) => {
    const prev = existingByKey.get(name);
    const doc = docByKey.get(name);
    const docType = normalizeParamType(doc?.type);
    if (prev) {
      return {
        ...prev,
        key: name,
        required: prev.required ?? doc?.required ?? true,
        ...prev.type ? {} : docType ? { type: docType } : {},
        ...prev.description ? {} : doc?.description ? { description: doc.description } : {}
      };
    }
    const initialValue = doc?.example !== void 0 && doc.example !== "" ? String(doc.example) : doc?.defaultValue !== void 0 && doc.defaultValue !== "" ? String(doc.defaultValue) : "";
    return {
      id: `path-${name}`,
      key: name,
      value: initialValue,
      enabled: true,
      required: doc?.required ?? true,
      ...docType ? { type: docType } : {},
      ...doc?.description ? { description: doc.description } : {}
    };
  });
}
function applyPathParamsToUrl(url, pathParams, resolveValue = (v) => v, encodePath = true) {
  if (!url || !pathParams || pathParams.length === 0) return url;
  const { origin, path, suffix } = splitUrlParts(url);
  if (!path) return url;
  const valueMap = /* @__PURE__ */ new Map();
  for (const row of pathParams) {
    if (!row.enabled || !row.key.trim()) continue;
    const resolved = resolveValue(row.value);
    if (resolved !== "") {
      valueMap.set(row.key.trim(), resolved);
    }
  }
  if (valueMap.size === 0) return url;
  const sanitizeRawPathSegment = (val) => {
    const escaped = val.replace(/\?/gu, "%3F").replace(/#/gu, "%23").replace(/\r/gu, "%0D").replace(/\n/gu, "%0A").replace(/\\/gu, "%5C");
    return escaped.split("/").filter((seg) => {
      const norm = seg.replace(/%2e/giu, ".");
      return norm !== "..";
    }).join("/");
  };
  const formatVal = (val) => encodePath ? encodeURIComponent(val) : sanitizeRawPathSegment(val);
  let nextPath = path.replace(BRACE_PATH_PARAM_RE, (full, name) => {
    const val = valueMap.get(name);
    return val !== void 0 ? formatVal(val) : full;
  });
  nextPath = nextPath.replace(COLON_PATH_PARAM_RE, (full, name) => {
    const val = valueMap.get(name);
    return val !== void 0 ? formatVal(val) : full;
  });
  return `${origin}${nextPath}${suffix}`;
}
var LEADING_BASE_VAR_RE = /^\{\{\s*baseUrl\s*\}\}/u;
var FULL_ORIGIN_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+)(.*)$/u;
function splitEndpointBaseUrl(rawUrl, activeBaseUrl) {
  const url = rawUrl ?? "";
  const cleanActive = (activeBaseUrl ?? "").trim().replace(/\/+$/u, "");
  const tplMatch = url.match(LEADING_BASE_VAR_RE);
  if (tplMatch) {
    return {
      basePrefix: tplMatch[0],
      pathPart: url.slice(tplMatch[0].length),
      bound: true
    };
  }
  if (cleanActive) {
    if (url === cleanActive) {
      return { basePrefix: cleanActive, pathPart: "", bound: true };
    }
    if (url.startsWith(`${cleanActive}/`) || url.startsWith(`${cleanActive}?`) || url.startsWith(`${cleanActive}#`)) {
      return {
        basePrefix: cleanActive,
        pathPart: url.slice(cleanActive.length),
        bound: true
      };
    }
    if (url.startsWith("/")) {
      return {
        basePrefix: cleanActive,
        pathPart: url,
        bound: true
      };
    }
  }
  return {
    basePrefix: "",
    pathPart: url,
    bound: false
  };
}
function mergeEndpointBaseUrl(basePrefix, nextPathInput) {
  const trimmed = nextPathInput.trim();
  if (FULL_ORIGIN_RE.test(trimmed) || /^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u.test(trimmed)) {
    return trimmed;
  }
  const cleanPrefix = basePrefix.trim().replace(/\/+$/u, "");
  if (!cleanPrefix) return nextPathInput;
  if (!nextPathInput) return cleanPrefix;
  if (nextPathInput.startsWith("/") || nextPathInput.startsWith("?") || nextPathInput.startsWith("#")) {
    return `${cleanPrefix}${nextPathInput}`;
  }
  return `${cleanPrefix}/${nextPathInput}`;
}

// examples/plugins/api-studio/src/shared/exporters.ts
var MAX_TS_DEPTH = 8;
var MAX_TS_PROPS = 80;
function toPascalIdentifier(raw, fallback = "Api") {
  const cleaned = raw.replace(/[^a-zA-Z0-9]+/gu, " ").trim().split(/\s+/u).filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
  if (!cleaned) return fallback;
  return /^\d/u.test(cleaned) ? `${fallback}${cleaned}` : cleaned;
}
function escapeTsPropKey(key) {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(key) ? key : JSON.stringify(key);
}
function schemaToTsType(raw, indentLevel = 0, visited = /* @__PURE__ */ new Set()) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "unknown";
  if (indentLevel > MAX_TS_DEPTH) return "unknown";
  const schema4 = raw;
  if (visited.has(schema4)) return "unknown /* circular */";
  const nextVisited = new Set(visited);
  nextVisited.add(schema4);
  const nullable = schema4.nullable === true;
  const wrapNullable = (t) => nullable && !/(?:^|\|\s*)null(?:\s*\||$)/u.test(t) ? `(${t}) | null` : t;
  if (Array.isArray(schema4.enum) && schema4.enum.length > 0) {
    const union = schema4.enum.slice(0, 30).map((v) => JSON.stringify(v)).join(" | ");
    return wrapNullable(union);
  }
  if (Array.isArray(schema4.oneOf) && schema4.oneOf.length > 0) {
    const parts = schema4.oneOf.slice(0, 12).map((s) => schemaToTsType(s, indentLevel + 1, nextVisited));
    return wrapNullable(parts.join(" | "));
  }
  if (Array.isArray(schema4.anyOf) && schema4.anyOf.length > 0) {
    const parts = schema4.anyOf.slice(0, 12).map((s) => schemaToTsType(s, indentLevel + 1, nextVisited));
    return wrapNullable(parts.join(" | "));
  }
  if (Array.isArray(schema4.allOf) && schema4.allOf.length > 0) {
    const parts = schema4.allOf.slice(0, 12).map((s) => schemaToTsType(s, indentLevel + 1, nextVisited));
    return wrapNullable(parts.join(" & "));
  }
  const rawType = schema4.type;
  if (Array.isArray(rawType)) {
    const types = rawType.filter((t) => typeof t === "string").map((t) => schemaToTsType({ ...schema4, type: t }, indentLevel, visited));
    return types.length > 0 ? types.join(" | ") : "unknown";
  }
  if (rawType === "string") return wrapNullable("string");
  if (rawType === "number" || rawType === "integer") return wrapNullable("number");
  if (rawType === "boolean") return wrapNullable("boolean");
  if (rawType === "null") return "null";
  if (rawType === "array" || schema4.items) {
    const itemType = schema4.items ? schemaToTsType(schema4.items, indentLevel + 1, nextVisited) : "unknown";
    const needsParens = itemType.includes(" | ") || itemType.includes(" & ");
    return wrapNullable(needsParens ? `(${itemType})[]` : `${itemType}[]`);
  }
  const props = schema4.properties && typeof schema4.properties === "object" && !Array.isArray(schema4.properties) ? schema4.properties : null;
  if (props && Object.keys(props).length > 0) {
    const requiredSet = new Set(
      Array.isArray(schema4.required) ? schema4.required.filter((r) => typeof r === "string") : []
    );
    const pad = "  ".repeat(indentLevel + 1);
    const closePad = "  ".repeat(indentLevel);
    const entries = Object.entries(props).slice(0, MAX_TS_PROPS);
    const lines = entries.map(([k, v]) => {
      const opt = requiredSet.has(k) ? "" : "?";
      const tsType = schemaToTsType(v, indentLevel + 1, nextVisited);
      return `${pad}${escapeTsPropKey(k)}${opt}: ${tsType};`;
    });
    if (Object.keys(props).length > MAX_TS_PROPS) {
      lines.push(`${pad}// ... +${Object.keys(props).length - MAX_TS_PROPS} more properties`);
    }
    return wrapNullable(`{
${lines.join("\n")}
${closePad}}`);
  }
  if (schema4.additionalProperties && typeof schema4.additionalProperties === "object") {
    const valType = schemaToTsType(schema4.additionalProperties, indentLevel + 1, nextVisited);
    return wrapNullable(`Record<string, ${valType}>`);
  }
  if (rawType === "object") return wrapNullable("Record<string, unknown>");
  return "unknown";
}
function mapParamTsType(typeStr) {
  const lower = typeStr.toLowerCase();
  if (lower === "integer" || lower === "number") return "number";
  if (lower === "boolean") return "boolean";
  if (lower.startsWith("array<") && lower.endsWith(">")) {
    return `${mapParamTsType(lower.slice(6, -1))}[]`;
  }
  return "string";
}
function isTemplatePlaceholder2(value) {
  return /^\s*\{\{[^{}]+\}\}\s*$/u.test(value);
}
function pushSecretIfLiteral(secrets, value) {
  if (!value) return;
  const trimmed = value.trim();
  if (!trimmed || isTemplatePlaceholder2(trimmed)) return;
  secrets.push(trimmed);
  const stripped = trimmed.replace(/^(?:Bearer|Basic)\s+/iu, "").trim();
  if (stripped && stripped !== trimmed && !isTemplatePlaceholder2(stripped)) {
    secrets.push(stripped);
  }
}
function collectEndpointSecrets(ep) {
  const secrets = [];
  if (ep.auth.type === "bearer") pushSecretIfLiteral(secrets, ep.auth.token);
  if (ep.auth.type === "basic") pushSecretIfLiteral(secrets, ep.auth.password);
  if (ep.auth.type === "apikey") pushSecretIfLiteral(secrets, ep.auth.value);
  for (const row of ep.headers) {
    if (isSensitiveHeaderName(row.key)) pushSecretIfLiteral(secrets, row.value);
  }
  for (const row of ep.pathParams ?? []) {
    if (isSensitiveQueryKey(row.key)) pushSecretIfLiteral(secrets, row.value);
  }
  for (const row of ep.params) {
    if (isSensitiveQueryKey(row.key)) pushSecretIfLiteral(secrets, row.value);
  }
  if (Array.isArray(ep.body?.formRows)) {
    for (const row of ep.body.formRows) {
      if (isSensitiveQueryKey(row.key) || isSensitiveHeaderName(row.key)) {
        pushSecretIfLiteral(secrets, row.value);
      }
    }
  }
  if (ep.body?.graphql?.variables) {
    for (const val of extractGraphqlVariableSecrets(ep.body.graphql.variables)) {
      pushSecretIfLiteral(secrets, val);
    }
  }
  return secrets;
}
function redactQueryLikePairs(segment) {
  return segment.split("&").map((pair) => {
    const eqIdx = pair.indexOf("=");
    if (eqIdx < 0) return pair;
    const k = pair.slice(0, eqIdx);
    let decodedKey = k;
    try {
      decodedKey = decodeURIComponent(k);
    } catch {
    }
    return isSensitiveQueryKey(decodedKey) ? `${k}=${REDACTED_VALUE}` : pair;
  }).join("&");
}
function redactEndpointUrl(ep) {
  const raw = ep.url || "/";
  const secrets = collectEndpointSecrets(ep);
  let clean = redactUrl(raw, secrets).replace(/%7B/giu, "{").replace(/%7D/giu, "}");
  clean = clean.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+):([^@\/\s]+)@/u, `$1:${REDACTED_VALUE}@`);
  const hashIdx = clean.indexOf("#");
  let hashPart = "";
  if (hashIdx >= 0) {
    hashPart = `#${redactQueryLikePairs(clean.slice(hashIdx + 1))}`;
    clean = clean.slice(0, hashIdx);
  }
  const qIdx = clean.indexOf("?");
  if (qIdx >= 0) {
    const base = clean.slice(0, qIdx);
    const query = clean.slice(qIdx + 1);
    clean = `${base}?${redactQueryLikePairs(query)}`;
  }
  return `${clean}${hashPart}`;
}
function redactJsonValue(value, depth = 0) {
  if (value === null || typeof value !== "object") return value;
  if (depth > 8) return "[Truncated]";
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(item, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveHeaderName(k) || isSensitiveQueryKey(k)) {
      out[k] = typeof v === "string" && isTemplatePlaceholder2(v) ? v : REDACTED_VALUE;
    } else {
      out[k] = redactJsonValue(v, depth + 1);
    }
  }
  return out;
}
function redactBodyContent(raw, ep) {
  let clean = redactSecretsInString(raw, collectEndpointSecrets(ep));
  try {
    const parsed = JSON.parse(clean);
    return JSON.stringify(redactJsonValue(parsed), null, 2);
  } catch {
    clean = clean.replace(
      /(^|[&\s])([a-zA-Z0-9_-]+)=([^&\s]+)/gu,
      (full, prefix, key) => isSensitiveQueryKey(key) || isSensitiveHeaderName(key) ? `${prefix}${key}=${REDACTED_VALUE}` : full
    );
    clean = clean.replace(
      /"([a-zA-Z0-9_-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
      (full, key, sep) => isSensitiveQueryKey(key) || isSensitiveHeaderName(key) ? `"${key}"${sep}"${REDACTED_VALUE}"` : full
    );
    return clean;
  }
}
function getEffectiveParams(ep) {
  if (ep.docMeta?.parameters && ep.docMeta.parameters.length > 0) {
    return ep.docMeta.parameters;
  }
  const out = [];
  for (const row of syncPathParams(ep.url, ep.pathParams)) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: "path",
      required: true,
      type: "string",
      description: row.description,
      example: isSensitiveQueryKey(row.key) ? isTemplatePlaceholder2(row.value) ? row.value : void 0 : row.value || void 0
    });
  }
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: "query",
      required: Boolean(row.required),
      type: "string",
      description: row.description,
      example: isSensitiveQueryKey(row.key) ? isTemplatePlaceholder2(row.value) ? row.value : void 0 : row.value || void 0
    });
  }
  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: "header",
      required: Boolean(row.required),
      type: "string",
      description: row.description,
      example: isSensitiveHeaderName(row.key) ? isTemplatePlaceholder2(row.value) ? row.value : "***REDACTED***" : row.value || void 0
    });
  }
  return out;
}
function getEffectiveResponses(ep) {
  if (ep.docMeta?.responses && ep.docMeta.responses.length > 0) {
    return ep.docMeta.responses;
  }
  if (ep.responseSchema) {
    return [
      {
        statusCode: "200",
        description: "OK",
        contentType: "application/json",
        schema: ep.responseSchema
      }
    ];
  }
  return [];
}
function getEffectiveSecurity(ep) {
  if (ep.docMeta?.security && ep.docMeta.security.length > 0) {
    return ep.docMeta.security;
  }
  if (ep.auth.type === "bearer") {
    return [{ name: "BearerAuth", type: "http", scheme: "bearer", in: "header", paramName: "Authorization" }];
  }
  if (ep.auth.type === "basic") {
    return [{ name: "BasicAuth", type: "http", scheme: "basic", in: "header", paramName: "Authorization" }];
  }
  if (ep.auth.type === "apikey") {
    return [{ name: "ApiKeyAuth", type: "apiKey", in: ep.auth.in, paramName: ep.auth.key || "X-API-Key" }];
  }
  return [];
}
function safeJsonStringify(value) {
  const seen = /* @__PURE__ */ new WeakSet();
  try {
    return JSON.stringify(
      value,
      (_key, val) => {
        if (val && typeof val === "object") {
          if (seen.has(val)) return "[Circular]";
          seen.add(val);
        }
        return val;
      },
      2
    );
  } catch {
    return "{}";
  }
}
function exportEndpointAsTypeScript(ep) {
  const baseName = toPascalIdentifier(ep.source?.operationId || ep.name || "Endpoint", "Endpoint");
  const blocks = [];
  const params = getEffectiveParams(ep).filter((p) => p.in === "path" || p.in === "query");
  if (params.length > 0) {
    const lines = params.map((p) => {
      const opt = p.required ? "" : "?";
      const tsType = p.enum && p.enum.length > 0 ? p.enum.map((v) => JSON.stringify(v)).join(" | ") : mapParamTsType(p.type);
      return `  ${escapeTsPropKey(p.name)}${opt}: ${tsType};`;
    });
    blocks.push(`export interface ${baseName}Params {
${lines.join("\n")}
}`);
  }
  if (ep.requestSchema) {
    blocks.push(`export type ${baseName}Request = ${schemaToTsType(ep.requestSchema, 0)};`);
  }
  const responses = getEffectiveResponses(ep);
  const primaryResp = responses.find((r) => /^2\d\d$/u.test(r.statusCode) && r.schema) ?? responses.find((r) => r.schema);
  const respSchema = primaryResp?.schema ?? ep.responseSchema;
  if (respSchema) {
    blocks.push(`export type ${baseName}Response = ${schemaToTsType(respSchema, 0)};`);
  }
  if (blocks.length === 0) {
    return `// ${ep.method} ${redactEndpointUrl(ep)}
export type ${baseName}Response = unknown;
`;
  }
  return `// Generated from ${ep.method} ${redactEndpointUrl(ep)}
${blocks.join("\n\n")}
`;
}
function exportEndpointAsMarkdown(ep, locale = "zh") {
  const isZh = locale === "zh";
  const lines = [];
  const secrets = collectEndpointSecrets(ep);
  const safeUrl = redactEndpointUrl(ep);
  lines.push(`# ${ep.name || `${ep.method} ${safeUrl}`}`);
  lines.push("");
  lines.push(`\`${ep.method}\` \`${safeUrl}\``);
  if (ep.docMeta?.deprecated) {
    lines.push("");
    lines.push(`> **${isZh ? "\u5DF2\u5F03\u7528 (Deprecated)" : "Deprecated"}**`);
  }
  if (ep.description) {
    lines.push("");
    lines.push(redactSecretsInString(ep.description, secrets));
  }
  const security = getEffectiveSecurity(ep);
  if (security.length > 0) {
    lines.push("");
    lines.push(`## ${isZh ? "\u9274\u6743" : "Authorization"}`);
    for (const sec of security) {
      const detail = sec.type === "http" && sec.scheme === "bearer" ? "Header `Authorization: Bearer <token>`" : sec.type === "http" && sec.scheme === "basic" ? "Header `Authorization: Basic <credentials>`" : sec.type === "apiKey" ? `${sec.in ?? "header"} \`${sec.paramName ?? "X-API-Key"}\`` : sec.type;
      lines.push(`- **${sec.name}**: ${detail}${sec.description ? ` \u2014 ${sec.description}` : ""}`);
    }
  }
  const params = getEffectiveParams(ep);
  if (params.length > 0) {
    lines.push("");
    lines.push(`## ${isZh ? "\u8BF7\u6C42\u53C2\u6570" : "Request Parameters"}`);
    lines.push("");
    lines.push(
      isZh ? "| \u540D\u79F0 | \u4F4D\u7F6E | \u7C7B\u578B | \u5FC5\u9700 | \u8BF4\u660E |" : "| Name | In | Type | Required | Description |"
    );
    lines.push("| --- | --- | --- | --- | --- |");
    for (const p of params) {
      const typeLabel = p.format ? `${p.type} <${p.format}>` : p.type;
      const reqLabel = p.required ? isZh ? "\u662F" : "Yes" : isZh ? "\u5426" : "No";
      const desc = (p.description ?? "").replace(/\|/gu, "\\|").replace(/\r?\n/gu, " ");
      lines.push(`| \`${p.name}\` | ${p.in} | \`${typeLabel}\` | ${reqLabel} | ${desc} |`);
    }
  }
  if (ep.requestSchema) {
    lines.push("");
    lines.push(
      `## ${isZh ? "\u8BF7\u6C42\u4F53" : "Request Body"} (${ep.docMeta?.requestBodyContentType || "application/json"})`
    );
    lines.push("");
    lines.push("```json");
    lines.push(safeJsonStringify(ep.requestSchema));
    lines.push("```");
  } else if (ep.body && ep.body.mode === "graphql") {
    const secrets2 = collectEndpointSecrets(ep);
    const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets2);
    lines.push("");
    lines.push(`## ${isZh ? "\u8BF7\u6C42\u4F53" : "Request Body"} (application/json \u2014 GraphQL)`);
    lines.push("");
    lines.push("```json");
    try {
      lines.push(safeJsonStringify(JSON.parse(safeGql)));
    } catch {
      lines.push(safeGql);
    }
    lines.push("```");
  } else if (ep.body && ep.body.mode !== "none" && (ep.body.content ?? "").trim()) {
    lines.push("");
    lines.push(`## ${isZh ? "\u8BF7\u6C42\u4F53" : "Request Body"}`);
    lines.push("");
    lines.push(`\`\`\`${ep.body.mode === "json" ? "json" : "text"}`);
    lines.push(redactBodyContent((ep.body.content ?? "").trim(), ep));
    lines.push("```");
  }
  const responses = getEffectiveResponses(ep);
  if (responses.length > 0) {
    lines.push("");
    lines.push(`## ${isZh ? "\u8FD4\u56DE\u54CD\u5E94" : "Responses"}`);
    for (const resp of responses) {
      lines.push("");
      lines.push(
        `### ${resp.statusCode}${resp.description ? ` \u2014 ${resp.description}` : ""}${resp.contentType ? ` (\`${resp.contentType}\`)` : ""}`
      );
      if (resp.schema) {
        lines.push("");
        lines.push("```json");
        lines.push(safeJsonStringify(resp.schema));
        lines.push("```");
      }
    }
  }
  return `${lines.join("\n")}
`;
}
function exportEndpointAsOpenApiSnippet(ep) {
  let serverUrl;
  let pathStr = ep.url || "/";
  try {
    const parsed = new URL(ep.url);
    serverUrl = parsed.origin;
    pathStr = (parsed.pathname || "/").replace(/%7B/giu, "{").replace(/%7D/giu, "}");
  } catch {
    const cleanTemplate = redactEndpointUrl(ep);
    const noQuery = (cleanTemplate.split("#")[0] ?? cleanTemplate).split("?")[0] ?? cleanTemplate;
    const match = noQuery.match(/^(\{\{[^}]+\}\})(\/.*)$/u);
    if (match) {
      serverUrl = match[1];
      pathStr = match[2] || "/";
    } else {
      pathStr = noQuery.startsWith("/") ? noQuery : `/${noQuery}`;
    }
  }
  const params = getEffectiveParams(ep).map((p) => ({
    name: p.name,
    in: p.in,
    required: p.required,
    ...p.description ? { description: p.description } : {},
    schema: {
      type: p.type.startsWith("array<") ? "array" : p.type,
      ...p.format ? { format: p.format } : {},
      ...p.enum ? { enum: p.enum } : {},
      ...p.defaultValue !== void 0 ? { default: p.defaultValue } : {}
    }
  }));
  const responsesObj = {};
  const responses = getEffectiveResponses(ep);
  if (responses.length > 0) {
    for (const r of responses) {
      responsesObj[r.statusCode] = {
        description: r.description || "Response",
        ...r.schema ? {
          content: {
            [r.contentType || "application/json"]: {
              schema: r.schema
            }
          }
        } : {}
      };
    }
  } else {
    responsesObj["200"] = { description: "OK" };
  }
  const snippetSecrets = collectEndpointSecrets(ep);
  const operation = {
    summary: ep.name,
    ...ep.description ? { description: redactSecretsInString(ep.description, snippetSecrets) } : {},
    ...ep.source?.operationId ? { operationId: ep.source.operationId } : {},
    ...ep.docMeta?.tags?.length ? { tags: ep.docMeta.tags } : {},
    ...ep.docMeta?.deprecated ? { deprecated: true } : {},
    ...params.length > 0 ? { parameters: params } : {},
    ...ep.requestSchema ? {
      requestBody: {
        ...ep.docMeta?.requestBodyRequired ? { required: true } : {},
        ...ep.docMeta?.requestBodyDescription ? { description: ep.docMeta.requestBodyDescription } : {},
        content: {
          [ep.docMeta?.requestBodyContentType || "application/json"]: {
            schema: ep.requestSchema
          }
        }
      }
    } : ep.body?.mode === "graphql" ? (() => {
      const secrets = collectEndpointSecrets(ep);
      const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
      let exampleVal = safeGql;
      try {
        exampleVal = JSON.parse(safeGql);
      } catch {
      }
      return {
        requestBody: {
          content: {
            "application/json": {
              example: exampleVal
            }
          }
        }
      };
    })() : {},
    responses: responsesObj
  };
  const snippet = {
    openapi: "3.0.3",
    info: {
      title: ep.name || "API Endpoint",
      version: "1.0.0"
    },
    ...serverUrl ? { servers: [{ url: serverUrl }] } : {},
    paths: {
      [pathStr]: {
        [ep.method.toLowerCase()]: operation
      }
    }
  };
  return `${safeJsonStringify(snippet)}
`;
}
function redactEndpointBodyConfig(ep) {
  if (!ep.body || ep.body.mode === "none") return ep.body;
  const secrets = collectEndpointSecrets(ep);
  const safeContent = (ep.body.content ?? "").trim() ? redactBodyContent(ep.body.content, ep) : ep.body.content;
  const safeFormRows = Array.isArray(ep.body.formRows) ? ep.body.formRows.map((row) => ({
    ...row,
    value: isSensitiveQueryKey(row.key) || isSensitiveHeaderName(row.key) ? isTemplatePlaceholder2(row.value) ? row.value : REDACTED_VALUE : redactSecretsInString(row.value, secrets)
  })) : ep.body.formRows;
  const safeGraphql = ep.body.graphql ? redactGraphqlBodyConfig(ep.body.graphql, secrets) : ep.body.graphql;
  return {
    ...ep.body,
    content: safeContent,
    ...safeFormRows !== void 0 ? { formRows: safeFormRows } : {},
    ...safeGraphql !== void 0 ? { graphql: safeGraphql } : {}
  };
}
function buildEndpointCurl(ep) {
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const secretsForPath = collectEndpointSecrets(ep);
  const safeUrl = applyPathParamsToUrl(
    redactEndpointUrl(ep),
    effectivePathParams.map((row) => ({
      ...row,
      value: isSensitiveQueryKey(row.key) ? isTemplatePlaceholder2(row.value) ? row.value : REDACTED_VALUE : redactSecretsInString(row.value, secretsForPath)
    }))
  );
  const secrets = collectEndpointSecrets(ep);
  const safeBody = redactEndpointBodyConfig(ep);
  return buildRedactedCurl({ ...ep, url: safeUrl, body: safeBody }, safeUrl, secrets);
}
function buildEndpointAiPrompt(ep, locale = "zh") {
  const md = exportEndpointAsMarkdown(ep, locale).trim();
  const ts = exportEndpointAsTypeScript(ep).trim();
  if (locale === "zh") {
    return [
      "\u8BF7\u57FA\u4E8E\u4EE5\u4E0B API \u63A5\u53E3\u5951\u7EA6\u5E2E\u6211\u751F\u6210\u8C03\u7528\u4EE3\u7801\u6216\u534F\u52A9\u8054\u8C03\uFF1A",
      "",
      md,
      "",
      "### TypeScript \u7C7B\u578B\u53C2\u8003",
      "```ts",
      ts,
      "```"
    ].join("\n");
  }
  return [
    "Use the following API endpoint contract to help me implement or integrate this call:",
    "",
    md,
    "",
    "### TypeScript Types",
    "```ts",
    ts,
    "```"
  ].join("\n");
}
function splitSetCookieHeader(raw) {
  const out = [];
  let start = 0;
  let inExpires = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\n") {
      const part = raw.slice(start, i).trim();
      if (part) out.push(part);
      start = i + 1;
      inExpires = false;
      continue;
    }
    if (ch === ";") {
      inExpires = false;
      const tail = raw.slice(i + 1).trimStart().toLowerCase();
      if (tail.startsWith("expires=")) {
        inExpires = true;
      }
      continue;
    }
    if (ch === ",") {
      if (inExpires) {
        inExpires = false;
        continue;
      }
      const rest = raw.slice(i + 1).trimStart();
      if (/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+=/u.test(rest)) {
        const part = raw.slice(start, i).trim();
        if (part) out.push(part);
        start = i + 1;
      }
    }
  }
  const last = raw.slice(start).trim();
  if (last) out.push(last);
  return out;
}
function parseSetCookieHeaders(headers) {
  const rawValues = [];
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === "set-cookie" && v.trim()) {
      rawValues.push(...splitSetCookieHeader(v));
    }
  }
  const cookies = [];
  for (const line of rawValues) {
    const parts = line.split(";").map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    const first = parts[0];
    const eqIdx = first.indexOf("=");
    if (eqIdx <= 0) continue;
    const cookie = {
      name: first.slice(0, eqIdx).trim(),
      value: first.slice(eqIdx + 1).trim(),
      httpOnly: false,
      secure: false
    };
    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i];
      const attrEq = attr.indexOf("=");
      const attrName = (attrEq >= 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
      const attrVal = attrEq >= 0 ? attr.slice(attrEq + 1).trim() : "";
      if (attrName === "domain") cookie.domain = attrVal;
      else if (attrName === "path") cookie.path = attrVal;
      else if (attrName === "expires") cookie.expires = attrVal;
      else if (attrName === "max-age") cookie.maxAge = attrVal;
      else if (attrName === "samesite") cookie.sameSite = attrVal;
      else if (attrName === "httponly") cookie.httpOnly = true;
      else if (attrName === "secure") cookie.secure = true;
    }
    cookies.push(cookie);
  }
  return cookies;
}
function buildResponseDownloadFilename(endpointName, contentType) {
  const slug = endpointName.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 48) || "response";
  const lowerCt = contentType.toLowerCase();
  const ext = lowerCt.includes("json") ? "json" : lowerCt.includes("html") ? "html" : lowerCt.includes("xml") ? "xml" : lowerCt.includes("csv") ? "csv" : "txt";
  return `${slug}.${ext}`;
}
function buildSampleRequestUrl(ep) {
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const secretsForPath = collectEndpointSecrets(ep);
  const urlWithPath = applyPathParamsToUrl(
    redactEndpointUrl(ep),
    effectivePathParams.map((row) => ({
      ...row,
      value: isSensitiveQueryKey(row.key) ? isTemplatePlaceholder2(row.value) ? row.value : REDACTED_VALUE : redactSecretsInString(row.value, secretsForPath)
    }))
  );
  const full = urlWithPath;
  const hashIdx = full.indexOf("#");
  const base = hashIdx >= 0 ? full.slice(0, hashIdx) : full;
  const hashPart = hashIdx >= 0 ? full.slice(hashIdx) : "";
  const secrets = collectEndpointSecrets(ep);
  const existingKeys = /* @__PURE__ */ new Set();
  const qIdx = base.indexOf("?");
  if (qIdx >= 0) {
    for (const pair of base.slice(qIdx + 1).split("&")) {
      const eq = pair.indexOf("=");
      const rawKey = eq >= 0 ? pair.slice(0, eq) : pair;
      if (rawKey) {
        try {
          existingKeys.add(decodeURIComponent(rawKey).toLowerCase());
        } catch {
          existingKeys.add(rawKey.toLowerCase());
        }
      }
    }
  }
  const extraPairs = [];
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    const k = row.key.trim();
    if (existingKeys.has(k.toLowerCase())) continue;
    existingKeys.add(k.toLowerCase());
    const val = isSensitiveQueryKey(k) ? REDACTED_VALUE : redactSecretsInString(row.value, secrets);
    extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(val)}`);
  }
  if (ep.auth.type === "apikey" && ep.auth.in === "query") {
    const k = (ep.auth.key || "api_key").trim();
    if (k && !existingKeys.has(k.toLowerCase())) {
      extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(REDACTED_VALUE)}`);
    }
  }
  if (extraPairs.length === 0) return `${base}${hashPart}`;
  const sep = base.includes("?") ? base.endsWith("?") || base.endsWith("&") ? "" : "&" : "?";
  return `${base}${sep}${extraPairs.join("&")}${hashPart}`;
}
function buildSampleHeaders(ep, hasBody) {
  const secrets = collectEndpointSecrets(ep);
  const headers = [];
  const seenLower = /* @__PURE__ */ new Set();
  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    const key = row.key.trim();
    const lower = key.toLowerCase();
    seenLower.add(lower);
    const val = isSensitiveHeaderName(key) ? REDACTED_VALUE : redactSecretsInString(row.value, secrets);
    headers.push([key, val]);
  }
  if (ep.auth.type === "bearer" && !seenLower.has("authorization")) {
    headers.push(["Authorization", `Bearer ${REDACTED_VALUE}`]);
    seenLower.add("authorization");
  } else if (ep.auth.type === "basic" && !seenLower.has("authorization")) {
    headers.push(["Authorization", `Basic ${REDACTED_VALUE}`]);
    seenLower.add("authorization");
  } else if (ep.auth.type === "apikey" && ep.auth.in === "header") {
    const key = (ep.auth.key || "X-API-Key").trim() || "X-API-Key";
    if (!seenLower.has(key.toLowerCase())) {
      headers.push([key, REDACTED_VALUE]);
      seenLower.add(key.toLowerCase());
    }
  }
  if (hasBody && !seenLower.has("content-type")) {
    if (ep.body.mode === "json" || ep.body.mode === "graphql") {
      headers.push(["Content-Type", "application/json"]);
    } else if (ep.body.mode === "form-urlencoded") {
      headers.push(["Content-Type", "application/x-www-form-urlencoded"]);
    }
  }
  return headers;
}
function buildRedactedSampleBody(ep) {
  if (!ep.body || ep.body.mode === "none") return "";
  if (ep.body.mode === "graphql") {
    const secrets = collectEndpointSecrets(ep);
    return buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
  }
  if (ep.body.mode === "form-urlencoded" && Array.isArray(ep.body.formRows) && ep.body.formRows.length > 0) {
    const secrets = collectEndpointSecrets(ep);
    const pairs2 = [];
    for (const row of ep.body.formRows) {
      if (!row.enabled || !row.key.trim()) continue;
      const k = row.key.trim();
      const v = isSensitiveQueryKey(k) || isSensitiveHeaderName(k) ? REDACTED_VALUE : redactSecretsInString(row.value, secrets);
      pairs2.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
    return pairs2.join("&");
  }
  return (ep.body.content ?? "").trim() ? redactBodyContent(ep.body.content.trim(), ep) : "";
}
function buildEndpointCodeSample(ep, lang) {
  const url = buildSampleRequestUrl(ep);
  if (lang === "curl") {
    const secrets = collectEndpointSecrets(ep);
    const safeBody = redactEndpointBodyConfig(ep);
    return buildRedactedCurl({ ...ep, url, body: safeBody }, url, secrets);
  }
  const rawBody = buildRedactedSampleBody(ep);
  const hasBody = rawBody.length > 0 && ep.method !== "GET" && ep.method !== "HEAD";
  const headers = buildSampleHeaders(ep, hasBody);
  if (lang === "javascript") {
    const opts = [`  method: ${JSON.stringify(ep.method)},`];
    if (headers.length > 0) {
      opts.push("  headers: {");
      for (const [k, v] of headers) {
        opts.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
      }
      opts.push("  },");
    }
    if (hasBody) {
      if (ep.body.mode === "json" || ep.body.mode === "graphql") {
        try {
          const parsed = JSON.parse(rawBody);
          const indented = JSON.stringify(parsed, null, 2).split("\n").map((line, i) => i === 0 ? line : `  ${line}`).join("\n");
          opts.push(`  body: JSON.stringify(${indented}),`);
        } catch {
          opts.push(`  body: ${JSON.stringify(rawBody)},`);
        }
      } else {
        opts.push(`  body: ${JSON.stringify(rawBody)},`);
      }
    }
    return [
      `const response = await fetch(${JSON.stringify(url)}, {`,
      ...opts,
      "});",
      "const data = await response.json();",
      "console.log(data);"
    ].join("\n");
  }
  if (lang === "python") {
    const lines2 = ["import requests", "", `url = ${JSON.stringify(url)}`];
    const callArgs = ["url"];
    if (headers.length > 0) {
      lines2.push("headers = {");
      for (const [k, v] of headers) {
        lines2.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
      }
      lines2.push("}");
      callArgs.push("headers=headers");
    }
    if (hasBody) {
      lines2.push(`payload = ${JSON.stringify(rawBody)}`);
      callArgs.push("data=payload");
    }
    lines2.push("");
    lines2.push(`response = requests.request(${JSON.stringify(ep.method)}, ${callArgs.join(", ")})`);
    lines2.push("print(response.status_code, response.text)");
    return lines2.join("\n");
  }
  const imports = ['"fmt"', '"io"', '"net/http"'];
  if (hasBody) imports.push('"strings"');
  const lines = [
    "package main",
    "",
    "import (",
    ...imports.map((imp) => `	${imp}`),
    ")",
    "",
    "func main() {"
  ];
  if (hasBody) {
    lines.push(`	payload := strings.NewReader(${JSON.stringify(rawBody)})`);
    lines.push(`	req, err := http.NewRequest(${JSON.stringify(ep.method)}, ${JSON.stringify(url)}, payload)`);
  } else {
    lines.push(`	req, err := http.NewRequest(${JSON.stringify(ep.method)}, ${JSON.stringify(url)}, nil)`);
  }
  lines.push("	if err != nil {");
  lines.push("		panic(err)");
  lines.push("	}");
  for (const [k, v] of headers) {
    lines.push(`	req.Header.Add(${JSON.stringify(k)}, ${JSON.stringify(v)})`);
  }
  lines.push("	res, err := http.DefaultClient.Do(req)");
  lines.push("	if err != nil {");
  lines.push("		panic(err)");
  lines.push("	}");
  lines.push("	defer res.Body.Close()");
  lines.push("	body, _ := io.ReadAll(res.Body)");
  lines.push("	fmt.Println(res.StatusCode, string(body))");
  lines.push("}");
  return lines.join("\n");
}
function parseRequestCookieHeader(raw) {
  if (!raw || !raw.trim()) return [];
  const items = [];
  for (const segment of raw.split(";")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key) {
      items.push({ key, value, enabled: true });
    }
  }
  return items;
}
function serializeRequestCookieHeader(items) {
  const parts = [];
  for (const item of items) {
    if (!item.enabled) continue;
    const key = item.key.replace(/[;\r\n=]/gu, "").trim();
    if (!key) continue;
    const value = item.value.replace(/[;\r\n]/gu, "").trim();
    parts.push(`${key}=${value}`);
  }
  return parts.join("; ");
}
function matchEndpointServerUrl(currentUrl, knownServers) {
  const normalizedList = knownServers.map((s) => {
    const t = s.url.trim();
    return t === "/" ? "/" : t.replace(/\/+$/u, "");
  });
  const sorted = normalizedList.filter((u) => u && u !== "/").sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (currentUrl === base) return base;
    if (currentUrl.startsWith(base)) {
      const nextChar = currentUrl.charAt(base.length);
      if (nextChar === "/" || nextChar === "?" || nextChar === "#") {
        return base;
      }
    }
  }
  if (currentUrl.startsWith("/") && normalizedList.includes("/")) {
    return "/";
  }
  return knownServers[0]?.url ?? "";
}
function replaceEndpointServerUrl(currentUrl, knownServers, nextServerUrl) {
  const rawNext = nextServerUrl.trim();
  if (!rawNext) return currentUrl;
  const isRootRelative = rawNext === "/";
  const nextBase = isRootRelative ? "" : rawNext.replace(/\/+$/u, "");
  if (!isRootRelative && !nextBase) return currentUrl;
  const trimmed = currentUrl.trim();
  if (!trimmed) return isRootRelative ? "/" : nextBase;
  const joinBase = (rest) => {
    if (isRootRelative) {
      if (!rest) return "/";
      return rest.startsWith("/") ? rest : `/${rest}`;
    }
    return `${nextBase}${rest}`;
  };
  const sorted = [...knownServers].map((s) => s.url.trim().replace(/\/+$/u, "")).filter((u) => u && u !== "/").sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (trimmed === base) return isRootRelative ? "/" : nextBase;
    if (trimmed.startsWith(base)) {
      const rest = trimmed.slice(base.length);
      if (!rest || rest.startsWith("/") || rest.startsWith("?") || rest.startsWith("#")) {
        return joinBase(rest);
      }
    }
  }
  if (trimmed.startsWith("{{baseUrl}}")) {
    const rest = trimmed.slice("{{baseUrl}}".length);
    if (!rest || rest.startsWith("/") || rest.startsWith("?") || rest.startsWith("#")) {
      return joinBase(rest);
    }
  }
  try {
    const parsed = new URL(trimmed);
    const decodedPath = parsed.pathname.replace(/%7B/giu, "{").replace(/%7D/giu, "}");
    const tail = `${decodedPath}${parsed.search}${parsed.hash}`;
    if (isRootRelative) return tail || "/";
    return `${nextBase}${tail === "/" ? "" : tail}`;
  } catch {
    if (isRootRelative) return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    return trimmed.startsWith("/") ? `${nextBase}${trimmed}` : `${nextBase}/${trimmed}`;
  }
}
function stripBaseUrlToOpenApiPath(ep, baseServerUrl) {
  const cleanUrl = redactEndpointUrl(ep);
  const withoutFrag = cleanUrl.split("#")[0] ?? cleanUrl;
  const withoutQuery = withoutFrag.split("?")[0] ?? withoutFrag;
  if (baseServerUrl && baseServerUrl !== "/") {
    const normalizedBase = baseServerUrl.replace(/\/+$/u, "");
    if (withoutQuery.startsWith(normalizedBase)) {
      const rest = withoutQuery.slice(normalizedBase.length);
      return (rest.startsWith("/") ? rest : `/${rest}`).replace(/%7B/giu, "{").replace(/%7D/giu, "}");
    }
  }
  try {
    const parsed = new URL(withoutQuery);
    return (parsed.pathname || "/").replace(/%7B/giu, "{").replace(/%7D/giu, "}");
  } catch {
    const tplMatch = withoutQuery.match(/^\{\{[^}]+\}\}(\/.*)$/u);
    if (tplMatch && tplMatch[1]) {
      return tplMatch[1];
    }
    return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  }
}
function exportCollectionAsOpenApiJson(collection) {
  const folderNameMap = /* @__PURE__ */ new Map();
  for (const folder of collection.folders) {
    folderNameMap.set(folder.id, folder.name);
  }
  const servers = collection.servers && collection.servers.length > 0 ? collection.servers.map((s) => ({
    url: redactUrl(s.url),
    ...s.description ? { description: s.description } : {}
  })) : [];
  if (servers.length === 0) {
    for (const ep of collection.endpoints) {
      try {
        const parsed = new URL(redactEndpointUrl(ep));
        servers.push({ url: parsed.origin });
        break;
      } catch {
      }
    }
  }
  const primaryServerUrl = servers[0]?.url;
  const securitySchemes = {};
  const paths = {};
  for (const ep of collection.endpoints) {
    const pathStr = stripBaseUrlToOpenApiPath(ep, primaryServerUrl);
    const methodKey = ep.method.toLowerCase();
    const secrets = collectEndpointSecrets(ep);
    const params = getEffectiveParams(ep).map((p) => {
      const isSecret = p.in === "header" && isSensitiveHeaderName(p.name) || p.in === "query" && isSensitiveQueryKey(p.name) || p.in === "cookie";
      const safeDefault = p.defaultValue !== void 0 ? isSecret ? isTemplatePlaceholder2(String(p.defaultValue)) ? String(p.defaultValue) : REDACTED_VALUE : redactSecretsInString(String(p.defaultValue), secrets) : void 0;
      const safeExample = p.example !== void 0 ? isSecret ? isTemplatePlaceholder2(String(p.example)) ? String(p.example) : REDACTED_VALUE : redactSecretsInString(String(p.example), secrets) : void 0;
      return {
        name: p.name,
        in: p.in,
        required: p.required,
        ...p.description ? { description: redactSecretsInString(p.description, secrets) } : {},
        ...safeExample !== void 0 ? { example: safeExample } : {},
        schema: {
          type: p.type.startsWith("array<") ? "array" : p.type,
          ...p.format ? { format: p.format } : {},
          ...p.enum ? { enum: p.enum } : {},
          ...safeDefault !== void 0 ? { default: safeDefault } : {}
        }
      };
    });
    const responsesObj = {};
    const responses = getEffectiveResponses(ep);
    if (responses.length > 0) {
      for (const r of responses) {
        responsesObj[r.statusCode] = {
          description: r.description || "Response",
          ...r.schema ? {
            content: {
              [r.contentType || "application/json"]: {
                schema: r.schema
              }
            }
          } : {}
        };
      }
    } else {
      responsesObj["200"] = { description: "OK" };
    }
    const opSecurity = [];
    for (const sec of getEffectiveSecurity(ep)) {
      const schemeKey = sec.name || `${sec.type}Auth`;
      if (!securitySchemes[schemeKey]) {
        if (sec.type === "http") {
          securitySchemes[schemeKey] = {
            type: "http",
            scheme: sec.scheme ?? "bearer",
            ...sec.bearerFormat ? { bearerFormat: sec.bearerFormat } : {}
          };
        } else if (sec.type === "apiKey") {
          securitySchemes[schemeKey] = {
            type: "apiKey",
            in: sec.in ?? "header",
            name: sec.paramName ?? "X-API-Key"
          };
        } else if (sec.type === "oauth2") {
          securitySchemes[schemeKey] = {
            type: "oauth2",
            flows: {
              clientCredentials: {
                tokenUrl: "https://example.com/oauth/token",
                scopes: Object.fromEntries((sec.scopes ?? []).map((sc) => [sc, sc]))
              }
            }
          };
        }
      }
      if (securitySchemes[schemeKey]) {
        opSecurity.push({ [schemeKey]: sec.scopes ?? [] });
      }
    }
    const folderTag = ep.folderId ? folderNameMap.get(ep.folderId) : void 0;
    const tags = ep.docMeta?.tags && ep.docMeta.tags.length > 0 ? ep.docMeta.tags : folderTag ? [folderTag] : void 0;
    let requestBody;
    if (ep.requestSchema) {
      requestBody = {
        ...ep.docMeta?.requestBodyRequired ? { required: true } : {},
        ...ep.docMeta?.requestBodyDescription ? { description: redactSecretsInString(ep.docMeta.requestBodyDescription, secrets) } : {},
        content: {
          [ep.docMeta?.requestBodyContentType || "application/json"]: {
            schema: ep.requestSchema
          }
        }
      };
    } else if (ep.body.mode === "graphql") {
      const safeGql = buildRedactedGraphqlPayload(
        ep.body.graphql,
        ep.body.content,
        secrets
      );
      let exampleVal = safeGql;
      try {
        exampleVal = JSON.parse(safeGql);
      } catch {
      }
      requestBody = {
        content: {
          "application/json": {
            example: exampleVal
          }
        }
      };
    } else if (ep.body.mode === "json" && ep.body.content.trim()) {
      const safeBody = redactBodyContent(ep.body.content, ep);
      let exampleVal = safeBody;
      try {
        exampleVal = JSON.parse(safeBody);
      } catch {
      }
      requestBody = {
        content: {
          "application/json": {
            example: exampleVal
          }
        }
      };
    } else if (ep.body.mode === "form-urlencoded" && (ep.body.formRows?.length ?? 0) > 0) {
      const safeBodyCfg = redactEndpointBodyConfig(ep);
      const props = {};
      for (const row of safeBodyCfg.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        props[row.key.trim()] = {
          type: "string",
          ...row.value ? { example: row.value } : {}
        };
      }
      if (Object.keys(props).length > 0) {
        requestBody = {
          content: {
            "application/x-www-form-urlencoded": {
              schema: {
                type: "object",
                properties: props
              }
            }
          }
        };
      }
    }
    const operation = {
      summary: ep.name,
      ...ep.description ? { description: redactSecretsInString(ep.description, secrets) } : {},
      ...ep.source?.operationId ? { operationId: ep.source.operationId } : {},
      ...tags && tags.length > 0 ? { tags } : {},
      ...ep.docMeta?.deprecated ? { deprecated: true } : {},
      ...opSecurity.length > 0 ? { security: opSecurity } : {},
      ...params.length > 0 ? { parameters: params } : {},
      ...requestBody ? { requestBody } : {},
      responses: responsesObj
    };
    if (!paths[pathStr]) {
      paths[pathStr] = {};
    }
    paths[pathStr][methodKey] = operation;
  }
  const allCollectionSecrets = collection.endpoints.flatMap(collectEndpointSecrets);
  const safeColDesc = collection.description ? redactSecretsInString(collection.description, allCollectionSecrets) : void 0;
  const doc = {
    openapi: "3.0.3",
    info: {
      title: collection.name || "API Collection",
      version: collection.version || "1.0.0",
      ...safeColDesc ? { description: safeColDesc } : {}
    },
    ...servers.length > 0 ? { servers } : {},
    ...Object.keys(securitySchemes).length > 0 ? { components: { securitySchemes } } : {},
    paths
  };
  return `${safeJsonStringify(doc)}
`;
}
function buildRedactedPostmanItem(ep) {
  const secrets = collectEndpointSecrets(ep);
  const safeUrl = redactEndpointUrl(ep);
  const safeBodyCfg = redactEndpointBodyConfig(ep);
  const headers = ep.headers.filter((h) => h.key.trim()).map((h) => ({
    key: h.key,
    value: isSensitiveHeaderName(h.key) ? isTemplatePlaceholder2(h.value) ? h.value : REDACTED_VALUE : redactSecretsInString(h.value, secrets),
    disabled: !h.enabled
  }));
  const query = ep.params.filter((p) => p.key.trim()).map((p) => ({
    key: p.key,
    value: isSensitiveQueryKey(p.key) ? isTemplatePlaceholder2(p.value) ? p.value : REDACTED_VALUE : redactSecretsInString(p.value, secrets),
    disabled: !p.enabled
  }));
  let auth;
  if (ep.auth.type === "bearer") {
    const val = ep.auth.token && isTemplatePlaceholder2(ep.auth.token) ? ep.auth.token : REDACTED_VALUE;
    auth = { type: "bearer", bearer: [{ key: "token", value: val, type: "string" }] };
  } else if (ep.auth.type === "basic") {
    const passVal = ep.auth.password && isTemplatePlaceholder2(ep.auth.password) ? ep.auth.password : REDACTED_VALUE;
    auth = {
      type: "basic",
      basic: [
        { key: "username", value: ep.auth.username || "", type: "string" },
        { key: "password", value: passVal, type: "string" }
      ]
    };
  } else if (ep.auth.type === "apikey") {
    const keyVal = ep.auth.value && isTemplatePlaceholder2(ep.auth.value) ? ep.auth.value : REDACTED_VALUE;
    auth = {
      type: "apikey",
      apikey: [
        { key: "key", value: ep.auth.key || "X-API-Key", type: "string" },
        { key: "value", value: keyVal, type: "string" },
        { key: "in", value: ep.auth.in || "header", type: "string" }
      ]
    };
  }
  let body;
  if (safeBodyCfg.mode === "graphql") {
    const gql = redactGraphqlBodyConfig(safeBodyCfg.graphql, secrets);
    body = {
      mode: "graphql",
      graphql: {
        query: gql.query || safeBodyCfg.content || "",
        variables: gql.variables ?? ""
      }
    };
  } else if (safeBodyCfg.mode === "json" && safeBodyCfg.content.trim()) {
    body = {
      mode: "raw",
      raw: safeBodyCfg.content,
      options: { raw: { language: "json" } }
    };
  } else if ((safeBodyCfg.mode === "text" || safeBodyCfg.mode === "raw") && safeBodyCfg.content.trim()) {
    body = { mode: "raw", raw: safeBodyCfg.content };
  } else if (safeBodyCfg.mode === "form-urlencoded" && (safeBodyCfg.formRows?.length ?? 0) > 0) {
    body = {
      mode: "urlencoded",
      urlencoded: (safeBodyCfg.formRows ?? []).map((row) => ({
        key: row.key,
        value: row.value,
        disabled: !row.enabled
      }))
    };
  }
  return {
    name: ep.name || `${ep.method} ${safeUrl}`,
    request: {
      method: ep.method,
      header: headers,
      ...auth ? { auth } : {},
      ...body ? { body } : {},
      url: {
        raw: safeUrl,
        ...query.length > 0 ? { query } : {}
      },
      ...ep.description ? { description: redactSecretsInString(ep.description, secrets) } : {}
    }
  };
}
function exportCollectionAsPostmanJson(collection) {
  const folderItems = [];
  const usedEndpointIds = /* @__PURE__ */ new Set();
  for (const folder of collection.folders) {
    const eps = collection.endpoints.filter((ep) => ep.folderId === folder.id);
    if (eps.length === 0) continue;
    for (const ep of eps) usedEndpointIds.add(ep.id);
    folderItems.push({
      name: folder.name,
      item: eps.map((ep) => buildRedactedPostmanItem(ep))
    });
  }
  const rootItems = collection.endpoints.filter((ep) => !usedEndpointIds.has(ep.id)).map((ep) => buildRedactedPostmanItem(ep));
  const allCollectionSecrets = collection.endpoints.flatMap(collectEndpointSecrets);
  const safeColDesc = collection.description ? redactSecretsInString(collection.description, allCollectionSecrets) : void 0;
  const doc = {
    info: {
      name: collection.name || "API Collection",
      ...safeColDesc ? { description: safeColDesc } : {},
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
    },
    item: [...folderItems, ...rootItems]
  };
  return `${safeJsonStringify(doc)}
`;
}
function buildCollectionDownloadFilename(collectionName, format) {
  const slug = collectionName.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 60) || "api-collection";
  return format === "openapi" ? `${slug}.openapi.json` : `${slug}.postman_collection.json`;
}
function slugifyDownloadName(raw, fallback) {
  return raw.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 60) || fallback;
}
function formatDotEnvValue(value) {
  if (value === "") return "";
  if (/[\s#"'\\\r\n]/u.test(value)) {
    const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n");
    return `"${escaped}"`;
  }
  return value;
}
function exportEnvironmentAsDotEnv(env) {
  const lines = [
    `# Environment: ${env.name || "Unnamed Environment"}`,
    "# Secret variables are redacted and excluded from plaintext export."
  ];
  for (const v of env.variables) {
    const key = v.key.trim();
    if (!key) continue;
    const isSensitive = v.secret || isSensitiveEnvKey(key) && v.value.trim() !== "" && !isTemplatePlaceholder2(v.value);
    if (isSensitive) {
      lines.push(`# ${key}=${REDACTED_VALUE} (secret)`);
      continue;
    }
    const formatted = formatDotEnvValue(v.value);
    lines.push(v.enabled ? `${key}=${formatted}` : `# ${key}=${formatted}`);
  }
  return `${lines.join("\n")}
`;
}
function exportEnvironmentAsPostmanJson(env) {
  const doc = {
    id: env.id,
    name: env.name || "Unnamed Environment",
    values: env.variables.filter((v) => v.key.trim().length > 0).map((v) => {
      const key = v.key.trim();
      const isSensitive = v.secret || isSensitiveEnvKey(key) && v.value.trim() !== "" && !isTemplatePlaceholder2(v.value);
      return {
        key,
        value: isSensitive ? "" : v.value,
        type: isSensitive ? "secret" : "default",
        enabled: v.enabled
      };
    }),
    _postman_variable_scope: "environment"
  };
  return `${safeJsonStringify(doc)}
`;
}
function buildEnvironmentDownloadFilename(envName, format) {
  const slug = slugifyDownloadName(envName, "environment");
  return format === "dotenv" ? `${slug}.env` : `${slug}.postman_environment.json`;
}
function escapeMdCell(raw) {
  return raw.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
}
function sanitizeRunError(error) {
  if (!error) return void 0;
  return error.replace(
    /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{3,}/gi,
    `$1 ${REDACTED_VALUE}`
  );
}
function exportCollectionRunAsMarkdown(summary) {
  const title = summary.folderName ? `${summary.collectionName} / ${summary.folderName}` : summary.collectionName;
  const passRate = summary.total > 0 ? Math.round(summary.passed / summary.total * 100) : 0;
  const lines = [
    `# Collection Run Report: ${title}`,
    "",
    `- **Run ID**: \`${summary.runId}\``,
    `- **Started**: ${summary.startedAt}`,
    `- **Finished**: ${summary.finishedAt}`,
    `- **Duration**: ${summary.durationMs} ms`,
    `- **Result**: ${summary.passed} Passed / ${summary.failed} Failed (${summary.total} Total, ${passRate}%)`,
    "",
    "| # | Method | Endpoint | Status | Duration | Assertions | Schema | Result |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |"
  ];
  for (const item of summary.items) {
    const statusCell = item.status !== null ? `HTTP ${item.status}` : "ERR";
    const assertCell = item.assertionsTotal > 0 ? `${item.assertionsPassed}/${item.assertionsTotal}` : "\u2014";
    const schemaCell = item.schemaValid === void 0 ? "\u2014" : item.schemaValid ? "Valid" : `Invalid (${item.schemaViolations?.length ?? 0})`;
    const resultCell = item.passed ? "PASS" : "FAIL";
    lines.push(
      `| ${item.index} | \`${item.method}\` | ${escapeMdCell(item.endpointName)} | ${statusCell} | ${item.durationMs} ms | ${assertCell} | ${schemaCell} | ${resultCell} |`
    );
  }
  const failures = summary.items.filter((i) => !i.passed);
  if (failures.length > 0) {
    lines.push("", "## Failures", "");
    for (const item of failures) {
      lines.push(`### ${item.index}. \`${item.method}\` ${escapeMdCell(item.endpointName)}`);
      lines.push(`- **URL**: \`${redactUrl(item.url)}\``);
      lines.push(`- **Status**: ${item.status !== null ? `HTTP ${item.status}` : "Network/Error"}`);
      if (item.error) {
        lines.push(`- **Error**: ${sanitizeRunError(item.error)}`);
      }
      if (item.failedAssertions.length > 0) {
        lines.push("- **Failed Assertions**:");
        for (const fa of item.failedAssertions) {
          lines.push(`  - ${sanitizeRunError(fa.message) ?? fa.message}`);
        }
      }
      if (item.schemaViolations && item.schemaViolations.length > 0) {
        lines.push("- **Schema Violations**:");
        for (const v of item.schemaViolations) {
          lines.push(`  - \`${v.path}\`: ${sanitizeRunError(v.message) ?? v.message}`);
        }
      }
      lines.push("");
    }
  }
  return `${lines.join("\n").trimEnd()}
`;
}
function exportCollectionRunAsJson(summary) {
  const safeSummary = {
    ...summary,
    items: summary.items.map((item) => ({
      ...item,
      url: redactUrl(item.url),
      ...item.error ? { error: sanitizeRunError(item.error) } : {},
      failedAssertions: item.failedAssertions.map((fa) => ({
        ...fa,
        message: sanitizeRunError(fa.message) ?? fa.message
      })),
      ...item.schemaViolations ? {
        schemaViolations: item.schemaViolations.map((v) => ({
          ...v,
          message: sanitizeRunError(v.message) ?? v.message
        }))
      } : {}
    }))
  };
  return `${safeJsonStringify(safeSummary)}
`;
}
function buildRunReportDownloadFilename(collectionName, format) {
  const slug = slugifyDownloadName(collectionName, "collection-run");
  return format === "markdown" ? `${slug}-run-report.md` : `${slug}-run-report.json`;
}
function extractLiteralUrlSecrets(rawUrl) {
  const out = [];
  const trimmed = rawUrl.trim();
  if (!trimmed) return out;
  const userinfoMatch = trimmed.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+:([^@\/\s]+)@/u);
  if (userinfoMatch?.[1]) {
    let pw = userinfoMatch[1];
    try {
      pw = decodeURIComponent(pw);
    } catch {
    }
    pushSecretIfLiteral(out, pw);
  }
  const collectPairs = (segment) => {
    for (const pair of segment.split("&")) {
      const eqIdx = pair.indexOf("=");
      if (eqIdx < 0) continue;
      let k = pair.slice(0, eqIdx);
      let v = pair.slice(eqIdx + 1);
      try {
        k = decodeURIComponent(k);
      } catch {
      }
      try {
        v = decodeURIComponent(v);
      } catch {
      }
      if (isSensitiveQueryKey(k) || isSensitiveHeaderName(k)) {
        pushSecretIfLiteral(out, v);
      }
    }
  };
  const hashIdx = trimmed.indexOf("#");
  const beforeHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  if (hashIdx >= 0) collectPairs(trimmed.slice(hashIdx + 1));
  const qIdx = beforeHash.indexOf("?");
  if (qIdx >= 0) collectPairs(beforeHash.slice(qIdx + 1));
  return out;
}
function redactWsUrlPreserveTemplates(rawUrl, extraSecrets = []) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  let clean = redactUrl(trimmed, extraSecrets).replace(/%7B/giu, "{").replace(/%7D/giu, "}");
  clean = clean.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\/@\s:]+):([^@\/\s]+)@/u, `$1:${REDACTED_VALUE}@`);
  const hashIdx = clean.indexOf("#");
  let hashPart = "";
  if (hashIdx >= 0) {
    hashPart = `#${redactQueryLikePairs(clean.slice(hashIdx + 1))}`;
    clean = clean.slice(0, hashIdx);
  }
  const qIdx = clean.indexOf("?");
  if (qIdx >= 0) {
    const base = clean.slice(0, qIdx);
    const query = clean.slice(qIdx + 1);
    clean = `${base}?${redactQueryLikePairs(query)}`;
  }
  return `${clean}${hashPart}`;
}
function redactWsPayloadText(raw, secrets = []) {
  let clean = redactSecretsInString(raw, secrets);
  clean = clean.replace(
    /\b(Bearer|Basic)\s+(?!\{\{[^{}]+\}\})[A-Za-z0-9._~+/=-]{3,}/giu,
    `$1 ${REDACTED_VALUE}`
  );
  try {
    const parsed = JSON.parse(clean);
    return JSON.stringify(redactJsonValue(parsed), null, 2);
  } catch {
    clean = clean.replace(
      /(^|[?&#\s])([a-zA-Z0-9_-]+)=([^&#\s]+)/gu,
      (full, prefix, key, val) => {
        if ((isSensitiveQueryKey(key) || isSensitiveHeaderName(key)) && !isTemplatePlaceholder2(val)) {
          return `${prefix}${key}=${REDACTED_VALUE}`;
        }
        return full;
      }
    );
    clean = clean.replace(
      /"([a-zA-Z0-9_-]+)"(\s*:\s*)"((?:\\.|[^"\\])*)"/gu,
      (full, key, sep, val) => {
        if ((isSensitiveQueryKey(key) || isSensitiveHeaderName(key)) && !isTemplatePlaceholder2(val)) {
          return `"${key}"${sep}"${REDACTED_VALUE}"`;
        }
        return full;
      }
    );
    return clean;
  }
}
function sanitizeWsSessionForSave(session) {
  const literalSecrets = extractLiteralUrlSecrets(session.url || "");
  for (const row of session.headers ?? []) {
    if (isSensitiveHeaderName(row.key)) {
      pushSecretIfLiteral(literalSecrets, row.value);
    }
  }
  const safeHeaders = (session.headers ?? []).map((row) => {
    if (isSensitiveHeaderName(row.key)) {
      const trimmed = row.value.trim();
      if (!trimmed) return { ...row };
      const stripped = trimmed.replace(/^(?:Bearer|Basic)\s+/iu, "").trim();
      if (isTemplatePlaceholder2(trimmed) || isTemplatePlaceholder2(stripped)) {
        return { ...row };
      }
      return { ...row, value: REDACTED_VALUE };
    }
    return { ...row };
  });
  const safeUrl = redactWsUrlPreserveTemplates(session.url || "", literalSecrets);
  const safeHeartbeat = session.heartbeat ? {
    ...session.heartbeat,
    ...typeof session.heartbeat.payload === "string" && session.heartbeat.payload.trim() ? { payload: redactWsPayloadText(session.heartbeat.payload, literalSecrets) } : {}
  } : void 0;
  const safeSamplePayload = typeof session.samplePayload === "string" && session.samplePayload.trim() ? redactWsPayloadText(session.samplePayload, literalSecrets) : session.samplePayload;
  return {
    ...session,
    name: session.name.trim() || "WebSocket Session",
    url: safeUrl,
    protocols: (session.protocols ?? []).map((p) => p.trim()).filter(Boolean),
    headers: safeHeaders,
    ...safeHeartbeat ? { heartbeat: safeHeartbeat } : {},
    ...session.reconnect ? { reconnect: { ...session.reconnect } } : {},
    ...safeSamplePayload !== void 0 ? { samplePayload: safeSamplePayload } : {}
  };
}
function escapeMarkdownFence(text) {
  return text.replace(/```/gu, "\\`\\`\\`");
}
function exportWsTranscriptAsMarkdown(ws, frames = ws.messages) {
  const safeUrl = redactWsUrlPreserveTemplates(ws.redactedUrl || ws.url || "");
  const lines = [
    "# WebSocket Transcript",
    "",
    `- **URL**: \`${safeUrl || "\u2014"}\``,
    `- **Status**: ${ws.status}`
  ];
  if (ws.protocol) {
    lines.push(`- **Subprotocol**: \`${ws.protocol}\``);
  }
  if (ws.connectedAt) {
    lines.push(`- **Connected At**: ${ws.connectedAt}`);
  }
  if (ws.heartbeat?.enabled) {
    const rttPart = typeof ws.lastRttMs === "number" ? `, Last RTT: ${ws.lastRttMs} ms` : "";
    lines.push(
      `- **Heartbeat**: ${ws.heartbeat.mode} every ${ws.heartbeat.intervalMs} ms (Sent: ${ws.pingsSent ?? 0}, Pong: ${ws.pongsReceived ?? 0}${rttPart})`
    );
  }
  lines.push(`- **Exported Frames**: ${frames.length}`, "");
  if (frames.length === 0) {
    lines.push("_No frames captured._", "");
    return `${lines.join("\n").trimEnd()}
`;
  }
  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i];
    const safePayload = redactWsPayloadText(f.payload);
    const trimmed = safePayload.trim();
    const lang = trimmed.startsWith("{") || trimmed.startsWith("[") ? "json" : "text";
    lines.push(
      `### ${i + 1}. [${f.direction.toUpperCase()}] ${f.timestamp} (${f.sizeBytes} B)${f.truncated ? " [truncated]" : ""}`,
      "",
      `\`\`\`${lang}`,
      escapeMarkdownFence(safePayload),
      "```",
      ""
    );
  }
  return `${lines.join("\n").trimEnd()}
`;
}
function exportWsTranscriptAsJson(ws, frames = ws.messages) {
  const hbMeta = ws.heartbeat ? (() => {
    const { payload: _omit, ...rest } = ws.heartbeat;
    return rest;
  })() : void 0;
  const doc = {
    exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
    url: redactWsUrlPreserveTemplates(ws.redactedUrl || ws.url || ""),
    status: ws.status,
    ...ws.protocol ? { protocol: ws.protocol } : {},
    ...ws.connectedAt ? { connectedAt: ws.connectedAt } : {},
    ...hbMeta ? { heartbeat: hbMeta } : {},
    ...typeof ws.pingsSent === "number" ? { pingsSent: ws.pingsSent } : {},
    ...typeof ws.pongsReceived === "number" ? { pongsReceived: ws.pongsReceived } : {},
    ...typeof ws.lastRttMs === "number" ? { lastRttMs: ws.lastRttMs } : {},
    frameCount: frames.length,
    frames: frames.map((f) => ({
      id: f.id,
      direction: f.direction,
      timestamp: f.timestamp,
      sizeBytes: f.sizeBytes,
      ...f.truncated ? { truncated: true } : {},
      payload: redactWsPayloadText(f.payload)
    }))
  };
  return `${safeJsonStringify(doc)}
`;
}
function buildWsTranscriptFilename(url, format) {
  let label = "websocket";
  try {
    const parsed = new URL(url);
    const hostPath = `${parsed.hostname}${parsed.pathname === "/" ? "" : parsed.pathname}`;
    label = hostPath || "websocket";
  } catch {
    label = url.replace(/^[a-zA-Z]+:\/\//u, "").split(/[?#]/u)[0] || "websocket";
  }
  const slug = slugifyDownloadName(label, "websocket");
  return format === "markdown" ? `${slug}-ws-transcript.md` : `${slug}-ws-transcript.json`;
}

// examples/plugins/api-studio/src/client/components/BottomBar.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function BottomBar({
  store,
  activeTab,
  actions,
  sdk: _sdk,
  t
}) {
  const jarCookieCount = store.cookies.length;
  const responseCookieCount = activeTab?.response ? parseSetCookieHeaders(activeTab.response.headers).length : 0;
  const badgeCookieCount = jarCookieCount || responseCookieCount;
  const activeSubView = activeTab?.subView ?? store.viewMode;
  return /* @__PURE__ */ jsxs("footer", { className: "as-bottombar", "aria-label": "Workspace Status Bar", children: [
    /* @__PURE__ */ jsxs("div", { className: "as-bottombar-group", children: [
      /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "as-bottom-btn",
          onClick: actions.toggleSidebar,
          title: store.sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar",
          "aria-label": "Toggle Sidebar",
          children: store.sidebarCollapsed ? /* @__PURE__ */ jsx(PanelLeftOpen, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx(PanelLeftClose, { size: 13, "aria-hidden": "true" })
        }
      ),
      /* @__PURE__ */ jsxs("div", { className: "as-bottom-mode-switch", role: "group", "aria-label": t("workspaceModeLabel"), children: [
        /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: "as-bottom-mode-btn",
            "data-active": activeSubView === "doc",
            "aria-pressed": activeSubView === "doc",
            onClick: () => actions.setViewMode("doc"),
            children: [
              /* @__PURE__ */ jsx(BookOpen, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx("span", { children: t("bottomModeDoc") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: "as-bottom-mode-btn",
            "data-active": activeSubView === "debug",
            "aria-pressed": activeSubView === "debug",
            onClick: () => actions.setViewMode("debug"),
            children: [
              /* @__PURE__ */ jsx(Play, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx("span", { children: t("bottomModeDebug") })
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "as-bottombar-group", children: [
      /* @__PURE__ */ jsxs(
        "button",
        {
          type: "button",
          className: "as-bottom-btn",
          onClick: () => actions.setActiveModal("cookies"),
          title: t("cookieManagerTitle"),
          children: [
            /* @__PURE__ */ jsx(Cookie, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsxs("span", { children: [
              t("cookieManager"),
              badgeCookieCount > 0 ? ` (${badgeCookieCount})` : ""
            ] })
          ]
        }
      ),
      /* @__PURE__ */ jsxs(
        "button",
        {
          type: "button",
          className: "as-bottom-btn",
          "data-mock": store.mock.running ? "running" : "idle",
          onClick: () => actions.setActiveModal("mock"),
          title: store.mock.running ? `${store.mock.baseUrl}` : t("mockModalTitle"),
          children: [
            /* @__PURE__ */ jsx(Radio, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx("span", { children: store.mock.running ? `${t("mockOn")} :${store.mock.port}` : t("mockOff") })
          ]
        }
      )
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/components/DocView.tsx
import React, { useEffect, useMemo as useMemo2, useRef, useState } from "react";

// examples/plugins/api-studio/src/shared/schema-engine.ts
function asSchemaObject(val) {
  return val && typeof val === "object" && !Array.isArray(val) ? val : null;
}
function resolveSchemaRef(schema4, rootDoc, visited = /* @__PURE__ */ new Set()) {
  const obj = asSchemaObject(schema4);
  if (!obj) return null;
  const ref = obj.$ref;
  if (typeof ref === "string" && ref.startsWith("#/") && rootDoc) {
    if (visited.has(ref)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(ref);
    const parts = ref.slice(2).split("/").map((p) => p.replace(/~1/gu, "/").replace(/~0/gu, "~"));
    let cursor = rootDoc;
    for (const part of parts) {
      if (cursor && typeof cursor === "object" && !Array.isArray(cursor)) {
        cursor = cursor[part];
      } else {
        cursor = void 0;
        break;
      }
    }
    return resolveSchemaRef(cursor, rootDoc, nextVisited);
  }
  return obj;
}
function mergeAllOf(schemas, rootDoc, depth = 0) {
  const merged = { type: "object", properties: {}, required: [] };
  const mergedProps = {};
  const mergedReq = /* @__PURE__ */ new Set();
  for (const item of schemas) {
    const resolved = resolveSchemaRef(item, rootDoc);
    if (!resolved) continue;
    if (resolved.properties && typeof resolved.properties === "object") {
      Object.assign(mergedProps, resolved.properties);
    }
    if (Array.isArray(resolved.required)) {
      for (const req of resolved.required) {
        if (typeof req === "string") mergedReq.add(req);
      }
    }
    if (Array.isArray(resolved.allOf) && depth < 4) {
      const sub = mergeAllOf(resolved.allOf, rootDoc, depth + 1);
      if (sub.properties && typeof sub.properties === "object") {
        Object.assign(mergedProps, sub.properties);
      }
      if (Array.isArray(sub.required)) {
        for (const req of sub.required) {
          if (typeof req === "string") mergedReq.add(req);
        }
      }
    }
  }
  merged.properties = mergedProps;
  merged.required = [...mergedReq];
  return merged;
}
function sampleStringForFormat(format, fieldHint) {
  const hint = (fieldHint ?? "").toLowerCase();
  switch (format) {
    case "email":
      return "user@example.com";
    case "uuid":
    case "guid":
      return "550e8400-e29b-41d4-a716-446655440000";
    case "date-time":
      return "2026-01-15T09:30:00Z";
    case "date":
      return "2026-01-15";
    case "uri":
    case "url":
      return "https://api.example.com/resource";
    case "ipv4":
      return "127.0.0.1";
    default:
      if (hint.includes("email")) return "user@example.com";
      if (hint.includes("id")) return "id_1001";
      if (hint.includes("name") || hint.includes("title")) return "Sample Name";
      if (hint.includes("url") || hint.includes("avatar")) return "https://example.com/item";
      if (hint.includes("phone")) return "+1-415-555-0100";
      if (hint.includes("token")) return "sample_token_value";
      return "string";
  }
}
function generateExampleFromSchema(rawSchema, rootDoc, depth = 0, fieldHint) {
  if (depth > 6) return null;
  const schema4 = resolveSchemaRef(rawSchema, rootDoc);
  if (!schema4) return {};
  if (schema4.example !== void 0) return schema4.example;
  if (schema4.default !== void 0) return schema4.default;
  if (Array.isArray(schema4.enum) && schema4.enum.length > 0) return schema4.enum[0];
  if (Array.isArray(schema4.allOf) && schema4.allOf.length > 0) {
    const merged = mergeAllOf(schema4.allOf, rootDoc, depth + 1);
    return generateExampleFromSchema(merged, rootDoc, depth + 1, fieldHint);
  }
  if (Array.isArray(schema4.oneOf) && schema4.oneOf.length > 0) {
    return generateExampleFromSchema(schema4.oneOf[0], rootDoc, depth + 1, fieldHint);
  }
  if (Array.isArray(schema4.anyOf) && schema4.anyOf.length > 0) {
    return generateExampleFromSchema(schema4.anyOf[0], rootDoc, depth + 1, fieldHint);
  }
  const rawType = Array.isArray(schema4.type) ? schema4.type.find((t) => t !== "null") ?? schema4.type[0] : schema4.type;
  const inferredType = typeof rawType === "string" ? rawType : schema4.properties ? "object" : schema4.items ? "array" : "string";
  switch (inferredType) {
    case "object": {
      const result = {};
      const props = asSchemaObject(schema4.properties);
      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          result[key] = generateExampleFromSchema(propSchema, rootDoc, depth + 1, key);
        }
      }
      return result;
    }
    case "array": {
      const itemExample = generateExampleFromSchema(schema4.items, rootDoc, depth + 1, fieldHint);
      return [itemExample];
    }
    case "integer": {
      const min = typeof schema4.minimum === "number" ? schema4.minimum : 1;
      return Math.ceil(min);
    }
    case "number": {
      const min = typeof schema4.minimum === "number" ? schema4.minimum : 12.5;
      return min;
    }
    case "boolean":
      return true;
    case "null":
      return null;
    case "string":
    default:
      return sampleStringForFormat(
        typeof schema4.format === "string" ? schema4.format : void 0,
        fieldHint
      );
  }
}
var ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
var URI_RE = /^https?:\/\/[^\s]+$/iu;
function inferStringFormat(val) {
  if (UUID_RE.test(val)) return "uuid";
  if (ISO_DATETIME_RE.test(val)) return "date-time";
  if (ISO_DATE_RE.test(val)) return "date";
  if (URI_RE.test(val)) return "uri";
  if (EMAIL_RE.test(val)) return "email";
  return void 0;
}
function inferJsonSchemaFromValue(value, maxDepth = 6, depth = 0) {
  if (depth >= maxDepth) {
    return {};
  }
  if (value === null) {
    return { nullable: true };
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return { type: "array", items: {} };
    }
    const firstNonNull = value.find((item) => item !== null && item !== void 0);
    const itemsSchema = firstNonNull !== void 0 ? inferJsonSchemaFromValue(firstNonNull, maxDepth, depth + 1) : { nullable: true };
    return { type: "array", items: itemsSchema };
  }
  switch (typeof value) {
    case "string": {
      const fmt = inferStringFormat(value);
      return {
        type: "string",
        ...fmt ? { format: fmt } : {},
        ...value.length > 0 && value.length <= 120 ? { example: value } : {}
      };
    }
    case "number":
      return {
        type: Number.isInteger(value) ? "integer" : "number",
        example: value
      };
    case "boolean":
      return { type: "boolean", example: value };
    case "object": {
      const obj = value;
      const properties = {};
      const required = [];
      for (const [k, v] of Object.entries(obj)) {
        Object.defineProperty(properties, k, {
          value: inferJsonSchemaFromValue(v, maxDepth, depth + 1),
          enumerable: true,
          writable: true,
          configurable: true
        });
        if (v !== null && v !== void 0) {
          required.push(k);
        }
      }
      return {
        type: "object",
        properties,
        ...required.length > 0 ? { required } : {}
      };
    }
    default:
      return {};
  }
}

// examples/plugins/api-studio/src/client/components/DocView.tsx
import { Fragment, jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var PARAM_LOCATION_ORDER = ["path", "query", "header", "cookie"];
var EMPTY_SERVERS = [];
var CODE_SAMPLE_LANGS = [
  { id: "curl", label: "cURL", highlight: "bash" },
  { id: "javascript", label: "JavaScript", highlight: "javascript" },
  { id: "python", label: "Python", highlight: "python" },
  { id: "go", label: "Go", highlight: "go" }
];
function statusTone(code) {
  if (/^2\d\d$/u.test(code)) return "2xx";
  if (/^3\d\d$/u.test(code)) return "3xx";
  if (/^4\d\d$/u.test(code)) return "4xx";
  if (/^5\d\d$/u.test(code)) return "5xx";
  return "other";
}
function buildFallbackParams(ep) {
  const out = [];
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: "query",
      required: Boolean(row.required),
      type: "string",
      description: row.description,
      example: isSensitiveQueryKey(row.key) ? void 0 : row.value || void 0
    });
  }
  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    out.push({
      name: row.key.trim(),
      in: "header",
      required: Boolean(row.required),
      type: "string",
      description: row.description,
      example: isSensitiveHeaderName(row.key) ? void 0 : row.value || void 0
    });
  }
  return out;
}
function buildFallbackSecurity(ep) {
  if (ep.auth.type === "bearer") {
    return [{ name: "BearerAuth", type: "http", scheme: "bearer", in: "header", paramName: "Authorization" }];
  }
  if (ep.auth.type === "basic") {
    return [{ name: "BasicAuth", type: "http", scheme: "basic", in: "header", paramName: "Authorization" }];
  }
  if (ep.auth.type === "apikey") {
    return [{
      name: "ApiKeyAuth",
      type: "apiKey",
      in: ep.auth.in,
      paramName: ep.auth.key || "X-API-Key"
    }];
  }
  return [];
}
function extractTopLevelFields(schema4) {
  if (!schema4 || typeof schema4 !== "object") return [];
  const target = schema4.type === "array" && schema4.items && typeof schema4.items === "object" ? schema4.items : schema4;
  const mergedProps = {};
  const reqSet = /* @__PURE__ */ new Set();
  const collectFrom = (node) => {
    if (Array.isArray(node.required)) {
      for (const x of node.required) {
        if (typeof x === "string") reqSet.add(x);
      }
    }
    if (node.properties && typeof node.properties === "object" && !Array.isArray(node.properties)) {
      for (const [k, v] of Object.entries(node.properties)) {
        Object.defineProperty(mergedProps, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true
        });
      }
    }
    if (Array.isArray(node.allOf)) {
      for (const sub of node.allOf) {
        if (sub && typeof sub === "object" && !Array.isArray(sub)) {
          collectFrom(sub);
        }
      }
    }
  };
  collectFrom(target);
  const propEntries = Object.entries(mergedProps);
  if (propEntries.length === 0) return [];
  const out = [];
  for (const [name, rawProp] of propEntries) {
    const p = rawProp && typeof rawProp === "object" ? rawProp : {};
    const rawType = Array.isArray(p.type) ? p.type.filter((x) => x !== "null").join(" | ") || "any" : typeof p.type === "string" ? p.type : p.properties ? "object" : p.items ? "array" : "any";
    const fmt = typeof p.format === "string" && p.format ? ` <${p.format}>` : "";
    const desc = typeof p.description === "string" && p.description.trim() ? p.description.trim() : void 0;
    out.push({
      name,
      typeLabel: `${rawType}${fmt}`,
      required: reqSet.has(name),
      description: desc
    });
  }
  return out;
}
function formatExampleJson(example) {
  if (typeof example === "string") return example;
  try {
    return JSON.stringify(example, null, 2);
  } catch {
    return String(example);
  }
}
function DocView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t
}) {
  const { CodeViewer, SchemaViewer } = ui;
  const ep = activeTab.endpoint;
  const docMeta = ep.docMeta;
  const [authExpanded, setAuthExpanded] = useState(true);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [copiedPage, setCopiedPage] = useState(false);
  const copyTimerRef = useRef(null);
  const pageCopyTimerRef = useRef(null);
  const copyMenuRef = useRef(null);
  const copyTriggerRef = useRef(null);
  const respTabRefs = useRef({});
  const codeTabRefs = useRef({});
  const [respViewMode, setRespViewMode] = useState("schema");
  const [codeLang, setCodeLang] = useState("curl");
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (pageCopyTimerRef.current) clearTimeout(pageCopyTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (!copyMenuOpen) return;
    const onDocMouseDown = (e) => {
      if (copyMenuRef.current && !copyMenuRef.current.contains(e.target)) {
        setCopyMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setCopyMenuOpen(false);
        copyTriggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [copyMenuOpen]);
  const activeCollection = useMemo2(
    () => activeTab.collectionId ? store.collections.find((c) => c.id === activeTab.collectionId) ?? null : null,
    [store.collections, activeTab.collectionId]
  );
  const breadcrumb = useMemo2(() => {
    const folder = activeCollection && ep.folderId ? activeCollection.folders.find((f) => f.id === ep.folderId) : null;
    const parts = [];
    if (activeCollection?.name) parts.push(activeCollection.name);
    if (folder?.name) parts.push(folder.name);
    else if (docMeta?.tags?.[0]) parts.push(docMeta.tags[0]);
    return parts;
  }, [activeCollection, ep.folderId, docMeta?.tags]);
  const collectionServers = activeCollection?.servers ?? EMPTY_SERVERS;
  const activeServerUrl = useMemo2(
    () => collectionServers.length > 0 ? matchEndpointServerUrl(ep.url, collectionServers) : "",
    [ep.url, collectionServers]
  );
  const allParams = useMemo2(() => {
    if (docMeta?.parameters && docMeta.parameters.length > 0) {
      return docMeta.parameters;
    }
    return buildFallbackParams(ep);
  }, [docMeta?.parameters, ep]);
  const groupedParams = useMemo2(() => {
    const groups = [];
    for (const loc of PARAM_LOCATION_ORDER) {
      const items = allParams.filter((p) => p.in === loc);
      if (items.length > 0) {
        groups.push({ location: loc, items });
      }
    }
    return groups;
  }, [allParams]);
  const securityDocs = useMemo2(() => {
    if (docMeta?.security && docMeta.security.length > 0) {
      return docMeta.security;
    }
    return buildFallbackSecurity(ep);
  }, [docMeta?.security, ep]);
  const responseDocs = useMemo2(() => {
    if (docMeta?.responses && docMeta.responses.length > 0) {
      return docMeta.responses;
    }
    if (ep.responseSchema) {
      return [
        {
          statusCode: "200",
          description: "OK",
          contentType: "application/json",
          schema: ep.responseSchema
        }
      ];
    }
    return [];
  }, [docMeta?.responses, ep.responseSchema]);
  const [selectedStatus, setSelectedStatus] = useState(
    responseDocs[0]?.statusCode ?? "200"
  );
  useEffect(() => {
    setSelectedStatus(responseDocs[0]?.statusCode ?? "200");
    setRespViewMode("schema");
  }, [ep.id, responseDocs]);
  useEffect(() => {
    setRespViewMode("schema");
  }, [selectedStatus]);
  const activeResponse = responseDocs.find((r) => r.statusCode === selectedStatus) ?? responseDocs[0] ?? null;
  const autoGeneratedExample = useMemo2(() => {
    if (!activeResponse || activeResponse.example !== void 0 || !activeResponse.schema) {
      return void 0;
    }
    return generateExampleFromSchema(activeResponse.schema);
  }, [activeResponse]);
  const resolvedResponseExample = activeResponse?.example !== void 0 ? activeResponse.example : autoGeneratedExample;
  const isAutoResponseExample = activeResponse?.example === void 0 && autoGeneratedExample !== void 0;
  const codeSampleText = useMemo2(
    () => buildEndpointCodeSample(ep, codeLang),
    [ep, codeLang]
  );
  const hasBodyDoc = Boolean(
    ep.requestSchema || ep.body.mode !== "none" && ep.body.content.trim()
  );
  const hasAnyRequestParam = securityDocs.length > 0 || groupedParams.length > 0 || hasBodyDoc;
  const handleCopyUrl = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
      return;
    }
    void navigator.clipboard.writeText(ep.url).then(() => {
      setCopiedUrl(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedUrl(false), 1600);
    }).catch(() => {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
    });
  };
  const handleCopyExport = async (kind) => {
    setCopyMenuOpen(false);
    const content = kind === "markdown" ? exportEndpointAsMarkdown(ep, store.locale) : kind === "openapi" ? exportEndpointAsOpenApiSnippet(ep) : kind === "curl" ? buildEndpointCurl(ep) : exportEndpointAsTypeScript(ep);
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      setCopiedPage(true);
      if (pageCopyTimerRef.current) clearTimeout(pageCopyTimerRef.current);
      pageCopyTimerRef.current = setTimeout(() => setCopiedPage(false), 1600);
      sdk.ui.toast({ message: t("copied"), tone: "success", durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
    }
  };
  const handleSendToAi = async () => {
    const prompt = buildEndpointAiPrompt(ep, store.locale);
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: "replace",
      focus: true
    });
    if (res.ok) {
      sdk.ui.toast({ message: t("docSentToAiToast"), tone: "success", durationMs: 2200 });
    } else {
      sdk.ui.toast({ message: res.message || `${t("docInsertFailed")}: ${res.reason}`, tone: "error" });
    }
  };
  const locationLabel = (loc) => {
    if (loc === "path") return t("docPathParams");
    if (loc === "query") return t("docQueryParams");
    if (loc === "header") return t("docHeaderParams");
    return t("docCookieParams");
  };
  const renderSecurityGuide = (sec) => {
    if (sec.type === "http" && sec.scheme === "bearer") {
      return /* @__PURE__ */ jsxs2(Fragment, { children: [
        /* @__PURE__ */ jsx2("p", { className: "as-doc-sec-text", children: sec.description || t("docBearerGuide") }),
        /* @__PURE__ */ jsxs2("div", { className: "as-doc-sec-example", children: [
          /* @__PURE__ */ jsxs2("span", { className: "as-muted", children: [
            t("docExample"),
            ":"
          ] }),
          /* @__PURE__ */ jsx2("code", { children: "Authorization: Bearer ************" })
        ] })
      ] });
    }
    if (sec.type === "http" && sec.scheme === "basic") {
      return /* @__PURE__ */ jsxs2(Fragment, { children: [
        /* @__PURE__ */ jsx2("p", { className: "as-doc-sec-text", children: sec.description || t("docBasicGuide") }),
        /* @__PURE__ */ jsxs2("div", { className: "as-doc-sec-example", children: [
          /* @__PURE__ */ jsxs2("span", { className: "as-muted", children: [
            t("docExample"),
            ":"
          ] }),
          /* @__PURE__ */ jsx2("code", { children: "Authorization: Basic <base64(user:pass)>" })
        ] })
      ] });
    }
    if (sec.type === "apiKey") {
      const locText = sec.in === "query" ? "Query" : sec.in === "cookie" ? "Cookie" : "Header";
      const paramName = sec.paramName || "X-API-Key";
      const guide = t("docApiKeyGuide").replace("{location}", locText).replace("{param}", paramName);
      return /* @__PURE__ */ jsxs2(Fragment, { children: [
        /* @__PURE__ */ jsx2("p", { className: "as-doc-sec-text", children: sec.description || guide }),
        /* @__PURE__ */ jsxs2("div", { className: "as-doc-sec-example", children: [
          /* @__PURE__ */ jsxs2("span", { className: "as-muted", children: [
            t("docExample"),
            ":"
          ] }),
          /* @__PURE__ */ jsx2("code", { children: sec.in === "query" ? `?${paramName}=************` : `${paramName}: ************` })
        ] })
      ] });
    }
    if (sec.type === "oauth2" || sec.type === "openIdConnect") {
      return /* @__PURE__ */ jsxs2(Fragment, { children: [
        /* @__PURE__ */ jsx2("p", { className: "as-doc-sec-text", children: sec.description || t("docOAuthGuide") }),
        sec.scopes && sec.scopes.length > 0 && /* @__PURE__ */ jsxs2("div", { className: "as-doc-sec-example", children: [
          /* @__PURE__ */ jsxs2("span", { className: "as-muted", children: [
            t("docScopes"),
            ":"
          ] }),
          sec.scopes.map((scope, idx) => /* @__PURE__ */ jsx2("code", { children: scope }, `${scope}-${idx}`))
        ] })
      ] });
    }
    return sec.description ? /* @__PURE__ */ jsx2("p", { className: "as-doc-sec-text", children: sec.description }) : null;
  };
  return /* @__PURE__ */ jsx2("article", { className: "as-doc-pane", "aria-label": t("docAriaLabel"), children: /* @__PURE__ */ jsxs2("div", { className: "as-doc-inner", children: [
    /* @__PURE__ */ jsxs2("div", { className: "as-doc-toprow", children: [
      /* @__PURE__ */ jsx2("div", { className: "as-doc-breadcrumb", children: breadcrumb.map((part, idx) => /* @__PURE__ */ jsxs2(React.Fragment, { children: [
        idx > 0 && /* @__PURE__ */ jsx2("span", { className: "as-doc-crumb-sep", children: "/" }),
        /* @__PURE__ */ jsx2("span", { children: part })
      ] }, `${part}-${idx}`)) }),
      /* @__PURE__ */ jsxs2("div", { className: "as-doc-top-actions", children: [
        /* @__PURE__ */ jsxs2(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            onClick: () => void handleSendToAi(),
            title: t("docSendToAi"),
            children: [
              /* @__PURE__ */ jsx2(Sparkles, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx2("span", { children: t("docSendToAi") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs2("div", { className: "as-dropdown-wrap", ref: copyMenuRef, children: [
          /* @__PURE__ */ jsxs2(
            "button",
            {
              ref: copyTriggerRef,
              type: "button",
              className: "as-icon-btn",
              onClick: () => setCopyMenuOpen((v) => !v),
              "aria-expanded": copyMenuOpen,
              "aria-haspopup": "menu",
              children: [
                copiedPage ? /* @__PURE__ */ jsx2(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx2(Copy, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx2("span", { children: copiedPage ? t("copied") : t("docCopyPage") }),
                /* @__PURE__ */ jsx2(ChevronDown, { size: 11, "aria-hidden": "true" })
              ]
            }
          ),
          copyMenuOpen && /* @__PURE__ */ jsxs2("div", { className: "as-dropdown-menu", role: "menu", children: [
            /* @__PURE__ */ jsxs2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "as-dropdown-item",
                onClick: () => void handleCopyExport("markdown"),
                children: [
                  /* @__PURE__ */ jsx2(FileText, { size: 13, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx2("span", { children: t("docCopyMarkdown") })
                ]
              }
            ),
            /* @__PURE__ */ jsxs2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "as-dropdown-item",
                onClick: () => void handleCopyExport("openapi"),
                children: [
                  /* @__PURE__ */ jsx2(FileCodeCorner, { size: 13, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx2("span", { children: t("docCopyOpenApi") })
                ]
              }
            ),
            /* @__PURE__ */ jsxs2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "as-dropdown-item",
                onClick: () => void handleCopyExport("curl"),
                children: [
                  /* @__PURE__ */ jsx2(Terminal, { size: 13, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx2("span", { children: t("docCopyCurl") })
                ]
              }
            ),
            /* @__PURE__ */ jsxs2(
              "button",
              {
                type: "button",
                role: "menuitem",
                className: "as-dropdown-item",
                onClick: () => void handleCopyExport("ts"),
                children: [
                  /* @__PURE__ */ jsx2(CodeXml, { size: 13, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx2("span", { children: t("docCopyTs") })
                ]
              }
            )
          ] })
        ] })
      ] })
    ] }),
    activeCollection && (activeCollection.version || activeCollection.description || collectionServers.length > 1) && /* @__PURE__ */ jsxs2("div", { className: "as-doc-overview", children: [
      /* @__PURE__ */ jsxs2("div", { className: "as-doc-overview-main", children: [
        /* @__PURE__ */ jsx2("span", { className: "as-doc-overview-name", children: activeCollection.name }),
        activeCollection.version && /* @__PURE__ */ jsx2("span", { className: "as-doc-version-badge", children: /^[vV]/u.test(activeCollection.version) ? activeCollection.version : `v${activeCollection.version}` }),
        activeCollection.description && /* @__PURE__ */ jsx2("span", { className: "as-doc-overview-desc", title: activeCollection.description, children: activeCollection.description })
      ] }),
      collectionServers.length > 1 && /* @__PURE__ */ jsxs2("label", { className: "as-doc-server-picker", children: [
        /* @__PURE__ */ jsx2("span", { className: "as-muted", children: t("docServerLabel") }),
        /* @__PURE__ */ jsx2(
          "select",
          {
            "aria-label": t("docServerLabel"),
            className: "as-doc-server-select",
            value: activeServerUrl,
            onChange: (e) => {
              const nextServer = e.target.value;
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                url: replaceEndpointServerUrl(cur.url, collectionServers, nextServer)
              }));
            },
            children: collectionServers.map((srv) => /* @__PURE__ */ jsx2("option", { value: srv.url, children: srv.description ? `${srv.description} (${srv.url})` : srv.url }, srv.url))
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsx2("div", { className: "as-doc-header", children: /* @__PURE__ */ jsxs2("h1", { className: "as-doc-title", children: [
      /* @__PURE__ */ jsx2("span", { children: ep.name || t("unsavedRequest") }),
      docMeta?.deprecated && /* @__PURE__ */ jsx2("span", { className: "as-doc-deprecated", children: t("deprecatedBadge") })
    ] }) }),
    /* @__PURE__ */ jsxs2("div", { className: "as-doc-pathbar", children: [
      /* @__PURE__ */ jsx2("span", { className: "as-method", "data-method": ep.method, children: ep.method }),
      /* @__PURE__ */ jsx2("code", { className: "as-doc-url", title: ep.url, children: ep.url || "/" }),
      /* @__PURE__ */ jsx2(
        "button",
        {
          type: "button",
          className: "as-doc-copy-btn",
          onClick: handleCopyUrl,
          title: t("copyUrl"),
          "aria-label": t("copyUrl"),
          children: copiedUrl ? /* @__PURE__ */ jsx2(Check, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx2(Copy, { size: 12, "aria-hidden": "true" })
        }
      )
    ] }),
    /* @__PURE__ */ jsxs2("div", { className: "as-doc-actions", children: [
      /* @__PURE__ */ jsxs2(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          "data-active": store.tryItDrawerOpen,
          onClick: () => actions.toggleTryItDrawer(true),
          children: [
            /* @__PURE__ */ jsx2(Play, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx2("span", { children: t("tryItOut") })
          ]
        }
      ),
      /* @__PURE__ */ jsxs2(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          onClick: () => actions.setViewMode("debug"),
          children: [
            /* @__PURE__ */ jsx2(Terminal, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx2("span", { children: t("openInDebugger") })
          ]
        }
      )
    ] }),
    ep.description && /* @__PURE__ */ jsx2("p", { className: "as-doc-desc", children: ep.description }),
    /* @__PURE__ */ jsxs2("section", { className: "as-doc-section", "aria-label": t("docRequestParams"), children: [
      /* @__PURE__ */ jsx2("h2", { className: "as-doc-h2", children: t("docRequestParams") }),
      !hasAnyRequestParam && /* @__PURE__ */ jsx2("p", { className: "as-doc-empty-hint", children: t("docNoParams") }),
      securityDocs.length > 0 && /* @__PURE__ */ jsxs2("div", { className: "as-doc-card", children: [
        /* @__PURE__ */ jsxs2(
          "button",
          {
            type: "button",
            className: "as-doc-card-head",
            onClick: () => setAuthExpanded((v) => !v),
            "aria-expanded": authExpanded,
            children: [
              /* @__PURE__ */ jsxs2("span", { className: "as-doc-card-head-left", children: [
                authExpanded ? /* @__PURE__ */ jsx2(ChevronDown, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx2(ChevronRight, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx2(ShieldCheck, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx2("span", { children: t("docAuthorization") })
              ] }),
              /* @__PURE__ */ jsx2("span", { className: "as-doc-chip-muted", children: securityDocs.map((s) => s.name).join(" \xB7 ") })
            ]
          }
        ),
        authExpanded && /* @__PURE__ */ jsx2("div", { className: "as-doc-card-body", children: securityDocs.map((sec, idx) => /* @__PURE__ */ jsx2("div", { className: "as-doc-sec-item", children: renderSecurityGuide(sec) }, `${sec.name}-${idx}`)) })
      ] }),
      groupedParams.map((group) => /* @__PURE__ */ jsxs2("div", { className: "as-doc-card", children: [
        /* @__PURE__ */ jsxs2("div", { className: "as-doc-card-title", children: [
          /* @__PURE__ */ jsx2("span", { children: locationLabel(group.location) }),
          /* @__PURE__ */ jsx2("span", { className: "as-doc-chip-muted", children: group.items.length })
        ] }),
        /* @__PURE__ */ jsx2("div", { className: "as-doc-param-list", children: group.items.map((param, idx) => /* @__PURE__ */ jsxs2("div", { className: "as-doc-param-row", children: [
          /* @__PURE__ */ jsxs2("div", { className: "as-doc-param-top", children: [
            /* @__PURE__ */ jsxs2("div", { className: "as-doc-param-main", children: [
              /* @__PURE__ */ jsx2("code", { className: "as-doc-param-name", children: param.name }),
              /* @__PURE__ */ jsxs2("span", { className: "as-doc-param-type", children: [
                param.type,
                param.format ? ` <${param.format}>` : ""
              ] }),
              param.deprecated && /* @__PURE__ */ jsx2("span", { className: "as-doc-deprecated", children: t("deprecatedBadge") })
            ] }),
            /* @__PURE__ */ jsx2(
              "span",
              {
                className: "as-doc-param-req",
                "data-required": param.required ? "true" : "false",
                children: param.required ? t("docRequired") : t("docOptional")
              }
            )
          ] }),
          param.description && /* @__PURE__ */ jsx2("p", { className: "as-doc-param-desc", children: param.description }),
          (param.defaultValue !== void 0 || param.example || param.enum && param.enum.length > 0) && /* @__PURE__ */ jsxs2("div", { className: "as-doc-param-meta", children: [
            param.defaultValue !== void 0 && /* @__PURE__ */ jsxs2("span", { className: "as-doc-meta-chip", children: [
              t("docDefault"),
              ": ",
              /* @__PURE__ */ jsx2("code", { children: param.defaultValue })
            ] }),
            param.example && param.example !== param.defaultValue && /* @__PURE__ */ jsxs2("span", { className: "as-doc-meta-chip", children: [
              t("docExample"),
              ": ",
              /* @__PURE__ */ jsx2("code", { children: param.example })
            ] }),
            param.enum && param.enum.map((val, eIdx) => /* @__PURE__ */ jsx2("span", { className: "as-doc-meta-chip", children: /* @__PURE__ */ jsx2("code", { children: val }) }, `${val}-${eIdx}`))
          ] })
        ] }, `${group.location}-${param.name}-${idx}`)) })
      ] }, group.location)),
      hasBodyDoc && /* @__PURE__ */ jsxs2("div", { className: "as-doc-card", children: [
        /* @__PURE__ */ jsxs2("div", { className: "as-doc-card-title", children: [
          /* @__PURE__ */ jsx2("span", { children: t("docRequestBody") }),
          /* @__PURE__ */ jsxs2("div", { className: "as-doc-card-badges", children: [
            /* @__PURE__ */ jsx2("span", { className: "as-doc-chip-muted", children: docMeta?.requestBodyContentType || "application/json" }),
            docMeta?.requestBodyRequired && /* @__PURE__ */ jsx2("span", { className: "as-doc-param-req", "data-required": "true", children: t("docRequired") })
          ] })
        ] }),
        docMeta?.requestBodyDescription && /* @__PURE__ */ jsx2("p", { className: "as-doc-body-desc", children: docMeta.requestBodyDescription }),
        /* @__PURE__ */ jsx2("div", { className: "as-doc-schema-wrap", children: ep.requestSchema ? /* @__PURE__ */ jsx2(
          SchemaViewer,
          {
            schema: ep.requestSchema,
            contentType: docMeta?.requestBodyContentType || "application/json",
            defaultExpandDepth: 2
          }
        ) : /* @__PURE__ */ jsx2(
          CodeViewer,
          {
            code: ep.body.content,
            language: ep.body.mode === "json" ? "json" : "text",
            maxHeightClassName: "max-h-72"
          }
        ) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs2("section", { className: "as-doc-section", "aria-label": t("docResponses"), children: [
      /* @__PURE__ */ jsx2("h2", { className: "as-doc-h2", children: t("docResponses") }),
      responseDocs.length === 0 ? /* @__PURE__ */ jsx2("p", { className: "as-doc-empty-hint", children: t("docNoResponses") }) : /* @__PURE__ */ jsxs2(Fragment, { children: [
        /* @__PURE__ */ jsx2(
          "div",
          {
            className: "as-doc-resp-tabs",
            role: "tablist",
            "aria-label": t("docResponses"),
            onKeyDown: (e) => {
              if (responseDocs.length < 2) return;
              const curIdx = responseDocs.findIndex(
                (r) => r.statusCode === activeResponse?.statusCode
              );
              if (e.key === "ArrowRight") {
                e.preventDefault();
                const next = responseDocs[(curIdx + 1) % responseDocs.length];
                if (next) {
                  setSelectedStatus(next.statusCode);
                  respTabRefs.current[next.statusCode]?.focus();
                }
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                const prev = responseDocs[(curIdx - 1 + responseDocs.length) % responseDocs.length];
                if (prev) {
                  setSelectedStatus(prev.statusCode);
                  respTabRefs.current[prev.statusCode]?.focus();
                }
              } else if (e.key === "Home") {
                e.preventDefault();
                const first = responseDocs[0];
                if (first) {
                  setSelectedStatus(first.statusCode);
                  respTabRefs.current[first.statusCode]?.focus();
                }
              } else if (e.key === "End") {
                e.preventDefault();
                const last = responseDocs[responseDocs.length - 1];
                if (last) {
                  setSelectedStatus(last.statusCode);
                  respTabRefs.current[last.statusCode]?.focus();
                }
              }
            },
            children: responseDocs.map((resp) => {
              const active = activeResponse?.statusCode === resp.statusCode;
              const tabId = `as-doc-resp-tab-${ep.id}-${resp.statusCode}`;
              const panelId = `as-doc-resp-panel-${ep.id}-${resp.statusCode}`;
              return /* @__PURE__ */ jsxs2(
                "button",
                {
                  ref: (el) => {
                    respTabRefs.current[resp.statusCode] = el;
                  },
                  id: tabId,
                  type: "button",
                  role: "tab",
                  "aria-selected": active,
                  "aria-controls": panelId,
                  tabIndex: active ? 0 : -1,
                  className: "as-doc-resp-pill",
                  "data-active": active,
                  onClick: () => setSelectedStatus(resp.statusCode),
                  children: [
                    /* @__PURE__ */ jsx2(
                      "span",
                      {
                        className: "as-doc-status-dot",
                        "data-tone": statusTone(resp.statusCode),
                        "aria-hidden": "true"
                      }
                    ),
                    /* @__PURE__ */ jsx2("span", { children: resp.statusCode }),
                    resp.description && /* @__PURE__ */ jsx2("span", { className: "as-doc-resp-pill-desc", children: resp.description })
                  ]
                },
                resp.statusCode
              );
            })
          }
        ),
        activeResponse && /* @__PURE__ */ jsxs2(
          "div",
          {
            className: "as-doc-card",
            role: "tabpanel",
            id: `as-doc-resp-panel-${ep.id}-${activeResponse.statusCode}`,
            "aria-labelledby": `as-doc-resp-tab-${ep.id}-${activeResponse.statusCode}`,
            children: [
              /* @__PURE__ */ jsxs2("div", { className: "as-doc-card-title", children: [
                /* @__PURE__ */ jsxs2("span", { className: "as-doc-card-head-left", children: [
                  /* @__PURE__ */ jsx2(
                    "span",
                    {
                      className: "as-doc-status-dot",
                      "data-tone": statusTone(activeResponse.statusCode),
                      "aria-hidden": "true"
                    }
                  ),
                  /* @__PURE__ */ jsxs2("span", { children: [
                    activeResponse.statusCode,
                    activeResponse.description ? ` \xB7 ${activeResponse.description}` : ` ${t("docResponseFallback")}`
                  ] })
                ] }),
                /* @__PURE__ */ jsxs2("div", { className: "as-doc-card-badges", children: [
                  activeResponse.contentType && /* @__PURE__ */ jsx2("span", { className: "as-doc-chip-muted", children: activeResponse.contentType }),
                  activeResponse.schema && resolvedResponseExample !== void 0 && /* @__PURE__ */ jsxs2("div", { className: "as-doc-mini-seg", role: "group", "aria-label": t("respViewModeLabel"), children: [
                    /* @__PURE__ */ jsx2(
                      "button",
                      {
                        type: "button",
                        className: "as-doc-mini-seg-btn",
                        "data-active": respViewMode === "schema",
                        "aria-pressed": respViewMode === "schema",
                        onClick: () => setRespViewMode("schema"),
                        children: t("docSchemaTab")
                      }
                    ),
                    /* @__PURE__ */ jsx2(
                      "button",
                      {
                        type: "button",
                        className: "as-doc-mini-seg-btn",
                        "data-active": respViewMode === "example",
                        "aria-pressed": respViewMode === "example",
                        onClick: () => setRespViewMode("example"),
                        children: t("docExampleTab")
                      }
                    )
                  ] })
                ] })
              ] }),
              /* @__PURE__ */ jsx2("div", { className: "as-doc-schema-wrap", children: activeResponse.schema && respViewMode === "schema" ? /* @__PURE__ */ jsxs2(Fragment, { children: [
                (() => {
                  const flatFields = extractTopLevelFields(activeResponse.schema);
                  if (flatFields.length === 0) return null;
                  return /* @__PURE__ */ jsx2("div", { className: "as-doc-flat-fields", role: "list", "aria-label": "Response fields", children: flatFields.map((f) => /* @__PURE__ */ jsxs2("div", { className: "as-doc-flat-row", role: "listitem", children: [
                    /* @__PURE__ */ jsxs2("div", { className: "as-doc-flat-main", children: [
                      /* @__PURE__ */ jsx2("code", { className: "as-doc-flat-name", children: f.name }),
                      /* @__PURE__ */ jsx2("span", { className: "as-doc-flat-type", children: f.typeLabel }),
                      f.description && /* @__PURE__ */ jsx2("span", { className: "as-doc-flat-desc", children: f.description })
                    ] }),
                    f.required && /* @__PURE__ */ jsx2("span", { className: "as-doc-flat-req", children: t("docFlatRequired") })
                  ] }, f.name)) });
                })(),
                /* @__PURE__ */ jsx2(
                  SchemaViewer,
                  {
                    schema: activeResponse.schema,
                    contentType: activeResponse.contentType || "application/json",
                    defaultExpandDepth: 2
                  }
                )
              ] }) : resolvedResponseExample !== void 0 ? /* @__PURE__ */ jsxs2("div", { className: "as-doc-example-box", children: [
                isAutoResponseExample && /* @__PURE__ */ jsx2("div", { className: "as-doc-auto-hint", children: /* @__PURE__ */ jsx2("span", { className: "as-doc-chip-muted", children: t("docAutoExample") }) }),
                /* @__PURE__ */ jsx2(
                  CodeViewer,
                  {
                    code: formatExampleJson(resolvedResponseExample),
                    language: !activeResponse.contentType || activeResponse.contentType.includes("json") ? "json" : "text",
                    maxHeightClassName: "max-h-80"
                  }
                )
              ] }) : /* @__PURE__ */ jsx2("p", { className: "as-doc-empty-hint", style: { padding: "10px 12px" }, children: t("docNoResponseSchema") }) })
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs2("section", { className: "as-doc-section", "aria-label": t("docCodeSamples"), children: [
      /* @__PURE__ */ jsxs2("div", { className: "as-doc-sec-row", children: [
        /* @__PURE__ */ jsx2("h2", { className: "as-doc-h2", children: t("docCodeSamples") }),
        /* @__PURE__ */ jsx2(
          "div",
          {
            className: "as-doc-code-tabs",
            role: "tablist",
            "aria-label": t("docCodeSamples"),
            onKeyDown: (e) => {
              const curIdx = CODE_SAMPLE_LANGS.findIndex((item) => item.id === codeLang);
              if (e.key === "ArrowRight") {
                e.preventDefault();
                const next = CODE_SAMPLE_LANGS[(curIdx + 1) % CODE_SAMPLE_LANGS.length];
                setCodeLang(next.id);
                codeTabRefs.current[next.id]?.focus();
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                const prev = CODE_SAMPLE_LANGS[(curIdx - 1 + CODE_SAMPLE_LANGS.length) % CODE_SAMPLE_LANGS.length];
                setCodeLang(prev.id);
                codeTabRefs.current[prev.id]?.focus();
              } else if (e.key === "Home") {
                e.preventDefault();
                const first = CODE_SAMPLE_LANGS[0];
                setCodeLang(first.id);
                codeTabRefs.current[first.id]?.focus();
              } else if (e.key === "End") {
                e.preventDefault();
                const last = CODE_SAMPLE_LANGS[CODE_SAMPLE_LANGS.length - 1];
                setCodeLang(last.id);
                codeTabRefs.current[last.id]?.focus();
              }
            },
            children: CODE_SAMPLE_LANGS.map((item) => {
              const active = codeLang === item.id;
              return /* @__PURE__ */ jsx2(
                "button",
                {
                  ref: (el) => {
                    codeTabRefs.current[item.id] = el;
                  },
                  id: `as-doc-code-tab-${ep.id}-${item.id}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": active,
                  "aria-controls": `as-doc-code-panel-${ep.id}`,
                  tabIndex: active ? 0 : -1,
                  className: "as-doc-code-tab",
                  "data-active": active,
                  onClick: () => setCodeLang(item.id),
                  children: item.label
                },
                item.id
              );
            })
          }
        )
      ] }),
      /* @__PURE__ */ jsx2(
        "div",
        {
          id: `as-doc-code-panel-${ep.id}`,
          role: "tabpanel",
          "aria-labelledby": `as-doc-code-tab-${ep.id}-${codeLang}`,
          className: "as-doc-card",
          children: /* @__PURE__ */ jsx2("div", { className: "as-doc-schema-wrap", children: /* @__PURE__ */ jsx2(
            CodeViewer,
            {
              code: codeSampleText,
              language: CODE_SAMPLE_LANGS.find((item) => item.id === codeLang)?.highlight ?? "bash",
              maxHeightClassName: "max-h-80"
            }
          ) })
        }
      )
    ] })
  ] }) });
}

// examples/plugins/api-studio/src/client/components/EndpointMockView.tsx
import { useMemo as useMemo3, useState as useState2 } from "react";
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function extractMockPathname(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "/";
  const withoutTpl = trimmed.replace(/^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u, "");
  if (withoutTpl.startsWith("/")) {
    return withoutTpl.split(/[?#]/u)[0] || "/";
  }
  try {
    return new URL(trimmed).pathname || "/";
  } catch {
    return withoutTpl.startsWith("/") ? withoutTpl : `/${withoutTpl}`;
  }
}
function EndpointMockView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t
}) {
  const { Button, Badge, CodeViewer } = ui;
  const [busy, setBusy] = useState2(false);
  const ep = activeTab.endpoint;
  const pathname = extractMockPathname(ep.url);
  const mockBase = store.mock.baseUrl ?? "http://127.0.0.1:4010";
  const fullMockUrl = `${mockBase.replace(/\/+$/u, "")}${pathname}`;
  const previewJson = useMemo3(() => {
    const first2xx = ep.docMeta?.responses?.find((r) => /^2\d\d$/u.test(r.statusCode));
    if (first2xx?.example !== void 0) {
      return typeof first2xx.example === "string" ? first2xx.example : JSON.stringify(first2xx.example, null, 2);
    }
    const schema4 = first2xx?.schema ?? ep.responseSchema;
    if (schema4) {
      return JSON.stringify(generateExampleFromSchema(schema4), null, 2);
    }
    return JSON.stringify({ ok: true, endpoint: ep.name, path: pathname }, null, 2);
  }, [ep.docMeta?.responses, ep.responseSchema, ep.name, pathname]);
  const handleToggleMock = async () => {
    setBusy(true);
    try {
      if (store.mock.running) {
        await actions.stopMockServer();
      } else {
        await actions.startMockServer();
      }
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setBusy(false);
    }
  };
  const handleCopyMockUrl = async () => {
    try {
      await navigator.clipboard.writeText(fullMockUrl);
      sdk.ui.toast({ message: t("copied"), tone: "success", durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: fullMockUrl, tone: "info" });
    }
  };
  const handleDebugWithMock = () => {
    actions.updateActiveEndpoint((cur) => ({ ...cur, url: fullMockUrl }));
    actions.setTabSubView(activeTab.tabId, "debug");
  };
  return /* @__PURE__ */ jsx3("div", { className: "as-endpoint-mock", children: /* @__PURE__ */ jsxs3("div", { className: "as-endpoint-mock-card", children: [
    /* @__PURE__ */ jsxs3("div", { className: "as-endpoint-mock-head", children: [
      /* @__PURE__ */ jsxs3("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
        /* @__PURE__ */ jsx3(Radio, { size: 15, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx3("strong", { children: t("endpointMockTitle") }),
        /* @__PURE__ */ jsx3(Badge, { variant: store.mock.running ? "default" : "secondary", children: store.mock.running ? `${t("mockOn")} :${store.mock.port}` : t("mockOff") })
      ] }),
      /* @__PURE__ */ jsxs3("div", { style: { display: "flex", alignItems: "center", gap: 6 }, children: [
        /* @__PURE__ */ jsxs3(
          Button,
          {
            type: "button",
            variant: store.mock.running ? "outline" : "default",
            size: "xs",
            disabled: busy,
            onClick: () => void handleToggleMock(),
            children: [
              store.mock.running ? /* @__PURE__ */ jsx3(Square, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx3(Play, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx3("span", { children: store.mock.running ? t("stopMock") : t("startMock") })
            ]
          }
        ),
        store.mock.running && /* @__PURE__ */ jsxs3(Button, { type: "button", variant: "outline", size: "xs", onClick: handleDebugWithMock, children: [
          /* @__PURE__ */ jsx3(Play, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx3("span", { children: t("endpointMockTestBtn") })
        ] })
      ] })
    ] }),
    !store.mock.running && /* @__PURE__ */ jsx3("p", { className: "as-endpoint-mock-hint", children: t("endpointMockNotRunning") }),
    /* @__PURE__ */ jsxs3("div", { className: "as-endpoint-mock-url-row", children: [
      /* @__PURE__ */ jsx3("span", { className: "as-method", "data-method": ep.method, children: ep.method }),
      /* @__PURE__ */ jsx3("code", { className: "as-endpoint-mock-url", children: fullMockUrl }),
      /* @__PURE__ */ jsxs3(Button, { type: "button", variant: "outline", size: "xs", onClick: () => void handleCopyMockUrl(), children: [
        /* @__PURE__ */ jsx3(Copy, { size: 11, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx3("span", { children: t("copyUrl") })
      ] })
    ] }),
    /* @__PURE__ */ jsxs3("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
      /* @__PURE__ */ jsx3("div", { style: { fontSize: 12.5, fontWeight: 600 }, children: t("endpointMockPreviewLabel") }),
      /* @__PURE__ */ jsx3(
        CodeViewer,
        {
          code: previewJson,
          language: "json",
          showLineNumbers: true,
          wrapLines: true,
          maxHeightClassName: "max-h-96"
        }
      )
    ] })
  ] }) });
}

// examples/plugins/api-studio/src/client/components/Modals.tsx
import { useEffect as useEffect5, useMemo as useMemo7, useRef as useRef5, useState as useState6 } from "react";

// examples/plugins/api-studio/src/shared/hub-templates.ts
var API_HUB_CATEGORIES = [
  "all",
  "ai",
  "devtools",
  "payments",
  "demo"
];
var API_HUB_TEMPLATES = [
  {
    id: "openai-chat",
    name: "OpenAI Chat & Models API",
    provider: "OpenAI",
    category: "ai",
    version: "v1",
    authSummary: "Bearer Token",
    baseUrl: "https://api.openai.com/v1",
    endpointCount: 3,
    description: {
      zh: "\u5BF9\u8BDD\u8865\u5168\u3001\u5411\u91CF\u5D4C\u5165\u4E0E\u6A21\u578B\u5217\u8868\u63A5\u53E3\uFF0C\u5185\u7F6E\u5B98\u65B9\u5730\u5740\u4E0E\u672C\u5730\u517C\u5BB9\u7F51\u5173\u53CC\u670D\u52A1\u5207\u6362\u3002",
      en: "Chat completions, embeddings, and model listing with official and local OpenAI-compatible server presets."
    },
    tags: ["LLM", "Chat", "OpenAI", "AI", "Embeddings"],
    openApiSpec: {
      openapi: "3.0.3",
      info: {
        title: "OpenAI Chat & Models API",
        version: "1.0.0",
        description: "OpenAI-compatible REST endpoints for chat completions, embeddings, and model discovery."
      },
      servers: [
        { url: "https://api.openai.com/v1", description: "OpenAI Production" },
        { url: "http://127.0.0.1:11434/v1", description: "Local OpenAI-Compatible Gateway" }
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "API Key"
          }
        },
        schemas: {
          ChatMessage: {
            type: "object",
            required: ["role", "content"],
            properties: {
              role: {
                type: "string",
                enum: ["system", "user", "assistant"],
                example: "user"
              },
              content: {
                type: "string",
                example: "Explain REST idempotency in two sentences."
              }
            }
          },
          ChatCompletionRequest: {
            type: "object",
            required: ["model", "messages"],
            properties: {
              model: { type: "string", example: "gpt-4o-mini" },
              messages: {
                type: "array",
                items: { $ref: "#/components/schemas/ChatMessage" }
              },
              temperature: { type: "number", default: 0.7, example: 0.7 },
              max_tokens: { type: "integer", example: 512 },
              stream: { type: "boolean", default: false, example: false }
            }
          },
          ChatCompletionResponse: {
            type: "object",
            required: ["id", "model", "choices"],
            properties: {
              id: { type: "string", example: "chatcmpl-9x8y7z" },
              object: { type: "string", example: "chat.completion" },
              model: { type: "string", example: "gpt-4o-mini" },
              choices: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    index: { type: "integer", example: 0 },
                    message: { $ref: "#/components/schemas/ChatMessage" },
                    finish_reason: { type: "string", example: "stop" }
                  }
                }
              },
              usage: {
                type: "object",
                properties: {
                  prompt_tokens: { type: "integer", example: 24 },
                  completion_tokens: { type: "integer", example: 48 },
                  total_tokens: { type: "integer", example: 72 }
                }
              }
            }
          }
        }
      },
      security: [{ bearerAuth: [] }],
      paths: {
        "/chat/completions": {
          post: {
            tags: ["Chat"],
            summary: "Create Chat Completion",
            description: "Creates a model response for the given chat conversation.",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ChatCompletionRequest" }
                }
              }
            },
            responses: {
              "200": {
                description: "Successful completion response",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/ChatCompletionResponse" }
                  }
                }
              }
            }
          }
        },
        "/embeddings": {
          post: {
            tags: ["Embeddings"],
            summary: "Create Embeddings",
            description: "Creates an embedding vector representing the input text.",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["model", "input"],
                    properties: {
                      model: { type: "string", example: "text-embedding-3-small" },
                      input: { type: "string", example: "Semantic search for API documentation" }
                    }
                  }
                }
              }
            },
            responses: {
              "200": {
                description: "Embedding vector list",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        object: { type: "string", example: "list" },
                        model: { type: "string", example: "text-embedding-3-small" },
                        data: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              index: { type: "integer", example: 0 },
                              embedding: { type: "array", items: { type: "number", example: 0.0123 } }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        "/models": {
          get: {
            tags: ["Models"],
            summary: "List Available Models",
            description: "Lists the currently available models and their owners.",
            responses: {
              "200": {
                description: "Model catalog",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        object: { type: "string", example: "list" },
                        data: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              id: { type: "string", example: "gpt-4o-mini" },
                              owned_by: { type: "string", example: "openai" }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  {
    id: "anthropic-messages",
    name: "Anthropic Messages API",
    provider: "Anthropic",
    category: "ai",
    version: "2023-06-01",
    authSummary: "API Key (x-api-key)",
    baseUrl: "https://api.anthropic.com/v1",
    endpointCount: 2,
    description: {
      zh: "Claude Messages \u5BF9\u8BDD\u4E0E Token \u8BA1\u6570\u63A5\u53E3\uFF0C\u542B x-api-key \u9274\u6743\u4E0E\u7248\u672C\u5934\u793A\u4F8B\u3002",
      en: "Claude Messages generation and token counting endpoints with x-api-key header auth."
    },
    tags: ["Claude", "AI", "LLM", "Messages"],
    openApiSpec: {
      openapi: "3.0.3",
      info: {
        title: "Anthropic Messages API",
        version: "2023-06-01",
        description: "Send structured messages to Claude models and estimate token counts."
      },
      servers: [{ url: "https://api.anthropic.com/v1", description: "Anthropic Production" }],
      components: {
        securitySchemes: {
          apiKeyAuth: {
            type: "apiKey",
            in: "header",
            name: "x-api-key"
          }
        }
      },
      security: [{ apiKeyAuth: [] }],
      paths: {
        "/messages": {
          post: {
            tags: ["Messages"],
            summary: "Create a Message",
            parameters: [
              {
                name: "anthropic-version",
                in: "header",
                required: true,
                schema: { type: "string", default: "2023-06-01", example: "2023-06-01" },
                description: "Anthropic API version header"
              }
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["model", "max_tokens", "messages"],
                    properties: {
                      model: { type: "string", example: "claude-3-5-sonnet-latest" },
                      max_tokens: { type: "integer", example: 1024 },
                      messages: {
                        type: "array",
                        items: {
                          type: "object",
                          required: ["role", "content"],
                          properties: {
                            role: { type: "string", example: "user" },
                            content: { type: "string", example: "Summarize OpenAPI 3.1 benefits." }
                          }
                        }
                      }
                    }
                  }
                }
              }
            },
            responses: {
              "200": {
                description: "Generated message",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        id: { type: "string", example: "msg_01XFDUDYJgAACzvnptvVoYEL" },
                        type: { type: "string", example: "message" },
                        role: { type: "string", example: "assistant" },
                        content: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              type: { type: "string", example: "text" },
                              text: { type: "string", example: "OpenAPI 3.1 aligns fully with JSON Schema 2020-12." }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        "/messages/count_tokens": {
          post: {
            tags: ["Messages"],
            summary: "Count Message Tokens",
            parameters: [
              {
                name: "anthropic-version",
                in: "header",
                required: true,
                schema: { type: "string", default: "2023-06-01", example: "2023-06-01" }
              }
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["model", "messages"],
                    properties: {
                      model: { type: "string", example: "claude-3-5-sonnet-latest" },
                      messages: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            role: { type: "string", example: "user" },
                            content: { type: "string", example: "Hello, Claude!" }
                          }
                        }
                      }
                    }
                  }
                }
              }
            },
            responses: {
              "200": {
                description: "Input token count",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        input_tokens: { type: "integer", example: 14 }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  {
    id: "github-rest",
    name: "GitHub REST API (Repos & Issues)",
    provider: "GitHub",
    category: "devtools",
    version: "2022-11-28",
    authSummary: "Bearer Token",
    baseUrl: "https://api.github.com",
    endpointCount: 3,
    description: {
      zh: "\u4ED3\u5E93\u8BE6\u60C5\u3001Issue \u5217\u8868\u5206\u9875\u67E5\u8BE2\u4E0E\u521B\u5EFA Issue \u5E38\u7528\u5F00\u53D1\u534F\u4F5C\u63A5\u53E3\u3002",
      en: "Repository metadata, paginated issue queries, and issue creation endpoints."
    },
    tags: ["GitHub", "Git", "Issues", "DevTools"],
    openApiSpec: {
      openapi: "3.0.3",
      info: {
        title: "GitHub REST API (Repos & Issues)",
        version: "2022-11-28",
        description: "Core GitHub repository and issue tracking endpoints."
      },
      servers: [{ url: "https://api.github.com", description: "GitHub REST API" }],
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "PAT" }
        },
        schemas: {
          Issue: {
            type: "object",
            properties: {
              id: { type: "integer", example: 1001 },
              number: { type: "integer", example: 42 },
              title: { type: "string", example: "Add API Hub template gallery" },
              state: { type: "string", enum: ["open", "closed"], example: "open" },
              html_url: { type: "string", example: "https://github.com/octocat/hello-world/issues/42" }
            }
          }
        }
      },
      security: [{ bearerAuth: [] }],
      paths: {
        "/repos/{owner}/{repo}": {
          get: {
            tags: ["Repositories"],
            summary: "Get a Repository",
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string", example: "octocat" } },
              { name: "repo", in: "path", required: true, schema: { type: "string", example: "Hello-World" } }
            ],
            responses: {
              "200": {
                description: "Repository details",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        id: { type: "integer", example: 1296269 },
                        full_name: { type: "string", example: "octocat/Hello-World" },
                        stargazers_count: { type: "integer", example: 2500 },
                        default_branch: { type: "string", example: "main" }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        "/repos/{owner}/{repo}/issues": {
          get: {
            tags: ["Issues"],
            summary: "List Repository Issues",
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string", example: "octocat" } },
              { name: "repo", in: "path", required: true, schema: { type: "string", example: "Hello-World" } },
              {
                name: "state",
                in: "query",
                required: false,
                schema: { type: "string", enum: ["open", "closed", "all"], default: "open", example: "open" }
              },
              {
                name: "per_page",
                in: "query",
                required: false,
                schema: { type: "integer", default: 20, example: 20 }
              }
            ],
            responses: {
              "200": {
                description: "List of issues",
                content: {
                  "application/json": {
                    schema: { type: "array", items: { $ref: "#/components/schemas/Issue" } }
                  }
                }
              }
            }
          },
          post: {
            tags: ["Issues"],
            summary: "Create an Issue",
            parameters: [
              { name: "owner", in: "path", required: true, schema: { type: "string", example: "octocat" } },
              { name: "repo", in: "path", required: true, schema: { type: "string", example: "Hello-World" } }
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["title"],
                    properties: {
                      title: { type: "string", example: "Support offline API templates" },
                      body: { type: "string", example: "Users should be able to import curated specs with one click." },
                      labels: { type: "array", items: { type: "string", example: "enhancement" } }
                    }
                  }
                }
              }
            },
            responses: {
              "201": {
                description: "Created issue",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Issue" }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  {
    id: "stripe-payments",
    name: "Stripe Payments API",
    provider: "Stripe",
    category: "payments",
    version: "2024-06-20",
    authSummary: "Bearer Token",
    baseUrl: "https://api.stripe.com/v1",
    endpointCount: 3,
    description: {
      zh: "PaymentIntent \u521B\u5EFA\u3001\u72B6\u6001\u67E5\u8BE2\u4E0E\u9000\u6B3E\u6807\u51C6\u652F\u4ED8\u94FE\u8DEF\uFF0C\u542B\u751F\u4EA7/\u6C99\u76D2\u53CC\u73AF\u5883\u914D\u7F6E\u3002",
      en: "PaymentIntent creation, retrieval, and refund workflows with live and sandbox servers."
    },
    tags: ["Stripe", "Payments", "Checkout", "Billing"],
    openApiSpec: {
      openapi: "3.0.3",
      info: {
        title: "Stripe Payments API",
        version: "2024-06-20",
        description: "PaymentIntents and Refunds endpoints for online checkout flows."
      },
      servers: [
        { url: "https://api.stripe.com/v1", description: "Stripe API" },
        { url: "http://127.0.0.1:12111/v1", description: "Local stripe-mock" }
      ],
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "Secret Key" }
        },
        schemas: {
          PaymentIntent: {
            type: "object",
            properties: {
              id: { type: "string", example: "pi_3Pq1Ab2eZvKYlo2C0xyz" },
              amount: { type: "integer", example: 2e3, description: "Amount in smallest currency unit (cents)." },
              currency: { type: "string", example: "usd" },
              status: { type: "string", example: "requires_payment_method" }
            }
          }
        }
      },
      security: [{ bearerAuth: [] }],
      paths: {
        "/payment_intents": {
          post: {
            tags: ["PaymentIntents"],
            summary: "Create a PaymentIntent",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["amount", "currency"],
                    properties: {
                      amount: { type: "integer", example: 2e3 },
                      currency: { type: "string", example: "usd" },
                      description: { type: "string", example: "Pro Plan Monthly Subscription" }
                    }
                  }
                }
              }
            },
            responses: {
              "200": {
                description: "Created PaymentIntent",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/PaymentIntent" }
                  }
                }
              }
            }
          }
        },
        "/payment_intents/{id}": {
          get: {
            tags: ["PaymentIntents"],
            summary: "Retrieve a PaymentIntent",
            parameters: [
              {
                name: "id",
                in: "path",
                required: true,
                schema: { type: "string", example: "pi_3Pq1Ab2eZvKYlo2C0xyz" }
              }
            ],
            responses: {
              "200": {
                description: "PaymentIntent object",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/PaymentIntent" }
                  }
                }
              }
            }
          }
        },
        "/refunds": {
          post: {
            tags: ["Refunds"],
            summary: "Create a Refund",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["payment_intent"],
                    properties: {
                      payment_intent: { type: "string", example: "pi_3Pq1Ab2eZvKYlo2C0xyz" },
                      amount: { type: "integer", example: 1e3 },
                      reason: {
                        type: "string",
                        enum: ["duplicate", "fraudulent", "requested_by_customer"],
                        example: "requested_by_customer"
                      }
                    }
                  }
                }
              }
            },
            responses: {
              "200": {
                description: "Refund object",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        id: { type: "string", example: "re_3Pq1Ab2eZvKYlo2C0abc" },
                        amount: { type: "integer", example: 1e3 },
                        status: { type: "string", example: "succeeded" }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  {
    id: "swagger-petstore-v3",
    name: "Swagger Petstore v3",
    provider: "OpenAPI",
    category: "demo",
    version: "1.0.19",
    authSummary: "API Key (api_key)",
    baseUrl: "https://petstore3.swagger.io/api/v3",
    endpointCount: 4,
    description: {
      zh: "\u7ECF\u5178 OpenAPI 3.0 \u5BA0\u7269\u5546\u5E97\u793A\u4F8B\uFF0C\u5B8C\u6574\u6F14\u793A\u5D4C\u5957 Schema\u3001\u679A\u4E3E\u67E5\u8BE2\u53C2\u6570\u4E0E\u8BA2\u5355\u63A5\u53E3\u3002",
      en: "Classic OpenAPI 3.0 Petstore showcase with nested schemas, enum query filters, and store orders."
    },
    tags: ["OpenAPI", "Petstore", "Demo", "Schema"],
    openApiSpec: {
      openapi: "3.0.3",
      info: {
        title: "Swagger Petstore v3",
        version: "1.0.19",
        description: "Sample Pet Store Server based on the OpenAPI 3.0 specification."
      },
      servers: [
        { url: "https://petstore3.swagger.io/api/v3", description: "Swagger Petstore Public" },
        { url: "http://127.0.0.1:4010/api/v3", description: "Local Mock Server" }
      ],
      components: {
        securitySchemes: {
          api_key: { type: "apiKey", in: "header", name: "api_key" }
        },
        schemas: {
          Pet: {
            type: "object",
            required: ["name", "photoUrls"],
            properties: {
              id: { type: "integer", example: 10 },
              name: { type: "string", example: "doggie" },
              status: { type: "string", enum: ["available", "pending", "sold"], example: "available" },
              photoUrls: { type: "array", items: { type: "string", example: "https://example.com/dog.png" } },
              category: {
                type: "object",
                properties: {
                  id: { type: "integer", example: 1 },
                  name: { type: "string", example: "Dogs" }
                }
              }
            }
          }
        }
      },
      paths: {
        "/pet/findByStatus": {
          get: {
            tags: ["Pet"],
            summary: "Find Pets by Status",
            parameters: [
              {
                name: "status",
                in: "query",
                required: true,
                schema: { type: "string", enum: ["available", "pending", "sold"], default: "available", example: "available" }
              }
            ],
            responses: {
              "200": {
                description: "Matching pets",
                content: {
                  "application/json": {
                    schema: { type: "array", items: { $ref: "#/components/schemas/Pet" } }
                  }
                }
              }
            }
          }
        },
        "/pet/{petId}": {
          get: {
            tags: ["Pet"],
            summary: "Find Pet by ID",
            security: [{ api_key: [] }],
            parameters: [
              { name: "petId", in: "path", required: true, schema: { type: "integer", example: 10 } }
            ],
            responses: {
              "200": {
                description: "Pet record",
                content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } }
              }
            }
          }
        },
        "/pet": {
          post: {
            tags: ["Pet"],
            summary: "Add a New Pet",
            security: [{ api_key: [] }],
            requestBody: {
              required: true,
              content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } }
            },
            responses: {
              "200": {
                description: "Created pet",
                content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } }
              }
            }
          }
        },
        "/store/order": {
          post: {
            tags: ["Store"],
            summary: "Place an Order for a Pet",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      petId: { type: "integer", example: 10 },
                      quantity: { type: "integer", example: 2 },
                      status: { type: "string", enum: ["placed", "approved", "delivered"], example: "placed" }
                    }
                  }
                }
              }
            },
            responses: {
              "200": {
                description: "Placed order",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        id: { type: "integer", example: 101 },
                        petId: { type: "integer", example: 10 },
                        status: { type: "string", example: "placed" }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  {
    id: "jsonplaceholder-demo",
    name: "JSONPlaceholder Live Sandbox",
    provider: "JSONPlaceholder",
    category: "demo",
    version: "v1",
    authSummary: "No Auth (Live)",
    baseUrl: "https://jsonplaceholder.typicode.com",
    endpointCount: 4,
    description: {
      zh: "\u514D\u9274\u6743\u516C\u7F51\u5B9E\u65F6\u6C99\u76D2\uFF0C\u5BFC\u5165\u540E\u5373\u53EF\u5728\u53F3\u4FA7\u300C\u5728\u7EBF\u8FD0\u884C\u300D\u76F4\u63A5\u70B9\u51FB\u53D1\u9001\u4F53\u9A8C\u771F\u5B9E 200 \u54CD\u5E94\u3002",
      en: "Zero-auth live public REST sandbox ready for instant Try-It-Out requests right after import."
    },
    tags: ["Sandbox", "Free", "No Auth", "REST", "Demo"],
    openApiSpec: {
      openapi: "3.0.3",
      info: {
        title: "JSONPlaceholder Live Sandbox",
        version: "1.0.0",
        description: "Free fake REST API for instant testing and prototyping without authentication."
      },
      servers: [{ url: "https://jsonplaceholder.typicode.com", description: "Public Live Sandbox" }],
      components: {
        schemas: {
          Post: {
            type: "object",
            properties: {
              userId: { type: "integer", example: 1 },
              id: { type: "integer", example: 1 },
              title: { type: "string", example: "sunt aut facere repellat provident" },
              body: { type: "string", example: "quia et suscipit recusandae consequuntur" }
            }
          }
        }
      },
      paths: {
        "/posts": {
          get: {
            tags: ["Posts"],
            summary: "List Posts",
            parameters: [
              { name: "userId", in: "query", required: false, schema: { type: "integer", example: 1 } }
            ],
            responses: {
              "200": {
                description: "Array of posts",
                content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Post" } } } }
              }
            }
          },
          post: {
            tags: ["Posts"],
            summary: "Create a Post",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["title", "body", "userId"],
                    properties: {
                      title: { type: "string", example: "Hello from API Studio" },
                      body: { type: "string", example: "Testing live POST request." },
                      userId: { type: "integer", example: 1 }
                    }
                  }
                }
              }
            },
            responses: {
              "201": {
                description: "Created post",
                content: { "application/json": { schema: { $ref: "#/components/schemas/Post" } } }
              }
            }
          }
        },
        "/posts/{id}": {
          get: {
            tags: ["Posts"],
            summary: "Get Post by ID",
            parameters: [
              { name: "id", in: "path", required: true, schema: { type: "integer", example: 1 } }
            ],
            responses: {
              "200": {
                description: "Single post",
                content: { "application/json": { schema: { $ref: "#/components/schemas/Post" } } }
              }
            }
          }
        },
        "/users": {
          get: {
            tags: ["Users"],
            summary: "List Users",
            responses: {
              "200": {
                description: "Array of users",
                content: {
                  "application/json": {
                    schema: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "integer", example: 1 },
                          name: { type: "string", example: "Leanne Graham" },
                          email: { type: "string", example: "Sincere@april.biz" }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
];
function filterHubTemplates(templates, query, category) {
  const normalized = query.trim().toLowerCase();
  return templates.filter((tpl) => {
    if (category !== "all" && tpl.category !== category) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      tpl.name,
      tpl.provider,
      tpl.authSummary,
      tpl.baseUrl,
      tpl.description.zh,
      tpl.description.en,
      ...tpl.tags
    ].join(" ").toLowerCase();
    return haystack.includes(normalized);
  });
}
function serializeHubTemplateSpec(template) {
  return JSON.stringify(template.openApiSpec);
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/identity.js
var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
function isCollection(node) {
  if (node && typeof node === "object")
    switch (node[NODE_TYPE]) {
      case MAP:
      case SEQ:
        return true;
    }
  return false;
}
function isNode(node) {
  if (node && typeof node === "object")
    switch (node[NODE_TYPE]) {
      case ALIAS:
      case MAP:
      case SCALAR:
      case SEQ:
        return true;
    }
  return false;
}
var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/visit.js
var BREAK = /* @__PURE__ */ Symbol("break visit");
var SKIP = /* @__PURE__ */ Symbol("skip children");
var REMOVE = /* @__PURE__ */ Symbol("remove node");
function visit(node, visitor) {
  const visitor_ = initVisitor(visitor);
  if (isDocument(node)) {
    const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
    if (cd === REMOVE)
      node.contents = null;
  } else
    visit_(null, node, visitor_, Object.freeze([]));
}
visit.BREAK = BREAK;
visit.SKIP = SKIP;
visit.REMOVE = REMOVE;
function visit_(key, node, visitor, path) {
  const ctrl = callVisitor(key, node, visitor, path);
  if (isNode(ctrl) || isPair(ctrl)) {
    replaceNode(key, path, ctrl);
    return visit_(key, ctrl, visitor, path);
  }
  if (typeof ctrl !== "symbol") {
    if (isCollection(node)) {
      path = Object.freeze(path.concat(node));
      for (let i = 0; i < node.items.length; ++i) {
        const ci = visit_(i, node.items[i], visitor, path);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK)
          return BREAK;
        else if (ci === REMOVE) {
          node.items.splice(i, 1);
          i -= 1;
        }
      }
    } else if (isPair(node)) {
      path = Object.freeze(path.concat(node));
      const ck = visit_("key", node.key, visitor, path);
      if (ck === BREAK)
        return BREAK;
      else if (ck === REMOVE)
        node.key = null;
      const cv = visit_("value", node.value, visitor, path);
      if (cv === BREAK)
        return BREAK;
      else if (cv === REMOVE)
        node.value = null;
    }
  }
  return ctrl;
}
async function visitAsync(node, visitor) {
  const visitor_ = initVisitor(visitor);
  if (isDocument(node)) {
    const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
    if (cd === REMOVE)
      node.contents = null;
  } else
    await visitAsync_(null, node, visitor_, Object.freeze([]));
}
visitAsync.BREAK = BREAK;
visitAsync.SKIP = SKIP;
visitAsync.REMOVE = REMOVE;
async function visitAsync_(key, node, visitor, path) {
  const ctrl = await callVisitor(key, node, visitor, path);
  if (isNode(ctrl) || isPair(ctrl)) {
    replaceNode(key, path, ctrl);
    return visitAsync_(key, ctrl, visitor, path);
  }
  if (typeof ctrl !== "symbol") {
    if (isCollection(node)) {
      path = Object.freeze(path.concat(node));
      for (let i = 0; i < node.items.length; ++i) {
        const ci = await visitAsync_(i, node.items[i], visitor, path);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK)
          return BREAK;
        else if (ci === REMOVE) {
          node.items.splice(i, 1);
          i -= 1;
        }
      }
    } else if (isPair(node)) {
      path = Object.freeze(path.concat(node));
      const ck = await visitAsync_("key", node.key, visitor, path);
      if (ck === BREAK)
        return BREAK;
      else if (ck === REMOVE)
        node.key = null;
      const cv = await visitAsync_("value", node.value, visitor, path);
      if (cv === BREAK)
        return BREAK;
      else if (cv === REMOVE)
        node.value = null;
    }
  }
  return ctrl;
}
function initVisitor(visitor) {
  if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
    return Object.assign({
      Alias: visitor.Node,
      Map: visitor.Node,
      Scalar: visitor.Node,
      Seq: visitor.Node
    }, visitor.Value && {
      Map: visitor.Value,
      Scalar: visitor.Value,
      Seq: visitor.Value
    }, visitor.Collection && {
      Map: visitor.Collection,
      Seq: visitor.Collection
    }, visitor);
  }
  return visitor;
}
function callVisitor(key, node, visitor, path) {
  if (typeof visitor === "function")
    return visitor(key, node, path);
  if (isMap(node))
    return visitor.Map?.(key, node, path);
  if (isSeq(node))
    return visitor.Seq?.(key, node, path);
  if (isPair(node))
    return visitor.Pair?.(key, node, path);
  if (isScalar(node))
    return visitor.Scalar?.(key, node, path);
  if (isAlias(node))
    return visitor.Alias?.(key, node, path);
  return void 0;
}
function replaceNode(key, path, node) {
  const parent = path[path.length - 1];
  if (isCollection(parent)) {
    parent.items[key] = node;
  } else if (isPair(parent)) {
    if (key === "key")
      parent.key = node;
    else
      parent.value = node;
  } else if (isDocument(parent)) {
    parent.contents = node;
  } else {
    const pt = isAlias(parent) ? "alias" : "scalar";
    throw new Error(`Cannot replace node with ${pt} parent`);
  }
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/doc/directives.js
var escapeChars = {
  "!": "%21",
  ",": "%2C",
  "[": "%5B",
  "]": "%5D",
  "{": "%7B",
  "}": "%7D"
};
var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
var Directives = class _Directives {
  constructor(yaml, tags) {
    this.docStart = null;
    this.docEnd = false;
    this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
    this.tags = Object.assign({}, _Directives.defaultTags, tags);
  }
  clone() {
    const copy = new _Directives(this.yaml, this.tags);
    copy.docStart = this.docStart;
    return copy;
  }
  /**
   * During parsing, get a Directives instance for the current document and
   * update the stream state according to the current version's spec.
   */
  atDocument() {
    const res = new _Directives(this.yaml, this.tags);
    switch (this.yaml.version) {
      case "1.1":
        this.atNextDocument = true;
        break;
      case "1.2":
        this.atNextDocument = false;
        this.yaml = {
          explicit: _Directives.defaultYaml.explicit,
          version: "1.2"
        };
        this.tags = Object.assign({}, _Directives.defaultTags);
        break;
    }
    return res;
  }
  /**
   * @param onError - May be called even if the action was successful
   * @returns `true` on success
   */
  add(line, onError) {
    if (this.atNextDocument) {
      this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
      this.tags = Object.assign({}, _Directives.defaultTags);
      this.atNextDocument = false;
    }
    const parts = line.trim().split(/[ \t]+/);
    const name = parts.shift();
    switch (name) {
      case "%TAG": {
        if (parts.length !== 2) {
          onError(0, "%TAG directive should contain exactly two parts");
          if (parts.length < 2)
            return false;
        }
        const [handle, prefix] = parts;
        this.tags[handle] = prefix;
        return true;
      }
      case "%YAML": {
        this.yaml.explicit = true;
        if (parts.length !== 1) {
          onError(0, "%YAML directive should contain exactly one part");
          return false;
        }
        const [version] = parts;
        if (version === "1.1" || version === "1.2") {
          this.yaml.version = version;
          return true;
        } else {
          const isValid = /^\d+\.\d+$/.test(version);
          onError(6, `Unsupported YAML version ${version}`, isValid);
          return false;
        }
      }
      default:
        onError(0, `Unknown directive ${name}`, true);
        return false;
    }
  }
  /**
   * Resolves a tag, matching handles to those defined in %TAG directives.
   *
   * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
   *   `'!local'` tag, or `null` if unresolvable.
   */
  tagName(source, onError) {
    if (source === "!")
      return "!";
    if (source[0] !== "!") {
      onError(`Not a valid tag: ${source}`);
      return null;
    }
    if (source[1] === "<") {
      const verbatim = source.slice(2, -1);
      if (verbatim === "!" || verbatim === "!!") {
        onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
        return null;
      }
      if (source[source.length - 1] !== ">")
        onError("Verbatim tags must end with a >");
      return verbatim;
    }
    const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
    if (!suffix)
      onError(`The ${source} tag has no suffix`);
    const prefix = this.tags[handle];
    if (prefix) {
      try {
        return prefix + decodeURIComponent(suffix);
      } catch (error) {
        onError(String(error));
        return null;
      }
    }
    if (handle === "!")
      return source;
    onError(`Could not resolve tag: ${source}`);
    return null;
  }
  /**
   * Given a fully resolved tag, returns its printable string form,
   * taking into account current tag prefixes and defaults.
   */
  tagString(tag) {
    for (const [handle, prefix] of Object.entries(this.tags)) {
      if (tag.startsWith(prefix))
        return handle + escapeTagName(tag.substring(prefix.length));
    }
    return tag[0] === "!" ? tag : `!<${tag}>`;
  }
  toString(doc) {
    const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
    const tagEntries = Object.entries(this.tags);
    let tagNames;
    if (doc && tagEntries.length > 0 && isNode(doc.contents)) {
      const tags = {};
      visit(doc.contents, (_key, node) => {
        if (isNode(node) && node.tag)
          tags[node.tag] = true;
      });
      tagNames = Object.keys(tags);
    } else
      tagNames = [];
    for (const [handle, prefix] of tagEntries) {
      if (handle === "!!" && prefix === "tag:yaml.org,2002:")
        continue;
      if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
        lines.push(`%TAG ${handle} ${prefix}`);
    }
    return lines.join("\n");
  }
};
Directives.defaultYaml = { explicit: false, version: "1.2" };
Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/doc/anchors.js
function anchorIsValid(anchor) {
  if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
    const sa = JSON.stringify(anchor);
    const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
    throw new Error(msg);
  }
  return true;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/doc/applyReviver.js
function applyReviver(reviver, obj, key, val) {
  if (val && typeof val === "object") {
    if (Array.isArray(val)) {
      for (let i = 0, len = val.length; i < len; ++i) {
        const v0 = val[i];
        const v1 = applyReviver(reviver, val, String(i), v0);
        if (v1 === void 0)
          delete val[i];
        else if (v1 !== v0)
          val[i] = v1;
      }
    } else if (val instanceof Map) {
      for (const k of Array.from(val.keys())) {
        const v0 = val.get(k);
        const v1 = applyReviver(reviver, val, k, v0);
        if (v1 === void 0)
          val.delete(k);
        else if (v1 !== v0)
          val.set(k, v1);
      }
    } else if (val instanceof Set) {
      for (const v0 of Array.from(val)) {
        const v1 = applyReviver(reviver, val, v0, v0);
        if (v1 === void 0)
          val.delete(v0);
        else if (v1 !== v0) {
          val.delete(v0);
          val.add(v1);
        }
      }
    } else {
      for (const [k, v0] of Object.entries(val)) {
        const v1 = applyReviver(reviver, val, k, v0);
        if (v1 === void 0)
          delete val[k];
        else if (v1 !== v0)
          val[k] = v1;
      }
    }
  }
  return reviver.call(obj, key, val);
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/toJS.js
function toJS(value, arg, ctx) {
  if (Array.isArray(value))
    return value.map((v, i) => toJS(v, String(i), ctx));
  if (value && typeof value.toJSON === "function") {
    if (!ctx || !hasAnchor(value))
      return value.toJSON(arg, ctx);
    const data = { aliasCount: 0, count: 1, res: void 0 };
    ctx.anchors.set(value, data);
    ctx.onCreate = (res2) => {
      data.res = res2;
      delete ctx.onCreate;
    };
    const res = value.toJSON(arg, ctx);
    if (ctx.onCreate)
      ctx.onCreate(res);
    return res;
  }
  if (typeof value === "bigint" && !ctx?.keep)
    return Number(value);
  return value;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/Node.js
var NodeBase = class {
  constructor(type) {
    Object.defineProperty(this, NODE_TYPE, { value: type });
  }
  /** Create a copy of this node.  */
  clone() {
    const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
    if (this.range)
      copy.range = this.range.slice();
    return copy;
  }
  /** A plain JavaScript representation of this node. */
  toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
    if (!isDocument(doc))
      throw new TypeError("A document argument is required");
    const ctx = {
      anchors: /* @__PURE__ */ new Map(),
      doc,
      keep: true,
      mapAsMap: mapAsMap === true,
      mapKeyWarned: false,
      maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
    };
    const res = toJS(this, "", ctx);
    if (typeof onAnchor === "function")
      for (const { count, res: res2 } of ctx.anchors.values())
        onAnchor(res2, count);
    return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
  }
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/Alias.js
var Alias = class extends NodeBase {
  constructor(source) {
    super(ALIAS);
    this.source = source;
    Object.defineProperty(this, "tag", {
      set() {
        throw new Error("Alias nodes cannot have tags");
      }
    });
  }
  /**
   * Resolve the value of this alias within `doc`, finding the last
   * instance of the `source` anchor before this node.
   */
  resolve(doc, ctx) {
    let nodes;
    if (ctx?.aliasResolveCache) {
      nodes = ctx.aliasResolveCache;
    } else {
      nodes = [];
      visit(doc, {
        Node: (_key, node) => {
          if (isAlias(node) || hasAnchor(node))
            nodes.push(node);
        }
      });
      if (ctx)
        ctx.aliasResolveCache = nodes;
    }
    let found = void 0;
    for (const node of nodes) {
      if (node === this)
        break;
      if (node.anchor === this.source)
        found = node;
    }
    return found;
  }
  toJSON(_arg, ctx) {
    if (!ctx)
      return { source: this.source };
    const { anchors, doc, maxAliasCount } = ctx;
    const source = this.resolve(doc, ctx);
    if (!source) {
      const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
      throw new ReferenceError(msg);
    }
    let data = anchors.get(source);
    if (!data) {
      toJS(source, null, ctx);
      data = anchors.get(source);
    }
    if (data?.res === void 0) {
      const msg = "This should not happen: Alias anchor was not resolved?";
      throw new ReferenceError(msg);
    }
    if (maxAliasCount >= 0) {
      data.count += 1;
      if (data.aliasCount === 0)
        data.aliasCount = getAliasCount(doc, source, anchors);
      if (data.count * data.aliasCount > maxAliasCount) {
        const msg = "Excessive alias count indicates a resource exhaustion attack";
        throw new ReferenceError(msg);
      }
    }
    return data.res;
  }
  toString(ctx, _onComment, _onChompKeep) {
    const src = `*${this.source}`;
    if (ctx) {
      anchorIsValid(this.source);
      if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
        const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
        throw new Error(msg);
      }
      if (ctx.implicitKey)
        return `${src} `;
    }
    return src;
  }
};
function getAliasCount(doc, node, anchors) {
  if (isAlias(node)) {
    const source = node.resolve(doc);
    const anchor = anchors && source && anchors.get(source);
    return anchor ? anchor.count * anchor.aliasCount : 0;
  } else if (isCollection(node)) {
    let count = 0;
    for (const item of node.items) {
      const c = getAliasCount(doc, item, anchors);
      if (c > count)
        count = c;
    }
    return count;
  } else if (isPair(node)) {
    const kc = getAliasCount(doc, node.key, anchors);
    const vc = getAliasCount(doc, node.value, anchors);
    return Math.max(kc, vc);
  }
  return 1;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/Scalar.js
var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
var Scalar = class extends NodeBase {
  constructor(value) {
    super(SCALAR);
    this.value = value;
  }
  toJSON(arg, ctx) {
    return ctx?.keep ? this.value : toJS(this.value, arg, ctx);
  }
  toString() {
    return String(this.value);
  }
};
Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
Scalar.PLAIN = "PLAIN";
Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/doc/createNode.js
var defaultTagPrefix = "tag:yaml.org,2002:";
function findTagObject(value, tagName, tags) {
  if (tagName) {
    const match = tags.filter((t) => t.tag === tagName);
    const tagObj = match.find((t) => !t.format) ?? match[0];
    if (!tagObj)
      throw new Error(`Tag ${tagName} not found`);
    return tagObj;
  }
  return tags.find((t) => t.identify?.(value) && !t.format);
}
function createNode(value, tagName, ctx) {
  if (isDocument(value))
    value = value.contents;
  if (isNode(value))
    return value;
  if (isPair(value)) {
    const map2 = ctx.schema[MAP].createNode?.(ctx.schema, null, ctx);
    map2.items.push(value);
    return map2;
  }
  if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
    value = value.valueOf();
  }
  const { aliasDuplicateObjects, onAnchor, onTagObj, schema: schema4, sourceObjects } = ctx;
  let ref = void 0;
  if (aliasDuplicateObjects && value && typeof value === "object") {
    ref = sourceObjects.get(value);
    if (ref) {
      ref.anchor ?? (ref.anchor = onAnchor(value));
      return new Alias(ref.anchor);
    } else {
      ref = { anchor: null, node: null };
      sourceObjects.set(value, ref);
    }
  }
  if (tagName?.startsWith("!!"))
    tagName = defaultTagPrefix + tagName.slice(2);
  let tagObj = findTagObject(value, tagName, schema4.tags);
  if (!tagObj) {
    if (value && typeof value.toJSON === "function") {
      value = value.toJSON();
    }
    if (!value || typeof value !== "object") {
      const node2 = new Scalar(value);
      if (ref)
        ref.node = node2;
      return node2;
    }
    tagObj = value instanceof Map ? schema4[MAP] : Symbol.iterator in Object(value) ? schema4[SEQ] : schema4[MAP];
  }
  if (onTagObj) {
    onTagObj(tagObj);
    delete ctx.onTagObj;
  }
  const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar(value);
  if (tagName)
    node.tag = tagName;
  else if (!tagObj.default)
    node.tag = tagObj.tag;
  if (ref)
    ref.node = node;
  return node;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/Collection.js
function collectionFromPath(schema4, path, value) {
  let v = value;
  for (let i = path.length - 1; i >= 0; --i) {
    const k = path[i];
    if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
      const a = [];
      a[k] = v;
      v = a;
    } else {
      v = /* @__PURE__ */ new Map([[k, v]]);
    }
  }
  return createNode(v, void 0, {
    aliasDuplicateObjects: false,
    keepUndefined: false,
    onAnchor: () => {
      throw new Error("This should not happen, please report a bug.");
    },
    schema: schema4,
    sourceObjects: /* @__PURE__ */ new Map()
  });
}
var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
var Collection = class extends NodeBase {
  constructor(type, schema4) {
    super(type);
    Object.defineProperty(this, "schema", {
      value: schema4,
      configurable: true,
      enumerable: false,
      writable: true
    });
  }
  /**
   * Create a copy of this collection.
   *
   * @param schema - If defined, overwrites the original's schema
   */
  clone(schema4) {
    const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
    if (schema4)
      copy.schema = schema4;
    copy.items = copy.items.map((it) => isNode(it) || isPair(it) ? it.clone(schema4) : it);
    if (this.range)
      copy.range = this.range.slice();
    return copy;
  }
  /**
   * Adds a value to the collection. For `!!map` and `!!omap` the value must
   * be a Pair instance or a `{ key, value }` object, which may not have a key
   * that already exists in the map.
   */
  addIn(path, value) {
    if (isEmptyPath(path))
      this.add(value);
    else {
      const [key, ...rest] = path;
      const node = this.get(key, true);
      if (isCollection(node))
        node.addIn(rest, value);
      else if (node === void 0 && this.schema)
        this.set(key, collectionFromPath(this.schema, rest, value));
      else
        throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
    }
  }
  /**
   * Removes a value from the collection.
   * @returns `true` if the item was found and removed.
   */
  deleteIn(path) {
    const [key, ...rest] = path;
    if (rest.length === 0)
      return this.delete(key);
    const node = this.get(key, true);
    if (isCollection(node))
      return node.deleteIn(rest);
    else
      throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
  }
  /**
   * Returns item at `key`, or `undefined` if not found. By default unwraps
   * scalar values from their surrounding node; to disable set `keepScalar` to
   * `true` (collections are always returned intact).
   */
  getIn(path, keepScalar) {
    const [key, ...rest] = path;
    const node = this.get(key, true);
    if (rest.length === 0)
      return !keepScalar && isScalar(node) ? node.value : node;
    else
      return isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
  }
  hasAllNullValues(allowScalar) {
    return this.items.every((node) => {
      if (!isPair(node))
        return false;
      const n = node.value;
      return n == null || allowScalar && isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
    });
  }
  /**
   * Checks if the collection includes a value with the key `key`.
   */
  hasIn(path) {
    const [key, ...rest] = path;
    if (rest.length === 0)
      return this.has(key);
    const node = this.get(key, true);
    return isCollection(node) ? node.hasIn(rest) : false;
  }
  /**
   * Sets a value in this collection. For `!!set`, `value` needs to be a
   * boolean to add/remove the item from the set.
   */
  setIn(path, value) {
    const [key, ...rest] = path;
    if (rest.length === 0) {
      this.set(key, value);
    } else {
      const node = this.get(key, true);
      if (isCollection(node))
        node.setIn(rest, value);
      else if (node === void 0 && this.schema)
        this.set(key, collectionFromPath(this.schema, rest, value));
      else
        throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
    }
  }
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/stringify/stringifyComment.js
var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
function indentComment(comment, indent) {
  if (/^\n+$/.test(comment))
    return comment.substring(1);
  return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
}
var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/stringify/foldFlowLines.js
var FOLD_FLOW = "flow";
var FOLD_BLOCK = "block";
var FOLD_QUOTED = "quoted";
function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
  if (!lineWidth || lineWidth < 0)
    return text;
  if (lineWidth < minContentWidth)
    minContentWidth = 0;
  const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
  if (text.length <= endStep)
    return text;
  const folds = [];
  const escapedFolds = {};
  let end = lineWidth - indent.length;
  if (typeof indentAtStart === "number") {
    if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
      folds.push(0);
    else
      end = lineWidth - indentAtStart;
  }
  let split = void 0;
  let prev = void 0;
  let overflow = false;
  let i = -1;
  let escStart = -1;
  let escEnd = -1;
  if (mode === FOLD_BLOCK) {
    i = consumeMoreIndentedLines(text, i, indent.length);
    if (i !== -1)
      end = i + endStep;
  }
  for (let ch; ch = text[i += 1]; ) {
    if (mode === FOLD_QUOTED && ch === "\\") {
      escStart = i;
      switch (text[i + 1]) {
        case "x":
          i += 3;
          break;
        case "u":
          i += 5;
          break;
        case "U":
          i += 9;
          break;
        default:
          i += 1;
      }
      escEnd = i;
    }
    if (ch === "\n") {
      if (mode === FOLD_BLOCK)
        i = consumeMoreIndentedLines(text, i, indent.length);
      end = i + indent.length + endStep;
      split = void 0;
    } else {
      if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
        const next = text[i + 1];
        if (next && next !== " " && next !== "\n" && next !== "	")
          split = i;
      }
      if (i >= end) {
        if (split) {
          folds.push(split);
          end = split + endStep;
          split = void 0;
        } else if (mode === FOLD_QUOTED) {
          while (prev === " " || prev === "	") {
            prev = ch;
            ch = text[i += 1];
            overflow = true;
          }
          const j = i > escEnd + 1 ? i - 2 : escStart - 1;
          if (escapedFolds[j])
            return text;
          folds.push(j);
          escapedFolds[j] = true;
          end = j + endStep;
          split = void 0;
        } else {
          overflow = true;
        }
      }
    }
    prev = ch;
  }
  if (overflow && onOverflow)
    onOverflow();
  if (folds.length === 0)
    return text;
  if (onFold)
    onFold();
  let res = text.slice(0, folds[0]);
  for (let i2 = 0; i2 < folds.length; ++i2) {
    const fold = folds[i2];
    const end2 = folds[i2 + 1] || text.length;
    if (fold === 0)
      res = `
${indent}${text.slice(0, end2)}`;
    else {
      if (mode === FOLD_QUOTED && escapedFolds[fold])
        res += `${text[fold]}\\`;
      res += `
${indent}${text.slice(fold + 1, end2)}`;
    }
  }
  return res;
}
function consumeMoreIndentedLines(text, i, indent) {
  let end = i;
  let start = i + 1;
  let ch = text[start];
  while (ch === " " || ch === "	") {
    if (i < start + indent) {
      ch = text[++i];
    } else {
      do {
        ch = text[++i];
      } while (ch && ch !== "\n");
      end = i;
      start = i + 1;
      ch = text[start];
    }
  }
  return end;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/stringify/stringifyString.js
var getFoldOptions = (ctx, isBlock) => ({
  indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
  lineWidth: ctx.options.lineWidth,
  minContentWidth: ctx.options.minContentWidth
});
var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
function lineLengthOverLimit(str, lineWidth, indentLength) {
  if (!lineWidth || lineWidth < 0)
    return false;
  const limit = lineWidth - indentLength;
  const strLen = str.length;
  if (strLen <= limit)
    return false;
  for (let i = 0, start = 0; i < strLen; ++i) {
    if (str[i] === "\n") {
      if (i - start > limit)
        return true;
      start = i + 1;
      if (strLen - start <= limit)
        return false;
    }
  }
  return true;
}
function doubleQuotedString(value, ctx) {
  const json = JSON.stringify(value);
  if (ctx.options.doubleQuotedAsJSON)
    return json;
  const { implicitKey } = ctx;
  const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
  const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
  let str = "";
  let start = 0;
  for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
    if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
      str += json.slice(start, i) + "\\ ";
      i += 1;
      start = i;
      ch = "\\";
    }
    if (ch === "\\")
      switch (json[i + 1]) {
        case "u":
          {
            str += json.slice(start, i);
            const code = json.substr(i + 2, 4);
            switch (code) {
              case "0000":
                str += "\\0";
                break;
              case "0007":
                str += "\\a";
                break;
              case "000b":
                str += "\\v";
                break;
              case "001b":
                str += "\\e";
                break;
              case "0085":
                str += "\\N";
                break;
              case "00a0":
                str += "\\_";
                break;
              case "2028":
                str += "\\L";
                break;
              case "2029":
                str += "\\P";
                break;
              default:
                if (code.substr(0, 2) === "00")
                  str += "\\x" + code.substr(2);
                else
                  str += json.substr(i, 6);
            }
            i += 5;
            start = i + 1;
          }
          break;
        case "n":
          if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
            i += 1;
          } else {
            str += json.slice(start, i) + "\n\n";
            while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
              str += "\n";
              i += 2;
            }
            str += indent;
            if (json[i + 2] === " ")
              str += "\\";
            i += 1;
            start = i + 1;
          }
          break;
        default:
          i += 1;
      }
  }
  str = start ? str + json.slice(start) : json;
  return implicitKey ? str : foldFlowLines(str, indent, FOLD_QUOTED, getFoldOptions(ctx, false));
}
function singleQuotedString(value, ctx) {
  if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
    return doubleQuotedString(value, ctx);
  const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
  const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
  return ctx.implicitKey ? res : foldFlowLines(res, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function quotedString(value, ctx) {
  const { singleQuote } = ctx.options;
  let qs;
  if (singleQuote === false)
    qs = doubleQuotedString;
  else {
    const hasDouble = value.includes('"');
    const hasSingle = value.includes("'");
    if (hasDouble && !hasSingle)
      qs = singleQuotedString;
    else if (hasSingle && !hasDouble)
      qs = doubleQuotedString;
    else
      qs = singleQuote ? singleQuotedString : doubleQuotedString;
  }
  return qs(value, ctx);
}
var blockEndNewlines;
try {
  blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
} catch {
  blockEndNewlines = /\n+(?!\n|$)/g;
}
function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
  const { blockQuote, commentString, lineWidth } = ctx.options;
  if (!blockQuote || /\n[\t ]+$/.test(value)) {
    return quotedString(value, ctx);
  }
  const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
  const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.BLOCK_FOLDED ? false : type === Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
  if (!value)
    return literal ? "|\n" : ">\n";
  let chomp;
  let endStart;
  for (endStart = value.length; endStart > 0; --endStart) {
    const ch = value[endStart - 1];
    if (ch !== "\n" && ch !== "	" && ch !== " ")
      break;
  }
  let end = value.substring(endStart);
  const endNlPos = end.indexOf("\n");
  if (endNlPos === -1) {
    chomp = "-";
  } else if (value === end || endNlPos !== end.length - 1) {
    chomp = "+";
    if (onChompKeep)
      onChompKeep();
  } else {
    chomp = "";
  }
  if (end) {
    value = value.slice(0, -end.length);
    if (end[end.length - 1] === "\n")
      end = end.slice(0, -1);
    end = end.replace(blockEndNewlines, `$&${indent}`);
  }
  let startWithSpace = false;
  let startEnd;
  let startNlPos = -1;
  for (startEnd = 0; startEnd < value.length; ++startEnd) {
    const ch = value[startEnd];
    if (ch === " ")
      startWithSpace = true;
    else if (ch === "\n")
      startNlPos = startEnd;
    else
      break;
  }
  let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
  if (start) {
    value = value.substring(start.length);
    start = start.replace(/\n+/g, `$&${indent}`);
  }
  const indentSize = indent ? "2" : "1";
  let header = (startWithSpace ? indentSize : "") + chomp;
  if (comment) {
    header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
    if (onComment)
      onComment();
  }
  if (!literal) {
    const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
    let literalFallback = false;
    const foldOptions = getFoldOptions(ctx, true);
    if (blockQuote !== "folded" && type !== Scalar.BLOCK_FOLDED) {
      foldOptions.onOverflow = () => {
        literalFallback = true;
      };
    }
    const body = foldFlowLines(`${start}${foldedValue}${end}`, indent, FOLD_BLOCK, foldOptions);
    if (!literalFallback)
      return `>${header}
${indent}${body}`;
  }
  value = value.replace(/\n+/g, `$&${indent}`);
  return `|${header}
${indent}${start}${value}${end}`;
}
function plainString(item, ctx, onComment, onChompKeep) {
  const { type, value } = item;
  const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
  if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
    return quotedString(value, ctx);
  }
  if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
    return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
  }
  if (!implicitKey && !inFlow && type !== Scalar.PLAIN && value.includes("\n")) {
    return blockString(item, ctx, onComment, onChompKeep);
  }
  if (containsDocumentMarker(value)) {
    if (indent === "") {
      ctx.forceBlockIndent = true;
      return blockString(item, ctx, onComment, onChompKeep);
    } else if (implicitKey && indent === indentStep) {
      return quotedString(value, ctx);
    }
  }
  const str = value.replace(/\n+/g, `$&
${indent}`);
  if (actualString) {
    const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
    const { compat, tags } = ctx.doc.schema;
    if (tags.some(test) || compat?.some(test))
      return quotedString(value, ctx);
  }
  return implicitKey ? str : foldFlowLines(str, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function stringifyString(item, ctx, onComment, onChompKeep) {
  const { implicitKey, inFlow } = ctx;
  const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
  let { type } = item;
  if (type !== Scalar.QUOTE_DOUBLE) {
    if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
      type = Scalar.QUOTE_DOUBLE;
  }
  const _stringify = (_type) => {
    switch (_type) {
      case Scalar.BLOCK_FOLDED:
      case Scalar.BLOCK_LITERAL:
        return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
      case Scalar.QUOTE_DOUBLE:
        return doubleQuotedString(ss.value, ctx);
      case Scalar.QUOTE_SINGLE:
        return singleQuotedString(ss.value, ctx);
      case Scalar.PLAIN:
        return plainString(ss, ctx, onComment, onChompKeep);
      default:
        return null;
    }
  };
  let res = _stringify(type);
  if (res === null) {
    const { defaultKeyType, defaultStringType } = ctx.options;
    const t = implicitKey && defaultKeyType || defaultStringType;
    res = _stringify(t);
    if (res === null)
      throw new Error(`Unsupported default string type ${t}`);
  }
  return res;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/stringify/stringify.js
function createStringifyContext(doc, options) {
  const opt = Object.assign({
    blockQuote: true,
    commentString: stringifyComment,
    defaultKeyType: null,
    defaultStringType: "PLAIN",
    directives: null,
    doubleQuotedAsJSON: false,
    doubleQuotedMinMultiLineLength: 40,
    falseStr: "false",
    flowCollectionPadding: true,
    indentSeq: true,
    lineWidth: 80,
    minContentWidth: 20,
    nullStr: "null",
    simpleKeys: false,
    singleQuote: null,
    trailingComma: false,
    trueStr: "true",
    verifyAliasOrder: true
  }, doc.schema.toStringOptions, options);
  let inFlow;
  switch (opt.collectionStyle) {
    case "block":
      inFlow = false;
      break;
    case "flow":
      inFlow = true;
      break;
    default:
      inFlow = null;
  }
  return {
    anchors: /* @__PURE__ */ new Set(),
    doc,
    flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
    indent: "",
    indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
    inFlow,
    options: opt
  };
}
function getTagObject(tags, item) {
  if (item.tag) {
    const match = tags.filter((t) => t.tag === item.tag);
    if (match.length > 0)
      return match.find((t) => t.format === item.format) ?? match[0];
  }
  let tagObj = void 0;
  let obj;
  if (isScalar(item)) {
    obj = item.value;
    let match = tags.filter((t) => t.identify?.(obj));
    if (match.length > 1) {
      const testMatch = match.filter((t) => t.test);
      if (testMatch.length > 0)
        match = testMatch;
    }
    tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
  } else {
    obj = item;
    tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
  }
  if (!tagObj) {
    const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
    throw new Error(`Tag not resolved for ${name} value`);
  }
  return tagObj;
}
function stringifyProps(node, tagObj, { anchors, doc }) {
  if (!doc.directives)
    return "";
  const props = [];
  const anchor = (isScalar(node) || isCollection(node)) && node.anchor;
  if (anchor && anchorIsValid(anchor)) {
    anchors.add(anchor);
    props.push(`&${anchor}`);
  }
  const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
  if (tag)
    props.push(doc.directives.tagString(tag));
  return props.join(" ");
}
function stringify(item, ctx, onComment, onChompKeep) {
  if (isPair(item))
    return item.toString(ctx, onComment, onChompKeep);
  if (isAlias(item)) {
    if (ctx.doc.directives)
      return item.toString(ctx);
    if (ctx.resolvedAliases?.has(item)) {
      throw new TypeError(`Cannot stringify circular structure without alias nodes`);
    } else {
      if (ctx.resolvedAliases)
        ctx.resolvedAliases.add(item);
      else
        ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
      item = item.resolve(ctx.doc);
    }
  }
  let tagObj = void 0;
  const node = isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
  tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
  const props = stringifyProps(node, tagObj, ctx);
  if (props.length > 0)
    ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
  const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : isScalar(node) ? stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
  if (!props)
    return str;
  return isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/stringify/stringifyPair.js
function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
  const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
  let keyComment = isNode(key) && key.comment || null;
  if (simpleKeys) {
    if (keyComment) {
      throw new Error("With simple keys, key nodes cannot have comments");
    }
    if (isCollection(key) || !isNode(key) && typeof key === "object") {
      const msg = "With simple keys, collection cannot be used as a key value";
      throw new Error(msg);
    }
  }
  let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || isCollection(key) || (isScalar(key) ? key.type === Scalar.BLOCK_FOLDED || key.type === Scalar.BLOCK_LITERAL : typeof key === "object"));
  ctx = Object.assign({}, ctx, {
    allNullValues: false,
    implicitKey: !explicitKey && (simpleKeys || !allNullValues),
    indent: indent + indentStep
  });
  let keyCommentDone = false;
  let chompKeep = false;
  let str = stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
  if (!explicitKey && !ctx.inFlow && str.length > 1024) {
    if (simpleKeys)
      throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
    explicitKey = true;
  }
  if (ctx.inFlow) {
    if (allNullValues || value == null) {
      if (keyCommentDone && onComment)
        onComment();
      return str === "" ? "?" : explicitKey ? `? ${str}` : str;
    }
  } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
    str = `? ${str}`;
    if (keyComment && !keyCommentDone) {
      str += lineComment(str, ctx.indent, commentString(keyComment));
    } else if (chompKeep && onChompKeep)
      onChompKeep();
    return str;
  }
  if (keyCommentDone)
    keyComment = null;
  if (explicitKey) {
    if (keyComment)
      str += lineComment(str, ctx.indent, commentString(keyComment));
    str = `? ${str}
${indent}:`;
  } else {
    str = `${str}:`;
    if (keyComment)
      str += lineComment(str, ctx.indent, commentString(keyComment));
  }
  let vsb, vcb, valueComment;
  if (isNode(value)) {
    vsb = !!value.spaceBefore;
    vcb = value.commentBefore;
    valueComment = value.comment;
  } else {
    vsb = false;
    vcb = null;
    valueComment = null;
    if (value && typeof value === "object")
      value = doc.createNode(value);
  }
  ctx.implicitKey = false;
  if (!explicitKey && !keyComment && isScalar(value))
    ctx.indentAtStart = str.length + 1;
  chompKeep = false;
  if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && isSeq(value) && !value.flow && !value.tag && !value.anchor) {
    ctx.indent = ctx.indent.substring(2);
  }
  let valueCommentDone = false;
  const valueStr = stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
  let ws = " ";
  if (keyComment || vsb || vcb) {
    ws = vsb ? "\n" : "";
    if (vcb) {
      const cs = commentString(vcb);
      ws += `
${indentComment(cs, ctx.indent)}`;
    }
    if (valueStr === "" && !ctx.inFlow) {
      if (ws === "\n" && valueComment)
        ws = "\n\n";
    } else {
      ws += `
${ctx.indent}`;
    }
  } else if (!explicitKey && isCollection(value)) {
    const vs0 = valueStr[0];
    const nl0 = valueStr.indexOf("\n");
    const hasNewline = nl0 !== -1;
    const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
    if (hasNewline || !flow) {
      let hasPropsLine = false;
      if (hasNewline && (vs0 === "&" || vs0 === "!")) {
        let sp0 = valueStr.indexOf(" ");
        if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
          sp0 = valueStr.indexOf(" ", sp0 + 1);
        }
        if (sp0 === -1 || nl0 < sp0)
          hasPropsLine = true;
      }
      if (!hasPropsLine)
        ws = `
${ctx.indent}`;
    }
  } else if (valueStr === "" || valueStr[0] === "\n") {
    ws = "";
  }
  str += ws + valueStr;
  if (ctx.inFlow) {
    if (valueCommentDone && onComment)
      onComment();
  } else if (valueComment && !valueCommentDone) {
    str += lineComment(str, ctx.indent, commentString(valueComment));
  } else if (chompKeep && onChompKeep) {
    onChompKeep();
  }
  return str;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/log.js
function warn(logLevel, warning) {
  if (logLevel === "debug" || logLevel === "warn") {
    console.warn(warning);
  }
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/yaml-1.1/merge.js
var MERGE_KEY = "<<";
var merge = {
  identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
  default: "key",
  tag: "tag:yaml.org,2002:merge",
  test: /^<<$/,
  resolve: () => Object.assign(new Scalar(Symbol(MERGE_KEY)), {
    addToJSMap: addMergeToJSMap
  }),
  stringify: () => MERGE_KEY
};
var isMergeKey = (ctx, key) => (merge.identify(key) || isScalar(key) && (!key.type || key.type === Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
function addMergeToJSMap(ctx, map2, value) {
  value = ctx && isAlias(value) ? value.resolve(ctx.doc) : value;
  if (isSeq(value))
    for (const it of value.items)
      mergeValue(ctx, map2, it);
  else if (Array.isArray(value))
    for (const it of value)
      mergeValue(ctx, map2, it);
  else
    mergeValue(ctx, map2, value);
}
function mergeValue(ctx, map2, value) {
  const source = ctx && isAlias(value) ? value.resolve(ctx.doc) : value;
  if (!isMap(source))
    throw new Error("Merge sources must be maps or map aliases");
  const srcMap = source.toJSON(null, ctx, Map);
  for (const [key, value2] of srcMap) {
    if (map2 instanceof Map) {
      if (!map2.has(key))
        map2.set(key, value2);
    } else if (map2 instanceof Set) {
      map2.add(key);
    } else if (!Object.prototype.hasOwnProperty.call(map2, key)) {
      Object.defineProperty(map2, key, {
        value: value2,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }
  return map2;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/addPairToJSMap.js
function addPairToJSMap(ctx, map2, { key, value }) {
  if (isNode(key) && key.addToJSMap)
    key.addToJSMap(ctx, map2, value);
  else if (isMergeKey(ctx, key))
    addMergeToJSMap(ctx, map2, value);
  else {
    const jsKey = toJS(key, "", ctx);
    if (map2 instanceof Map) {
      map2.set(jsKey, toJS(value, jsKey, ctx));
    } else if (map2 instanceof Set) {
      map2.add(jsKey);
    } else {
      const stringKey = stringifyKey(key, jsKey, ctx);
      const jsValue = toJS(value, stringKey, ctx);
      if (stringKey in map2)
        Object.defineProperty(map2, stringKey, {
          value: jsValue,
          writable: true,
          enumerable: true,
          configurable: true
        });
      else
        map2[stringKey] = jsValue;
    }
  }
  return map2;
}
function stringifyKey(key, jsKey, ctx) {
  if (jsKey === null)
    return "";
  if (typeof jsKey !== "object")
    return String(jsKey);
  if (isNode(key) && ctx?.doc) {
    const strCtx = createStringifyContext(ctx.doc, {});
    strCtx.anchors = /* @__PURE__ */ new Set();
    for (const node of ctx.anchors.keys())
      strCtx.anchors.add(node.anchor);
    strCtx.inFlow = true;
    strCtx.inStringifyKey = true;
    const strKey = key.toString(strCtx);
    if (!ctx.mapKeyWarned) {
      let jsonStr = JSON.stringify(strKey);
      if (jsonStr.length > 40)
        jsonStr = jsonStr.substring(0, 36) + '..."';
      warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
      ctx.mapKeyWarned = true;
    }
    return strKey;
  }
  return JSON.stringify(jsKey);
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/Pair.js
function createPair(key, value, ctx) {
  const k = createNode(key, void 0, ctx);
  const v = createNode(value, void 0, ctx);
  return new Pair(k, v);
}
var Pair = class _Pair {
  constructor(key, value = null) {
    Object.defineProperty(this, NODE_TYPE, { value: PAIR });
    this.key = key;
    this.value = value;
  }
  clone(schema4) {
    let { key, value } = this;
    if (isNode(key))
      key = key.clone(schema4);
    if (isNode(value))
      value = value.clone(schema4);
    return new _Pair(key, value);
  }
  toJSON(_, ctx) {
    const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
    return addPairToJSMap(ctx, pair, this);
  }
  toString(ctx, onComment, onChompKeep) {
    return ctx?.doc ? stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
  }
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/stringify/stringifyCollection.js
function stringifyCollection(collection, ctx, options) {
  const flow = ctx.inFlow ?? collection.flow;
  const stringify4 = flow ? stringifyFlowCollection : stringifyBlockCollection;
  return stringify4(collection, ctx, options);
}
function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
  const { indent, options: { commentString } } = ctx;
  const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
  let chompKeep = false;
  const lines = [];
  for (let i = 0; i < items.length; ++i) {
    const item = items[i];
    let comment2 = null;
    if (isNode(item)) {
      if (!chompKeep && item.spaceBefore)
        lines.push("");
      addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
      if (item.comment)
        comment2 = item.comment;
    } else if (isPair(item)) {
      const ik = isNode(item.key) ? item.key : null;
      if (ik) {
        if (!chompKeep && ik.spaceBefore)
          lines.push("");
        addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
      }
    }
    chompKeep = false;
    let str2 = stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
    if (comment2)
      str2 += lineComment(str2, itemIndent, commentString(comment2));
    if (chompKeep && comment2)
      chompKeep = false;
    lines.push(blockItemPrefix + str2);
  }
  let str;
  if (lines.length === 0) {
    str = flowChars.start + flowChars.end;
  } else {
    str = lines[0];
    for (let i = 1; i < lines.length; ++i) {
      const line = lines[i];
      str += line ? `
${indent}${line}` : "\n";
    }
  }
  if (comment) {
    str += "\n" + indentComment(commentString(comment), indent);
    if (onComment)
      onComment();
  } else if (chompKeep && onChompKeep)
    onChompKeep();
  return str;
}
function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
  const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
  itemIndent += indentStep;
  const itemCtx = Object.assign({}, ctx, {
    indent: itemIndent,
    inFlow: true,
    type: null
  });
  let reqNewline = false;
  let linesAtValue = 0;
  const lines = [];
  for (let i = 0; i < items.length; ++i) {
    const item = items[i];
    let comment = null;
    if (isNode(item)) {
      if (item.spaceBefore)
        lines.push("");
      addCommentBefore(ctx, lines, item.commentBefore, false);
      if (item.comment)
        comment = item.comment;
    } else if (isPair(item)) {
      const ik = isNode(item.key) ? item.key : null;
      if (ik) {
        if (ik.spaceBefore)
          lines.push("");
        addCommentBefore(ctx, lines, ik.commentBefore, false);
        if (ik.comment)
          reqNewline = true;
      }
      const iv = isNode(item.value) ? item.value : null;
      if (iv) {
        if (iv.comment)
          comment = iv.comment;
        if (iv.commentBefore)
          reqNewline = true;
      } else if (item.value == null && ik?.comment) {
        comment = ik.comment;
      }
    }
    if (comment)
      reqNewline = true;
    let str = stringify(item, itemCtx, () => comment = null);
    reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
    if (i < items.length - 1) {
      str += ",";
    } else if (ctx.options.trailingComma) {
      if (ctx.options.lineWidth > 0) {
        reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
      }
      if (reqNewline) {
        str += ",";
      }
    }
    if (comment)
      str += lineComment(str, itemIndent, commentString(comment));
    lines.push(str);
    linesAtValue = lines.length;
  }
  const { start, end } = flowChars;
  if (lines.length === 0) {
    return start + end;
  } else {
    if (!reqNewline) {
      const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
      reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
    }
    if (reqNewline) {
      let str = start;
      for (const line of lines)
        str += line ? `
${indentStep}${indent}${line}` : "\n";
      return `${str}
${indent}${end}`;
    } else {
      return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
    }
  }
}
function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
  if (comment && chompKeep)
    comment = comment.replace(/^\n+/, "");
  if (comment) {
    const ic = indentComment(commentString(comment), indent);
    lines.push(ic.trimStart());
  }
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/YAMLMap.js
function findPair(items, key) {
  const k = isScalar(key) ? key.value : key;
  for (const it of items) {
    if (isPair(it)) {
      if (it.key === key || it.key === k)
        return it;
      if (isScalar(it.key) && it.key.value === k)
        return it;
    }
  }
  return void 0;
}
var YAMLMap = class extends Collection {
  static get tagName() {
    return "tag:yaml.org,2002:map";
  }
  constructor(schema4) {
    super(MAP, schema4);
    this.items = [];
  }
  /**
   * A generic collection parsing method that can be extended
   * to other node classes that inherit from YAMLMap
   */
  static from(schema4, obj, ctx) {
    const { keepUndefined, replacer } = ctx;
    const map2 = new this(schema4);
    const add = (key, value) => {
      if (typeof replacer === "function")
        value = replacer.call(obj, key, value);
      else if (Array.isArray(replacer) && !replacer.includes(key))
        return;
      if (value !== void 0 || keepUndefined)
        map2.items.push(createPair(key, value, ctx));
    };
    if (obj instanceof Map) {
      for (const [key, value] of obj)
        add(key, value);
    } else if (obj && typeof obj === "object") {
      for (const key of Object.keys(obj))
        add(key, obj[key]);
    }
    if (typeof schema4.sortMapEntries === "function") {
      map2.items.sort(schema4.sortMapEntries);
    }
    return map2;
  }
  /**
   * Adds a value to the collection.
   *
   * @param overwrite - If not set `true`, using a key that is already in the
   *   collection will throw. Otherwise, overwrites the previous value.
   */
  add(pair, overwrite) {
    let _pair;
    if (isPair(pair))
      _pair = pair;
    else if (!pair || typeof pair !== "object" || !("key" in pair)) {
      _pair = new Pair(pair, pair?.value);
    } else
      _pair = new Pair(pair.key, pair.value);
    const prev = findPair(this.items, _pair.key);
    const sortEntries = this.schema?.sortMapEntries;
    if (prev) {
      if (!overwrite)
        throw new Error(`Key ${_pair.key} already set`);
      if (isScalar(prev.value) && isScalarValue(_pair.value))
        prev.value.value = _pair.value;
      else
        prev.value = _pair.value;
    } else if (sortEntries) {
      const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
      if (i === -1)
        this.items.push(_pair);
      else
        this.items.splice(i, 0, _pair);
    } else {
      this.items.push(_pair);
    }
  }
  delete(key) {
    const it = findPair(this.items, key);
    if (!it)
      return false;
    const del = this.items.splice(this.items.indexOf(it), 1);
    return del.length > 0;
  }
  get(key, keepScalar) {
    const it = findPair(this.items, key);
    const node = it?.value;
    return (!keepScalar && isScalar(node) ? node.value : node) ?? void 0;
  }
  has(key) {
    return !!findPair(this.items, key);
  }
  set(key, value) {
    this.add(new Pair(key, value), true);
  }
  /**
   * @param ctx - Conversion context, originally set in Document#toJS()
   * @param {Class} Type - If set, forces the returned collection type
   * @returns Instance of Type, Map, or Object
   */
  toJSON(_, ctx, Type) {
    const map2 = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
    if (ctx?.onCreate)
      ctx.onCreate(map2);
    for (const item of this.items)
      addPairToJSMap(ctx, map2, item);
    return map2;
  }
  toString(ctx, onComment, onChompKeep) {
    if (!ctx)
      return JSON.stringify(this);
    for (const item of this.items) {
      if (!isPair(item))
        throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
    }
    if (!ctx.allNullValues && this.hasAllNullValues(false))
      ctx = Object.assign({}, ctx, { allNullValues: true });
    return stringifyCollection(this, ctx, {
      blockItemPrefix: "",
      flowChars: { start: "{", end: "}" },
      itemIndent: ctx.indent || "",
      onChompKeep,
      onComment
    });
  }
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/common/map.js
var map = {
  collection: "map",
  default: true,
  nodeClass: YAMLMap,
  tag: "tag:yaml.org,2002:map",
  resolve(map2, onError) {
    if (!isMap(map2))
      onError("Expected a mapping for this tag");
    return map2;
  },
  createNode: (schema4, obj, ctx) => YAMLMap.from(schema4, obj, ctx)
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/nodes/YAMLSeq.js
var YAMLSeq = class extends Collection {
  static get tagName() {
    return "tag:yaml.org,2002:seq";
  }
  constructor(schema4) {
    super(SEQ, schema4);
    this.items = [];
  }
  add(value) {
    this.items.push(value);
  }
  /**
   * Removes a value from the collection.
   *
   * `key` must contain a representation of an integer for this to succeed.
   * It may be wrapped in a `Scalar`.
   *
   * @returns `true` if the item was found and removed.
   */
  delete(key) {
    const idx = asItemIndex(key);
    if (typeof idx !== "number")
      return false;
    const del = this.items.splice(idx, 1);
    return del.length > 0;
  }
  get(key, keepScalar) {
    const idx = asItemIndex(key);
    if (typeof idx !== "number")
      return void 0;
    const it = this.items[idx];
    return !keepScalar && isScalar(it) ? it.value : it;
  }
  /**
   * Checks if the collection includes a value with the key `key`.
   *
   * `key` must contain a representation of an integer for this to succeed.
   * It may be wrapped in a `Scalar`.
   */
  has(key) {
    const idx = asItemIndex(key);
    return typeof idx === "number" && idx < this.items.length;
  }
  /**
   * Sets a value in this collection. For `!!set`, `value` needs to be a
   * boolean to add/remove the item from the set.
   *
   * If `key` does not contain a representation of an integer, this will throw.
   * It may be wrapped in a `Scalar`.
   */
  set(key, value) {
    const idx = asItemIndex(key);
    if (typeof idx !== "number")
      throw new Error(`Expected a valid index, not ${key}.`);
    const prev = this.items[idx];
    if (isScalar(prev) && isScalarValue(value))
      prev.value = value;
    else
      this.items[idx] = value;
  }
  toJSON(_, ctx) {
    const seq2 = [];
    if (ctx?.onCreate)
      ctx.onCreate(seq2);
    let i = 0;
    for (const item of this.items)
      seq2.push(toJS(item, String(i++), ctx));
    return seq2;
  }
  toString(ctx, onComment, onChompKeep) {
    if (!ctx)
      return JSON.stringify(this);
    return stringifyCollection(this, ctx, {
      blockItemPrefix: "- ",
      flowChars: { start: "[", end: "]" },
      itemIndent: (ctx.indent || "") + "  ",
      onChompKeep,
      onComment
    });
  }
  static from(schema4, obj, ctx) {
    const { replacer } = ctx;
    const seq2 = new this(schema4);
    if (obj && Symbol.iterator in Object(obj)) {
      let i = 0;
      for (let it of obj) {
        if (typeof replacer === "function") {
          const key = obj instanceof Set ? it : String(i++);
          it = replacer.call(obj, key, it);
        }
        seq2.items.push(createNode(it, void 0, ctx));
      }
    }
    return seq2;
  }
};
function asItemIndex(key) {
  let idx = isScalar(key) ? key.value : key;
  if (idx && typeof idx === "string")
    idx = Number(idx);
  return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/common/seq.js
var seq = {
  collection: "seq",
  default: true,
  nodeClass: YAMLSeq,
  tag: "tag:yaml.org,2002:seq",
  resolve(seq2, onError) {
    if (!isSeq(seq2))
      onError("Expected a sequence for this tag");
    return seq2;
  },
  createNode: (schema4, obj, ctx) => YAMLSeq.from(schema4, obj, ctx)
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/json/schema.js
function intIdentify(value) {
  return typeof value === "bigint" || Number.isInteger(value);
}
var stringifyJSON = ({ value }) => JSON.stringify(value);
var jsonScalars = [
  {
    identify: (value) => typeof value === "string",
    default: true,
    tag: "tag:yaml.org,2002:str",
    resolve: (str) => str,
    stringify: stringifyJSON
  },
  {
    identify: (value) => value == null,
    createNode: () => new Scalar(null),
    default: true,
    tag: "tag:yaml.org,2002:null",
    test: /^null$/,
    resolve: () => null,
    stringify: stringifyJSON
  },
  {
    identify: (value) => typeof value === "boolean",
    default: true,
    tag: "tag:yaml.org,2002:bool",
    test: /^true$|^false$/,
    resolve: (str) => str === "true",
    stringify: stringifyJSON
  },
  {
    identify: intIdentify,
    default: true,
    tag: "tag:yaml.org,2002:int",
    test: /^-?(?:0|[1-9][0-9]*)$/,
    resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
    stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
  },
  {
    identify: (value) => typeof value === "number",
    default: true,
    tag: "tag:yaml.org,2002:float",
    test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
    resolve: (str) => parseFloat(str),
    stringify: stringifyJSON
  }
];
var jsonError = {
  default: true,
  tag: "",
  test: /^/,
  resolve(str, onError) {
    onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
    return str;
  }
};
var schema = [map, seq].concat(jsonScalars, jsonError);

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/yaml-1.1/pairs.js
function createPairs(schema4, iterable, ctx) {
  const { replacer } = ctx;
  const pairs2 = new YAMLSeq(schema4);
  pairs2.tag = "tag:yaml.org,2002:pairs";
  let i = 0;
  if (iterable && Symbol.iterator in Object(iterable))
    for (let it of iterable) {
      if (typeof replacer === "function")
        it = replacer.call(iterable, String(i++), it);
      let key, value;
      if (Array.isArray(it)) {
        if (it.length === 2) {
          key = it[0];
          value = it[1];
        } else
          throw new TypeError(`Expected [key, value] tuple: ${it}`);
      } else if (it && it instanceof Object) {
        const keys = Object.keys(it);
        if (keys.length === 1) {
          key = keys[0];
          value = it[key];
        } else {
          throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
        }
      } else {
        key = it;
      }
      pairs2.items.push(createPair(key, value, ctx));
    }
  return pairs2;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/yaml-1.1/omap.js
var YAMLOMap = class _YAMLOMap extends YAMLSeq {
  constructor() {
    super();
    this.add = YAMLMap.prototype.add.bind(this);
    this.delete = YAMLMap.prototype.delete.bind(this);
    this.get = YAMLMap.prototype.get.bind(this);
    this.has = YAMLMap.prototype.has.bind(this);
    this.set = YAMLMap.prototype.set.bind(this);
    this.tag = _YAMLOMap.tag;
  }
  /**
   * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
   * but TypeScript won't allow widening the signature of a child method.
   */
  toJSON(_, ctx) {
    if (!ctx)
      return super.toJSON(_);
    const map2 = /* @__PURE__ */ new Map();
    if (ctx?.onCreate)
      ctx.onCreate(map2);
    for (const pair of this.items) {
      let key, value;
      if (isPair(pair)) {
        key = toJS(pair.key, "", ctx);
        value = toJS(pair.value, key, ctx);
      } else {
        key = toJS(pair, "", ctx);
      }
      if (map2.has(key))
        throw new Error("Ordered maps must not include duplicate keys");
      map2.set(key, value);
    }
    return map2;
  }
  static from(schema4, iterable, ctx) {
    const pairs2 = createPairs(schema4, iterable, ctx);
    const omap2 = new this();
    omap2.items = pairs2.items;
    return omap2;
  }
};
YAMLOMap.tag = "tag:yaml.org,2002:omap";

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/yaml-1.1/set.js
var YAMLSet = class _YAMLSet extends YAMLMap {
  constructor(schema4) {
    super(schema4);
    this.tag = _YAMLSet.tag;
  }
  add(key) {
    let pair;
    if (isPair(key))
      pair = key;
    else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
      pair = new Pair(key.key, null);
    else
      pair = new Pair(key, null);
    const prev = findPair(this.items, pair.key);
    if (!prev)
      this.items.push(pair);
  }
  /**
   * If `keepPair` is `true`, returns the Pair matching `key`.
   * Otherwise, returns the value of that Pair's key.
   */
  get(key, keepPair) {
    const pair = findPair(this.items, key);
    return !keepPair && isPair(pair) ? isScalar(pair.key) ? pair.key.value : pair.key : pair;
  }
  set(key, value) {
    if (typeof value !== "boolean")
      throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
    const prev = findPair(this.items, key);
    if (prev && !value) {
      this.items.splice(this.items.indexOf(prev), 1);
    } else if (!prev && value) {
      this.items.push(new Pair(key));
    }
  }
  toJSON(_, ctx) {
    return super.toJSON(_, ctx, Set);
  }
  toString(ctx, onComment, onChompKeep) {
    if (!ctx)
      return JSON.stringify(this);
    if (this.hasAllNullValues(true))
      return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
    else
      throw new Error("Set items must all have null values");
  }
  static from(schema4, iterable, ctx) {
    const { replacer } = ctx;
    const set2 = new this(schema4);
    if (iterable && Symbol.iterator in Object(iterable))
      for (let value of iterable) {
        if (typeof replacer === "function")
          value = replacer.call(iterable, value, value);
        set2.items.push(createPair(value, null, ctx));
      }
    return set2;
  }
};
YAMLSet.tag = "tag:yaml.org,2002:set";

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/schema/yaml-1.1/timestamp.js
function parseSexagesimal(str, asBigInt) {
  const sign = str[0];
  const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
  const num = (n) => asBigInt ? BigInt(n) : Number(n);
  const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
  return sign === "-" ? num(-1) * res : res;
}
var timestamp = {
  identify: (value) => value instanceof Date,
  default: true,
  tag: "tag:yaml.org,2002:timestamp",
  // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
  // may be omitted altogether, resulting in a date format. In such a case, the time part is
  // assumed to be 00:00:00Z (start of day, UTC).
  test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
  resolve(str) {
    const match = str.match(timestamp.test);
    if (!match)
      throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
    const [, year, month, day, hour, minute, second] = match.map(Number);
    const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
    let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
    const tz = match[8];
    if (tz && tz !== "Z") {
      let d = parseSexagesimal(tz, false);
      if (Math.abs(d) < 30)
        d *= 60;
      date -= 6e4 * d;
    }
    return new Date(date);
  },
  stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
};

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/parse/cst-visit.js
var BREAK2 = /* @__PURE__ */ Symbol("break visit");
var SKIP2 = /* @__PURE__ */ Symbol("skip children");
var REMOVE2 = /* @__PURE__ */ Symbol("remove item");
function visit2(cst, visitor) {
  if ("type" in cst && cst.type === "document")
    cst = { start: cst.start, value: cst.value };
  _visit(Object.freeze([]), cst, visitor);
}
visit2.BREAK = BREAK2;
visit2.SKIP = SKIP2;
visit2.REMOVE = REMOVE2;
visit2.itemAtPath = (cst, path) => {
  let item = cst;
  for (const [field, index] of path) {
    const tok = item?.[field];
    if (tok && "items" in tok) {
      item = tok.items[index];
    } else
      return void 0;
  }
  return item;
};
visit2.parentCollection = (cst, path) => {
  const parent = visit2.itemAtPath(cst, path.slice(0, -1));
  const field = path[path.length - 1][0];
  const coll = parent?.[field];
  if (coll && "items" in coll)
    return coll;
  throw new Error("Parent collection not found");
};
function _visit(path, item, visitor) {
  let ctrl = visitor(item, path);
  if (typeof ctrl === "symbol")
    return ctrl;
  for (const field of ["key", "value"]) {
    const token = item[field];
    if (token && "items" in token) {
      for (let i = 0; i < token.items.length; ++i) {
        const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK2)
          return BREAK2;
        else if (ci === REMOVE2) {
          token.items.splice(i, 1);
          i -= 1;
        }
      }
      if (typeof ctrl === "function" && field === "key")
        ctrl = ctrl(item, path);
    }
  }
  return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
}

// ../../../tmp/atelier-deps/node_modules/yaml/browser/dist/parse/lexer.js
var hexDigits = new Set("0123456789ABCDEFabcdef");
var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
var flowIndicatorChars = new Set(",[]{}");
var invalidAnchorChars = new Set(" ,[]{}\n\r	");

// examples/plugins/api-studio/src/shared/importers.ts
var METHOD_SET = new Set(HTTP_METHODS);
function parseEnvironmentImport(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Environment import content is empty.");
  }
  if (trimmed.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("Invalid JSON format for Postman Environment.");
    }
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.values)) {
      const obj = parsed;
      const rawValues = obj.values;
      const variables2 = [];
      for (const entry of rawValues) {
        if (!entry || typeof entry !== "object") continue;
        const rec = entry;
        const key = typeof rec.key === "string" ? rec.key.trim() : "";
        if (!key) continue;
        const rawVal = rec.value === void 0 || rec.value === null ? "" : String(rec.value);
        const isRedactedSentinel = rawVal.trim() === REDACTED_VALUE;
        const isTemplateRef = /^\{\{[^}]+\}\}$/.test(rawVal.trim());
        const secret = rec.type === "secret" || isRedactedSentinel || isSensitiveEnvKey(key) && !isTemplateRef;
        variables2.push({
          key,
          value: isRedactedSentinel ? "" : rawVal,
          enabled: rec.enabled !== false,
          secret
        });
      }
      if (variables2.length === 0) {
        throw new Error("No valid variables found in Postman Environment JSON.");
      }
      return {
        name: typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : void 0,
        format: "postman",
        variables: variables2
      };
    }
    throw new Error('JSON object is not a valid Postman Environment (missing "values" array).');
  }
  const variables = [];
  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIdx = withoutExport.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!key) continue;
    let val = withoutExport.slice(eqIdx + 1).trim();
    if (val.startsWith('"')) {
      let endIdx = -1;
      for (let i = 1; i < val.length; i += 1) {
        if (val[i] === "\\") {
          i += 1;
          continue;
        }
        if (val[i] === '"') {
          endIdx = i;
          break;
        }
      }
      if (endIdx > 0) {
        const inner = val.slice(1, endIdx);
        val = inner.replace(/\\([nrt"\\])/g, (_, ch) => {
          if (ch === "n") return "\n";
          if (ch === "r") return "\r";
          if (ch === "t") return "	";
          return ch;
        });
      }
    } else if (val.startsWith("'")) {
      const endIdx = val.indexOf("'", 1);
      if (endIdx > 0) {
        val = val.slice(1, endIdx);
      }
    } else {
      const commentIdx = val.indexOf(" #");
      if (commentIdx >= 0) {
        val = val.slice(0, commentIdx).trim();
      }
    }
    const isRedactedSentinel = val.trim() === REDACTED_VALUE;
    const isTemplateRef = /^\{\{[^}]+\}\}$/.test(val.trim());
    const secret = isRedactedSentinel || isSensitiveEnvKey(key) && !isTemplateRef;
    variables.push({
      key,
      value: isRedactedSentinel ? "" : val,
      enabled: true,
      secret
    });
  }
  if (variables.length === 0) {
    throw new Error("No valid KEY=VALUE entries found in .env content.");
  }
  return {
    format: "dotenv",
    variables
  };
}

// examples/plugins/api-studio/src/client/components/CookieManagerModal.tsx
import { useEffect as useEffect2, useMemo as useMemo4, useRef as useRef2, useState as useState3 } from "react";
import { jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
function CookieManagerModal({
  cookies,
  actions,
  ui,
  t,
  onClose
}) {
  const { Button, Input } = ui;
  const [search, setSearch] = useState3("");
  const [revealedIds, setRevealedIds] = useState3(() => /* @__PURE__ */ new Set());
  const [domain, setDomain] = useState3("");
  const [path, setPath] = useState3("/");
  const [name, setName] = useState3("");
  const [value, setValue] = useState3("");
  const [secure, setSecure] = useState3(false);
  const [httpOnly, setHttpOnly] = useState3(false);
  const [saving, setSaving] = useState3(false);
  const dialogRef = useRef2(null);
  useEffect2(() => {
    dialogRef.current?.focus();
  }, []);
  const filtered = useMemo4(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cookies;
    return cookies.filter(
      (c) => c.domain.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.path.toLowerCase().includes(q)
    );
  }, [cookies, search]);
  const groupedByDomain = useMemo4(() => {
    const map2 = /* @__PURE__ */ new Map();
    for (const item of filtered) {
      const list = map2.get(item.domain) ?? [];
      list.push(item);
      map2.set(item.domain, list);
    }
    return [...map2.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);
  const toggleReveal = (id) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const handleAdd = async (e) => {
    e.preventDefault();
    if (!domain.trim() || !name.trim() || saving) return;
    setSaving(true);
    try {
      await actions.upsertCookie({
        domain: domain.trim(),
        path: path.trim() || "/",
        name: name.trim(),
        value,
        secure,
        httpOnly,
        enabled: true
      });
      setName("");
      setValue("");
    } finally {
      setSaving(false);
    }
  };
  return /* @__PURE__ */ jsx4(
    "div",
    {
      className: "as-modal-backdrop",
      role: "presentation",
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) onClose();
      },
      children: /* @__PURE__ */ jsxs4(
        "div",
        {
          ref: dialogRef,
          tabIndex: -1,
          className: "as-modal as-modal-lg",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": t("cookieManagerTitle"),
          children: [
            /* @__PURE__ */ jsxs4("div", { className: "as-modal-header", children: [
              /* @__PURE__ */ jsxs4("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
                /* @__PURE__ */ jsx4(Cookie, { size: 15, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx4("span", { children: t("cookieManagerTitle") }),
                /* @__PURE__ */ jsx4("span", { className: "as-cookie-count-pill as-tabular", children: cookies.length })
              ] }),
              /* @__PURE__ */ jsx4(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  onClick: onClose,
                  "aria-label": t("close"),
                  children: /* @__PURE__ */ jsx4(X, { size: 14, "aria-hidden": "true" })
                }
              )
            ] }),
            /* @__PURE__ */ jsxs4("div", { className: "as-modal-body", style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
              /* @__PURE__ */ jsx4("p", { className: "as-muted-note", style: { margin: 0 }, children: t("cookieManagerHint") }),
              /* @__PURE__ */ jsxs4("form", { className: "as-cookie-add-form", onSubmit: (e) => void handleAdd(e), children: [
                /* @__PURE__ */ jsx4(
                  Input,
                  {
                    value: domain,
                    onChange: (e) => setDomain(e.target.value),
                    placeholder: `${t("cookieDomain")} (e.g. api.example.com)`,
                    spellCheck: false
                  }
                ),
                /* @__PURE__ */ jsx4(
                  Input,
                  {
                    value: path,
                    onChange: (e) => setPath(e.target.value),
                    placeholder: t("cookiePath"),
                    spellCheck: false
                  }
                ),
                /* @__PURE__ */ jsx4(
                  Input,
                  {
                    value: name,
                    onChange: (e) => setName(e.target.value),
                    placeholder: t("cookieName"),
                    spellCheck: false
                  }
                ),
                /* @__PURE__ */ jsx4(
                  Input,
                  {
                    value,
                    onChange: (e) => setValue(e.target.value),
                    placeholder: t("cookieValue"),
                    spellCheck: false
                  }
                ),
                /* @__PURE__ */ jsxs4("label", { className: "as-cookie-flag-chk", children: [
                  /* @__PURE__ */ jsx4(
                    "input",
                    {
                      type: "checkbox",
                      checked: secure,
                      onChange: (e) => setSecure(e.target.checked)
                    }
                  ),
                  /* @__PURE__ */ jsx4("span", { children: "Secure" })
                ] }),
                /* @__PURE__ */ jsxs4("label", { className: "as-cookie-flag-chk", children: [
                  /* @__PURE__ */ jsx4(
                    "input",
                    {
                      type: "checkbox",
                      checked: httpOnly,
                      onChange: (e) => setHttpOnly(e.target.checked)
                    }
                  ),
                  /* @__PURE__ */ jsx4("span", { children: "HttpOnly" })
                ] }),
                /* @__PURE__ */ jsxs4(
                  Button,
                  {
                    type: "submit",
                    variant: "default",
                    size: "xs",
                    disabled: !domain.trim() || !name.trim() || saving,
                    children: [
                      /* @__PURE__ */ jsx4(Plus, { size: 12, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx4("span", { children: t("cookieAdd") })
                    ]
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs4("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
                /* @__PURE__ */ jsx4(
                  Input,
                  {
                    value: search,
                    onChange: (e) => setSearch(e.target.value),
                    placeholder: t("cookieSearchPlaceholder"),
                    className: "flex-1",
                    spellCheck: false
                  }
                ),
                cookies.length > 0 && /* @__PURE__ */ jsxs4(
                  Button,
                  {
                    type: "button",
                    variant: "outline",
                    size: "xs",
                    onClick: () => void actions.clearCookies(),
                    children: [
                      /* @__PURE__ */ jsx4(Trash, { size: 12, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx4("span", { children: t("cookieClearAll") })
                    ]
                  }
                )
              ] }),
              /* @__PURE__ */ jsx4("div", { className: "as-cookie-groups", children: groupedByDomain.length === 0 ? /* @__PURE__ */ jsx4("div", { className: "as-empty", style: { padding: "20px 12px" }, children: /* @__PURE__ */ jsx4("p", { children: t("cookieJarEmpty") }) }) : groupedByDomain.map(([dom, list]) => /* @__PURE__ */ jsxs4("div", { className: "as-cookie-domain-group", children: [
                /* @__PURE__ */ jsxs4("div", { className: "as-cookie-domain-head", children: [
                  /* @__PURE__ */ jsxs4("span", { className: "as-cookie-domain-title", children: [
                    dom,
                    " ",
                    /* @__PURE__ */ jsxs4("span", { className: "as-tabular", children: [
                      "(",
                      list.length,
                      ")"
                    ] })
                  ] }),
                  /* @__PURE__ */ jsx4(
                    "button",
                    {
                      type: "button",
                      className: "as-link-btn",
                      onClick: () => void actions.clearCookies(dom),
                      children: t("cookieClearDomain")
                    }
                  )
                ] }),
                /* @__PURE__ */ jsx4("div", { className: "as-cookie-list", children: list.map((ck) => {
                  const revealed = revealedIds.has(ck.id);
                  return /* @__PURE__ */ jsxs4("div", { className: "as-cookie-row", "data-enabled": ck.enabled, children: [
                    /* @__PURE__ */ jsx4(
                      "input",
                      {
                        type: "checkbox",
                        checked: ck.enabled,
                        onChange: () => void actions.upsertCookie({
                          ...ck,
                          enabled: !ck.enabled
                        }),
                        "aria-label": `${t("cookieToggleEnabled")} ${ck.name}`
                      }
                    ),
                    /* @__PURE__ */ jsxs4("div", { className: "as-cookie-main", children: [
                      /* @__PURE__ */ jsxs4("div", { className: "as-cookie-top", children: [
                        /* @__PURE__ */ jsx4("code", { className: "as-cookie-name", children: ck.name }),
                        /* @__PURE__ */ jsx4("span", { className: "as-cookie-path", children: ck.path }),
                        ck.secure && /* @__PURE__ */ jsx4("span", { className: "as-cookie-badge", children: "Secure" }),
                        ck.httpOnly && /* @__PURE__ */ jsx4("span", { className: "as-cookie-badge", children: "HttpOnly" }),
                        ck.sameSite && /* @__PURE__ */ jsxs4("span", { className: "as-cookie-badge", children: [
                          "SameSite=",
                          ck.sameSite
                        ] })
                      ] }),
                      /* @__PURE__ */ jsxs4("div", { className: "as-cookie-val-row", children: [
                        /* @__PURE__ */ jsx4("code", { className: "as-cookie-val", children: revealed ? ck.value || "(empty)" : "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" }),
                        ck.expires && /* @__PURE__ */ jsxs4("span", { className: "as-cookie-exp as-tabular", children: [
                          "Exp: ",
                          ck.expires.slice(0, 19).replace("T", " ")
                        ] })
                      ] })
                    ] }),
                    /* @__PURE__ */ jsxs4("div", { className: "as-cookie-actions", children: [
                      /* @__PURE__ */ jsx4(
                        "button",
                        {
                          type: "button",
                          className: "as-icon-btn",
                          onClick: () => toggleReveal(ck.id),
                          title: t("cookieRevealValue"),
                          "aria-label": t("cookieRevealValue"),
                          children: revealed ? /* @__PURE__ */ jsx4(EyeOff, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx4(Eye, { size: 12, "aria-hidden": "true" })
                        }
                      ),
                      /* @__PURE__ */ jsx4(
                        "button",
                        {
                          type: "button",
                          className: "as-icon-btn",
                          onClick: () => void actions.deleteCookie(ck.id),
                          title: t("tryItRemoveRow"),
                          "aria-label": `Delete cookie ${ck.name}`,
                          children: /* @__PURE__ */ jsx4(Trash, { size: 12, "aria-hidden": "true" })
                        }
                      )
                    ] })
                  ] }, ck.id);
                }) })
              ] }, dom)) })
            ] })
          ]
        }
      )
    }
  );
}

// examples/plugins/api-studio/src/client/components/SseModal.tsx
import { useEffect as useEffect3, useMemo as useMemo5, useRef as useRef3, useState as useState4 } from "react";

// examples/plugins/api-studio/src/shared/sse.ts
function buildSseDiagnosticPrompt(state, locale = "zh") {
  const isZh = locale === "zh";
  const lines = [];
  lines.push(
    isZh ? `\u8BF7\u5E2E\u6211\u5206\u6790\u8FD9\u6B21 SSE \u6D41\u5F0F\u63A5\u53E3\u8C03\u8BD5\u4F1A\u8BDD\uFF08\u6240\u6709\u654F\u611F\u51ED\u8BC1\u5DF2\u81EA\u52A8\u8131\u654F\uFF09\uFF1A` : `Please help diagnose this SSE streaming session (sensitive credentials have been redacted):`
  );
  lines.push("");
  lines.push(`- **Request**: \`${state.method} ${state.redactedUrl || state.url || "(empty)"}\``);
  lines.push(`- **Status**: \`${state.status}\`${state.httpStatus ? ` (HTTP ${state.httpStatus}${state.statusText ? ` ${state.statusText}` : ""})` : ""}`);
  if (state.ttftMs !== void 0) {
    lines.push(`- **TTFT**: ${state.ttftMs} ms`);
  }
  if (state.durationMs !== void 0) {
    lines.push(`- **Duration**: ${state.durationMs} ms`);
  }
  lines.push(`- **Events**: ${state.eventCount} (${state.totalBytes} bytes)`);
  if (state.lastError) {
    lines.push(`- **Error**: ${state.lastError}`);
  }
  if (state.aggregatedText.trim()) {
    lines.push("");
    lines.push(isZh ? "### \u805A\u5408\u8F93\u51FA\u9884\u89C8\uFF08\u524D 2000 \u5B57\u7B26\uFF09" : "### Aggregated Text Preview (first 2000 chars)");
    lines.push("```text");
    lines.push(state.aggregatedText.slice(0, 2e3));
    lines.push("```");
  }
  const tailEvents = state.events.slice(-8);
  if (tailEvents.length > 0) {
    lines.push("");
    lines.push(isZh ? `### \u6700\u8FD1 ${tailEvents.length} \u6761 SSE \u4E8B\u4EF6` : `### Last ${tailEvents.length} SSE Events`);
    lines.push("```text");
    for (const ev of tailEvents) {
      const snippet = ev.data.length > 300 ? `${ev.data.slice(0, 300)}\u2026` : ev.data;
      lines.push(`[#${ev.seq} +${ev.elapsedMs}ms event=${ev.event}] ${snippet}`);
    }
    lines.push("```");
  }
  return lines.join("\n");
}

// examples/plugins/api-studio/src/client/components/SseModal.tsx
import { Fragment as Fragment2, jsx as jsx5, jsxs as jsxs5 } from "react/jsx-runtime";
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function formatEventPayload(data, pretty) {
  if (!pretty) return data;
  const trimmed = data.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return data;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return data;
  }
}
function SseModalContent({
  store,
  actions,
  sdk,
  ui,
  t
}) {
  const { Button, Input } = ui;
  const sse = store.sse;
  const isStreaming = sse.status === "streaming";
  const isConnecting = sse.status === "connecting";
  const isActive = isStreaming || isConnecting;
  const [method, setMethod] = useState4(
    store.sseDraft?.method ?? (sse.method || "GET")
  );
  const [url, setUrl] = useState4(
    store.sseDraft?.url ?? (sse.url || "http://127.0.0.1:8080/v1/chat/completions")
  );
  const [params, setParams] = useState4(store.sseDraft?.params ?? []);
  const [headers, setHeaders] = useState4(store.sseDraft?.headers ?? []);
  const [auth, setAuth] = useState4(store.sseDraft?.auth);
  const [bodyContent, setBodyContent] = useState4(
    store.sseDraft?.body?.content ?? ""
  );
  const [bodyMode, setBodyMode] = useState4(
    store.sseDraft?.body?.mode ?? "json"
  );
  const [showConfig, setShowConfig] = useState4(
    Boolean(store.sseDraft && (store.sseDraft.headers.length > 0 || store.sseDraft.body?.content))
  );
  const [configTab, setConfigTab] = useState4("headers");
  const [viewTab, setViewTab] = useState4("events");
  const [searchQuery, setSearchQuery] = useState4("");
  const [prettyJson, setPrettyJson] = useState4(true);
  const [autoScroll, setAutoScroll] = useState4(true);
  const [showReasoning, setShowReasoning] = useState4(true);
  const [copiedKey, setCopiedKey] = useState4(null);
  const [busy, setBusy] = useState4(false);
  const listEndRef = useRef3(null);
  const copyTimerRef = useRef3(null);
  const lastDraftNonceRef = useRef3(store.sseDraft?.nonce ?? null);
  useEffect3(() => {
    const draft = store.sseDraft;
    if (!draft || draft.nonce === lastDraftNonceRef.current) return;
    lastDraftNonceRef.current = draft.nonce;
    setMethod(draft.method);
    setUrl(draft.url);
    setParams(draft.params ?? []);
    setHeaders(draft.headers ?? []);
    setAuth(draft.auth);
    setBodyMode(draft.body?.mode ?? "json");
    setBodyContent(draft.body?.content ?? "");
    if (draft.headers.length > 0 || draft.body && draft.body.mode !== "none") {
      setShowConfig(true);
    }
  }, [store.sseDraft]);
  useEffect3(() => {
    if (!isActive) return;
    const timer = window.setInterval(() => {
      void sdk.worker.call("sse.keepalive", {}, { projectId: store.projectId }).catch(() => {
      });
    }, 2e4);
    return () => window.clearInterval(timer);
  }, [isActive, sdk, store.projectId]);
  useEffect3(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);
  const filteredEvents = useMemo5(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sse.events;
    return sse.events.filter(
      (ev) => ev.event.toLowerCase().includes(q) || ev.data.toLowerCase().includes(q) || ev.eventId && ev.eventId.toLowerCase().includes(q)
    );
  }, [sse.events, searchQuery]);
  useEffect3(() => {
    if (autoScroll && viewTab === "events") {
      listEndRef.current?.scrollIntoView({ block: "end" });
    }
  }, [filteredEvents.length, autoScroll, viewTab]);
  const markCopied = (key) => {
    setCopiedKey(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1500);
  };
  const copyText = (text, key) => {
    void navigator.clipboard?.writeText(text).then(
      () => markCopied(key),
      () => {
      }
    );
  };
  const handleConnect = async () => {
    const trimmed = url.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const effectiveBody = method !== "GET" && method !== "HEAD" && bodyContent.trim() ? { mode: bodyMode === "none" ? "json" : bodyMode, content: bodyContent } : void 0;
      await actions.sseConnect({
        method,
        url: trimmed,
        params,
        headers,
        auth,
        body: effectiveBody
      });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setBusy(false);
    }
  };
  const handleStop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.sseStop();
    } finally {
      setBusy(false);
    }
  };
  const handleAskAi = async () => {
    const prompt = buildSseDiagnosticPrompt(sse, store.locale);
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: "replace",
      focus: true
    });
    if (res.ok) {
      sdk.ui.toast({ message: t("sseInsertedToAi"), tone: "success" });
      actions.setActiveModal(null);
    }
  };
  const focusSiblingTab = (e, nextIdx) => {
    const tablist = e.currentTarget.closest('[role="tablist"]');
    const tabs = tablist?.querySelectorAll('[role="tab"]');
    tabs?.[nextIdx]?.focus();
  };
  const handleConfigTabKeyDown = (e, idx) => {
    const tabs = ["headers", "body"];
    let nextIdx = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      setConfigTab(tabs[nextIdx]);
      focusSiblingTab(e, nextIdx);
    }
  };
  const handleViewTabKeyDown = (e, idx) => {
    const tabs = ["events", "ai-preview", "headers"];
    let nextIdx = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      setViewTab(tabs[nextIdx]);
      focusSiblingTab(e, nextIdx);
    }
  };
  const statusLabel = sse.status === "streaming" ? t("sseStatusStreaming") : sse.status === "connecting" ? t("sseStatusConnecting") : sse.status === "completed" ? t("sseStatusCompleted") : sse.status === "stopped" ? t("sseStatusStopped") : sse.status === "error" ? t("sseStatusError") : t("sseStatusIdle");
  const responseHeaderEntries = Object.entries(sse.responseHeaders ?? {});
  const hasAiText = Boolean(sse.aggregatedText || sse.aggregatedReasoning);
  return /* @__PURE__ */ jsxs5("div", { className: "as-sse-workbench", children: [
    /* @__PURE__ */ jsxs5("div", { className: "as-sse-bar", children: [
      /* @__PURE__ */ jsxs5("span", { className: "as-sse-status-pill", "data-status": sse.status, children: [
        /* @__PURE__ */ jsx5("span", { className: "as-sse-status-dot", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx5("span", { children: statusLabel })
      ] }),
      /* @__PURE__ */ jsxs5(
        "select",
        {
          className: "as-sse-method-select",
          value: method,
          disabled: isActive,
          "aria-label": t("sseMethodLabel"),
          onChange: (e) => setMethod(e.target.value),
          children: [
            /* @__PURE__ */ jsx5("option", { value: "GET", children: "GET" }),
            /* @__PURE__ */ jsx5("option", { value: "POST", children: "POST" }),
            /* @__PURE__ */ jsx5("option", { value: "PUT", children: "PUT" }),
            /* @__PURE__ */ jsx5("option", { value: "PATCH", children: "PATCH" }),
            /* @__PURE__ */ jsx5("option", { value: "DELETE", children: "DELETE" })
          ]
        }
      ),
      /* @__PURE__ */ jsx5(
        Input,
        {
          value: url,
          disabled: isActive,
          spellCheck: false,
          "aria-label": t("sseUrlLabel"),
          placeholder: t("sseUrlPlaceholder"),
          className: "h-8 flex-1 font-mono text-xs",
          onChange: (e) => setUrl(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter" && !isActive && url.trim()) {
              e.preventDefault();
              void handleConnect();
            }
          }
        }
      ),
      isActive ? /* @__PURE__ */ jsxs5(Button, { type: "button", variant: "destructive", size: "sm", disabled: busy, onClick: () => void handleStop(), children: [
        /* @__PURE__ */ jsx5(Square, { size: 12, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx5("span", { children: t("sseStop") })
      ] }) : /* @__PURE__ */ jsxs5(
        Button,
        {
          type: "button",
          variant: "default",
          size: "sm",
          disabled: busy || !url.trim(),
          onClick: () => void handleConnect(),
          children: [
            /* @__PURE__ */ jsx5(Activity, { size: 13, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx5("span", { children: t("sseConnect") })
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsxs5("div", { className: "as-sse-options", children: [
      /* @__PURE__ */ jsxs5(
        "button",
        {
          type: "button",
          className: "as-sse-options-toggle",
          "aria-expanded": showConfig,
          onClick: () => setShowConfig((v) => !v),
          children: [
            showConfig ? /* @__PURE__ */ jsx5(ChevronDown, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx5(ChevronRight, { size: 13, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx5("span", { children: t("sseRequestConfig") }),
            (headers.some((h) => h.enabled && h.key.trim()) || bodyContent.trim()) && /* @__PURE__ */ jsxs5("span", { className: "as-sse-options-badge", children: [
              headers.filter((h) => h.enabled && h.key.trim()).length,
              "H",
              bodyContent.trim() ? " + Body" : ""
            ] })
          ]
        }
      ),
      showConfig && /* @__PURE__ */ jsxs5("div", { className: "as-sse-options-body", children: [
        /* @__PURE__ */ jsx5("div", { className: "as-sse-subtabs", role: "tablist", "aria-label": t("sseRequestConfig"), children: ["headers", "body"].map((tab, idx) => /* @__PURE__ */ jsx5(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": configTab === tab,
            tabIndex: configTab === tab ? 0 : -1,
            className: "as-sse-subtab",
            "data-active": configTab === tab,
            onClick: () => setConfigTab(tab),
            onKeyDown: (e) => handleConfigTabKeyDown(e, idx),
            children: tab === "headers" ? t("tabHeaders") : t("tabBody")
          },
          tab
        )) }),
        configTab === "headers" ? /* @__PURE__ */ jsxs5("div", { className: "as-sse-headers-list", children: [
          headers.map((h) => /* @__PURE__ */ jsxs5("div", { className: "as-sse-header-row", children: [
            /* @__PURE__ */ jsx5(
              "input",
              {
                type: "checkbox",
                checked: h.enabled,
                disabled: isActive,
                "aria-label": `Enable header ${h.key || "row"}`,
                onChange: (e) => setHeaders(
                  (prev) => prev.map((row) => row.id === h.id ? { ...row, enabled: e.target.checked } : row)
                )
              }
            ),
            /* @__PURE__ */ jsx5(
              Input,
              {
                value: h.key,
                disabled: isActive,
                spellCheck: false,
                placeholder: "Authorization",
                "aria-label": t("tabHeaders"),
                className: "h-7 flex-1 font-mono text-xs",
                onChange: (e) => setHeaders(
                  (prev) => prev.map((row) => row.id === h.id ? { ...row, key: e.target.value } : row)
                )
              }
            ),
            /* @__PURE__ */ jsx5(
              Input,
              {
                value: h.value,
                disabled: isActive,
                spellCheck: false,
                placeholder: "Bearer {{apiKey}}",
                "aria-label": t("sseAddHeader"),
                className: "h-7 flex-1 font-mono text-xs",
                onChange: (e) => setHeaders(
                  (prev) => prev.map((row) => row.id === h.id ? { ...row, value: e.target.value } : row)
                )
              }
            ),
            /* @__PURE__ */ jsx5(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                disabled: isActive,
                "aria-label": t("tryItRemoveRow"),
                onClick: () => setHeaders((prev) => prev.filter((row) => row.id !== h.id)),
                children: /* @__PURE__ */ jsx5(Trash, { size: 11, "aria-hidden": "true" })
              }
            )
          ] }, h.id)),
          /* @__PURE__ */ jsx5("div", { children: /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: isActive,
              onClick: () => setHeaders((prev) => [
                ...prev,
                { id: `sse-h-${Date.now().toString(36)}-${prev.length}`, key: "", value: "", enabled: true }
              ]),
              children: [
                /* @__PURE__ */ jsx5(Plus, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx5("span", { children: t("sseAddHeader") })
              ]
            }
          ) })
        ] }) : /* @__PURE__ */ jsx5("div", { className: "as-sse-body-editor", children: /* @__PURE__ */ jsx5(
          "textarea",
          {
            className: "as-code-textarea as-sse-body-textarea",
            value: bodyContent,
            disabled: isActive,
            spellCheck: false,
            "aria-label": t("tabBody"),
            placeholder: t("sseBodyPlaceholder"),
            onChange: (e) => setBodyContent(e.target.value)
          }
        ) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs5("div", { className: "as-sse-metrics", "aria-label": t("sseMetricsLabel"), children: [
      sse.httpStatus !== void 0 && /* @__PURE__ */ jsxs5(
        "span",
        {
          className: "as-sse-metric-pill",
          "data-ok": sse.httpStatus >= 200 && sse.httpStatus < 300,
          children: [
            "HTTP ",
            sse.httpStatus
          ]
        }
      ),
      /* @__PURE__ */ jsxs5("span", { className: "as-sse-metric-item", children: [
        /* @__PURE__ */ jsx5("span", { className: "as-sse-metric-label", children: "TTFT" }),
        /* @__PURE__ */ jsx5("strong", { children: sse.ttftMs !== void 0 ? `${sse.ttftMs} ms` : "\u2014" })
      ] }),
      /* @__PURE__ */ jsxs5("span", { className: "as-sse-metric-item", children: [
        /* @__PURE__ */ jsx5("span", { className: "as-sse-metric-label", children: t("sseElapsed") }),
        /* @__PURE__ */ jsx5("strong", { children: sse.durationMs !== void 0 ? `${sse.durationMs} ms` : "\u2014" })
      ] }),
      /* @__PURE__ */ jsxs5("span", { className: "as-sse-metric-item", children: [
        /* @__PURE__ */ jsx5("span", { className: "as-sse-metric-label", children: t("sseEventsCount") }),
        /* @__PURE__ */ jsxs5("strong", { children: [
          sse.eventCount,
          sse.droppedEvents > 0 ? ` (+${sse.droppedEvents} trimmed)` : ""
        ] })
      ] }),
      /* @__PURE__ */ jsxs5("span", { className: "as-sse-metric-item", children: [
        /* @__PURE__ */ jsx5("span", { className: "as-sse-metric-label", children: t("sseSize") }),
        /* @__PURE__ */ jsx5("strong", { children: formatBytes(sse.totalBytes) })
      ] })
    ] }),
    sse.lastError && /* @__PURE__ */ jsx5("div", { className: "as-sse-error", role: "alert", children: sse.lastError }),
    /* @__PURE__ */ jsxs5("div", { className: "as-sse-toolbar", children: [
      /* @__PURE__ */ jsx5("div", { className: "as-sse-subtabs", role: "tablist", "aria-label": t("sseViewTabsLabel"), children: [
        { id: "events", label: `${t("sseTabEvents")} (${sse.events.length})` },
        {
          id: "ai-preview",
          label: hasAiText ? `${t("sseTabAiPreview")} \u2022` : t("sseTabAiPreview")
        },
        {
          id: "headers",
          label: `${t("sseTabHeaders")} (${responseHeaderEntries.length})`
        }
      ].map((tab, idx) => /* @__PURE__ */ jsx5(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": viewTab === tab.id,
          tabIndex: viewTab === tab.id ? 0 : -1,
          className: "as-sse-subtab",
          "data-active": viewTab === tab.id,
          onClick: () => setViewTab(tab.id),
          onKeyDown: (e) => handleViewTabKeyDown(e, idx),
          children: tab.label
        },
        tab.id
      )) }),
      /* @__PURE__ */ jsxs5("div", { className: "as-sse-toolbar-actions", children: [
        viewTab === "events" && /* @__PURE__ */ jsxs5(Fragment2, { children: [
          /* @__PURE__ */ jsx5(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              "data-active": prettyJson,
              "aria-pressed": prettyJson,
              onClick: () => setPrettyJson((v) => !v),
              children: /* @__PURE__ */ jsx5("span", { children: "JSON" })
            }
          ),
          /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              "data-active": !autoScroll,
              "aria-pressed": !autoScroll,
              title: autoScroll ? t("ssePauseScroll") : t("sseResumeScroll"),
              onClick: () => setAutoScroll((v) => !v),
              children: [
                autoScroll ? /* @__PURE__ */ jsx5(Pause, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx5(Play, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx5("span", { children: autoScroll ? t("ssePauseScroll") : t("sseResumeScroll") })
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            disabled: sse.events.length === 0 && !sse.lastError,
            onClick: () => void handleAskAi(),
            children: [
              /* @__PURE__ */ jsx5(Sparkles, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: t("askAi") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            disabled: sse.events.length === 0 && !sse.aggregatedText && !sse.lastError,
            onClick: () => void actions.sseClear(),
            children: [
              /* @__PURE__ */ jsx5(Trash, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: t("wsClearLog") })
            ]
          }
        )
      ] })
    ] }),
    viewTab === "events" && /* @__PURE__ */ jsxs5("div", { id: "as-sse-panel-events", className: "as-sse-panel", role: "tabpanel", "aria-labelledby": "as-sse-tab-events", children: [
      /* @__PURE__ */ jsxs5("div", { className: "as-sse-filter-bar", children: [
        /* @__PURE__ */ jsx5(Search, { size: 12, "aria-hidden": "true", className: "as-sse-filter-icon" }),
        /* @__PURE__ */ jsx5(
          "input",
          {
            type: "text",
            className: "as-sse-filter-input",
            value: searchQuery,
            spellCheck: false,
            placeholder: t("sseFilterPlaceholder"),
            "aria-label": t("sseFilterPlaceholder"),
            onChange: (e) => setSearchQuery(e.target.value)
          }
        ),
        searchQuery && /* @__PURE__ */ jsx5(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            "aria-label": t("sseClearFilter"),
            onClick: () => setSearchQuery(""),
            children: /* @__PURE__ */ jsx5(X, { size: 11, "aria-hidden": "true" })
          }
        )
      ] }),
      /* @__PURE__ */ jsxs5("div", { className: "as-sse-event-list", role: "log", "aria-live": "polite", children: [
        filteredEvents.length === 0 ? /* @__PURE__ */ jsx5("div", { className: "as-sse-empty", children: sse.events.length === 0 ? /* @__PURE__ */ jsx5("span", { children: t("sseEmptyEvents") }) : /* @__PURE__ */ jsxs5(Fragment2, { children: [
          /* @__PURE__ */ jsx5("span", { children: t("sseEmptyFiltered") }),
          /* @__PURE__ */ jsx5(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              onClick: () => setSearchQuery(""),
              children: t("sseClearFilter")
            }
          )
        ] }) }) : filteredEvents.map((ev) => /* @__PURE__ */ jsxs5("div", { className: "as-sse-event-card", children: [
          /* @__PURE__ */ jsxs5("div", { className: "as-sse-event-head", children: [
            /* @__PURE__ */ jsxs5("span", { className: "as-sse-event-seq", children: [
              "#",
              ev.seq
            ] }),
            /* @__PURE__ */ jsx5("span", { className: "as-sse-event-type", children: ev.event }),
            ev.eventId && /* @__PURE__ */ jsxs5("span", { className: "as-sse-event-meta", children: [
              "id: ",
              ev.eventId
            ] }),
            /* @__PURE__ */ jsxs5("span", { className: "as-sse-event-meta", children: [
              "+",
              ev.elapsedMs,
              " ms"
            ] }),
            /* @__PURE__ */ jsx5("span", { className: "as-sse-event-meta", children: formatBytes(ev.sizeBytes) }),
            /* @__PURE__ */ jsx5(
              "button",
              {
                type: "button",
                className: "as-icon-btn as-sse-event-copy",
                "aria-label": t("sseCopyEvent"),
                onClick: () => copyText(ev.data, ev.id),
                children: copiedKey === ev.id ? /* @__PURE__ */ jsx5(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx5(Copy, { size: 11, "aria-hidden": "true" })
              }
            )
          ] }),
          /* @__PURE__ */ jsx5("pre", { className: "as-sse-event-data", children: formatEventPayload(ev.data, prettyJson) })
        ] }, ev.id)),
        /* @__PURE__ */ jsx5("div", { ref: listEndRef })
      ] })
    ] }),
    viewTab === "ai-preview" && /* @__PURE__ */ jsx5("div", { id: "as-sse-panel-ai-preview", className: "as-sse-panel as-sse-ai-panel", role: "tabpanel", "aria-labelledby": "as-sse-tab-ai-preview", children: !hasAiText ? /* @__PURE__ */ jsx5("div", { className: "as-sse-empty", children: t("sseAiPreviewEmpty") }) : /* @__PURE__ */ jsxs5(Fragment2, { children: [
      sse.aggregatedReasoning && /* @__PURE__ */ jsxs5("div", { className: "as-sse-reasoning-box", children: [
        /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "as-sse-options-toggle",
            "aria-expanded": showReasoning,
            onClick: () => setShowReasoning((v) => !v),
            children: [
              showReasoning ? /* @__PURE__ */ jsx5(ChevronDown, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx5(ChevronRight, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: t("sseReasoningBlock") })
            ]
          }
        ),
        showReasoning && /* @__PURE__ */ jsx5("pre", { className: "as-sse-reasoning-pre", children: sse.aggregatedReasoning })
      ] }),
      /* @__PURE__ */ jsxs5("div", { className: "as-sse-ai-output-head", children: [
        /* @__PURE__ */ jsx5("strong", { children: t("sseAggregatedOutput") }),
        /* @__PURE__ */ jsxs5(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            onClick: () => copyText(sse.aggregatedText, "ai-all"),
            children: [
              copiedKey === "ai-all" ? /* @__PURE__ */ jsx5(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx5(Copy, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: t("sseCopyEvent") })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsxs5("pre", { className: "as-sse-ai-output-pre", children: [
        sse.aggregatedText || "(empty)",
        sse.aggregatedTruncated ? "\n\n\u2026 [aggregated preview truncated at 200K chars]" : ""
      ] })
    ] }) }),
    viewTab === "headers" && /* @__PURE__ */ jsx5("div", { id: "as-sse-panel-headers", className: "as-sse-panel", role: "tabpanel", "aria-labelledby": "as-sse-tab-headers", children: responseHeaderEntries.length === 0 ? /* @__PURE__ */ jsx5("div", { className: "as-sse-empty", children: t("sseEmptyHeaders") }) : /* @__PURE__ */ jsxs5("table", { className: "as-sse-headers-table", children: [
      /* @__PURE__ */ jsx5("thead", { children: /* @__PURE__ */ jsxs5("tr", { children: [
        /* @__PURE__ */ jsx5("th", { children: "Header" }),
        /* @__PURE__ */ jsx5("th", { children: "Value" })
      ] }) }),
      /* @__PURE__ */ jsx5("tbody", { children: responseHeaderEntries.map(([k, v]) => /* @__PURE__ */ jsxs5("tr", { children: [
        /* @__PURE__ */ jsx5("td", { className: "font-mono", children: k }),
        /* @__PURE__ */ jsx5("td", { className: "font-mono", children: v })
      ] }, k)) })
    ] }) })
  ] });
}

// examples/plugins/api-studio/src/client/components/WebSocketModal.tsx
import { useEffect as useEffect4, useMemo as useMemo6, useRef as useRef4, useState as useState5 } from "react";
import { jsx as jsx6, jsxs as jsxs6 } from "react/jsx-runtime";
var DIRECTION_FILTERS = ["all", "sent", "received", "system"];
var PAYLOAD_MODES = ["text", "json"];
var DEFAULT_HEARTBEAT = {
  enabled: false,
  intervalMs: 3e4,
  mode: "ping",
  payload: '{"type": "ping"}'
};
var DEFAULT_RECONNECT = {
  enabled: false,
  maxAttempts: 5,
  initialDelayMs: 1e3,
  maxDelayMs: 3e4
};
function makeHeaderRow() {
  return {
    id: `wsh-${Math.random().toString(36).slice(2, 8)}`,
    key: "",
    value: "",
    enabled: true
  };
}
function formatTimeMs(iso) {
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const ss = String(d.getSeconds()).padStart(2, "0");
    const ms = String(d.getMilliseconds()).padStart(3, "0");
    return `${hh}:${mm}:${ss}.${ms}`;
  } catch {
    return iso;
  }
}
function formatBytes2(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function tryPrettyJson(raw) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return raw;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}
function parsePositiveInt(raw, fallback) {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
function triggerFileDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
function WebSocketModalContent({
  store,
  actions,
  sdk,
  ui,
  t
}) {
  const { Button, Input } = ui;
  const ws = store.ws;
  const isConnected = ws.status === "connected";
  const isConnecting = ws.status === "connecting";
  const isReconnecting = ws.status === "reconnecting";
  const isActiveSocket = isConnected || isConnecting || isReconnecting;
  const [urlInput, setUrlInput] = useState5(ws.redactedUrl || "ws://127.0.0.1:8080");
  const [protocolsInput, setProtocolsInput] = useState5("");
  const [optionsOpen, setOptionsOpen] = useState5(false);
  const [headers, setHeaders] = useState5([]);
  const [heartbeat, setHeartbeat] = useState5(
    ws.heartbeat ? { ...DEFAULT_HEARTBEAT, ...ws.heartbeat } : DEFAULT_HEARTBEAT
  );
  const [reconnect, setReconnect] = useState5(
    ws.reconnect ? { ...DEFAULT_RECONNECT, ...ws.reconnect } : DEFAULT_RECONNECT
  );
  const [payloadMode, setPayloadMode] = useState5("json");
  const [messageInput, setMessageInput] = useState5('{\n  "type": "ping"\n}');
  const [jsonError2, setJsonError] = useState5(null);
  const [filter, setFilter] = useState5("all");
  const [searchQuery, setSearchQuery] = useState5("");
  const [copiedId, setCopiedId] = useState5(null);
  const [copiedAll, setCopiedAll] = useState5(false);
  const [busy, setBusy] = useState5(false);
  const [selectedSessionKey, setSelectedSessionKey] = useState5("");
  const [savePanelOpen, setSavePanelOpen] = useState5(false);
  const [saveName, setSaveName] = useState5("");
  const [saveCollectionId, setSaveCollectionId] = useState5(store.collections[0]?.id ?? "");
  const [savingSession, setSavingSession] = useState5(false);
  const listEndRef = useRef4(null);
  const copyTimerRef = useRef4(null);
  useEffect4(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  useEffect4(() => {
    if (!searchQuery.trim()) {
      listEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [ws.messages.length, searchQuery]);
  useEffect4(() => {
    if (store.collections.length === 0) {
      if (saveCollectionId) setSaveCollectionId("");
      return;
    }
    if (!saveCollectionId || !store.collections.some((c) => c.id === saveCollectionId)) {
      setSaveCollectionId(store.collections[0].id);
    }
  }, [store.collections, saveCollectionId]);
  const savedSessionOptions = useMemo6(() => {
    const out = [];
    for (const col of store.collections) {
      for (const s of col.wsSessions ?? []) {
        out.push({
          compositeKey: `${col.id}::${s.id}`,
          collectionId: col.id,
          collectionName: col.name,
          session: s
        });
      }
    }
    return out;
  }, [store.collections]);
  const selectedSavedOption = useMemo6(
    () => savedSessionOptions.find((o) => o.compositeKey === selectedSessionKey) ?? null,
    [savedSessionOptions, selectedSessionKey]
  );
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredMessages = useMemo6(() => {
    return ws.messages.filter((m) => {
      if (filter !== "all" && m.direction !== filter) return false;
      if (normalizedSearch && !m.payload.toLowerCase().includes(normalizedSearch)) return false;
      return true;
    });
  }, [ws.messages, filter, normalizedSearch]);
  const counts = useMemo6(() => {
    let sent = 0;
    let received = 0;
    let system = 0;
    for (const m of ws.messages) {
      if (m.direction === "sent") sent += 1;
      else if (m.direction === "received") received += 1;
      else system += 1;
    }
    return { all: ws.messages.length, sent, received, system };
  }, [ws.messages]);
  const activeOptionsCount = useMemo6(() => {
    let count = headers.filter((h) => h.enabled && h.key.trim()).length;
    if (protocolsInput.trim()) count += 1;
    if (heartbeat.enabled) count += 1;
    if (reconnect.enabled) count += 1;
    return count;
  }, [headers, protocolsInput, heartbeat.enabled, reconnect.enabled]);
  const handleLoadSession = (compositeKey) => {
    setSelectedSessionKey(compositeKey);
    const found = savedSessionOptions.find((o) => o.compositeKey === compositeKey);
    if (!found) return;
    const s = found.session;
    setUrlInput(s.url);
    setProtocolsInput((s.protocols ?? []).join(", "));
    setHeaders((s.headers ?? []).map((h) => ({ ...h })));
    setHeartbeat(s.heartbeat ? { ...DEFAULT_HEARTBEAT, ...s.heartbeat } : DEFAULT_HEARTBEAT);
    setReconnect(s.reconnect ? { ...DEFAULT_RECONNECT, ...s.reconnect } : DEFAULT_RECONNECT);
    if (typeof s.samplePayload === "string" && s.samplePayload.trim()) {
      setMessageInput(s.samplePayload);
      setJsonError(null);
    }
    setSaveName(s.name);
    setSaveCollectionId(found.collectionId);
  };
  const handleSaveSession = async () => {
    const trimmedUrl = urlInput.trim();
    if (!trimmedUrl || savingSession) return;
    setSavingSession(true);
    try {
      const protocols = protocolsInput.split(",").map((p) => p.trim()).filter(Boolean);
      const targetColId = saveCollectionId || store.collections[0]?.id || null;
      const existingId = selectedSavedOption && selectedSavedOption.collectionId === targetColId && selectedSavedOption.session.name.trim() === saveName.trim() ? selectedSavedOption.session.id : void 0;
      const { collectionId: resolvedColId, session: saved } = await actions.saveWsSession(targetColId, {
        ...existingId ? { id: existingId } : {},
        name: saveName.trim() || trimmedUrl.replace(/^wss?:\/\//iu, "").slice(0, 40) || "WebSocket Session",
        url: trimmedUrl,
        protocols,
        headers: headers.filter((h) => h.key.trim()),
        heartbeat: { ...heartbeat },
        reconnect: { ...reconnect },
        samplePayload: messageInput
      });
      setSaveCollectionId(resolvedColId);
      setSelectedSessionKey(`${resolvedColId}::${saved.id}`);
      setSaveName(saved.name);
      setSavePanelOpen(false);
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setSavingSession(false);
    }
  };
  const handleDeleteSelectedSession = async () => {
    if (!selectedSavedOption || savingSession) return;
    setSavingSession(true);
    try {
      await actions.deleteWsSession(selectedSavedOption.collectionId, selectedSavedOption.session.id);
      setSelectedSessionKey("");
    } finally {
      setSavingSession(false);
    }
  };
  const handleConnect = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const protocols = protocolsInput.split(",").map((p) => p.trim()).filter(Boolean);
      const next = await actions.wsConnect({
        url: trimmed,
        headers: headers.filter((h) => h.enabled && h.key.trim()),
        protocols,
        heartbeat,
        reconnect
      });
      if (next.status === "error" && next.lastError) {
        sdk.ui.toast({ message: next.lastError, tone: "error", durationMs: 3500 });
      }
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setBusy(false);
    }
  };
  const handleDisconnect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.wsDisconnect();
    } finally {
      setBusy(false);
    }
  };
  const handleSend = async () => {
    if (!isConnected || !messageInput.trim()) return;
    if (payloadMode === "json") {
      try {
        JSON.parse(messageInput);
        setJsonError(null);
      } catch (err) {
        setJsonError(err instanceof Error ? err.message : "Invalid JSON");
        return;
      }
    }
    const res = await actions.wsSend(messageInput);
    if (!res.ok && res.error) {
      sdk.ui.toast({ message: res.error, tone: "error" });
    }
  };
  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(messageInput);
      setMessageInput(JSON.stringify(parsed, null, 2));
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : "Invalid JSON");
    }
  };
  const copyText = async (text, marker) => {
    try {
      await navigator.clipboard.writeText(text);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (marker === "all") {
        setCopiedId(null);
        setCopiedAll(true);
        copyTimerRef.current = setTimeout(() => setCopiedAll(false), 1600);
      } else {
        setCopiedAll(false);
        setCopiedId(marker);
        copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600);
      }
    } catch {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
    }
  };
  const handleCopyTranscript = () => {
    const lines = filteredMessages.map(
      (m) => `[${m.timestamp}] [${m.direction.toUpperCase()}] (${m.sizeBytes}B) ${m.payload}`
    );
    void copyText(lines.join("\n"), "all");
  };
  const handleExportTranscript = (format) => {
    if (filteredMessages.length === 0) return;
    const content = format === "markdown" ? exportWsTranscriptAsMarkdown(ws, filteredMessages) : exportWsTranscriptAsJson(ws, filteredMessages);
    const filename = buildWsTranscriptFilename(ws.redactedUrl || urlInput || "websocket", format);
    const mime = format === "markdown" ? "text/markdown;charset=utf-8" : "application/json;charset=utf-8";
    triggerFileDownload(content, filename, mime);
  };
  const focusSiblingTab = (e, nextIdx) => {
    const tabs = e.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
    tabs?.[nextIdx]?.focus();
  };
  const handleFilterKeyDown = (e, idx) => {
    let nextIdx = null;
    if (e.key === "ArrowRight") {
      nextIdx = (idx + 1) % DIRECTION_FILTERS.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + DIRECTION_FILTERS.length) % DIRECTION_FILTERS.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = DIRECTION_FILTERS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setFilter(DIRECTION_FILTERS[nextIdx]);
      focusSiblingTab(e, nextIdx);
    }
  };
  const handlePayloadModeKeyDown = (e, idx) => {
    let nextIdx = null;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      nextIdx = (idx + 1) % PAYLOAD_MODES.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = PAYLOAD_MODES.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setPayloadMode(PAYLOAD_MODES[nextIdx]);
      setJsonError(null);
      focusSiblingTab(e, nextIdx);
    }
  };
  const statusTone2 = ws.status === "connected" ? "ok" : ws.status === "error" ? "err" : ws.status === "connecting" || ws.status === "reconnecting" ? "warn" : "idle";
  const statusLabel = ws.status === "connected" ? t("wsStatusConnected") : ws.status === "connecting" ? t("wsStatusConnecting") : ws.status === "reconnecting" ? `${t("wsStatusReconnecting")} (${ws.reconnectAttempt ?? 1}/${ws.reconnect?.maxAttempts ?? 5})` : ws.status === "error" ? t("wsStatusError") : t("wsStatusDisconnected");
  const filterLabel = (dir) => {
    if (dir === "sent") return t("wsFilterSent");
    if (dir === "received") return t("wsFilterReceived");
    if (dir === "system") return t("wsFilterSystem");
    return t("wsFilterAll");
  };
  return /* @__PURE__ */ jsxs6("div", { className: "as-ws-shell", children: [
    /* @__PURE__ */ jsxs6("div", { className: "as-ws-saved-bar", children: [
      /* @__PURE__ */ jsxs6(
        "select",
        {
          className: "as-ws-select",
          "aria-label": t("wsSavedSessionsLabel"),
          value: selectedSessionKey,
          disabled: isActiveSocket,
          onChange: (e) => handleLoadSession(e.target.value),
          children: [
            /* @__PURE__ */ jsx6("option", { value: "", children: t("wsSavedSessionsNone") }),
            savedSessionOptions.map((opt) => /* @__PURE__ */ jsxs6("option", { value: opt.compositeKey, children: [
              opt.collectionName,
              " / ",
              opt.session.name
            ] }, opt.compositeKey))
          ]
        }
      ),
      selectedSavedOption && /* @__PURE__ */ jsx6(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          disabled: isActiveSocket || savingSession,
          onClick: () => void handleDeleteSelectedSession(),
          "aria-label": t("wsDeleteSession"),
          title: t("wsDeleteSession"),
          children: /* @__PURE__ */ jsx6(Trash, { size: 11, "aria-hidden": "true" })
        }
      ),
      /* @__PURE__ */ jsxs6(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          "aria-expanded": savePanelOpen,
          onClick: () => {
            setSavePanelOpen((v) => !v);
            if (!saveName.trim()) {
              setSaveName(
                selectedSavedOption?.session.name || urlInput.trim().replace(/^wss?:\/\//iu, "").slice(0, 32) || ""
              );
            }
          },
          children: [
            /* @__PURE__ */ jsx6(BookmarkPlus, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6("span", { children: t("wsSaveSessionBtn") })
          ]
        }
      )
    ] }),
    savePanelOpen && /* @__PURE__ */ jsxs6("div", { className: "as-ws-save-panel", children: [
      /* @__PURE__ */ jsx6(
        Input,
        {
          value: saveName,
          onChange: (e) => setSaveName(e.target.value),
          placeholder: t("wsSessionNamePlaceholder"),
          "aria-label": t("wsSessionNamePlaceholder"),
          className: "h-7 flex-1 text-xs",
          onKeyDown: (e) => {
            if (e.key === "Enter" && urlInput.trim()) {
              e.preventDefault();
              void handleSaveSession();
            }
          }
        }
      ),
      store.collections.length > 0 && /* @__PURE__ */ jsx6(
        "select",
        {
          className: "as-ws-select as-ws-select--compact",
          "aria-label": t("wsTargetCollectionLabel"),
          value: saveCollectionId,
          onChange: (e) => setSaveCollectionId(e.target.value),
          children: store.collections.map((c) => /* @__PURE__ */ jsx6("option", { value: c.id, children: c.name }, c.id))
        }
      ),
      /* @__PURE__ */ jsxs6(
        Button,
        {
          type: "button",
          variant: "default",
          size: "xs",
          disabled: savingSession || !urlInput.trim(),
          onClick: () => void handleSaveSession(),
          children: [
            /* @__PURE__ */ jsx6(Check, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6("span", { children: t("wsConfirmSaveSession") })
          ]
        }
      ),
      /* @__PURE__ */ jsx6(
        "button",
        {
          type: "button",
          className: "as-tryit-del-btn",
          "aria-label": t("close"),
          onClick: () => setSavePanelOpen(false),
          children: /* @__PURE__ */ jsx6(X, { size: 12, "aria-hidden": "true" })
        }
      )
    ] }),
    /* @__PURE__ */ jsxs6("div", { className: "as-ws-connect-row", children: [
      /* @__PURE__ */ jsxs6("span", { className: "as-ws-status-pill", "data-tone": statusTone2, role: "status", "aria-live": "polite", children: [
        /* @__PURE__ */ jsx6("span", { className: "as-ws-status-dot", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx6("span", { className: "as-tabular", children: statusLabel })
      ] }),
      /* @__PURE__ */ jsx6(
        Input,
        {
          value: urlInput,
          onChange: (e) => setUrlInput(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter" && !isActiveSocket && urlInput.trim()) {
              e.preventDefault();
              void handleConnect();
            }
          },
          placeholder: t("wsUrlPlaceholder"),
          "aria-label": t("wsUrlLabel"),
          spellCheck: false,
          disabled: isActiveSocket,
          className: "h-8 flex-1 font-mono text-xs"
        }
      ),
      isActiveSocket ? /* @__PURE__ */ jsxs6(
        Button,
        {
          type: "button",
          variant: "destructive",
          size: "xs",
          disabled: busy,
          onClick: () => void handleDisconnect(),
          children: [
            /* @__PURE__ */ jsx6(Plug, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6("span", { children: isReconnecting ? t("wsCancelReconnect") : t("wsDisconnect") })
          ]
        }
      ) : /* @__PURE__ */ jsxs6(
        Button,
        {
          type: "button",
          variant: "default",
          size: "xs",
          disabled: busy || !urlInput.trim(),
          onClick: () => void handleConnect(),
          children: [
            /* @__PURE__ */ jsx6(PlugZap, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6("span", { children: t("wsConnect") })
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsxs6("div", { className: "as-ws-options-bar", children: [
      /* @__PURE__ */ jsxs6(
        "button",
        {
          type: "button",
          className: "as-ws-toggle-btn",
          "aria-expanded": optionsOpen,
          onClick: () => setOptionsOpen((v) => !v),
          children: [
            optionsOpen ? /* @__PURE__ */ jsx6(ChevronDown, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx6(ChevronRight, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx6("span", { children: t("wsOptionsTitle") }),
            activeOptionsCount > 0 && /* @__PURE__ */ jsx6("span", { className: "as-ws-count-chip", children: activeOptionsCount })
          ]
        }
      ),
      /* @__PURE__ */ jsxs6("div", { className: "as-ws-telemetry", children: [
        ws.protocol && /* @__PURE__ */ jsxs6("span", { className: "as-ws-proto-badge", children: [
          t("wsSubprotocolLabel"),
          ": ",
          ws.protocol
        ] }),
        ws.heartbeat?.enabled && /* @__PURE__ */ jsxs6("span", { className: "as-ws-metric-chip", children: [
          /* @__PURE__ */ jsx6(Activity, { size: 10, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx6("span", { children: ws.heartbeat.mode === "ping" ? `Ping ${ws.pingsSent ?? 0}/${ws.pongsReceived ?? 0}` : `HB ${ws.pingsSent ?? 0}` }),
          typeof ws.lastRttMs === "number" && /* @__PURE__ */ jsxs6("span", { className: "as-ws-rtt-badge", children: [
            ws.lastRttMs,
            " ms"
          ] })
        ] }),
        ws.reconnect?.enabled && /* @__PURE__ */ jsxs6("span", { className: "as-ws-metric-chip", children: [
          /* @__PURE__ */ jsx6(RefreshCw, { size: 10, "aria-hidden": "true" }),
          /* @__PURE__ */ jsxs6("span", { children: [
            ws.reconnectAttempt ?? 0,
            "/",
            ws.reconnect.maxAttempts
          ] })
        ] })
      ] })
    ] }),
    optionsOpen && /* @__PURE__ */ jsxs6("div", { className: "as-ws-options-panel", children: [
      /* @__PURE__ */ jsxs6("div", { className: "as-ws-proto-row", children: [
        /* @__PURE__ */ jsx6("span", { className: "as-ws-field-label", children: t("wsSubprotocols") }),
        /* @__PURE__ */ jsx6(
          Input,
          {
            "aria-label": t("wsSubprotocols"),
            value: protocolsInput,
            onChange: (e) => setProtocolsInput(e.target.value),
            placeholder: "graphql-transport-ws, json",
            spellCheck: false,
            disabled: isActiveSocket,
            className: "h-7 flex-1 font-mono text-xs"
          }
        )
      ] }),
      /* @__PURE__ */ jsxs6("div", { className: "as-ws-policy-section", children: [
        /* @__PURE__ */ jsxs6("div", { className: "as-ws-policy-row", children: [
          /* @__PURE__ */ jsxs6("label", { className: "as-ws-checkbox-label", children: [
            /* @__PURE__ */ jsx6(
              "input",
              {
                type: "checkbox",
                checked: heartbeat.enabled,
                disabled: isActiveSocket,
                onChange: (e) => setHeartbeat((prev) => ({ ...prev, enabled: e.target.checked }))
              }
            ),
            /* @__PURE__ */ jsx6("span", { children: t("wsHeartbeatEnable") })
          ] }),
          heartbeat.enabled && /* @__PURE__ */ jsxs6("div", { className: "as-ws-policy-controls", children: [
            /* @__PURE__ */ jsxs6(
              "select",
              {
                className: "as-ws-select as-ws-select--compact",
                "aria-label": t("wsHeartbeatModeLabel"),
                value: heartbeat.mode,
                disabled: isActiveSocket,
                onChange: (e) => setHeartbeat((prev) => ({
                  ...prev,
                  mode: e.target.value === "payload" ? "payload" : "ping"
                })),
                children: [
                  /* @__PURE__ */ jsx6("option", { value: "ping", children: t("wsHeartbeatModePing") }),
                  /* @__PURE__ */ jsx6("option", { value: "payload", children: t("wsHeartbeatModePayload") })
                ]
              }
            ),
            /* @__PURE__ */ jsxs6("label", { className: "as-ws-num-field", children: [
              /* @__PURE__ */ jsx6("span", { children: t("wsHeartbeatIntervalMs") }),
              /* @__PURE__ */ jsx6(
                "input",
                {
                  type: "number",
                  min: 100,
                  max: 3e5,
                  step: 1e3,
                  disabled: isActiveSocket,
                  value: heartbeat.intervalMs,
                  onChange: (e) => setHeartbeat((prev) => ({
                    ...prev,
                    intervalMs: parsePositiveInt(e.target.value, prev.intervalMs)
                  })),
                  className: "as-ws-num-input"
                }
              )
            ] })
          ] })
        ] }),
        heartbeat.enabled && heartbeat.mode === "payload" && /* @__PURE__ */ jsx6(
          Input,
          {
            value: heartbeat.payload ?? "",
            onChange: (e) => setHeartbeat((prev) => ({ ...prev, payload: e.target.value })),
            placeholder: t("wsHeartbeatPayloadPlaceholder"),
            "aria-label": t("wsHeartbeatModePayload"),
            spellCheck: false,
            disabled: isActiveSocket,
            className: "h-7 font-mono text-xs"
          }
        )
      ] }),
      /* @__PURE__ */ jsx6("div", { className: "as-ws-policy-section", children: /* @__PURE__ */ jsxs6("div", { className: "as-ws-policy-row", children: [
        /* @__PURE__ */ jsxs6("label", { className: "as-ws-checkbox-label", children: [
          /* @__PURE__ */ jsx6(
            "input",
            {
              type: "checkbox",
              checked: reconnect.enabled,
              disabled: isActiveSocket,
              onChange: (e) => setReconnect((prev) => ({ ...prev, enabled: e.target.checked }))
            }
          ),
          /* @__PURE__ */ jsx6("span", { children: t("wsReconnectEnable") })
        ] }),
        reconnect.enabled && /* @__PURE__ */ jsxs6("div", { className: "as-ws-policy-controls", children: [
          /* @__PURE__ */ jsxs6("label", { className: "as-ws-num-field", children: [
            /* @__PURE__ */ jsx6("span", { children: t("wsReconnectMaxAttempts") }),
            /* @__PURE__ */ jsx6(
              "input",
              {
                type: "number",
                min: 1,
                max: 20,
                disabled: isActiveSocket,
                value: reconnect.maxAttempts,
                onChange: (e) => setReconnect((prev) => ({
                  ...prev,
                  maxAttempts: parsePositiveInt(e.target.value, prev.maxAttempts)
                })),
                className: "as-ws-num-input as-ws-num-input--sm"
              }
            )
          ] }),
          /* @__PURE__ */ jsxs6("label", { className: "as-ws-num-field", children: [
            /* @__PURE__ */ jsx6("span", { children: t("wsReconnectInitialDelayMs") }),
            /* @__PURE__ */ jsx6(
              "input",
              {
                type: "number",
                min: 50,
                max: 6e4,
                step: 500,
                disabled: isActiveSocket,
                value: reconnect.initialDelayMs,
                onChange: (e) => setReconnect((prev) => ({
                  ...prev,
                  initialDelayMs: parsePositiveInt(e.target.value, prev.initialDelayMs)
                })),
                className: "as-ws-num-input"
              }
            )
          ] }),
          /* @__PURE__ */ jsxs6("label", { className: "as-ws-num-field", children: [
            /* @__PURE__ */ jsx6("span", { children: t("wsReconnectMaxDelayMs") }),
            /* @__PURE__ */ jsx6(
              "input",
              {
                type: "number",
                min: 50,
                max: 6e4,
                step: 1e3,
                disabled: isActiveSocket,
                value: reconnect.maxDelayMs,
                onChange: (e) => setReconnect((prev) => ({
                  ...prev,
                  maxDelayMs: parsePositiveInt(e.target.value, prev.maxDelayMs)
                })),
                className: "as-ws-num-input"
              }
            )
          ] })
        ] })
      ] }) }),
      /* @__PURE__ */ jsxs6("div", { className: "as-kv-grid", children: [
        headers.map((row) => /* @__PURE__ */ jsxs6("div", { className: "as-kv-row", children: [
          /* @__PURE__ */ jsx6(
            "input",
            {
              type: "checkbox",
              checked: row.enabled,
              disabled: isActiveSocket,
              "aria-label": t("tryItEnableRow"),
              onChange: (e) => setHeaders(
                (prev) => prev.map((r) => r.id === row.id ? { ...r, enabled: e.target.checked } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx6(
            Input,
            {
              value: row.key,
              placeholder: "Authorization",
              spellCheck: false,
              disabled: isActiveSocket,
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => setHeaders(
                (prev) => prev.map((r) => r.id === row.id ? { ...r, key: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx6(
            Input,
            {
              value: row.value,
              placeholder: "Bearer {{token}}",
              spellCheck: false,
              disabled: isActiveSocket,
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => setHeaders(
                (prev) => prev.map((r) => r.id === row.id ? { ...r, value: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx6(
            "button",
            {
              type: "button",
              className: "as-tryit-del-btn",
              disabled: isActiveSocket,
              "aria-label": t("tryItRemoveRow"),
              onClick: () => setHeaders((prev) => prev.filter((r) => r.id !== row.id)),
              children: /* @__PURE__ */ jsx6(X, { size: 12, "aria-hidden": "true" })
            }
          )
        ] }, row.id)),
        /* @__PURE__ */ jsx6("div", { children: /* @__PURE__ */ jsxs6(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            disabled: isActiveSocket,
            onClick: () => setHeaders((prev) => [...prev, makeHeaderRow()]),
            children: [
              /* @__PURE__ */ jsx6(Plus, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx6("span", { children: t("tryItAddHeader") })
            ]
          }
        ) })
      ] })
    ] }),
    ws.lastError && /* @__PURE__ */ jsxs6("div", { className: "as-ws-error-banner", role: "alert", children: [
      /* @__PURE__ */ jsx6(Info, { size: 13, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx6("span", { children: ws.lastError })
    ] }),
    /* @__PURE__ */ jsxs6("div", { className: "as-ws-composer", children: [
      /* @__PURE__ */ jsxs6("div", { className: "as-ws-composer-head", children: [
        /* @__PURE__ */ jsx6("div", { className: "as-ws-mode-tabs", role: "tablist", "aria-label": t("wsPayloadFormat"), children: PAYLOAD_MODES.map((mode, idx) => /* @__PURE__ */ jsx6(
          "button",
          {
            type: "button",
            role: "tab",
            "aria-selected": payloadMode === mode,
            tabIndex: payloadMode === mode ? 0 : -1,
            className: "as-doc-mini-seg-btn",
            "data-active": payloadMode === mode,
            onKeyDown: (e) => handlePayloadModeKeyDown(e, idx),
            onClick: () => {
              setPayloadMode(mode);
              setJsonError(null);
            },
            children: mode.toUpperCase()
          },
          mode
        )) }),
        /* @__PURE__ */ jsxs6("div", { className: "as-ws-composer-actions", children: [
          payloadMode === "json" && /* @__PURE__ */ jsxs6(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              onClick: handleFormatJson,
              title: t("wsFormatJson"),
              children: [
                /* @__PURE__ */ jsx6(Sparkles, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx6("span", { children: t("wsFormatJson") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs6(
            Button,
            {
              type: "button",
              variant: "default",
              size: "xs",
              disabled: !isConnected || !messageInput.trim(),
              onClick: () => void handleSend(),
              children: [
                /* @__PURE__ */ jsx6(Send, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx6("span", { children: t("wsSend") })
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsx6(
        "textarea",
        {
          className: "as-textarea as-ws-textarea",
          spellCheck: false,
          "aria-label": t("wsMessageInputLabel"),
          placeholder: payloadMode === "json" ? '{\n  "type": "ping"\n}' : t("wsMessagePlaceholder"),
          value: messageInput,
          onChange: (e) => {
            setMessageInput(e.target.value);
            if (jsonError2) setJsonError(null);
          },
          onKeyDown: (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && isConnected && messageInput.trim()) {
              e.preventDefault();
              void handleSend();
            }
          }
        }
      ),
      jsonError2 && /* @__PURE__ */ jsx6("div", { className: "as-ws-inline-error", role: "alert", children: jsonError2 })
    ] }),
    /* @__PURE__ */ jsxs6("div", { className: "as-ws-timeline-wrap", children: [
      /* @__PURE__ */ jsxs6("div", { className: "as-ws-timeline-head", children: [
        /* @__PURE__ */ jsx6(
          "div",
          {
            className: "as-ws-filter-tabs",
            role: "tablist",
            "aria-label": t("wsTimelineFilterLabel"),
            children: DIRECTION_FILTERS.map((dir, idx) => /* @__PURE__ */ jsxs6(
              "button",
              {
                id: `as-ws-filter-tab-${dir}`,
                type: "button",
                role: "tab",
                "aria-selected": filter === dir,
                "aria-controls": "as-ws-timeline-panel",
                tabIndex: filter === dir ? 0 : -1,
                className: "as-doc-mini-seg-btn",
                "data-active": filter === dir,
                onKeyDown: (e) => handleFilterKeyDown(e, idx),
                onClick: () => setFilter(dir),
                children: [
                  /* @__PURE__ */ jsx6("span", { children: filterLabel(dir) }),
                  /* @__PURE__ */ jsx6("span", { className: "as-ws-tab-count", children: counts[dir] })
                ]
              },
              dir
            ))
          }
        ),
        /* @__PURE__ */ jsxs6("div", { className: "as-ws-timeline-actions", children: [
          /* @__PURE__ */ jsxs6(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: filteredMessages.length === 0,
              onClick: handleCopyTranscript,
              title: t("wsCopyTranscript"),
              children: [
                copiedAll ? /* @__PURE__ */ jsx6(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx6(Copy, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx6("span", { children: t("wsCopyTranscript") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs6(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: filteredMessages.length === 0,
              onClick: () => handleExportTranscript("markdown"),
              title: t("wsExportMd"),
              children: [
                /* @__PURE__ */ jsx6(Download, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx6("span", { children: t("wsExportMd") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs6(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: filteredMessages.length === 0,
              onClick: () => handleExportTranscript("json"),
              title: t("wsExportJson"),
              children: [
                /* @__PURE__ */ jsx6(Download, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx6("span", { children: t("wsExportJson") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs6(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: ws.messages.length === 0,
              onClick: () => void actions.wsClear(),
              title: t("wsClearLog"),
              children: [
                /* @__PURE__ */ jsx6(Trash, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx6("span", { children: t("wsClearLog") })
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs6("div", { className: "as-ws-search-row", children: [
        /* @__PURE__ */ jsx6(Search, { size: 12, className: "as-ws-search-icon", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx6(
          "input",
          {
            type: "text",
            className: "as-ws-search-input",
            value: searchQuery,
            onChange: (e) => setSearchQuery(e.target.value),
            placeholder: t("wsSearchPlaceholder"),
            "aria-label": t("wsSearchPlaceholder"),
            spellCheck: false
          }
        ),
        searchQuery && /* @__PURE__ */ jsx6(
          "button",
          {
            type: "button",
            className: "as-ws-search-clear",
            "aria-label": t("clearSearch"),
            onClick: () => setSearchQuery(""),
            children: /* @__PURE__ */ jsx6(X, { size: 11, "aria-hidden": "true" })
          }
        )
      ] }),
      /* @__PURE__ */ jsxs6(
        "div",
        {
          id: "as-ws-timeline-panel",
          role: "tabpanel",
          "aria-labelledby": `as-ws-filter-tab-${filter}`,
          className: "as-ws-timeline-list",
          children: [
            ws.messages.length === 0 ? /* @__PURE__ */ jsx6("div", { className: "as-ws-empty", children: t("wsEmptyMessages") }) : filteredMessages.length === 0 ? /* @__PURE__ */ jsxs6("div", { className: "as-ws-empty", children: [
              /* @__PURE__ */ jsx6("span", { children: t("wsEmptyFiltered") }),
              /* @__PURE__ */ jsx6(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  onClick: () => {
                    setFilter("all");
                    setSearchQuery("");
                  },
                  children: t("clearSearch")
                }
              )
            ] }) : filteredMessages.map((frame) => /* @__PURE__ */ jsxs6(
              "div",
              {
                className: "as-ws-frame-row",
                "data-direction": frame.direction,
                children: [
                  /* @__PURE__ */ jsxs6("div", { className: "as-ws-frame-meta", children: [
                    /* @__PURE__ */ jsxs6("span", { className: "as-ws-dir-badge", "data-direction": frame.direction, children: [
                      frame.direction === "sent" ? /* @__PURE__ */ jsx6(ArrowUpRight, { size: 11, "aria-hidden": "true" }) : frame.direction === "received" ? /* @__PURE__ */ jsx6(ArrowDownLeft, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx6(Info, { size: 11, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx6("span", { children: filterLabel(frame.direction) })
                    ] }),
                    /* @__PURE__ */ jsx6("span", { className: "as-ws-meta-num", children: formatTimeMs(frame.timestamp) }),
                    /* @__PURE__ */ jsx6("span", { className: "as-ws-meta-num", children: formatBytes2(frame.sizeBytes) }),
                    /* @__PURE__ */ jsx6(
                      "button",
                      {
                        type: "button",
                        className: "as-ws-frame-copy",
                        "aria-label": t("wsCopyFrame"),
                        onClick: () => void copyText(frame.payload, frame.id),
                        children: copiedId === frame.id ? /* @__PURE__ */ jsx6(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx6(Copy, { size: 11, "aria-hidden": "true" })
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsx6("pre", { className: "as-ws-frame-body", children: tryPrettyJson(frame.payload) })
                ]
              },
              frame.id
            )),
            /* @__PURE__ */ jsx6("div", { ref: listEndRef })
          ]
        }
      )
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/components/Modals.tsx
import { Fragment as Fragment3, jsx as jsx7, jsxs as jsxs7 } from "react/jsx-runtime";
function StudioModals({ store, actions, sdk, ui, t }) {
  const { Button, Input, Badge } = ui;
  const [importText, setImportText] = useState6("");
  const [importUrl, setImportUrl] = useState6("");
  const [importBusy, setImportBusy] = useState6(false);
  const [importUrlBusy, setImportUrlBusy] = useState6(false);
  const [importPreview, setImportPreview] = useState6(null);
  const [diffFilter, setDiffFilter] = useState6("all");
  const [selectedDiffKeys, setSelectedDiffKeys] = useState6(() => /* @__PURE__ */ new Set());
  const [hubQuery, setHubQuery] = useState6("");
  const [hubCategory, setHubCategory] = useState6("all");
  const [hubImportingId, setHubImportingId] = useState6(null);
  const [exportFormat, setExportFormat] = useState6("openapi");
  const [exportCopied, setExportCopied] = useState6(false);
  const exportCopyTimerRef = useRef5(null);
  const previewReqIdRef = useRef5(0);
  const [selectedEnvId, setSelectedEnvId] = useState6(
    store.activeEnvId ?? store.environments[0]?.id ?? ""
  );
  const [newEnvName, setNewEnvName] = useState6("");
  const [secretDrafts, setSecretDrafts] = useState6({});
  const [envImportOpen, setEnvImportOpen] = useState6(false);
  const [envImportText, setEnvImportText] = useState6("");
  const [envImportBusy, setEnvImportBusy] = useState6(false);
  const [mockPort, setMockPort] = useState6("");
  const [scalarSpecPath, setScalarSpecPath] = useState6("openapi.yaml");
  const [apifoxBaseUrl, setApifoxBaseUrl] = useState6(store.apifox.baseUrl || "https://api.apifox.com");
  const [apifoxProjectId, setApifoxProjectId] = useState6(store.apifox.projectId || "");
  const [apifoxBranchId, setApifoxBranchId] = useState6(store.apifox.branchId || "");
  const [apifoxFolderId, setApifoxFolderId] = useState6(store.apifox.folderId || "");
  const [apifoxTokenInput, setApifoxTokenInput] = useState6("");
  const [syncBusy, setSyncBusy] = useState6(false);
  const modalRef = useRef5(null);
  const previousFocusRef = useRef5(null);
  useEffect5(() => {
    if (!store.activeModal) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
      return;
    }
    if (!previousFocusRef.current && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    modalRef.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        actions.setActiveModal(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [store.activeModal, actions]);
  useEffect5(() => {
    if (!store.activeModal) return;
    if (store.activeModal === "env") {
      setSelectedEnvId(store.activeEnvId ?? store.environments[0]?.id ?? "");
      setEnvImportOpen(false);
      setEnvImportText("");
      setEnvImportBusy(false);
      setSecretDrafts({});
    } else if (store.activeModal === "settings") {
      setApifoxBaseUrl(store.apifox.baseUrl || "https://api.apifox.com");
      setApifoxProjectId(store.apifox.projectId || "");
      setApifoxBranchId(store.apifox.branchId || "");
      setApifoxFolderId(store.apifox.folderId || "");
      setApifoxTokenInput("");
    }
  }, [store.activeModal, store.projectId, store.activeEnvId, store.environments, store.apifox]);
  useEffect5(() => {
    if (store.activeModal === "import-hub") {
      setHubQuery("");
      setHubCategory("all");
      setHubImportingId(null);
    } else if (store.activeModal === "import-spec" || store.activeModal === "import-curl") {
      previewReqIdRef.current += 1;
      setImportText("");
      setImportUrl("");
      setImportUrlBusy(false);
      setImportBusy(false);
      setImportPreview(null);
      setDiffFilter("all");
      setSelectedDiffKeys(/* @__PURE__ */ new Set());
    } else if (!store.activeModal) {
      previewReqIdRef.current += 1;
    } else if (store.activeModal === "export-collection") {
      if (exportCopyTimerRef.current) {
        clearTimeout(exportCopyTimerRef.current);
        exportCopyTimerRef.current = null;
      }
      setExportFormat("openapi");
      setExportCopied(false);
    }
  }, [store.activeModal, store.projectId, store.exportCollectionId]);
  useEffect5(() => {
    return () => {
      if (exportCopyTimerRef.current) {
        clearTimeout(exportCopyTimerRef.current);
      }
    };
  }, []);
  const exportCollectionTarget = useMemo7(
    () => store.activeModal === "export-collection" && store.exportCollectionId ? store.collections.find((c) => c.id === store.exportCollectionId) ?? null : null,
    [store.activeModal, store.exportCollectionId, store.collections]
  );
  const exportedCollectionJson = useMemo7(() => {
    if (!exportCollectionTarget) return "";
    return exportFormat === "openapi" ? exportCollectionAsOpenApiJson(exportCollectionTarget) : exportCollectionAsPostmanJson(exportCollectionTarget);
  }, [exportCollectionTarget, exportFormat]);
  if (!store.activeModal) return null;
  if (store.activeModal === "cookies") {
    return /* @__PURE__ */ jsx7(
      CookieManagerModal,
      {
        cookies: store.cookies,
        actions,
        ui,
        t,
        onClose: () => actions.setActiveModal(null)
      }
    );
  }
  const close = () => actions.setActiveModal(null);
  const renderModalShell = (title, children, wide = false) => /* @__PURE__ */ jsx7("div", { className: "as-modal-backdrop", onClick: close, children: /* @__PURE__ */ jsxs7(
    "div",
    {
      ref: modalRef,
      tabIndex: -1,
      className: wide ? "as-modal as-modal--wide" : "as-modal",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": title,
      onClick: (e) => e.stopPropagation(),
      children: [
        /* @__PURE__ */ jsxs7("div", { className: "as-modal-header", children: [
          /* @__PURE__ */ jsx7("span", { children: title }),
          /* @__PURE__ */ jsx7("button", { type: "button", className: "as-icon-btn", onClick: close, "aria-label": t("close"), children: /* @__PURE__ */ jsx7(X, { size: 13 }) })
        ] }),
        /* @__PURE__ */ jsx7("div", { className: "as-modal-body", children })
      ]
    }
  ) });
  if (store.activeModal === "env") {
    const currentEnv = store.environments.find((e) => e.id === selectedEnvId) ?? store.environments[0] ?? null;
    const updateEnv = (envId, updater) => {
      const next = store.environments.map((e) => e.id === envId ? updater(e) : e);
      void actions.saveEnvironments(next, store.activeEnvId);
    };
    const handleAddEnv = () => {
      const name = newEnvName.trim();
      if (!name) return;
      const env = {
        id: `env-${Date.now().toString(36)}`,
        name,
        baseUrl: "http://127.0.0.1:3000",
        variables: [
          {
            id: `var-base-${Date.now().toString(36)}`,
            key: "baseUrl",
            value: "http://127.0.0.1:3000",
            secret: false,
            enabled: true
          }
        ],
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      setNewEnvName("");
      setSelectedEnvId(env.id);
      void actions.saveEnvironments([...store.environments, env], env.id);
    };
    const handleDuplicateEnv = () => {
      if (!currentEnv) return;
      const now = Date.now().toString(36);
      const copy = {
        ...currentEnv,
        id: `env-${now}`,
        name: `${currentEnv.name} Copy`,
        variables: currentEnv.variables.map((v, idx) => ({
          ...v,
          id: `var-${now}-${idx}`,
          value: v.secret ? "" : v.value,
          hasSecret: false
        })),
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      setSelectedEnvId(copy.id);
      void actions.saveEnvironments([...store.environments, copy], copy.id);
    };
    const handleDeleteEnv = async () => {
      if (!currentEnv || store.environments.length <= 1) return;
      for (const v of currentEnv.variables) {
        if (v.secret && v.key.trim()) {
          await actions.deleteEnvSecret(currentEnv.id, v.key.trim()).catch(() => void 0);
        }
      }
      const next = store.environments.filter((e) => e.id !== currentEnv.id);
      const nextActive = store.activeEnvId === currentEnv.id ? next[0]?.id ?? null : store.activeEnvId;
      setSelectedEnvId(next[0]?.id ?? "");
      await actions.saveEnvironments(next, nextActive);
    };
    const handleExportEnv = (format) => {
      if (!currentEnv || typeof document === "undefined" || typeof URL === "undefined") return;
      const content = format === "dotenv" ? exportEnvironmentAsDotEnv(currentEnv) : exportEnvironmentAsPostmanJson(currentEnv);
      const filename = buildEnvironmentDownloadFilename(currentEnv.name, format);
      const mime = format === "dotenv" ? "text/plain;charset=utf-8" : "application/json;charset=utf-8";
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      sdk.ui.toast({ message: `${t("envExported")} (${filename})`, tone: "success", durationMs: 2200 });
    };
    const handleImportEnvMerge = async () => {
      if (!currentEnv || !envImportText.trim() || envImportBusy) return;
      setEnvImportBusy(true);
      try {
        const parsed = parseEnvironmentImport(envImportText);
        const now = Date.now().toString(36);
        const existingByKey = new Map(
          currentEnv.variables.map((v) => [v.key.trim().toLowerCase(), v])
        );
        const mergedVars = [...currentEnv.variables];
        const secretsToStore = [];
        parsed.variables.forEach((incoming, idx) => {
          const normKey = incoming.key.trim().toLowerCase();
          const prev = existingByKey.get(normKey);
          const isSecret = incoming.secret || Boolean(prev?.secret);
          if (isSecret && incoming.value) {
            secretsToStore.push({ key: incoming.key, value: incoming.value });
          }
          if (prev) {
            const targetIdx = mergedVars.findIndex((v) => v.id === prev.id);
            if (targetIdx >= 0) {
              mergedVars[targetIdx] = {
                ...prev,
                key: incoming.key,
                value: isSecret ? "" : incoming.value,
                secret: isSecret,
                hasSecret: isSecret ? Boolean(incoming.value) || prev.hasSecret : false,
                enabled: incoming.enabled
              };
            }
          } else {
            const created = {
              id: `var-imp-${now}-${idx}`,
              key: incoming.key,
              value: isSecret ? "" : incoming.value,
              secret: isSecret,
              hasSecret: isSecret ? Boolean(incoming.value) : false,
              enabled: incoming.enabled
            };
            mergedVars.push(created);
            existingByKey.set(normKey, created);
          }
        });
        const nextEnvs = store.environments.map(
          (e) => e.id === currentEnv.id ? { ...e, variables: mergedVars, updatedAt: (/* @__PURE__ */ new Date()).toISOString() } : e
        );
        await actions.saveEnvironments(nextEnvs, store.activeEnvId);
        for (const sec of secretsToStore) {
          await actions.setEnvSecret(currentEnv.id, sec.key, sec.value);
        }
        setEnvImportText("");
        setEnvImportOpen(false);
        sdk.ui.toast({
          message: `${t("envImportSuccess")} (${parsed.variables.length})`,
          tone: "success",
          durationMs: 2400
        });
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: "error"
        });
      } finally {
        setEnvImportBusy(false);
      }
    };
    return renderModalShell(
      t("envModalTitle"),
      /* @__PURE__ */ jsxs7(Fragment3, { children: [
        /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }, children: [
          store.environments.map((env) => /* @__PURE__ */ jsx7(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              "data-active": currentEnv?.id === env.id,
              onClick: () => setSelectedEnvId(env.id),
              children: /* @__PURE__ */ jsx7("span", { children: env.name })
            },
            env.id
          )),
          /* @__PURE__ */ jsx7(
            Input,
            {
              value: newEnvName,
              placeholder: t("envNamePlaceholder"),
              spellCheck: false,
              className: "h-7 w-32 text-xs",
              onChange: (e) => setNewEnvName(e.target.value),
              onKeyDown: (e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddEnv();
                }
              }
            }
          ),
          /* @__PURE__ */ jsxs7(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "xs",
              disabled: !newEnvName.trim(),
              onClick: handleAddEnv,
              children: [
                /* @__PURE__ */ jsx7(Plus, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx7("span", { children: t("addEnv") })
              ]
            }
          )
        ] }),
        currentEnv && /* @__PURE__ */ jsxs7("div", { style: { display: "flex", flexDirection: "column", gap: 8 }, children: [
          /* @__PURE__ */ jsxs7("div", { className: "as-env-toolbar", children: [
            /* @__PURE__ */ jsxs7("div", { className: "as-env-toolbar-group", children: [
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: () => setEnvImportOpen((prev) => !prev),
                  children: [
                    /* @__PURE__ */ jsx7(Upload, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx7("span", { children: t("envImportToggle") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: () => handleExportEnv("dotenv"),
                  children: [
                    /* @__PURE__ */ jsx7(Download, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx7("span", { children: t("envExportDotEnv") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: () => handleExportEnv("postman"),
                  children: [
                    /* @__PURE__ */ jsx7(Download, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx7("span", { children: t("envExportPostman") })
                  ]
                }
              )
            ] }),
            /* @__PURE__ */ jsxs7("div", { className: "as-env-toolbar-group", children: [
              /* @__PURE__ */ jsxs7(Button, { type: "button", variant: "outline", size: "xs", onClick: handleDuplicateEnv, children: [
                /* @__PURE__ */ jsx7(Copy, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx7("span", { children: t("envDuplicate") })
              ] }),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  disabled: store.environments.length <= 1,
                  onClick: () => void handleDeleteEnv(),
                  children: [
                    /* @__PURE__ */ jsx7(Trash, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx7("span", { children: t("envDelete") })
                  ]
                }
              )
            ] })
          ] }),
          envImportOpen && /* @__PURE__ */ jsxs7("div", { className: "as-env-import-box", children: [
            /* @__PURE__ */ jsx7(
              "textarea",
              {
                className: "as-textarea",
                rows: 5,
                spellCheck: false,
                value: envImportText,
                placeholder: t("envImportPlaceholder"),
                onChange: (e) => setEnvImportText(e.target.value)
              }
            ),
            /* @__PURE__ */ jsxs7("div", { style: { display: "flex", justifyContent: "flex-end", gap: 6 }, children: [
              /* @__PURE__ */ jsx7(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: () => {
                    setEnvImportOpen(false);
                    setEnvImportText("");
                  },
                  children: t("close")
                }
              ),
              /* @__PURE__ */ jsx7(
                Button,
                {
                  type: "button",
                  variant: "default",
                  size: "xs",
                  disabled: envImportBusy || !envImportText.trim(),
                  onClick: () => void handleImportEnvMerge(),
                  children: t("envImportApply")
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ jsx7("div", { className: "as-kv-grid", children: currentEnv.variables.map((v) => {
            const draftKey = `${currentEnv.id}:${v.id}`;
            return /* @__PURE__ */ jsxs7("div", { className: "as-kv-row", children: [
              /* @__PURE__ */ jsx7(
                "input",
                {
                  type: "checkbox",
                  checked: v.enabled,
                  "aria-label": `Enable ${v.key || "variable"}`,
                  onChange: (e) => updateEnv(currentEnv.id, (env) => ({
                    ...env,
                    variables: env.variables.map(
                      (row) => row.id === v.id ? { ...row, enabled: e.target.checked } : row
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsx7(
                Input,
                {
                  value: v.key,
                  placeholder: "KEY",
                  spellCheck: false,
                  className: "h-7 w-32 font-mono text-xs",
                  onChange: (e) => updateEnv(currentEnv.id, (env) => ({
                    ...env,
                    variables: env.variables.map(
                      (row) => row.id === v.id ? { ...row, key: e.target.value } : row
                    )
                  }))
                }
              ),
              v.secret ? /* @__PURE__ */ jsxs7(Fragment3, { children: [
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    type: "password",
                    value: secretDrafts[draftKey] ?? "",
                    placeholder: v.hasSecret ? t("envSecretStoredPlaceholder") : t("envSecretEnterPlaceholder"),
                    className: "h-7 flex-1 font-mono text-xs",
                    onChange: (e) => setSecretDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                  }
                ),
                /* @__PURE__ */ jsxs7(
                  Button,
                  {
                    type: "button",
                    variant: "outline",
                    size: "xs",
                    disabled: !v.key.trim() || !(secretDrafts[draftKey] ?? "").trim(),
                    onClick: async () => {
                      const val = secretDrafts[draftKey] ?? "";
                      if (!v.key.trim() || !val.trim()) return;
                      await actions.setEnvSecret(currentEnv.id, v.key.trim(), val);
                      setSecretDrafts((prev) => ({ ...prev, [draftKey]: "" }));
                      sdk.ui.toast({
                        message: `Encrypted secret "${v.key}" saved`,
                        tone: "success",
                        durationMs: 2e3
                      });
                    },
                    children: [
                      /* @__PURE__ */ jsx7(Lock, { size: 11, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx7("span", { children: t("envSaveSecret") })
                    ]
                  }
                )
              ] }) : /* @__PURE__ */ jsx7(
                Input,
                {
                  value: v.value,
                  placeholder: "Value",
                  spellCheck: false,
                  className: "h-7 flex-1 font-mono text-xs",
                  onChange: (e) => updateEnv(currentEnv.id, (env) => ({
                    ...env,
                    variables: env.variables.map(
                      (row) => row.id === v.id ? { ...row, value: e.target.value } : row
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsxs7("label", { style: { display: "inline-flex", alignItems: "center", gap: 3, fontSize: 10.5 }, children: [
                /* @__PURE__ */ jsx7(
                  "input",
                  {
                    type: "checkbox",
                    checked: v.secret,
                    onChange: (e) => updateEnv(currentEnv.id, (env) => ({
                      ...env,
                      variables: env.variables.map(
                        (row) => row.id === v.id ? { ...row, secret: e.target.checked, value: e.target.checked ? "" : row.value } : row
                      )
                    }))
                  }
                ),
                /* @__PURE__ */ jsx7("span", { children: t("envSecretLabel") })
              ] }),
              /* @__PURE__ */ jsx7(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  "aria-label": `Delete ${v.key || "variable"}`,
                  onClick: () => {
                    if (v.secret && v.key.trim()) {
                      void actions.deleteEnvSecret(currentEnv.id, v.key.trim());
                    }
                    updateEnv(currentEnv.id, (env) => ({
                      ...env,
                      variables: env.variables.filter((row) => row.id !== v.id)
                    }));
                  },
                  children: /* @__PURE__ */ jsx7(Trash, { size: 11, "aria-hidden": "true" })
                }
              )
            ] }, v.id);
          }) }),
          /* @__PURE__ */ jsx7("div", { children: /* @__PURE__ */ jsxs7(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "xs",
              onClick: () => updateEnv(currentEnv.id, (env) => ({
                ...env,
                variables: [
                  ...env.variables,
                  {
                    id: `var-${Date.now().toString(36)}`,
                    key: "",
                    value: "",
                    secret: false,
                    enabled: true
                  }
                ]
              })),
              children: [
                /* @__PURE__ */ jsx7(Plus, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx7("span", { children: t("addVar") })
              ]
            }
          ) })
        ] })
      ] }),
      true
    );
  }
  if (store.activeModal === "import-curl" || store.activeModal === "import-spec") {
    const isCurl = store.activeModal === "import-curl";
    const openDiffPreview = (preview) => {
      const changedKeys = preview.diff.items.filter((it) => it.status !== "unchanged").map((it) => it.key);
      setImportPreview(preview);
      setDiffFilter("all");
      setSelectedDiffKeys(new Set(changedKeys));
    };
    const handleFileUpload = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          setImportText(reader.result);
        }
      };
      reader.readAsText(file);
    };
    const handleImportOrPreview = async () => {
      if (!importText.trim() || importBusy || importUrlBusy) return;
      const reqId = ++previewReqIdRef.current;
      setImportBusy(true);
      try {
        if (isCurl) {
          const res = await actions.importRawText(importText, "curl");
          if (reqId !== previewReqIdRef.current) return;
          sdk.ui.toast({ message: res.message, tone: "success", durationMs: 3e3 });
          setImportText("");
          close();
          return;
        }
        const preview = await actions.previewImportRawText(importText, "spec-import");
        if (reqId !== previewReqIdRef.current) return;
        openDiffPreview(preview);
      } catch (err) {
        if (reqId !== previewReqIdRef.current) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: "error"
        });
      } finally {
        if (reqId === previewReqIdRef.current) {
          setImportBusy(false);
        }
      }
    };
    const handleFetchUrlPreview = async () => {
      const trimmed = importUrl.trim();
      if (!trimmed || importUrlBusy || importBusy) return;
      const reqId = ++previewReqIdRef.current;
      setImportUrlBusy(true);
      try {
        const preview = await actions.previewImportFromUrl(trimmed);
        if (reqId !== previewReqIdRef.current) return;
        openDiffPreview(preview);
      } catch (err) {
        if (reqId !== previewReqIdRef.current) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: "error"
        });
      } finally {
        if (reqId === previewReqIdRef.current) {
          setImportUrlBusy(false);
        }
      }
    };
    const handleConfirmMerge = async () => {
      if (!importPreview || selectedDiffKeys.size === 0 || importBusy) return;
      setImportBusy(true);
      try {
        const res = await actions.importRawText(
          importPreview.content,
          importPreview.origin,
          Array.from(selectedDiffKeys)
        );
        sdk.ui.toast({ message: res.message, tone: "success", durationMs: 3e3 });
        setImportPreview(null);
        setImportUrl("");
        setImportText("");
        close();
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: "error"
        });
      } finally {
        setImportBusy(false);
      }
    };
    if (!isCurl && importPreview) {
      const { diff } = importPreview;
      const filterTabs = [
        { id: "all", label: t("diffFilterAll"), count: diff.items.length },
        { id: "added", label: t("diffFilterAdded"), count: diff.added },
        { id: "updated", label: t("diffFilterUpdated"), count: diff.updated },
        { id: "unchanged", label: t("diffFilterUnchanged"), count: diff.unchanged }
      ];
      const visibleItems = diffFilter === "all" ? diff.items : diff.items.filter((item) => item.status === diffFilter);
      const handleFilterKeyDown = (e, idx) => {
        let nextIdx = -1;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % filterTabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + filterTabs.length) % filterTabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = filterTabs.length - 1;
        if (nextIdx >= 0) {
          e.preventDefault();
          setDiffFilter(filterTabs[nextIdx].id);
          const container = e.currentTarget.parentElement;
          const nextBtn = container?.querySelectorAll('[role="tab"]')[nextIdx];
          nextBtn?.focus();
        }
      };
      const toggleDiffKey = (key) => {
        setSelectedDiffKeys((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      };
      const selectVisible = () => {
        setSelectedDiffKeys((prev) => {
          const next = new Set(prev);
          for (const it of visibleItems) next.add(it.key);
          return next;
        });
      };
      const clearVisible = () => {
        setSelectedDiffKeys((prev) => {
          const next = new Set(prev);
          for (const it of visibleItems) next.delete(it.key);
          return next;
        });
      };
      const statusLabel = (status) => {
        if (status === "added") return t("diffStatusAdded");
        if (status === "updated") return t("diffStatusUpdated");
        return t("diffStatusUnchanged");
      };
      return renderModalShell(
        t("diffPreviewTitle"),
        /* @__PURE__ */ jsxs7(Fragment3, { children: [
          /* @__PURE__ */ jsxs7("div", { className: "as-diff-banner", children: [
            /* @__PURE__ */ jsxs7("div", { className: "as-diff-banner-target", children: [
              /* @__PURE__ */ jsxs7("span", { className: "as-diff-banner-label", children: [
                diff.existingCollectionId ? t("diffMergeInto") : t("diffNewCollection"),
                ":"
              ] }),
              /* @__PURE__ */ jsx7("strong", { className: "as-diff-banner-name", children: diff.existingCollectionName ?? diff.collectionName }),
              diff.preservedManual > 0 && /* @__PURE__ */ jsxs7("span", { className: "as-diff-preserved as-tabular", children: [
                t("diffPreservedManual"),
                ": ",
                diff.preservedManual
              ] })
            ] }),
            /* @__PURE__ */ jsxs7("div", { className: "as-diff-counters as-tabular", children: [
              /* @__PURE__ */ jsxs7("span", { className: "as-diff-pill as-diff-pill--added", children: [
                "+",
                diff.added
              ] }),
              /* @__PURE__ */ jsxs7("span", { className: "as-diff-pill as-diff-pill--updated", children: [
                "~",
                diff.updated
              ] }),
              /* @__PURE__ */ jsxs7("span", { className: "as-diff-pill as-diff-pill--unchanged", children: [
                "=",
                diff.unchanged
              ] })
            ] })
          ] }),
          diff.existingCollectionId && diff.added === 0 && diff.updated === 0 && /* @__PURE__ */ jsx7("div", { className: "as-diff-notice", children: t("diffNoChangesNotice") }),
          /* @__PURE__ */ jsxs7("div", { className: "as-diff-toolbar", children: [
            /* @__PURE__ */ jsx7("div", { className: "as-diff-tabs", role: "tablist", "aria-label": t("diffPreviewTitle"), children: filterTabs.map((tab, idx) => {
              const active = diffFilter === tab.id;
              return /* @__PURE__ */ jsxs7(
                "button",
                {
                  id: `as-diff-tab-${tab.id}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": active,
                  "aria-controls": "as-diff-panel",
                  tabIndex: active ? 0 : -1,
                  className: "as-diff-tab",
                  "data-active": active ? "true" : "false",
                  onClick: () => setDiffFilter(tab.id),
                  onKeyDown: (e) => handleFilterKeyDown(e, idx),
                  children: [
                    /* @__PURE__ */ jsx7("span", { children: tab.label }),
                    /* @__PURE__ */ jsx7("span", { className: "as-diff-tab-count as-tabular", children: tab.count })
                  ]
                },
                tab.id
              );
            }) }),
            /* @__PURE__ */ jsxs7("div", { className: "as-diff-select-actions", children: [
              /* @__PURE__ */ jsx7("span", { className: "as-diff-selected-count as-tabular", children: diffFilter === "all" ? `${selectedDiffKeys.size}/${diff.items.length}` : `${visibleItems.filter((it) => selectedDiffKeys.has(it.key)).length}/${visibleItems.length}` }),
              /* @__PURE__ */ jsx7(Button, { type: "button", variant: "outline", size: "xs", onClick: selectVisible, children: t("diffSelectAll") }),
              /* @__PURE__ */ jsx7(Button, { type: "button", variant: "outline", size: "xs", onClick: clearVisible, children: t("diffDeselectAll") })
            ] })
          ] }),
          /* @__PURE__ */ jsx7(
            "div",
            {
              id: "as-diff-panel",
              role: "tabpanel",
              "aria-labelledby": `as-diff-tab-${diffFilter}`,
              className: "as-diff-list",
              children: visibleItems.length === 0 ? /* @__PURE__ */ jsx7("div", { className: "as-diff-empty", children: t("diffEmptyFilter") }) : visibleItems.map((item) => {
                const checked = selectedDiffKeys.has(item.key);
                return /* @__PURE__ */ jsxs7(
                  "label",
                  {
                    className: "as-diff-row",
                    "data-status": item.status,
                    "data-checked": checked ? "true" : "false",
                    children: [
                      /* @__PURE__ */ jsx7(
                        "input",
                        {
                          type: "checkbox",
                          checked,
                          onChange: () => toggleDiffKey(item.key)
                        }
                      ),
                      /* @__PURE__ */ jsxs7("div", { className: "as-diff-row-body", children: [
                        /* @__PURE__ */ jsxs7("div", { className: "as-diff-row-top", children: [
                          /* @__PURE__ */ jsx7("span", { className: "as-method", "data-method": item.method, children: item.method }),
                          /* @__PURE__ */ jsx7("span", { className: "as-diff-row-name", children: item.name }),
                          /* @__PURE__ */ jsx7(
                            "span",
                            {
                              className: `as-diff-status as-diff-status--${item.status}`,
                              children: statusLabel(item.status)
                            }
                          )
                        ] }),
                        /* @__PURE__ */ jsx7("div", { className: "as-diff-row-url", children: item.url }),
                        item.changes.length > 0 && /* @__PURE__ */ jsx7("div", { className: "as-diff-changes", children: item.changes.map((chg, ci) => /* @__PURE__ */ jsxs7(
                          "span",
                          {
                            className: "as-diff-chip",
                            title: chg.before !== void 0 || chg.after !== void 0 ? `${chg.field}: ${chg.before ?? ""} \u2192 ${chg.after ?? ""}` : chg.field,
                            children: [
                              /* @__PURE__ */ jsx7("strong", { children: chg.field }),
                              chg.before !== void 0 && chg.after !== void 0 && /* @__PURE__ */ jsxs7("span", { className: "as-diff-chip-val", children: [
                                chg.before.slice(0, 28),
                                " \u2192 ",
                                chg.after.slice(0, 28)
                              ] })
                            ]
                          },
                          `${item.key}-${chg.field}-${ci}`
                        )) })
                      ] })
                    ]
                  },
                  `${item.key}::${item.incomingId}`
                );
              })
            }
          ),
          /* @__PURE__ */ jsxs7("div", { className: "as-diff-footer", children: [
            /* @__PURE__ */ jsxs7(
              Button,
              {
                type: "button",
                variant: "outline",
                size: "sm",
                disabled: importBusy,
                onClick: () => setImportPreview(null),
                children: [
                  /* @__PURE__ */ jsx7(ArrowLeft, { size: 12, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx7("span", { children: t("diffBackToEdit") })
                ]
              }
            ),
            /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6 }, children: [
              /* @__PURE__ */ jsx7(Button, { type: "button", variant: "outline", size: "sm", disabled: importBusy, onClick: close, children: t("close") }),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "default",
                  size: "sm",
                  disabled: importBusy || selectedDiffKeys.size === 0,
                  onClick: () => void handleConfirmMerge(),
                  children: [
                    /* @__PURE__ */ jsx7(Check, { size: 12, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsxs7("span", { children: [
                      t("diffConfirmMerge"),
                      " (",
                      selectedDiffKeys.size,
                      ")"
                    ] })
                  ]
                }
              )
            ] })
          ] })
        ] }),
        true
      );
    }
    return renderModalShell(
      isCurl ? t("importCurl") : t("importModalTitle"),
      /* @__PURE__ */ jsxs7(Fragment3, { children: [
        !isCurl && /* @__PURE__ */ jsxs7(Fragment3, { children: [
          /* @__PURE__ */ jsxs7("div", { className: "as-import-url-box", children: [
            /* @__PURE__ */ jsxs7("label", { className: "as-import-url-label", htmlFor: "as-import-remote-url", children: [
              /* @__PURE__ */ jsx7(Globe, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx7("span", { children: t("importUrlLabel") })
            ] }),
            /* @__PURE__ */ jsxs7("div", { className: "as-import-url-row", children: [
              /* @__PURE__ */ jsx7(
                "input",
                {
                  id: "as-import-remote-url",
                  type: "url",
                  className: "as-import-url-input",
                  spellCheck: false,
                  autoComplete: "off",
                  value: importUrl,
                  disabled: importUrlBusy || importBusy,
                  placeholder: t("importUrlPlaceholder"),
                  onChange: (e) => setImportUrl(e.target.value),
                  onKeyDown: (e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleFetchUrlPreview();
                    }
                  }
                }
              ),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "default",
                  size: "xs",
                  disabled: importUrlBusy || importBusy || !importUrl.trim(),
                  onClick: () => void handleFetchUrlPreview(),
                  children: [
                    /* @__PURE__ */ jsx7(CloudDownload, { size: 12, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx7("span", { children: importUrlBusy ? t("importUrlFetching") : t("importUrlPreviewBtn") })
                  ]
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ jsx7("div", { className: "as-import-divider", children: /* @__PURE__ */ jsx7("span", { children: t("importOrDivider") }) }),
          /* @__PURE__ */ jsxs7("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }, children: [
            /* @__PURE__ */ jsx7("input", { type: "file", accept: ".json,.yaml,.yml", onChange: handleFileUpload }),
            /* @__PURE__ */ jsxs7(
              "button",
              {
                type: "button",
                className: "as-hub-jump-btn",
                onClick: () => actions.setActiveModal("import-hub"),
                children: [
                  /* @__PURE__ */ jsx7(Library, { size: 12, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx7("span", { children: t("hubBrowseLink") }),
                  /* @__PURE__ */ jsx7(ArrowRight, { size: 11, "aria-hidden": "true" })
                ]
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsx7(
          "textarea",
          {
            className: "as-textarea",
            style: { minHeight: 190 },
            value: importText,
            placeholder: isCurl ? `curl -X POST 'https://api.example.com/v1/login' 
  -H 'Content-Type: application/json' 
  --data-raw '{"email":"demo@example.com"}'` : "Paste OpenAPI 3.0 / Swagger 2.0 (JSON or YAML) or Postman v2.1 Collection JSON\u2026",
            onChange: (e) => setImportText(e.target.value)
          }
        ),
        /* @__PURE__ */ jsxs7("div", { style: { display: "flex", justifyContent: "flex-end", gap: 6 }, children: [
          /* @__PURE__ */ jsx7(Button, { type: "button", variant: "outline", size: "sm", onClick: close, children: t("close") }),
          /* @__PURE__ */ jsx7(
            Button,
            {
              type: "button",
              variant: "default",
              size: "sm",
              disabled: importBusy || importUrlBusy || !importText.trim(),
              onClick: () => void handleImportOrPreview(),
              children: /* @__PURE__ */ jsx7("span", { children: isCurl ? t("importBtn") : t("importPreviewBtn") })
            }
          )
        ] })
      ] })
    );
  }
  if (store.activeModal === "import-hub") {
    const filteredTemplates = filterHubTemplates(API_HUB_TEMPLATES, hubQuery, hubCategory);
    const importedOrigins = new Set(
      store.collections.map((c) => c.source?.origin).filter((o) => Boolean(o))
    );
    const categoryLabel = (cat) => {
      switch (cat) {
        case "ai":
          return t("hubCategoryAi");
        case "devtools":
          return t("hubCategoryDevtools");
        case "payments":
          return t("hubCategoryPayments");
        case "demo":
          return t("hubCategoryDemo");
        default:
          return t("hubCategoryAll");
      }
    };
    const handleCategoryKeyDown = (e, idx) => {
      let nextIdx = -1;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % API_HUB_CATEGORIES.length;
      else if (e.key === "ArrowLeft")
        nextIdx = (idx - 1 + API_HUB_CATEGORIES.length) % API_HUB_CATEGORIES.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = API_HUB_CATEGORIES.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const nextCat = API_HUB_CATEGORIES[nextIdx];
        if (nextCat) {
          setHubCategory(nextCat);
          const tablist = e.currentTarget.parentElement;
          const btns = tablist?.querySelectorAll('[role="tab"]');
          btns?.[nextIdx]?.focus();
        }
      }
    };
    const handleImportTemplate = async (tpl) => {
      setHubImportingId(tpl.id);
      try {
        const res = await actions.importRawText(
          serializeHubTemplateSpec(tpl),
          `api-hub:${tpl.id}`
        );
        sdk.ui.toast({ message: res.message, tone: "success", durationMs: 3e3 });
        close();
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: "error"
        });
      } finally {
        setHubImportingId(null);
      }
    };
    return renderModalShell(
      t("hubModalTitle"),
      /* @__PURE__ */ jsxs7(Fragment3, { children: [
        /* @__PURE__ */ jsxs7("div", { className: "as-hub-toolbar", children: [
          /* @__PURE__ */ jsxs7("div", { className: "as-hub-search", children: [
            /* @__PURE__ */ jsx7(Search, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx7(
              "input",
              {
                type: "text",
                value: hubQuery,
                spellCheck: false,
                placeholder: t("hubSearchPlaceholder"),
                "aria-label": t("hubSearchPlaceholder"),
                onChange: (e) => setHubQuery(e.target.value)
              }
            ),
            hubQuery && /* @__PURE__ */ jsx7(
              "button",
              {
                type: "button",
                className: "as-search-clear-btn",
                "aria-label": t("clearSearch"),
                title: t("clearSearch"),
                onClick: () => setHubQuery(""),
                children: /* @__PURE__ */ jsx7(X, { size: 11, "aria-hidden": "true" })
              }
            )
          ] }),
          /* @__PURE__ */ jsx7("div", { className: "as-hub-cats", role: "tablist", "aria-label": t("hubCategoryLabel"), children: API_HUB_CATEGORIES.map((cat, idx) => {
            const selected = hubCategory === cat;
            return /* @__PURE__ */ jsx7(
              "button",
              {
                type: "button",
                role: "tab",
                "aria-selected": selected,
                tabIndex: selected ? 0 : -1,
                className: "as-hub-cat-btn",
                "data-active": selected,
                onKeyDown: (e) => handleCategoryKeyDown(e, idx),
                onClick: () => setHubCategory(cat),
                children: categoryLabel(cat)
              },
              cat
            );
          }) })
        ] }),
        /* @__PURE__ */ jsx7("div", { role: "tabpanel", "aria-label": categoryLabel(hubCategory), children: filteredTemplates.length === 0 ? /* @__PURE__ */ jsxs7("div", { className: "as-empty as-hub-empty", children: [
          /* @__PURE__ */ jsx7("div", { children: t("hubNoMatch") }),
          /* @__PURE__ */ jsx7(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "xs",
              onClick: () => {
                setHubQuery("");
                setHubCategory("all");
              },
              children: t("clearSearch")
            }
          )
        ] }) : /* @__PURE__ */ jsx7("div", { className: "as-hub-grid", children: filteredTemplates.map((tpl) => {
          const alreadyImported = importedOrigins.has(`api-hub:${tpl.id}`);
          const isBusy = hubImportingId === tpl.id;
          return /* @__PURE__ */ jsxs7("article", { className: "as-hub-card", children: [
            /* @__PURE__ */ jsxs7("div", { className: "as-hub-card-head", children: [
              /* @__PURE__ */ jsxs7("div", { className: "as-hub-card-title-wrap", children: [
                /* @__PURE__ */ jsx7("span", { className: "as-hub-provider", children: tpl.provider }),
                /* @__PURE__ */ jsx7("strong", { className: "as-hub-title", children: tpl.name })
              ] }),
              /* @__PURE__ */ jsxs7("div", { className: "as-hub-badges", children: [
                alreadyImported && /* @__PURE__ */ jsxs7("span", { className: "as-hub-imported", children: [
                  /* @__PURE__ */ jsx7(Check, { size: 10, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx7("span", { children: t("hubImportedBadge") })
                ] }),
                /* @__PURE__ */ jsx7("span", { className: "as-hub-version", children: tpl.version })
              ] })
            ] }),
            /* @__PURE__ */ jsx7("p", { className: "as-hub-desc", children: store.locale === "zh" ? tpl.description.zh : tpl.description.en }),
            /* @__PURE__ */ jsx7("div", { className: "as-hub-meta", children: /* @__PURE__ */ jsx7("code", { className: "as-hub-baseurl", title: tpl.baseUrl, children: tpl.baseUrl }) }),
            /* @__PURE__ */ jsxs7("div", { className: "as-hub-foot", children: [
              /* @__PURE__ */ jsxs7("div", { className: "as-hub-stats", children: [
                /* @__PURE__ */ jsxs7("span", { className: "as-hub-stat-count", children: [
                  tpl.endpointCount,
                  " ",
                  t("hubEndpointsUnit")
                ] }),
                /* @__PURE__ */ jsx7("span", { "aria-hidden": "true", children: "\xB7" }),
                /* @__PURE__ */ jsx7("span", { children: tpl.authSummary })
              ] }),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: alreadyImported ? "outline" : "default",
                  size: "xs",
                  disabled: hubImportingId !== null,
                  onClick: () => void handleImportTemplate(tpl),
                  children: [
                    /* @__PURE__ */ jsx7(CloudDownload, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx7("span", { children: isBusy ? t("hubImporting") : alreadyImported ? t("hubReimport") : t("hubImportOneClick") })
                  ]
                }
              )
            ] })
          ] }, tpl.id);
        }) }) })
      ] }),
      true
    );
  }
  if (store.activeModal === "export-collection") {
    const exportFormats = [
      { id: "openapi", label: t("exportFormatOpenApi") },
      { id: "postman", label: t("exportFormatPostman") }
    ];
    const handleFormatKeyDown = (e, idx) => {
      let nextIdx = -1;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % exportFormats.length;
      else if (e.key === "ArrowLeft")
        nextIdx = (idx - 1 + exportFormats.length) % exportFormats.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = exportFormats.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const nextFmt = exportFormats[nextIdx];
        if (nextFmt) {
          setExportFormat(nextFmt.id);
          setExportCopied(false);
          const tablist = e.currentTarget.parentElement;
          const btns = tablist?.querySelectorAll('[role="tab"]');
          btns?.[nextIdx]?.focus();
        }
      }
    };
    const handleCopyExport = async () => {
      if (!exportedCollectionJson) return;
      try {
        await navigator.clipboard.writeText(exportedCollectionJson);
        setExportCopied(true);
        if (exportCopyTimerRef.current) clearTimeout(exportCopyTimerRef.current);
        exportCopyTimerRef.current = setTimeout(() => setExportCopied(false), 1800);
      } catch {
        sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
      }
    };
    const handleDownloadExport = () => {
      if (!exportCollectionTarget || !exportedCollectionJson) return;
      const filename = buildCollectionDownloadFilename(exportCollectionTarget.name, exportFormat);
      const blob = new Blob([exportedCollectionJson], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
    };
    return renderModalShell(
      t("exportModalTitle"),
      !exportCollectionTarget ? /* @__PURE__ */ jsxs7("div", { className: "as-empty", children: [
        /* @__PURE__ */ jsx7("p", { children: t("exportCollectionEmpty") }),
        /* @__PURE__ */ jsx7(Button, { type: "button", variant: "outline", size: "sm", onClick: close, children: t("close") })
      ] }) : /* @__PURE__ */ jsxs7(Fragment3, { children: [
        /* @__PURE__ */ jsxs7("div", { className: "as-export-head", children: [
          /* @__PURE__ */ jsxs7("div", { className: "as-export-meta", children: [
            /* @__PURE__ */ jsx7("strong", { children: exportCollectionTarget.name }),
            /* @__PURE__ */ jsxs7("span", { children: [
              exportCollectionTarget.endpoints.length,
              " ",
              t("hubEndpointsUnit")
            ] })
          ] }),
          /* @__PURE__ */ jsx7("div", { className: "as-export-tabs", role: "tablist", "aria-label": t("exportFormatLabel"), children: exportFormats.map((fmt, idx) => {
            const selected = exportFormat === fmt.id;
            return /* @__PURE__ */ jsx7(
              "button",
              {
                id: `as-export-tab-${fmt.id}`,
                type: "button",
                role: "tab",
                "aria-selected": selected,
                "aria-controls": "as-export-tabpanel",
                tabIndex: selected ? 0 : -1,
                className: "as-export-fmt-btn",
                "data-active": selected,
                onKeyDown: (e) => handleFormatKeyDown(e, idx),
                onClick: () => {
                  setExportFormat(fmt.id);
                  setExportCopied(false);
                },
                children: fmt.label
              },
              fmt.id
            );
          }) })
        ] }),
        /* @__PURE__ */ jsxs7("div", { className: "as-export-note", children: [
          /* @__PURE__ */ jsx7(ShieldCheck, { size: 13, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx7("span", { children: t("exportRedactedNotice") })
        ] }),
        /* @__PURE__ */ jsx7(
          "div",
          {
            id: "as-export-tabpanel",
            role: "tabpanel",
            "aria-labelledby": `as-export-tab-${exportFormat}`,
            children: /* @__PURE__ */ jsx7("pre", { className: "as-export-preview", children: /* @__PURE__ */ jsx7("code", { children: exportedCollectionJson }) })
          }
        ),
        /* @__PURE__ */ jsxs7("div", { style: { display: "flex", justifyContent: "flex-end", gap: 6 }, children: [
          /* @__PURE__ */ jsx7(Button, { type: "button", variant: "outline", size: "sm", onClick: close, children: t("close") }),
          /* @__PURE__ */ jsxs7(Button, { type: "button", variant: "outline", size: "sm", onClick: () => void handleCopyExport(), children: [
            exportCopied ? /* @__PURE__ */ jsx7(Check, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx7(Copy, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx7("span", { children: exportCopied ? t("copied") : t("exportCopyJson") })
          ] }),
          /* @__PURE__ */ jsxs7(Button, { type: "button", variant: "default", size: "sm", onClick: handleDownloadExport, children: [
            /* @__PURE__ */ jsx7(Download, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx7("span", { children: t("exportDownloadJson") })
          ] })
        ] })
      ] }),
      true
    );
  }
  if (store.activeModal === "mock") {
    const handleStartScalarTerminal = async () => {
      const spec = scalarSpecPath.trim() || "openapi.yaml";
      const cmd = `npx --yes @scalar/cli document mock ${shellQuote(spec)}`;
      const res = await sdk.workbench.terminal.runInTab({
        command: cmd,
        title: "API Studio: Scalar Mock",
        reuseByTitle: true,
        focus: true
      });
      if (res.ok) {
        sdk.ui.toast({ message: `Started Scalar Mock in terminal (${spec})`, tone: "success" });
      } else {
        sdk.ui.toast({ message: res.message || `Terminal unavailable (${res.reason})`, tone: "error" });
      }
    };
    const handleRunExternalCli = async (tool) => {
      const res = await sdk.workbench.terminal.runInTab({
        command: tool.command,
        title: `API Studio: ${tool.label}`,
        cwdRelative: tool.cwdRelative,
        reuseByTitle: true,
        clearBeforeRun: true,
        focus: true
      });
      if (res.ok) {
        sdk.ui.toast({ message: `Running ${tool.label} in terminal`, tone: "info" });
      } else {
        sdk.ui.toast({ message: res.message || `Terminal error (${res.reason})`, tone: "error" });
      }
    };
    const handleAskAiCliFailure = async () => {
      const toolsDesc = store.cliTools.map((c) => `- ${c.label}: \`${c.command}\``).join("\n");
      await sdk.workbench.chat.insertToComposer({
        text: `\u6211\u5728\u5185\u7F6E\u7EC8\u7AEF\u8FD0\u884C API \u5916\u90E8\u6D4B\u8BD5 CLI \u65F6\u9047\u5230\u5931\u8D25\uFF0C\u8BF7\u7ED3\u5408\u7EC8\u7AEF\u8F93\u51FA\u548C\u9879\u76EE\u4EE3\u7801\u5E2E\u6211\u6392\u67E5\uFF1A
${toolsDesc}
`,
        mode: "replace",
        focus: true
      });
      sdk.ui.toast({ message: "Inserted CLI debug prompt into chat composer", tone: "success" });
      close();
    };
    return renderModalShell(
      t("mockModalTitle"),
      /* @__PURE__ */ jsxs7(Fragment3, { children: [
        /* @__PURE__ */ jsxs7(
          "div",
          {
            style: {
              padding: 10,
              borderRadius: 8,
              border: "1px solid var(--ui-border, #e4e5e9)",
              display: "flex",
              flexDirection: "column",
              gap: 8
            },
            children: [
              /* @__PURE__ */ jsxs7("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" }, children: [
                /* @__PURE__ */ jsx7("strong", { children: "Built-in Mock Server (127.0.0.1)" }),
                /* @__PURE__ */ jsx7(Badge, { variant: store.mock.running ? "default" : "secondary", children: store.mock.running ? `Running ${store.mock.baseUrl}` : "Stopped" })
              ] }),
              store.mock.running ? /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }, children: [
                /* @__PURE__ */ jsxs7("span", { style: { fontSize: 11, color: "var(--ui-muted-foreground)" }, children: [
                  store.mock.routeCount,
                  " routes \xB7 ",
                  store.mock.requestCount,
                  " requests served"
                ] }),
                /* @__PURE__ */ jsx7(
                  Button,
                  {
                    type: "button",
                    variant: "outline",
                    size: "xs",
                    onClick: () => void actions.applyMockBaseUrlToActiveEnv(),
                    children: /* @__PURE__ */ jsx7("span", { children: t("useMockBaseUrl") })
                  }
                ),
                /* @__PURE__ */ jsxs7(
                  Button,
                  {
                    type: "button",
                    variant: "destructive",
                    size: "xs",
                    onClick: () => void actions.stopMockServer(),
                    children: [
                      /* @__PURE__ */ jsx7(Square, { size: 11 }),
                      /* @__PURE__ */ jsx7("span", { children: t("stopMock") })
                    ]
                  }
                )
              ] }) : /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6, alignItems: "center" }, children: [
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    value: mockPort,
                    placeholder: "Port (empty = random)",
                    className: "h-7 w-40 font-mono text-xs",
                    onChange: (e) => setMockPort(e.target.value)
                  }
                ),
                /* @__PURE__ */ jsxs7(
                  Button,
                  {
                    type: "button",
                    variant: "default",
                    size: "xs",
                    onClick: () => {
                      const parsedPort = mockPort.trim() ? Number(mockPort.trim()) : void 0;
                      void actions.startMockServer(
                        parsedPort !== void 0 && Number.isInteger(parsedPort) ? parsedPort : void 0
                      );
                    },
                    children: [
                      /* @__PURE__ */ jsx7(Radio, { size: 11 }),
                      /* @__PURE__ */ jsx7("span", { children: t("startMock") })
                    ]
                  }
                )
              ] })
            ]
          }
        ),
        /* @__PURE__ */ jsxs7(
          "div",
          {
            style: {
              padding: 10,
              borderRadius: 8,
              border: "1px solid var(--ui-border, #e4e5e9)",
              display: "flex",
              flexDirection: "column",
              gap: 8
            },
            children: [
              /* @__PURE__ */ jsx7("strong", { children: "Long-Lived Terminal Mock (@scalar/cli)" }),
              /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6 }, children: [
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    value: scalarSpecPath,
                    placeholder: "openapi.yaml",
                    className: "h-7 flex-1 font-mono text-xs",
                    onChange: (e) => setScalarSpecPath(e.target.value)
                  }
                ),
                /* @__PURE__ */ jsxs7(
                  Button,
                  {
                    type: "button",
                    variant: "outline",
                    size: "xs",
                    onClick: () => void handleStartScalarTerminal(),
                    children: [
                      /* @__PURE__ */ jsx7(Terminal, { size: 11 }),
                      /* @__PURE__ */ jsx7("span", { children: t("startScalarMock") })
                    ]
                  }
                )
              ] })
            ]
          }
        ),
        /* @__PURE__ */ jsxs7(
          "div",
          {
            style: {
              padding: 10,
              borderRadius: 8,
              border: "1px solid var(--ui-border, #e4e5e9)",
              display: "flex",
              flexDirection: "column",
              gap: 8
            },
            children: [
              /* @__PURE__ */ jsxs7("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" }, children: [
                /* @__PURE__ */ jsx7("strong", { children: t("cliBridgeTitle") }),
                /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 4 }, children: [
                  /* @__PURE__ */ jsxs7(
                    Button,
                    {
                      type: "button",
                      variant: "outline",
                      size: "xs",
                      onClick: async () => {
                        const res = await actions.scanWorkspace();
                        sdk.ui.toast({ message: res.message, tone: "info" });
                      },
                      children: [
                        /* @__PURE__ */ jsx7(RefreshCw, { size: 11 }),
                        /* @__PURE__ */ jsx7("span", { children: t("rescanCli") })
                      ]
                    }
                  ),
                  /* @__PURE__ */ jsxs7(Button, { type: "button", variant: "ghost", size: "xs", onClick: () => void handleAskAiCliFailure(), children: [
                    /* @__PURE__ */ jsx7(Sparkles, { size: 11 }),
                    /* @__PURE__ */ jsx7("span", { children: t("askAiCliError") })
                  ] })
                ] })
              ] }),
              store.cliTools.length === 0 ? /* @__PURE__ */ jsx7("div", { style: { fontSize: 11.5, color: "var(--ui-muted-foreground)" }, children: "No `.bru` (Bruno) or `apifox.json` configs discovered yet. Click Rescan Workspace." }) : store.cliTools.map((tool) => /* @__PURE__ */ jsxs7(
                "div",
                {
                  style: {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "4px 6px",
                    borderRadius: 6,
                    background: "var(--ui-background, #f4f5f8)"
                  },
                  children: [
                    /* @__PURE__ */ jsxs7("div", { style: { minWidth: 0 }, children: [
                      /* @__PURE__ */ jsx7("div", { style: { fontWeight: 500 }, children: tool.label }),
                      /* @__PURE__ */ jsx7("code", { style: { fontSize: 10.5, color: "var(--ui-muted-foreground)" }, children: tool.command })
                    ] }),
                    /* @__PURE__ */ jsxs7(
                      Button,
                      {
                        type: "button",
                        variant: "outline",
                        size: "xs",
                        onClick: () => void handleRunExternalCli(tool),
                        children: [
                          /* @__PURE__ */ jsx7(Play, { size: 11 }),
                          /* @__PURE__ */ jsx7("span", { children: t("runInTerminal") })
                        ]
                      }
                    )
                  ]
                },
                tool.configPath
              ))
            ]
          }
        )
      ] })
    );
  }
  if (store.activeModal === "ws") {
    return renderModalShell(
      t("wsModalTitle"),
      /* @__PURE__ */ jsx7(WebSocketModalContent, { store, actions, sdk, ui, t })
    );
  }
  if (store.activeModal === "sse") {
    return renderModalShell(
      t("sseModalTitle"),
      /* @__PURE__ */ jsx7(SseModalContent, { store, actions, sdk, ui, t })
    );
  }
  return renderModalShell(
    t("settingsModalTitle"),
    /* @__PURE__ */ jsxs7(Fragment3, { children: [
      /* @__PURE__ */ jsxs7("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" }, children: [
        /* @__PURE__ */ jsx7("span", { style: { fontWeight: 500 }, children: t("languageLabel") }),
        /* @__PURE__ */ jsxs7(
          "select",
          {
            className: "as-env-select",
            value: store.locale,
            onChange: (e) => actions.setLocale(e.target.value),
            children: [
              /* @__PURE__ */ jsx7("option", { value: "zh", children: "\u4E2D\u6587" }),
              /* @__PURE__ */ jsx7("option", { value: "en", children: "English" })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsxs7(
        "div",
        {
          style: {
            padding: 10,
            borderRadius: 8,
            border: "1px solid var(--ui-border, #e4e5e9)",
            display: "flex",
            flexDirection: "column",
            gap: 8
          },
          children: [
            /* @__PURE__ */ jsxs7("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" }, children: [
              /* @__PURE__ */ jsx7("strong", { children: "Apifox Open API Sync" }),
              /* @__PURE__ */ jsx7(Badge, { variant: store.apifox.hasToken ? "default" : "secondary", children: store.apifox.hasToken ? "Token Encrypted" : "No Token" })
            ] }),
            /* @__PURE__ */ jsxs7("label", { style: { display: "flex", flexDirection: "column", gap: 3 }, children: [
              /* @__PURE__ */ jsx7("span", { style: { fontSize: 11 }, children: t("apifoxTokenLabel") }),
              /* @__PURE__ */ jsx7(
                Input,
                {
                  type: "password",
                  value: apifoxTokenInput,
                  placeholder: store.apifox.hasToken ? "\u2022\u2022\u2022 stored (leave empty to keep)" : "APS-...",
                  className: "h-8 font-mono text-xs",
                  onChange: (e) => setApifoxTokenInput(e.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6 }, children: [
              /* @__PURE__ */ jsxs7("label", { style: { flex: 1, display: "flex", flexDirection: "column", gap: 3 }, children: [
                /* @__PURE__ */ jsx7("span", { style: { fontSize: 11 }, children: t("apifoxProjectId") }),
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    value: apifoxProjectId,
                    placeholder: "e.g. 1234567",
                    className: "h-8 font-mono text-xs",
                    onChange: (e) => setApifoxProjectId(e.target.value)
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs7("label", { style: { flex: 1, display: "flex", flexDirection: "column", gap: 3 }, children: [
                /* @__PURE__ */ jsx7("span", { style: { fontSize: 11 }, children: "API Base URL" }),
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    value: apifoxBaseUrl,
                    placeholder: "https://api.apifox.com",
                    className: "h-8 font-mono text-xs",
                    onChange: (e) => setApifoxBaseUrl(e.target.value)
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ jsxs7("div", { style: { display: "flex", gap: 6 }, children: [
              /* @__PURE__ */ jsxs7("label", { style: { flex: 1, display: "flex", flexDirection: "column", gap: 3 }, children: [
                /* @__PURE__ */ jsx7("span", { style: { fontSize: 11 }, children: t("apifoxBranchId") }),
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    value: apifoxBranchId,
                    placeholder: "Optional branchId",
                    className: "h-8 font-mono text-xs",
                    onChange: (e) => setApifoxBranchId(e.target.value)
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs7("label", { style: { flex: 1, display: "flex", flexDirection: "column", gap: 3 }, children: [
                /* @__PURE__ */ jsx7("span", { style: { fontSize: 11 }, children: t("apifoxFolderId") }),
                /* @__PURE__ */ jsx7(
                  Input,
                  {
                    value: apifoxFolderId,
                    placeholder: "Optional folderId",
                    className: "h-8 font-mono text-xs",
                    onChange: (e) => setApifoxFolderId(e.target.value)
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ jsxs7("div", { style: { display: "flex", justifyContent: "flex-end", gap: 6 }, children: [
              /* @__PURE__ */ jsx7(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: async () => {
                    await actions.saveApifoxConfig({
                      baseUrl: apifoxBaseUrl,
                      projectId: apifoxProjectId,
                      branchId: apifoxBranchId || void 0,
                      folderId: apifoxFolderId || void 0,
                      ...apifoxTokenInput.trim() ? { token: apifoxTokenInput.trim() } : {}
                    });
                    setApifoxTokenInput("");
                    sdk.ui.toast({ message: "Apifox configuration saved", tone: "success" });
                  },
                  children: /* @__PURE__ */ jsx7("span", { children: t("saveConfig") })
                }
              ),
              /* @__PURE__ */ jsxs7(
                Button,
                {
                  type: "button",
                  variant: "default",
                  size: "xs",
                  disabled: syncBusy,
                  onClick: async () => {
                    setSyncBusy(true);
                    try {
                      if (apifoxTokenInput.trim() || apifoxProjectId !== store.apifox.projectId) {
                        await actions.saveApifoxConfig({
                          baseUrl: apifoxBaseUrl,
                          projectId: apifoxProjectId,
                          branchId: apifoxBranchId || void 0,
                          folderId: apifoxFolderId || void 0,
                          ...apifoxTokenInput.trim() ? { token: apifoxTokenInput.trim() } : {}
                        });
                        setApifoxTokenInput("");
                      }
                      const res = await actions.syncApifox();
                      sdk.ui.toast({ message: res.message, tone: "success", durationMs: 3e3 });
                      close();
                    } catch (err) {
                      sdk.ui.toast({
                        message: err instanceof Error ? err.message : String(err),
                        tone: "error"
                      });
                    } finally {
                      setSyncBusy(false);
                    }
                  },
                  children: [
                    /* @__PURE__ */ jsx7(CloudDownload, { size: 12 }),
                    /* @__PURE__ */ jsx7("span", { children: t("syncNow") })
                  ]
                }
              )
            ] })
          ]
        }
      )
    ] })
  );
}

// examples/plugins/api-studio/src/client/components/RequestEditor.tsx
import { useEffect as useEffect8, useMemo as useMemo10, useRef as useRef8, useState as useState10 } from "react";

// examples/plugins/api-studio/src/client/components/GraphqlSchemaExplorer.tsx
import { useMemo as useMemo8, useRef as useRef6, useState as useState7 } from "react";
import { Fragment as Fragment4, jsx as jsx8, jsxs as jsxs8 } from "react/jsx-runtime";
var EXPLORER_TABS = ["queries", "mutations", "subscriptions", "types"];
function GraphqlSchemaExplorer({
  ui,
  t,
  schemaEntry,
  introspecting,
  error,
  responseBodyText,
  onFetchSchema,
  onLoadSchemaText,
  onClearSchema,
  onApplyOperation,
  onInsertSnippet,
  onClose
}) {
  const { Input } = ui;
  const [activeTab, setActiveTab] = useState7("queries");
  const [searchQuery, setSearchQuery] = useState7("");
  const [selected, setSelected] = useState7(null);
  const [navStack, setNavStack] = useState7([]);
  const [pasteOpen, setPasteOpen] = useState7(false);
  const [pasteText, setPasteText] = useState7("");
  const tabRefs = useRef6({});
  const schema4 = schemaEntry?.schema ?? null;
  const responseHasSchema = useMemo8(
    () => Boolean(responseBodyText && hasGraphqlIntrospectionSchema(responseBodyText)),
    [responseBodyText]
  );
  const searchHits = useMemo8(() => {
    if (!schema4 || !searchQuery.trim()) return [];
    return searchGraphqlSchema(schema4, searchQuery, 60);
  }, [schema4, searchQuery]);
  const effectiveTab = useMemo8(() => {
    if (!schema4) return activeTab;
    if (activeTab === "queries" && schema4.queries.length === 0) {
      if (schema4.mutations.length > 0) return "mutations";
      if (schema4.types.length > 0) return "types";
    }
    return activeTab;
  }, [schema4, activeTab]);
  const selectWithHistory = (next) => {
    if (selected && (selected.kind !== next.kind || selected.name !== next.name)) {
      setNavStack((prev) => [...prev.slice(-15), selected]);
    }
    setSelected(next);
  };
  const handleJumpToType = (typeName) => {
    if (!getSchemaType(schema4, typeName)) return;
    setActiveTab("types");
    selectWithHistory({ kind: "type", name: typeName });
  };
  const handleBack = () => {
    if (navStack.length === 0) return;
    const prev = navStack[navStack.length - 1];
    setNavStack((s) => s.slice(0, -1));
    setSelected(prev);
    if (prev.kind === "query") setActiveTab("queries");
    else if (prev.kind === "mutation") setActiveTab("mutations");
    else if (prev.kind === "subscription") setActiveTab("subscriptions");
    else setActiveTab("types");
  };
  const handleTabKeyDown = (e, current) => {
    const idx = EXPLORER_TABS.indexOf(current);
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % EXPLORER_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + EXPLORER_TABS.length) % EXPLORER_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = EXPLORER_TABS.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const target = EXPLORER_TABS[nextIdx];
      setActiveTab(target);
      tabRefs.current[target]?.focus();
    }
  };
  const activeField = useMemo8(() => {
    if (!schema4 || !selected || selected.kind === "type") return null;
    const list = selected.kind === "query" ? schema4.queries : selected.kind === "mutation" ? schema4.mutations : schema4.subscriptions;
    const field = list.find((f) => f.name === selected.name);
    return field ? { rootKind: selected.kind, field } : null;
  }, [schema4, selected]);
  const activeType = useMemo8(() => {
    if (!schema4 || !selected || selected.kind !== "type") return null;
    return getSchemaType(schema4, selected.name) ?? null;
  }, [schema4, selected]);
  const handleApplyGenerated = (rootKind, fieldName) => {
    if (!schema4) return;
    const generated = generateGraphqlOperation(schema4, rootKind, fieldName, { maxDepth: 2 });
    if (!generated) return;
    onApplyOperation(generated);
  };
  const handleInsertField = (rootKind, field) => {
    if (!schema4) return;
    const snippet = generateGraphqlFieldSnippet(schema4, field, { maxDepth: 2 });
    onInsertSnippet(snippet, rootKind, field);
  };
  const renderTypeLink = (refTypeName, formatted) => {
    const clickable = Boolean(getSchemaType(schema4, refTypeName));
    if (!clickable) {
      return /* @__PURE__ */ jsx8("span", { className: "as-gql-type-token", children: formatted });
    }
    return /* @__PURE__ */ jsx8(
      "button",
      {
        type: "button",
        className: "as-gql-type-link",
        onClick: () => handleJumpToType(refTypeName),
        children: formatted
      }
    );
  };
  const tabCounts = {
    queries: schema4?.stats.queries ?? 0,
    mutations: schema4?.stats.mutations ?? 0,
    subscriptions: schema4?.stats.subscriptions ?? 0,
    types: schema4?.stats.totalTypes ?? 0
  };
  const tabLabels = {
    queries: t("gqlExplorerTabQueries"),
    mutations: t("gqlExplorerTabMutations"),
    subscriptions: t("gqlExplorerTabSubscriptions"),
    types: t("gqlExplorerTabTypes")
  };
  return /* @__PURE__ */ jsxs8(
    "section",
    {
      id: "as-gql-explorer-panel",
      className: "as-gql-explorer",
      "aria-label": t("gqlExplorerTitle"),
      children: [
        /* @__PURE__ */ jsxs8("div", { className: "as-gql-explorer-header", children: [
          /* @__PURE__ */ jsxs8("div", { className: "as-gql-explorer-title", children: [
            /* @__PURE__ */ jsx8(BookOpen, { size: 13 }),
            /* @__PURE__ */ jsx8("span", { children: t("gqlExplorerTitle") }),
            schema4 && /* @__PURE__ */ jsxs8("span", { className: "as-gql-explorer-stats as-tabular", children: [
              schema4.stats.queries,
              " Q \xB7 ",
              schema4.stats.mutations,
              " M \xB7 ",
              schema4.stats.totalTypes,
              " ",
              t("gqlExplorerTabTypes")
            ] })
          ] }),
          /* @__PURE__ */ jsxs8("div", { className: "as-gql-explorer-actions", children: [
            /* @__PURE__ */ jsxs8(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                disabled: introspecting,
                onClick: () => void onFetchSchema(),
                title: t("gqlFetchSchemaTooltip"),
                children: [
                  /* @__PURE__ */ jsx8(RefreshCw, { size: 11, className: introspecting ? "as-spin" : void 0 }),
                  /* @__PURE__ */ jsx8("span", { children: introspecting ? t("gqlFetchingSchema") : t("gqlFetchSchemaBtn") })
                ]
              }
            ),
            responseHasSchema && responseBodyText && /* @__PURE__ */ jsxs8(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                onClick: () => onLoadSchemaText(responseBodyText, "response"),
                children: [
                  /* @__PURE__ */ jsx8(FileBraces, { size: 11 }),
                  /* @__PURE__ */ jsx8("span", { children: t("gqlLoadFromResponseBtn") })
                ]
              }
            ),
            /* @__PURE__ */ jsx8(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                onClick: () => setPasteOpen((v) => !v),
                children: /* @__PURE__ */ jsx8("span", { children: t("gqlPasteSchemaBtn") })
              }
            ),
            schema4 && /* @__PURE__ */ jsx8(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                title: t("gqlClearSchemaBtn"),
                "aria-label": t("gqlClearSchemaBtn"),
                onClick: () => {
                  onClearSchema();
                  setSelected(null);
                  setNavStack([]);
                },
                children: /* @__PURE__ */ jsx8(Trash, { size: 11 })
              }
            ),
            /* @__PURE__ */ jsx8(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                "aria-label": t("close"),
                title: t("close"),
                onClick: onClose,
                children: /* @__PURE__ */ jsx8(X, { size: 12 })
              }
            )
          ] })
        ] }),
        pasteOpen && /* @__PURE__ */ jsxs8("div", { className: "as-gql-paste-box", children: [
          /* @__PURE__ */ jsx8(
            "textarea",
            {
              className: "as-textarea as-gql-paste-textarea",
              spellCheck: false,
              "aria-label": t("gqlPasteSchemaPlaceholder"),
              placeholder: t("gqlPasteSchemaPlaceholder"),
              value: pasteText,
              onChange: (e) => setPasteText(e.target.value)
            }
          ),
          /* @__PURE__ */ jsx8("div", { className: "as-gql-paste-actions", children: /* @__PURE__ */ jsx8(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: !pasteText.trim(),
              onClick: () => {
                const res = onLoadSchemaText(pasteText, "pasted-json");
                if (res.ok) {
                  setPasteOpen(false);
                  setPasteText("");
                }
              },
              children: /* @__PURE__ */ jsx8("span", { children: t("gqlParseSchemaBtn") })
            }
          ) })
        ] }),
        error && /* @__PURE__ */ jsx8("div", { className: "as-ws-inline-error", role: "alert", style: { margin: "6px 10px" }, children: error }),
        !schema4 ? /* @__PURE__ */ jsx8("div", { className: "as-gql-explorer-empty", children: /* @__PURE__ */ jsx8("span", { children: t("gqlExplorerEmpty") }) }) : /* @__PURE__ */ jsxs8(Fragment4, { children: [
          /* @__PURE__ */ jsxs8("div", { className: "as-gql-explorer-controls", children: [
            /* @__PURE__ */ jsxs8("div", { className: "as-gql-explorer-search", children: [
              /* @__PURE__ */ jsx8(Search, { size: 12, className: "as-gql-search-icon" }),
              /* @__PURE__ */ jsx8(
                Input,
                {
                  value: searchQuery,
                  onChange: (e) => setSearchQuery(e.target.value),
                  placeholder: t("gqlExplorerSearchPlaceholder"),
                  "aria-label": t("gqlExplorerSearchPlaceholder"),
                  className: "h-7 flex-1 text-xs"
                }
              ),
              searchQuery && /* @__PURE__ */ jsx8(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  "aria-label": t("gqlClearSearch"),
                  onClick: () => setSearchQuery(""),
                  children: /* @__PURE__ */ jsx8(X, { size: 11 })
                }
              )
            ] }),
            !searchQuery.trim() && /* @__PURE__ */ jsx8(
              "div",
              {
                className: "as-gql-explorer-tabs",
                role: "tablist",
                "aria-label": t("gqlExplorerTitle"),
                children: EXPLORER_TABS.map((tab) => {
                  const isActive = effectiveTab === tab;
                  return /* @__PURE__ */ jsxs8(
                    "button",
                    {
                      ref: (el) => {
                        tabRefs.current[tab] = el;
                      },
                      id: `as-gql-tab-${tab}`,
                      type: "button",
                      role: "tab",
                      "aria-selected": isActive,
                      "aria-controls": `as-gql-panel-${tab}`,
                      tabIndex: isActive ? 0 : -1,
                      className: `as-gql-explorer-tab ${isActive ? "active" : ""}`,
                      onClick: () => setActiveTab(tab),
                      onKeyDown: (e) => handleTabKeyDown(e, tab),
                      children: [
                        /* @__PURE__ */ jsx8("span", { children: tabLabels[tab] }),
                        /* @__PURE__ */ jsx8("span", { className: "as-gql-tab-count as-tabular", children: tabCounts[tab] })
                      ]
                    },
                    tab
                  );
                })
              }
            )
          ] }),
          /* @__PURE__ */ jsxs8(
            "div",
            {
              id: searchQuery.trim() ? "as-gql-panel-search" : `as-gql-panel-${effectiveTab}`,
              role: searchQuery.trim() ? "region" : "tabpanel",
              "aria-label": searchQuery.trim() ? t("gqlExplorerSearchPlaceholder") : void 0,
              "aria-labelledby": searchQuery.trim() ? void 0 : `as-gql-tab-${effectiveTab}`,
              className: "as-gql-explorer-body",
              children: [
                /* @__PURE__ */ jsx8("div", { className: "as-gql-explorer-list", children: searchQuery.trim() ? searchHits.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "as-gql-list-empty", children: t("gqlExplorerNoMatches") }) : searchHits.map((hit, i) => /* @__PURE__ */ jsxs8(
                  "button",
                  {
                    type: "button",
                    className: "as-gql-list-item",
                    onClick: () => {
                      if (hit.category === "query" || hit.category === "mutation" || hit.category === "subscription") {
                        selectWithHistory({ kind: hit.category, name: hit.name });
                      } else if (hit.category === "type") {
                        selectWithHistory({ kind: "type", name: hit.name });
                      } else if (hit.parentType) {
                        selectWithHistory({ kind: "type", name: hit.parentType });
                      }
                    },
                    children: [
                      /* @__PURE__ */ jsxs8("span", { className: "as-gql-item-main", children: [
                        /* @__PURE__ */ jsx8("span", { className: `as-gql-kind-badge kind-${hit.category}`, children: hit.kind ?? hit.category.toUpperCase() }),
                        /* @__PURE__ */ jsx8("span", { className: "as-gql-item-name", children: hit.parentType ? `${hit.parentType}.${hit.name}` : hit.name })
                      ] }),
                      /* @__PURE__ */ jsx8("span", { className: "as-gql-item-sig", children: hit.signature })
                    ]
                  },
                  `${hit.category}-${hit.parentType ?? ""}-${hit.name}-${i}`
                )) : effectiveTab === "types" ? schema4.types.length === 0 ? /* @__PURE__ */ jsx8("div", { className: "as-gql-list-empty", children: t("gqlExplorerNoItems") }) : schema4.types.map((tp) => {
                  const isSelected = selected?.kind === "type" && selected.name === tp.name;
                  return /* @__PURE__ */ jsx8(
                    "button",
                    {
                      type: "button",
                      className: `as-gql-list-item ${isSelected ? "active" : ""}`,
                      "aria-current": isSelected ? "true" : void 0,
                      onClick: () => selectWithHistory({ kind: "type", name: tp.name }),
                      children: /* @__PURE__ */ jsxs8("span", { className: "as-gql-item-main", children: [
                        /* @__PURE__ */ jsx8("span", { className: `as-gql-kind-badge kind-${tp.kind.toLowerCase()}`, children: tp.kind === "INPUT_OBJECT" ? "INPUT" : tp.kind }),
                        /* @__PURE__ */ jsx8("span", { className: "as-gql-item-name", children: tp.name })
                      ] })
                    },
                    tp.name
                  );
                }) : (() => {
                  const rootKind = effectiveTab === "queries" ? "query" : effectiveTab === "mutations" ? "mutation" : "subscription";
                  const list = rootKind === "query" ? schema4.queries : rootKind === "mutation" ? schema4.mutations : schema4.subscriptions;
                  if (list.length === 0) {
                    return /* @__PURE__ */ jsx8("div", { className: "as-gql-list-empty", children: t("gqlExplorerNoItems") });
                  }
                  return list.map((f) => {
                    const isSelected = selected?.kind === rootKind && selected.name === f.name;
                    return /* @__PURE__ */ jsxs8(
                      "button",
                      {
                        type: "button",
                        className: `as-gql-list-item ${isSelected ? "active" : ""}`,
                        "aria-current": isSelected ? "true" : void 0,
                        onClick: () => selectWithHistory({ kind: rootKind, name: f.name }),
                        children: [
                          /* @__PURE__ */ jsxs8("span", { className: "as-gql-item-main", children: [
                            /* @__PURE__ */ jsx8("span", { className: "as-gql-item-name", children: f.name }),
                            f.isDeprecated && /* @__PURE__ */ jsx8("span", { className: "as-gql-deprecated-badge", children: t("gqlDeprecated") })
                          ] }),
                          /* @__PURE__ */ jsx8("span", { className: "as-gql-item-sig", children: formatGraphqlTypeRef(f.type) })
                        ]
                      },
                      f.name
                    );
                  });
                })() }),
                /* @__PURE__ */ jsxs8("div", { className: "as-gql-explorer-detail", children: [
                  navStack.length > 0 && /* @__PURE__ */ jsx8("div", { className: "as-gql-detail-nav", children: /* @__PURE__ */ jsxs8("button", { type: "button", className: "as-icon-btn", onClick: handleBack, children: [
                    /* @__PURE__ */ jsx8(ArrowLeft, { size: 11 }),
                    /* @__PURE__ */ jsx8("span", { children: t("gqlBackBtn") })
                  ] }) }),
                  activeField ? /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-content", children: [
                    /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-head", children: [
                      /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-title", children: [
                        /* @__PURE__ */ jsx8("span", { className: `as-gql-kind-badge kind-${activeField.rootKind}`, children: activeField.rootKind.toUpperCase() }),
                        /* @__PURE__ */ jsx8("strong", { children: activeField.field.name }),
                        /* @__PURE__ */ jsx8("span", { className: "as-gql-detail-colon", children: ":" }),
                        renderTypeLink(
                          unwrapGraphqlTypeRef(activeField.field.type).name,
                          formatGraphqlTypeRef(activeField.field.type)
                        )
                      ] }),
                      /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-btns", children: [
                        /* @__PURE__ */ jsxs8(
                          "button",
                          {
                            type: "button",
                            className: "as-icon-btn as-gql-primary-btn",
                            onClick: () => handleApplyGenerated(activeField.rootKind, activeField.field.name),
                            children: [
                              /* @__PURE__ */ jsx8(Sparkles, { size: 11 }),
                              /* @__PURE__ */ jsx8("span", { children: t("gqlGenerateOpBtn") })
                            ]
                          }
                        ),
                        /* @__PURE__ */ jsxs8(
                          "button",
                          {
                            type: "button",
                            className: "as-icon-btn",
                            onClick: () => handleInsertField(activeField.rootKind, activeField.field),
                            children: [
                              /* @__PURE__ */ jsx8(Plus, { size: 11 }),
                              /* @__PURE__ */ jsx8("span", { children: t("gqlInsertFieldBtn") })
                            ]
                          }
                        )
                      ] })
                    ] }),
                    activeField.field.isDeprecated && /* @__PURE__ */ jsxs8("div", { className: "as-gql-deprecation-note", children: [
                      t("gqlDeprecated"),
                      activeField.field.deprecationReason ? `: ${activeField.field.deprecationReason}` : ""
                    ] }),
                    activeField.field.description && /* @__PURE__ */ jsx8("p", { className: "as-gql-detail-desc", children: activeField.field.description }),
                    activeField.field.args.length > 0 && /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-section", children: [
                      /* @__PURE__ */ jsx8("div", { className: "as-gql-section-title", children: t("gqlArgumentsTitle") }),
                      /* @__PURE__ */ jsx8("ul", { className: "as-gql-field-list", children: activeField.field.args.map((arg) => /* @__PURE__ */ jsxs8("li", { className: "as-gql-field-row", children: [
                        /* @__PURE__ */ jsxs8("div", { className: "as-gql-field-sig", children: [
                          /* @__PURE__ */ jsx8("span", { className: "as-gql-arg-name", children: arg.name }),
                          /* @__PURE__ */ jsx8("span", { children: ": " }),
                          renderTypeLink(
                            unwrapGraphqlTypeRef(arg.type).name,
                            formatGraphqlTypeRef(arg.type)
                          ),
                          arg.defaultValue !== void 0 && arg.defaultValue !== null && /* @__PURE__ */ jsxs8("span", { className: "as-gql-default-val", children: [
                            " = ",
                            arg.defaultValue
                          ] })
                        ] }),
                        arg.description && /* @__PURE__ */ jsx8("div", { className: "as-gql-field-desc", children: arg.description })
                      ] }, arg.name)) })
                    ] })
                  ] }) : activeType ? /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-content", children: [
                    /* @__PURE__ */ jsx8("div", { className: "as-gql-detail-head", children: /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-title", children: [
                      /* @__PURE__ */ jsx8("span", { className: `as-gql-kind-badge kind-${activeType.kind.toLowerCase()}`, children: activeType.kind }),
                      /* @__PURE__ */ jsx8("strong", { children: activeType.name })
                    ] }) }),
                    activeType.description && /* @__PURE__ */ jsx8("p", { className: "as-gql-detail-desc", children: activeType.description }),
                    activeType.interfaces.length > 0 && /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-section", children: [
                      /* @__PURE__ */ jsx8("div", { className: "as-gql-section-title", children: t("gqlImplementsTitle") }),
                      /* @__PURE__ */ jsx8("div", { className: "as-gql-chip-row", children: activeType.interfaces.map((iface) => /* @__PURE__ */ jsx8("span", { children: renderTypeLink(iface, iface) }, iface)) })
                    ] }),
                    activeType.possibleTypes.length > 0 && /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-section", children: [
                      /* @__PURE__ */ jsx8("div", { className: "as-gql-section-title", children: t("gqlPossibleTypesTitle") }),
                      /* @__PURE__ */ jsx8("div", { className: "as-gql-chip-row", children: activeType.possibleTypes.map((pt) => /* @__PURE__ */ jsx8("span", { children: renderTypeLink(pt, pt) }, pt)) })
                    ] }),
                    activeType.fields.length > 0 && /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-section", children: [
                      /* @__PURE__ */ jsxs8("div", { className: "as-gql-section-title as-tabular", children: [
                        t("gqlFieldsTitle"),
                        " (",
                        activeType.fields.length,
                        ")"
                      ] }),
                      /* @__PURE__ */ jsx8("ul", { className: "as-gql-field-list", children: activeType.fields.map((f) => /* @__PURE__ */ jsxs8("li", { className: "as-gql-field-row", children: [
                        /* @__PURE__ */ jsxs8("div", { className: "as-gql-field-sig", children: [
                          /* @__PURE__ */ jsx8("span", { className: "as-gql-arg-name", children: f.name }),
                          f.args.length > 0 && /* @__PURE__ */ jsxs8("span", { className: "as-gql-arg-summary", children: [
                            "(",
                            f.args.map((a) => `${a.name}: ${formatGraphqlTypeRef(a.type)}`).join(", "),
                            ")"
                          ] }),
                          /* @__PURE__ */ jsx8("span", { children: ": " }),
                          renderTypeLink(
                            unwrapGraphqlTypeRef(f.type).name,
                            formatGraphqlTypeRef(f.type)
                          ),
                          f.isDeprecated && /* @__PURE__ */ jsx8("span", { className: "as-gql-deprecated-badge", children: t("gqlDeprecated") })
                        ] }),
                        f.description && /* @__PURE__ */ jsx8("div", { className: "as-gql-field-desc", children: f.description })
                      ] }, f.name)) })
                    ] }),
                    activeType.inputFields.length > 0 && /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-section", children: [
                      /* @__PURE__ */ jsxs8("div", { className: "as-gql-section-title as-tabular", children: [
                        t("gqlInputFieldsTitle"),
                        " (",
                        activeType.inputFields.length,
                        ")"
                      ] }),
                      /* @__PURE__ */ jsx8("ul", { className: "as-gql-field-list", children: activeType.inputFields.map((f) => /* @__PURE__ */ jsxs8("li", { className: "as-gql-field-row", children: [
                        /* @__PURE__ */ jsxs8("div", { className: "as-gql-field-sig", children: [
                          /* @__PURE__ */ jsx8("span", { className: "as-gql-arg-name", children: f.name }),
                          /* @__PURE__ */ jsx8("span", { children: ": " }),
                          renderTypeLink(
                            unwrapGraphqlTypeRef(f.type).name,
                            formatGraphqlTypeRef(f.type)
                          ),
                          f.defaultValue !== void 0 && f.defaultValue !== null && /* @__PURE__ */ jsxs8("span", { className: "as-gql-default-val", children: [
                            " = ",
                            f.defaultValue
                          ] })
                        ] }),
                        f.description && /* @__PURE__ */ jsx8("div", { className: "as-gql-field-desc", children: f.description })
                      ] }, f.name)) })
                    ] }),
                    activeType.enumValues.length > 0 && /* @__PURE__ */ jsxs8("div", { className: "as-gql-detail-section", children: [
                      /* @__PURE__ */ jsxs8("div", { className: "as-gql-section-title as-tabular", children: [
                        t("gqlEnumValuesTitle"),
                        " (",
                        activeType.enumValues.length,
                        ")"
                      ] }),
                      /* @__PURE__ */ jsx8("ul", { className: "as-gql-field-list", children: activeType.enumValues.map((ev) => /* @__PURE__ */ jsxs8("li", { className: "as-gql-field-row", children: [
                        /* @__PURE__ */ jsxs8("div", { className: "as-gql-field-sig", children: [
                          /* @__PURE__ */ jsx8("span", { className: "as-gql-enum-val", children: ev.name }),
                          ev.isDeprecated && /* @__PURE__ */ jsx8("span", { className: "as-gql-deprecated-badge", children: t("gqlDeprecated") })
                        ] }),
                        ev.description && /* @__PURE__ */ jsx8("div", { className: "as-gql-field-desc", children: ev.description })
                      ] }, ev.name)) })
                    ] })
                  ] }) : /* @__PURE__ */ jsx8("div", { className: "as-gql-detail-empty", children: t("gqlExplorerSelectHint") })
                ] })
              ]
            }
          )
        ] })
      ]
    }
  );
}

// examples/plugins/api-studio/src/client/components/ParamGrid.tsx
import { useEffect as useEffect6, useRef as useRef7, useState as useState8 } from "react";
import { jsx as jsx9, jsxs as jsxs9 } from "react/jsx-runtime";
var BUILTIN_DYNAMIC_VARS = [
  { token: "{{$uuid}}", label: "$uuid", hint: "UUID v4" },
  { token: "{{$timestamp}}", label: "$timestamp", hint: "Unix (s)" },
  { token: "{{$isoTimestamp}}", label: "$isoTimestamp", hint: "ISO 8601" },
  { token: "{{$randomInt}}", label: "$randomInt", hint: "0..9999" }
];
function makeRowId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
function ParamGrid({
  mode,
  rows,
  activeEnv,
  t,
  onChangeRows,
  onUpdatePathParam,
  ariaLabel
}) {
  const [wandRowKey, setWandRowKey] = useState8(null);
  const popoverRef = useRef7(null);
  const wandTriggerRefs = useRef7({});
  const cellInputRefs = useRef7({});
  const pendingFocusRef = useRef7(null);
  const isPath = mode === "path";
  useEffect6(() => {
    if (!wandRowKey) return;
    const onDocMouseDown = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setWandRowKey(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        const triggerKey = wandRowKey;
        setWandRowKey(null);
        if (triggerKey) {
          wandTriggerRefs.current[triggerKey]?.focus();
        }
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [wandRowKey]);
  useEffect6(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const input = cellInputRefs.current[`${pending.rowId}:${pending.field}`];
    if (input) {
      pendingFocusRef.current = null;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [rows]);
  const envVars = (activeEnv?.variables ?? []).filter((v) => v.enabled && v.key.trim());
  const hasBaseUrlVar = Boolean(activeEnv?.baseUrl) && !envVars.some((v) => v.key.trim() === "baseUrl");
  const updateRow = (rowId, patch) => {
    if (!onChangeRows) return;
    onChangeRows(rows.map((r) => r.id === rowId ? { ...r, ...patch } : r));
  };
  const removeRow = (rowId) => {
    if (!onChangeRows) return;
    onChangeRows(rows.filter((r) => r.id !== rowId));
  };
  const appendGhostRow = (patch, focusField) => {
    if (!onChangeRows) return;
    const newId = makeRowId(mode);
    const nextRow = {
      id: newId,
      key: "",
      value: "",
      enabled: true,
      type: "string",
      description: "",
      ...patch
    };
    pendingFocusRef.current = { rowId: newId, field: focusField };
    onChangeRows([...rows, nextRow]);
  };
  const insertToken = (rowKey, token, isGhost) => {
    if (isPath && onUpdatePathParam) {
      const target = rows.find((r) => r.key === rowKey);
      const current = target?.value ?? "";
      onUpdatePathParam(rowKey, { value: current ? `${current}${token}` : token });
    } else if (isGhost) {
      appendGhostRow({ value: token }, "value");
    } else {
      const target = rows.find((r) => r.id === rowKey);
      const current = target?.value ?? "";
      updateRow(rowKey, { value: current ? `${current}${token}` : token });
    }
    setWandRowKey(null);
  };
  const renderWandPopover = (rowKey, isGhost) => {
    if (wandRowKey !== rowKey) return null;
    return /* @__PURE__ */ jsxs9(
      "div",
      {
        ref: popoverRef,
        className: "as-wand-popover",
        role: "dialog",
        "aria-label": t("wandTooltip"),
        children: [
          /* @__PURE__ */ jsx9("div", { className: "as-wand-group-title", children: t("wandBuiltins") }),
          /* @__PURE__ */ jsx9("div", { className: "as-wand-list", children: BUILTIN_DYNAMIC_VARS.map((item) => /* @__PURE__ */ jsxs9(
            "button",
            {
              type: "button",
              className: "as-wand-item",
              onClick: () => insertToken(rowKey, item.token, isGhost),
              children: [
                /* @__PURE__ */ jsx9("code", { className: "as-wand-token", children: item.token }),
                /* @__PURE__ */ jsx9("span", { className: "as-wand-hint", children: item.hint })
              ]
            },
            item.token
          )) }),
          /* @__PURE__ */ jsx9("div", { className: "as-wand-group-title", children: t("wandEnvVars") }),
          /* @__PURE__ */ jsxs9("div", { className: "as-wand-list", children: [
            hasBaseUrlVar && activeEnv?.baseUrl && /* @__PURE__ */ jsxs9(
              "button",
              {
                type: "button",
                className: "as-wand-item",
                onClick: () => insertToken(rowKey, "{{baseUrl}}", isGhost),
                children: [
                  /* @__PURE__ */ jsx9("code", { className: "as-wand-token", children: "{{baseUrl}}" }),
                  /* @__PURE__ */ jsx9("span", { className: "as-wand-hint", children: activeEnv.baseUrl })
                ]
              }
            ),
            envVars.length === 0 && !hasBaseUrlVar ? /* @__PURE__ */ jsx9("div", { className: "as-wand-empty", children: t("wandNoEnvVars") }) : envVars.map((v) => {
              const token = `{{${v.key.trim()}}}`;
              return /* @__PURE__ */ jsxs9(
                "button",
                {
                  type: "button",
                  className: "as-wand-item",
                  onClick: () => insertToken(rowKey, token, isGhost),
                  children: [
                    /* @__PURE__ */ jsxs9("code", { className: "as-wand-token", children: [
                      v.secret && /* @__PURE__ */ jsx9(Lock, { size: 10, "aria-hidden": "true" }),
                      token
                    ] }),
                    /* @__PURE__ */ jsx9("span", { className: "as-wand-hint", children: v.secret ? "\u2022\u2022\u2022" : v.value || "(empty)" })
                  ]
                },
                v.id
              );
            })
          ] })
        ]
      }
    );
  };
  const keyPlaceholder = mode === "header" ? t("paramGhostHeaderPlaceholder") : t("paramGhostKeyPlaceholder");
  return /* @__PURE__ */ jsx9("div", { className: "as-param-grid-wrap", role: "region", "aria-label": ariaLabel, children: /* @__PURE__ */ jsxs9("table", { className: "as-param-grid", children: [
    /* @__PURE__ */ jsx9("thead", { children: /* @__PURE__ */ jsxs9("tr", { children: [
      /* @__PURE__ */ jsx9("th", { className: "as-pg-col-check", "aria-label": t("tryItEnableRow") }),
      /* @__PURE__ */ jsx9("th", { className: "as-pg-col-key", children: t("paramColName") }),
      /* @__PURE__ */ jsx9("th", { className: "as-pg-col-val", children: t("paramColValue") }),
      /* @__PURE__ */ jsx9("th", { className: "as-pg-col-type", children: t("paramColType") }),
      /* @__PURE__ */ jsx9("th", { className: "as-pg-col-desc", children: t("paramColDesc") }),
      !isPath && /* @__PURE__ */ jsx9("th", { className: "as-pg-col-act", "aria-label": "Actions" })
    ] }) }),
    /* @__PURE__ */ jsxs9("tbody", { children: [
      rows.map((row) => {
        const rowKey = isPath ? row.key : row.id;
        const rowType = row.type ?? "string";
        return /* @__PURE__ */ jsxs9("tr", { className: "as-pg-row", "data-disabled": !row.enabled, children: [
          /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-check", children: isPath ? /* @__PURE__ */ jsx9("span", { className: "as-pg-dot", title: t("docRequired"), "aria-hidden": "true" }) : /* @__PURE__ */ jsx9(
            "input",
            {
              type: "checkbox",
              className: "as-pg-checkbox",
              checked: row.enabled,
              "aria-label": t("tryItEnableRow"),
              onChange: (e) => updateRow(row.id, { enabled: e.target.checked })
            }
          ) }),
          /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-key", children: isPath ? /* @__PURE__ */ jsxs9(
            "div",
            {
              className: "as-pg-path-key",
              title: row.description ? `${row.key}: ${row.description}` : row.key,
              children: [
                /* @__PURE__ */ jsx9("span", { className: "font-mono", children: row.key }),
                row.required !== false && /* @__PURE__ */ jsx9("span", { className: "as-path-param-req", "aria-hidden": "true", children: "*" })
              ]
            }
          ) : /* @__PURE__ */ jsx9(
            "input",
            {
              ref: (el) => {
                cellInputRefs.current[`${row.id}:key`] = el;
              },
              type: "text",
              spellCheck: false,
              className: "as-pg-input font-mono",
              value: row.key,
              placeholder: keyPlaceholder,
              "aria-label": t("paramColName"),
              onChange: (e) => updateRow(row.id, { key: e.target.value })
            }
          ) }),
          /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-val", children: /* @__PURE__ */ jsxs9("div", { className: "as-pg-val-wrap", children: [
            /* @__PURE__ */ jsx9(
              "input",
              {
                ref: (el) => {
                  cellInputRefs.current[`${row.id}:value`] = el;
                },
                type: "text",
                spellCheck: false,
                className: "as-pg-input font-mono",
                value: row.value,
                placeholder: t("tryItValuePlaceholder"),
                "aria-label": isPath ? `Path param ${row.key}` : t("paramColValue"),
                onChange: (e) => {
                  if (isPath && onUpdatePathParam) {
                    onUpdatePathParam(row.key, { value: e.target.value });
                  } else {
                    updateRow(row.id, { value: e.target.value });
                  }
                }
              }
            ),
            /* @__PURE__ */ jsx9(
              "button",
              {
                ref: (el) => {
                  wandTriggerRefs.current[rowKey] = el;
                },
                type: "button",
                className: "as-pg-wand-btn",
                "data-active": wandRowKey === rowKey,
                title: t("wandTooltip"),
                "aria-label": t("wandTooltip"),
                onClick: () => setWandRowKey((prev) => prev === rowKey ? null : rowKey),
                children: /* @__PURE__ */ jsx9(WandSparkles, { size: 11, "aria-hidden": "true" })
              }
            ),
            renderWandPopover(rowKey, false)
          ] }) }),
          /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-type", children: /* @__PURE__ */ jsx9(
            "select",
            {
              className: "as-pg-select",
              "aria-label": t("paramColType"),
              value: rowType,
              onChange: (e) => {
                const nextType = e.target.value;
                if (isPath && onUpdatePathParam) {
                  onUpdatePathParam(row.key, { type: nextType });
                } else {
                  updateRow(row.id, { type: nextType });
                }
              },
              children: PARAM_VALUE_TYPES.map((tp) => /* @__PURE__ */ jsx9("option", { value: tp, children: tp }, tp))
            }
          ) }),
          /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-desc", children: /* @__PURE__ */ jsx9(
            "input",
            {
              ref: (el) => {
                cellInputRefs.current[`${row.id}:description`] = el;
              },
              type: "text",
              className: "as-pg-input",
              value: row.description ?? "",
              placeholder: t("paramDescPlaceholder"),
              "aria-label": t("paramColDesc"),
              onChange: (e) => {
                if (isPath && onUpdatePathParam) {
                  onUpdatePathParam(row.key, { description: e.target.value });
                } else {
                  updateRow(row.id, { description: e.target.value });
                }
              }
            }
          ) }),
          !isPath && /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-act", children: /* @__PURE__ */ jsx9(
            "button",
            {
              type: "button",
              className: "as-pg-del-btn",
              title: t("tryItRemoveRow"),
              "aria-label": t("tryItRemoveRow"),
              onClick: () => removeRow(row.id),
              children: /* @__PURE__ */ jsx9(Trash, { size: 12, "aria-hidden": "true" })
            }
          ) })
        ] }, rowKey);
      }),
      !isPath && /* @__PURE__ */ jsxs9("tr", { className: "as-pg-row as-pg-ghost-row", children: [
        /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-check", children: /* @__PURE__ */ jsx9("span", { className: "as-pg-ghost-dot", "aria-hidden": "true" }) }),
        /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-key", children: /* @__PURE__ */ jsx9(
          "input",
          {
            type: "text",
            spellCheck: false,
            className: "as-pg-input font-mono",
            value: "",
            placeholder: keyPlaceholder,
            "aria-label": keyPlaceholder,
            onChange: (e) => {
              if (e.target.value) {
                appendGhostRow({ key: e.target.value }, "key");
              }
            }
          }
        ) }),
        /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-val", children: /* @__PURE__ */ jsxs9("div", { className: "as-pg-val-wrap", children: [
          /* @__PURE__ */ jsx9(
            "input",
            {
              type: "text",
              spellCheck: false,
              className: "as-pg-input font-mono",
              value: "",
              placeholder: t("tryItValuePlaceholder"),
              "aria-label": t("paramColValue"),
              onChange: (e) => {
                if (e.target.value) {
                  appendGhostRow({ value: e.target.value }, "value");
                }
              }
            }
          ),
          /* @__PURE__ */ jsx9(
            "button",
            {
              ref: (el) => {
                wandTriggerRefs.current.__ghost__ = el;
              },
              type: "button",
              className: "as-pg-wand-btn",
              "data-active": wandRowKey === "__ghost__",
              title: t("wandTooltip"),
              "aria-label": t("wandTooltip"),
              onClick: () => setWandRowKey((prev) => prev === "__ghost__" ? null : "__ghost__"),
              children: /* @__PURE__ */ jsx9(WandSparkles, { size: 11, "aria-hidden": "true" })
            }
          ),
          renderWandPopover("__ghost__", true)
        ] }) }),
        /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-type", children: /* @__PURE__ */ jsx9("span", { className: "as-pg-ghost-type", children: "string" }) }),
        /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-desc", children: /* @__PURE__ */ jsx9(
          "input",
          {
            type: "text",
            className: "as-pg-input",
            value: "",
            placeholder: t("paramDescPlaceholder"),
            "aria-label": t("paramColDesc"),
            onChange: (e) => {
              if (e.target.value) {
                appendGhostRow({ description: e.target.value }, "description");
              }
            }
          }
        ) }),
        /* @__PURE__ */ jsx9("td", { className: "as-pg-cell as-pg-col-act" })
      ] })
    ] })
  ] }) });
}

// examples/plugins/api-studio/src/client/components/RequestSubPanels.tsx
import { useEffect as useEffect7, useMemo as useMemo9, useState as useState9 } from "react";

// examples/plugins/api-studio/src/shared/cookie-jar.ts
var IP_LITERAL_RE = /^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-fA-F:]+\]?$/u;
function normalizeCookieDomain(raw) {
  return raw.trim().replace(/^\.+/u, "").toLowerCase();
}
function normalizeCookiePath(raw) {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || !trimmed.startsWith("/")) return "/";
  return trimmed;
}
function domainMatchesCookie(cookieDomain, requestHost, hostOnly = false) {
  const cd = normalizeCookieDomain(cookieDomain);
  const rh = requestHost.trim().toLowerCase();
  if (!cd || !rh) return false;
  if (cd === rh) return true;
  if (hostOnly) return false;
  if (IP_LITERAL_RE.test(rh) || IP_LITERAL_RE.test(cd)) return false;
  return rh.endsWith(`.${cd}`);
}
function pathMatchesCookie(cookiePath, requestPath) {
  const cp = normalizeCookiePath(cookiePath);
  const rp = requestPath && requestPath.startsWith("/") ? requestPath : "/";
  if (cp === rp) return true;
  if (rp.startsWith(cp)) {
    if (cp.endsWith("/")) return true;
    if (rp.charAt(cp.length) === "/") return true;
  }
  return false;
}
function isCookieExpired(entry, nowMs = Date.now()) {
  if (!entry.expires) return false;
  const ts = Date.parse(entry.expires);
  if (Number.isNaN(ts)) return false;
  return ts <= nowMs;
}
function matchCookiesForUrl(jar, rawUrl, nowMs = Date.now()) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return [];
  }
  const isHttps = parsed.protocol === "https:";
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || "/";
  const matched = jar.filter((item) => {
    if (!item.enabled || !item.name.trim()) return false;
    if (isCookieExpired(item, nowMs)) return false;
    if (item.secure && !isHttps) return false;
    if (!domainMatchesCookie(item.domain, host, Boolean(item.hostOnly))) return false;
    if (!pathMatchesCookie(item.path, pathname)) return false;
    return true;
  });
  matched.sort((a, b) => normalizeCookiePath(b.path).length - normalizeCookiePath(a.path).length);
  return matched;
}

// examples/plugins/api-studio/src/client/components/RequestSubPanels.tsx
import { jsx as jsx10, jsxs as jsxs10 } from "react/jsx-runtime";
function CookiesTabPanel({
  ep,
  activeEnv,
  cookieJar,
  actions,
  ui,
  t
}) {
  const { Button } = ui;
  const resolvedPreviewUrl = useMemo9(() => {
    const vars = {};
    if (activeEnv?.baseUrl) vars.baseUrl = activeEnv.baseUrl;
    for (const v of activeEnv?.variables ?? []) {
      if (v.enabled && !v.secret && v.key.trim()) {
        vars[v.key.trim()] = v.value;
      }
    }
    return resolveTemplateString(ep.url.trim(), { variables: vars });
  }, [ep.url, activeEnv]);
  const matchedJarCookies = useMemo9(
    () => ep.settings?.useCookieJar === false ? [] : matchCookiesForUrl(cookieJar, resolvedPreviewUrl),
    [cookieJar, resolvedPreviewUrl, ep.settings?.useCookieJar]
  );
  return /* @__PURE__ */ jsxs10("div", { style: { display: "flex", flexDirection: "column", gap: 14 }, children: [
    /* @__PURE__ */ jsxs10("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-param-section-head", children: [
        /* @__PURE__ */ jsx10("span", { children: t("cookiePerRequest") }),
        /* @__PURE__ */ jsx10("span", { className: "as-param-section-count", children: (ep.cookies ?? []).filter((c) => c.enabled && c.key.trim()).length })
      ] }),
      /* @__PURE__ */ jsx10(
        ParamGrid,
        {
          mode: "query",
          rows: ep.cookies ?? [],
          activeEnv,
          t,
          onChangeRows: (nextRows) => actions.updateActiveEndpoint((cur) => ({ ...cur, cookies: nextRows })),
          ariaLabel: t("cookiesTab")
        }
      )
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "as-jar-preview-card", children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-jar-preview-head", children: [
        /* @__PURE__ */ jsxs10("div", { style: { display: "flex", alignItems: "center", gap: 6 }, children: [
          /* @__PURE__ */ jsx10(Cookie, { size: 13, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx10("span", { children: t("cookieJarMatching") }),
          /* @__PURE__ */ jsx10("span", { className: "as-param-section-count", children: matchedJarCookies.length })
        ] }),
        /* @__PURE__ */ jsx10(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            onClick: () => actions.setActiveModal("cookies"),
            children: t("cookieOpenManager")
          }
        )
      ] }),
      matchedJarCookies.length === 0 ? /* @__PURE__ */ jsx10("div", { className: "as-muted-note", style: { fontSize: 12 }, children: t("cookieJarNoMatch") }) : /* @__PURE__ */ jsx10("div", { className: "as-jar-preview-list", children: matchedJarCookies.map((ck) => /* @__PURE__ */ jsxs10("div", { className: "as-jar-preview-row", children: [
        /* @__PURE__ */ jsx10("code", { className: "as-cookie-name", children: ck.name }),
        /* @__PURE__ */ jsxs10("span", { className: "as-cookie-path", children: [
          ck.domain,
          ck.path
        ] }),
        /* @__PURE__ */ jsx10("code", { className: "as-cookie-val", children: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" })
      ] }, ck.id)) })
    ] })
  ] });
}
function makeStepId() {
  return `pre-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
function PreRequestTabPanel({
  ep,
  collections,
  actions,
  ui,
  t
}) {
  const { Button, Input } = ui;
  const steps = ep.preProcessors ?? [];
  const selectableEndpoints = useMemo9(() => {
    const list = [];
    for (const col of collections) {
      for (const item of col.endpoints) {
        if (item.id === ep.id) continue;
        list.push({
          id: item.id,
          label: `${col.name} / [${item.method}] ${item.name}`
        });
      }
    }
    return list;
  }, [collections, ep.id]);
  const updateSteps = (updater) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      preProcessors: updater(cur.preProcessors ?? [])
    }));
  };
  const addStep = (type) => {
    const id = makeStepId();
    if (type === "setVar") {
      updateSteps((cur) => [
        ...cur,
        { id, enabled: true, type: "setVar", targetVar: "", value: "", secret: false }
      ]);
    } else if (type === "wait") {
      updateSteps((cur) => [...cur, { id, enabled: true, type: "wait", delayMs: 300 }]);
    } else {
      updateSteps((cur) => [
        ...cur,
        {
          id,
          enabled: true,
          type: "runEndpoint",
          endpointId: selectableEndpoints[0]?.id ?? ""
        }
      ]);
    }
  };
  const moveStep = (index, delta) => {
    updateSteps((cur) => {
      const target = index + delta;
      if (target < 0 || target >= cur.length) return cur;
      const next = [...cur];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(target, 0, moved);
      return next;
    });
  };
  return /* @__PURE__ */ jsxs10("div", { style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
    /* @__PURE__ */ jsxs10("div", { className: "as-prereq-header", children: [
      /* @__PURE__ */ jsx10("span", { className: "as-muted-note", children: t("preReqTitle") }),
      /* @__PURE__ */ jsxs10("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }, children: [
        /* @__PURE__ */ jsxs10(Button, { type: "button", variant: "outline", size: "xs", onClick: () => addStep("setVar"), children: [
          /* @__PURE__ */ jsx10(Variable, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx10("span", { children: t("preReqAddSetVar") })
        ] }),
        /* @__PURE__ */ jsxs10(Button, { type: "button", variant: "outline", size: "xs", onClick: () => addStep("wait"), children: [
          /* @__PURE__ */ jsx10(Clock, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx10("span", { children: t("preReqAddWait") })
        ] }),
        /* @__PURE__ */ jsxs10(Button, { type: "button", variant: "outline", size: "xs", onClick: () => addStep("runEndpoint"), children: [
          /* @__PURE__ */ jsx10(Play, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx10("span", { children: t("preReqAddRunEndpoint") })
        ] })
      ] })
    ] }),
    steps.length === 0 ? /* @__PURE__ */ jsx10("div", { className: "as-empty", style: { padding: "24px 14px" }, children: /* @__PURE__ */ jsx10("p", { children: t("preReqEmpty") }) }) : /* @__PURE__ */ jsx10("div", { className: "as-prereq-list", children: steps.map((step, idx) => /* @__PURE__ */ jsxs10("div", { className: "as-prereq-card", "data-enabled": step.enabled, children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-prereq-card-head", children: [
        /* @__PURE__ */ jsxs10("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
          /* @__PURE__ */ jsx10(
            "input",
            {
              type: "checkbox",
              checked: step.enabled,
              onChange: () => updateSteps(
                (cur) => cur.map((s) => s.id === step.id ? { ...s, enabled: !s.enabled } : s)
              ),
              "aria-label": `${t("preReqToggleStep")} ${idx + 1}`
            }
          ),
          /* @__PURE__ */ jsxs10("span", { className: "as-prereq-index as-tabular", children: [
            "#",
            idx + 1
          ] }),
          /* @__PURE__ */ jsx10("span", { className: "as-prereq-type-label", children: step.type === "setVar" ? t("preReqSetVarLabel") : step.type === "wait" ? t("preReqWaitLabel") : t("preReqRunEndpointLabel") })
        ] }),
        /* @__PURE__ */ jsxs10("div", { style: { display: "flex", alignItems: "center", gap: 4 }, children: [
          /* @__PURE__ */ jsx10(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: idx === 0,
              onClick: () => moveStep(idx, -1),
              "aria-label": t("preReqMoveUp"),
              children: /* @__PURE__ */ jsx10(ArrowUp, { size: 11, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx10(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              disabled: idx === steps.length - 1,
              onClick: () => moveStep(idx, 1),
              "aria-label": t("preReqMoveDown"),
              children: /* @__PURE__ */ jsx10(ArrowDown, { size: 11, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx10(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              onClick: () => updateSteps((cur) => cur.filter((s) => s.id !== step.id)),
              "aria-label": t("preReqDeleteStep"),
              children: /* @__PURE__ */ jsx10(Trash, { size: 11, "aria-hidden": "true" })
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs10("div", { className: "as-prereq-card-body", children: [
        step.type === "setVar" && /* @__PURE__ */ jsxs10("div", { className: "as-prereq-setvar-grid", children: [
          /* @__PURE__ */ jsx10(
            Input,
            {
              value: step.targetVar,
              onChange: (e) => updateSteps(
                (cur) => cur.map(
                  (s) => s.id === step.id && s.type === "setVar" ? { ...s, targetVar: e.target.value } : s
                )
              ),
              placeholder: t("preReqVarNamePlaceholder"),
              spellCheck: false
            }
          ),
          /* @__PURE__ */ jsx10(
            Input,
            {
              value: step.value,
              onChange: (e) => updateSteps(
                (cur) => cur.map(
                  (s) => s.id === step.id && s.type === "setVar" ? { ...s, value: e.target.value } : s
                )
              ),
              placeholder: t("preReqVarValuePlaceholder"),
              spellCheck: false
            }
          ),
          /* @__PURE__ */ jsxs10("label", { className: "as-cookie-flag-chk", children: [
            /* @__PURE__ */ jsx10(
              "input",
              {
                type: "checkbox",
                checked: Boolean(step.secret),
                onChange: (e) => updateSteps(
                  (cur) => cur.map(
                    (s) => s.id === step.id && s.type === "setVar" ? { ...s, secret: e.target.checked } : s
                  )
                )
              }
            ),
            /* @__PURE__ */ jsx10("span", { children: t("preReqSecretFlag") })
          ] })
        ] }),
        step.type === "wait" && /* @__PURE__ */ jsxs10("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
          /* @__PURE__ */ jsx10(
            "input",
            {
              type: "number",
              className: "as-select as-tabular",
              min: 0,
              max: 5e3,
              step: 50,
              value: String(step.delayMs),
              onChange: (e) => {
                const n = Math.max(0, Math.min(5e3, Number(e.target.value) || 0));
                updateSteps(
                  (cur) => cur.map(
                    (s) => s.id === step.id && s.type === "wait" ? { ...s, delayMs: n } : s
                  )
                );
              },
              style: { width: 110 }
            }
          ),
          /* @__PURE__ */ jsx10("span", { className: "as-muted-note", children: "ms (0 \u2013 5000)" })
        ] }),
        step.type === "runEndpoint" && /* @__PURE__ */ jsxs10(
          "select",
          {
            className: "as-select",
            value: step.endpointId,
            onChange: (e) => updateSteps(
              (cur) => cur.map(
                (s) => s.id === step.id && s.type === "runEndpoint" ? { ...s, endpointId: e.target.value } : s
              )
            ),
            "aria-label": t("preReqSelectEndpoint"),
            style: { width: "100%" },
            children: [
              /* @__PURE__ */ jsx10("option", { value: "", children: t("preReqSelectEndpoint") }),
              selectableEndpoints.map((item) => /* @__PURE__ */ jsx10("option", { value: item.id, children: item.label }, item.id))
            ]
          }
        )
      ] })
    ] }, step.id)) })
  ] });
}
function RequestSettingsTabPanel({
  ep,
  actions,
  ui,
  t
}) {
  const { Switch } = ui;
  const settings = ep.settings ?? {};
  const [timeoutDraft, setTimeoutDraft] = useState9(
    settings.timeoutMs !== void 0 ? String(settings.timeoutMs) : ""
  );
  useEffect7(() => {
    setTimeoutDraft(settings.timeoutMs !== void 0 ? String(settings.timeoutMs) : "");
  }, [ep.id, settings.timeoutMs]);
  const updateSettings = (patch) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      settings: { ...cur.settings ?? {}, ...patch }
    }));
  };
  const commitTimeoutDraft = (rawInput) => {
    const raw = rawInput.trim();
    if (!raw) {
      updateSettings({ timeoutMs: void 0 });
      setTimeoutDraft("");
      return;
    }
    const n = Number(raw);
    if (Number.isFinite(n)) {
      const clamped = Math.max(500, Math.min(9e3, Math.trunc(n)));
      updateSettings({ timeoutMs: clamped });
      setTimeoutDraft(String(clamped));
    } else {
      setTimeoutDraft(settings.timeoutMs !== void 0 ? String(settings.timeoutMs) : "");
    }
  };
  return /* @__PURE__ */ jsxs10("div", { className: "as-settings-panel", children: [
    /* @__PURE__ */ jsxs10("div", { className: "as-param-section-head", style: { marginBottom: 4 }, children: [
      /* @__PURE__ */ jsx10(SlidersVertical, { size: 12, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx10("span", { children: t("settingsTitle") })
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "as-settings-row", children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-settings-meta", children: [
        /* @__PURE__ */ jsx10("div", { className: "as-settings-label", children: t("settingsTimeout") }),
        /* @__PURE__ */ jsx10("div", { className: "as-settings-desc", children: t("settingsTimeoutHint") })
      ] }),
      /* @__PURE__ */ jsx10(
        "input",
        {
          type: "number",
          className: "as-select as-tabular",
          min: 500,
          max: 9e3,
          step: 100,
          value: timeoutDraft,
          placeholder: "8500",
          "aria-label": t("settingsTimeout"),
          onChange: (e) => setTimeoutDraft(e.target.value),
          onBlur: (e) => commitTimeoutDraft(e.target.value),
          onKeyDown: (e) => {
            if (e.key === "Enter") {
              commitTimeoutDraft(timeoutDraft);
            }
          },
          style: { width: 110 }
        }
      )
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "as-settings-row", children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-settings-meta", children: [
        /* @__PURE__ */ jsx10("div", { className: "as-settings-label", children: t("settingsFollowRedirects") }),
        /* @__PURE__ */ jsx10("div", { className: "as-settings-desc", children: t("settingsFollowRedirectsHint") })
      ] }),
      /* @__PURE__ */ jsxs10("div", { style: { display: "flex", alignItems: "center", gap: 10 }, children: [
        settings.followRedirects !== false && /* @__PURE__ */ jsxs10("label", { style: { display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }, children: [
          /* @__PURE__ */ jsx10("span", { className: "as-muted-note", children: t("settingsMaxRedirects") }),
          /* @__PURE__ */ jsx10(
            "input",
            {
              type: "number",
              className: "as-select as-tabular",
              min: 0,
              max: 10,
              value: String(settings.maxRedirects ?? 5),
              onChange: (e) => {
                const n = Math.max(0, Math.min(10, Math.trunc(Number(e.target.value) || 0)));
                updateSettings({ maxRedirects: n });
              },
              style: { width: 64 }
            }
          )
        ] }),
        /* @__PURE__ */ jsx10(
          Switch,
          {
            checked: settings.followRedirects !== false,
            onCheckedChange: (checked) => updateSettings({ followRedirects: checked }),
            "aria-label": t("settingsFollowRedirects")
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "as-settings-row", children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-settings-meta", children: [
        /* @__PURE__ */ jsx10("div", { className: "as-settings-label", children: t("settingsEncodePath") }),
        /* @__PURE__ */ jsx10("div", { className: "as-settings-desc", children: t("settingsEncodePathHint") })
      ] }),
      /* @__PURE__ */ jsx10(
        Switch,
        {
          checked: settings.encodePath !== false,
          onCheckedChange: (checked) => updateSettings({ encodePath: checked }),
          "aria-label": t("settingsEncodePath")
        }
      )
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "as-settings-row", children: [
      /* @__PURE__ */ jsxs10("div", { className: "as-settings-meta", children: [
        /* @__PURE__ */ jsx10("div", { className: "as-settings-label", children: t("settingsUseCookieJar") }),
        /* @__PURE__ */ jsx10("div", { className: "as-settings-desc", children: t("settingsUseCookieJarHint") })
      ] }),
      /* @__PURE__ */ jsx10(
        Switch,
        {
          checked: settings.useCookieJar !== false,
          onCheckedChange: (checked) => updateSettings({ useCookieJar: checked }),
          "aria-label": t("settingsUseCookieJar")
        }
      )
    ] }),
    /* @__PURE__ */ jsxs10("div", { className: "as-settings-ssl-note", children: [
      /* @__PURE__ */ jsx10(ShieldCheck, { size: 13, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx10("span", { children: t("settingsSslNote") })
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/components/RequestEditor.tsx
import { jsx as jsx11, jsxs as jsxs11 } from "react/jsx-runtime";
function makeRowId2(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
function RequestEditor({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t
}) {
  const { Button, Input } = ui;
  const [subTab, setSubTab] = useState10("params");
  const [gqlExplorerOpen, setGqlExplorerOpen] = useState10(false);
  const [basePopoverOpen, setBasePopoverOpen] = useState10(false);
  const [sendMenuOpen, setSendMenuOpen] = useState10(false);
  const baseWrapRef = useRef8(null);
  const baseTriggerRef = useRef8(null);
  const sendWrapRef = useRef8(null);
  const sendCaretRef = useRef8(null);
  const subTabRefs = useRef8({});
  const ep = activeTab.endpoint;
  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;
  const activeCollection = activeTab.collectionId ? store.collections.find((c) => c.id === activeTab.collectionId) ?? null : null;
  useEffect8(() => {
    if (!basePopoverOpen && !sendMenuOpen) return;
    const onDocMouseDown = (e) => {
      const target = e.target;
      if (basePopoverOpen && baseWrapRef.current && !baseWrapRef.current.contains(target)) {
        setBasePopoverOpen(false);
      }
      if (sendMenuOpen && sendWrapRef.current && !sendWrapRef.current.contains(target)) {
        setSendMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (basePopoverOpen) {
          setBasePopoverOpen(false);
          baseTriggerRef.current?.focus();
        }
        if (sendMenuOpen) {
          setSendMenuOpen(false);
          sendCaretRef.current?.focus();
        }
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [basePopoverOpen, sendMenuOpen]);
  const activeEnvBaseUrl = useMemo10(() => {
    const explicitRow = activeEnv?.variables.find(
      (v) => v.enabled && v.key.trim() === "baseUrl" && !v.secret && v.value.trim()
    );
    return (explicitRow?.value ?? activeEnv?.baseUrl ?? "").trim();
  }, [activeEnv]);
  const serverChoices = useMemo10(() => {
    const list = [];
    if (activeEnvBaseUrl) {
      list.push({
        label: `${t("baseUrlEnvOption")} (${activeEnv?.name ?? "Env"})`,
        prefix: "{{baseUrl}}",
        displayUrl: activeEnvBaseUrl
      });
    }
    for (const srv of activeCollection?.servers ?? []) {
      const url = srv.url.trim().replace(/\/+$/u, "");
      if (!url || list.some((item) => item.displayUrl === url || item.prefix === url)) continue;
      list.push({
        label: srv.description || "Server",
        prefix: url,
        displayUrl: url
      });
    }
    return list;
  }, [activeEnvBaseUrl, activeEnv?.name, activeCollection?.servers, t]);
  const primaryBaseUrl = activeEnvBaseUrl || activeCollection?.servers?.[0]?.url?.trim() || "";
  const urlSplit = useMemo10(
    () => splitEndpointBaseUrl(ep.url, primaryBaseUrl),
    [ep.url, primaryBaseUrl]
  );
  const chipDisplayUrl = urlSplit.basePrefix === "{{baseUrl}}" ? activeEnvBaseUrl || "{{baseUrl}}" : urlSplit.basePrefix;
  const templateTokens = useMemo10(() => {
    const vars = {};
    const secretKeys = /* @__PURE__ */ new Set();
    if (activeEnv) {
      if (activeEnv.baseUrl) vars.baseUrl = activeEnv.baseUrl;
      for (const v of activeEnv.variables) {
        if (!v.enabled || !v.key.trim()) continue;
        if (v.secret) secretKeys.add(v.key.trim());
        else vars[v.key.trim()] = v.value;
      }
    }
    return extractTemplateTokens(ep.url, { variables: vars, secretKeys });
  }, [ep.url, activeEnv]);
  const effectivePathParams = useMemo10(
    () => syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters),
    [ep.url, ep.pathParams, ep.docMeta?.parameters]
  );
  const updatePathParam = (key, patch) => {
    actions.updateActiveEndpoint((cur) => {
      const synced = syncPathParams(cur.url, cur.pathParams, cur.docMeta?.parameters);
      return {
        ...cur,
        pathParams: synced.map(
          (row) => row.key === key ? { ...row, ...patch, enabled: true } : row
        )
      };
    });
  };
  const activeExtractionCount = ep.extractions.filter((r) => r.enabled && r.targetVar.trim()).length;
  const activeAssertionCount = ep.assertions.filter((r) => r.enabled).length;
  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(ep.body.content);
      actions.updateActiveEndpoint((cur) => ({
        ...cur,
        body: { ...cur.body, content: JSON.stringify(parsed, null, 2) }
      }));
    } catch {
    }
  };
  const handleGenerateExample = () => {
    const example = ep.requestSchema ? generateExampleFromSchema(ep.requestSchema) : { id: 1, name: "example", active: true };
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      body: { ...cur.body, mode: "json", content: JSON.stringify(example, null, 2) }
    }));
  };
  const handleCopyCurlFromSendMenu = async () => {
    setSendMenuOpen(false);
    const curl = buildRedactedCurl(ep, ep.url);
    try {
      await navigator.clipboard.writeText(curl);
      sdk.ui.toast({ message: t("copied"), tone: "success", durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: curl, tone: "info", durationMs: 3600 });
    }
  };
  const handleSelectBasePrefix = (prefix) => {
    setBasePopoverOpen(false);
    actions.updateActiveEndpoint((cur) => {
      const currentSplit = splitEndpointBaseUrl(cur.url, primaryBaseUrl);
      const nextPath = currentSplit.bound ? currentSplit.pathPart : cur.url.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+/u, "");
      return {
        ...cur,
        url: mergeEndpointBaseUrl(prefix, nextPath || "/")
      };
    });
  };
  const handleDetachBaseUrl = () => {
    setBasePopoverOpen(false);
    actions.updateActiveEndpoint((cur) => {
      const currentSplit = splitEndpointBaseUrl(cur.url, primaryBaseUrl);
      if (!currentSplit.bound) return cur;
      const expandedBase = currentSplit.basePrefix === "{{baseUrl}}" ? activeEnvBaseUrl : currentSplit.basePrefix;
      return {
        ...cur,
        url: expandedBase ? mergeEndpointBaseUrl(expandedBase, currentSplit.pathPart) : currentSplit.pathPart || "/"
      };
    });
  };
  return /* @__PURE__ */ jsxs11("section", { className: "as-pane", "aria-label": "Request Editor", children: [
    /* @__PURE__ */ jsxs11("div", { className: "as-url-bar", children: [
      /* @__PURE__ */ jsxs11("div", { className: "as-url-capsule", children: [
        /* @__PURE__ */ jsx11(
          "select",
          {
            "aria-label": "HTTP Method",
            className: "as-capsule-method",
            "data-method": ep.method,
            value: ep.method,
            onChange: (e) => actions.updateActiveEndpoint((cur) => ({
              ...cur,
              method: e.target.value
            })),
            children: HTTP_METHODS.map((m) => /* @__PURE__ */ jsx11("option", { value: m, children: m }, m))
          }
        ),
        /* @__PURE__ */ jsx11("span", { className: "as-capsule-sep", "aria-hidden": "true" }),
        urlSplit.bound ? /* @__PURE__ */ jsxs11("div", { className: "as-baseurl-wrap", ref: baseWrapRef, children: [
          /* @__PURE__ */ jsxs11(
            "button",
            {
              ref: baseTriggerRef,
              type: "button",
              className: "as-baseurl-chip",
              onClick: () => setBasePopoverOpen((v) => !v),
              "aria-expanded": basePopoverOpen,
              title: t("baseUrlChipTooltip"),
              children: [
                /* @__PURE__ */ jsx11("span", { className: "as-baseurl-chip-text font-mono", children: chipDisplayUrl }),
                /* @__PURE__ */ jsx11(ChevronDown, { size: 11, "aria-hidden": "true" })
              ]
            }
          ),
          basePopoverOpen && /* @__PURE__ */ jsxs11("div", { className: "as-baseurl-popover", role: "dialog", "aria-label": t("baseUrlPopoverTitle"), children: [
            /* @__PURE__ */ jsx11("div", { className: "as-baseurl-popover-title", children: t("baseUrlPopoverTitle") }),
            serverChoices.length === 0 ? /* @__PURE__ */ jsx11("div", { className: "as-wand-empty", children: t("baseUrlNoServers") }) : serverChoices.map((srv) => /* @__PURE__ */ jsxs11(
              "button",
              {
                type: "button",
                className: "as-baseurl-option",
                "data-active": urlSplit.basePrefix === srv.prefix || chipDisplayUrl === srv.displayUrl,
                onClick: () => handleSelectBasePrefix(srv.prefix),
                children: [
                  /* @__PURE__ */ jsx11("span", { className: "as-baseurl-option-label", children: srv.label }),
                  /* @__PURE__ */ jsx11("code", { className: "as-baseurl-option-url", children: srv.displayUrl })
                ]
              },
              srv.prefix
            )),
            /* @__PURE__ */ jsx11("div", { className: "as-dropdown-sep", role: "separator" }),
            /* @__PURE__ */ jsxs11(
              "button",
              {
                type: "button",
                className: "as-baseurl-action",
                onClick: handleDetachBaseUrl,
                children: [
                  /* @__PURE__ */ jsx11(Unlink2, { size: 12, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx11("span", { children: t("baseUrlDetach") })
                ]
              }
            )
          ] })
        ] }) : serverChoices.length > 0 ? /* @__PURE__ */ jsxs11("div", { className: "as-baseurl-wrap", ref: baseWrapRef, children: [
          /* @__PURE__ */ jsx11(
            "button",
            {
              ref: baseTriggerRef,
              type: "button",
              className: "as-baseurl-bind-btn",
              onClick: () => setBasePopoverOpen((v) => !v),
              "aria-expanded": basePopoverOpen,
              title: t("baseUrlBindEnv"),
              "aria-label": t("baseUrlBindEnv"),
              children: /* @__PURE__ */ jsx11(Link2, { size: 12, "aria-hidden": "true" })
            }
          ),
          basePopoverOpen && /* @__PURE__ */ jsxs11("div", { className: "as-baseurl-popover", role: "dialog", "aria-label": t("baseUrlPopoverTitle"), children: [
            /* @__PURE__ */ jsx11("div", { className: "as-baseurl-popover-title", children: t("baseUrlPopoverTitle") }),
            serverChoices.map((srv) => /* @__PURE__ */ jsxs11(
              "button",
              {
                type: "button",
                className: "as-baseurl-option",
                onClick: () => handleSelectBasePrefix(srv.prefix),
                children: [
                  /* @__PURE__ */ jsx11("span", { className: "as-baseurl-option-label", children: srv.label }),
                  /* @__PURE__ */ jsx11("code", { className: "as-baseurl-option-url", children: srv.displayUrl })
                ]
              },
              srv.prefix
            ))
          ] })
        ] }) : null,
        /* @__PURE__ */ jsx11(
          "input",
          {
            type: "text",
            value: urlSplit.bound ? urlSplit.pathPart : ep.url,
            spellCheck: false,
            placeholder: urlSplit.bound ? t("urlPathPlaceholder") : "https://api.example.com/v1/users or {{baseUrl}}/items",
            "aria-label": "Request URL",
            className: "as-capsule-input font-mono",
            onChange: (e) => {
              const rawVal = e.target.value;
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                url: urlSplit.bound ? mergeEndpointBaseUrl(urlSplit.basePrefix, rawVal) : rawVal
              }));
            },
            onKeyDown: (e) => {
              if (e.key === "Enter" && !activeTab.sending && ep.url.trim()) {
                e.preventDefault();
                void actions.sendActiveRequest();
              }
            }
          }
        )
      ] }),
      /* @__PURE__ */ jsxs11("div", { className: "as-split-send", ref: sendWrapRef, children: [
        /* @__PURE__ */ jsxs11(
          Button,
          {
            type: "button",
            variant: "default",
            size: "sm",
            className: "as-split-send-main",
            disabled: activeTab.sending || !ep.url.trim(),
            onClick: () => void actions.sendActiveRequest(),
            children: [
              activeTab.sending ? /* @__PURE__ */ jsx11(LoaderCircle, { size: 13, className: "as-spin", "aria-hidden": "true" }) : /* @__PURE__ */ jsx11(Send, { size: 13, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx11("span", { children: activeTab.sending ? t("sending") : t("send") })
            ]
          }
        ),
        /* @__PURE__ */ jsx11(
          "button",
          {
            ref: sendCaretRef,
            type: "button",
            className: "as-split-send-caret",
            disabled: !ep.url.trim(),
            "aria-expanded": sendMenuOpen,
            "aria-haspopup": "menu",
            "aria-label": t("sendMenuAria"),
            title: t("sendMenuAria"),
            onClick: () => setSendMenuOpen((v) => !v),
            children: /* @__PURE__ */ jsx11(ChevronDown, { size: 12, "aria-hidden": "true" })
          }
        ),
        sendMenuOpen && /* @__PURE__ */ jsxs11("div", { className: "as-dropdown-menu", role: "menu", children: [
          /* @__PURE__ */ jsxs11(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setSendMenuOpen(false);
                actions.openSseFromEndpoint(ep);
              },
              children: [
                /* @__PURE__ */ jsx11(Activity, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx11("span", { children: t("sseStreamCurrent") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs11(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => void handleCopyCurlFromSendMenu(),
              children: [
                /* @__PURE__ */ jsx11(Copy, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx11("span", { children: t("copyCurl") })
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs11(
        Button,
        {
          type: "button",
          variant: "outline",
          size: "sm",
          onClick: () => void actions.saveActiveEndpoint(),
          children: [
            /* @__PURE__ */ jsx11(Save, { size: 13, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx11("span", { children: t("save") })
          ]
        }
      )
    ] }),
    templateTokens.length > 0 && /* @__PURE__ */ jsx11("div", { className: "as-var-chips", "aria-label": "Template Variables", children: templateTokens.map((tok) => /* @__PURE__ */ jsxs11(
      "span",
      {
        className: "as-var-chip",
        "data-resolved": tok.resolved,
        title: `${tok.raw} \u2192 ${tok.preview}`,
        children: [
          tok.isSecret && /* @__PURE__ */ jsx11(Lock, { size: 9, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx11("span", { children: tok.raw }),
          /* @__PURE__ */ jsxs11("span", { style: { opacity: 0.75 }, children: [
            "\u2192 ",
            tok.preview.slice(0, 32)
          ] })
        ]
      },
      tok.name
    )) }),
    /* @__PURE__ */ jsxs11("div", { className: "as-subtabs", children: [
      /* @__PURE__ */ jsx11(
        "div",
        {
          className: "as-subtabs-left",
          role: "tablist",
          onKeyDown: (e) => {
            const order = ["params", "body", "headers", "cookies", "auth", "prereq", "rules", "settings"];
            const idx = order.indexOf(subTab);
            let next = null;
            if (e.key === "ArrowRight") next = order[(idx + 1) % order.length] ?? null;
            else if (e.key === "ArrowLeft")
              next = order[(idx - 1 + order.length) % order.length] ?? null;
            else if (e.key === "Home") next = order[0] ?? null;
            else if (e.key === "End") next = order[order.length - 1] ?? null;
            if (next) {
              e.preventDefault();
              setSubTab(next);
              subTabRefs.current[next]?.focus();
            }
          },
          children: [
            [
              "params",
              `${t("tabParams")} (${effectivePathParams.length + ep.params.filter((p) => p.enabled && p.key).length})`
            ],
            ["body", t("tabBody")],
            ["headers", `${t("tabHeaders")} (${ep.headers.filter((h) => h.enabled && h.key).length})`],
            [
              "cookies",
              `${t("cookiesTab")}${(ep.cookies ?? []).filter((c) => c.enabled && c.key).length > 0 ? ` (${(ep.cookies ?? []).filter((c) => c.enabled && c.key).length})` : ""}`
            ],
            ["auth", `${t("tabAuth")}${ep.auth.type !== "none" ? ` \xB7 ${ep.auth.type}` : ""}`],
            [
              "prereq",
              `${t("preRequestTab")}${(ep.preProcessors ?? []).filter((s) => s.enabled).length > 0 ? ` (${(ep.preProcessors ?? []).filter((s) => s.enabled).length})` : ""}`
            ],
            ["rules", `${t("tabRules")} (${activeExtractionCount + activeAssertionCount})`],
            ["settings", t("settingsTab")]
          ].map(([id, label]) => /* @__PURE__ */ jsx11(
            "button",
            {
              ref: (el) => {
                subTabRefs.current[id] = el;
              },
              type: "button",
              role: "tab",
              "aria-selected": subTab === id,
              tabIndex: subTab === id ? 0 : -1,
              className: "as-subtab-btn",
              "data-active": subTab === id,
              onClick: () => setSubTab(id),
              children: label
            },
            id
          ))
        }
      ),
      subTab === "body" && ep.body.mode !== "graphql" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", alignItems: "center", gap: 4 }, children: [
        /* @__PURE__ */ jsxs11("button", { type: "button", className: "as-icon-btn", onClick: handleFormatJson, children: [
          /* @__PURE__ */ jsx11(WandSparkles, { size: 11 }),
          /* @__PURE__ */ jsx11("span", { children: t("format") })
        ] }),
        /* @__PURE__ */ jsxs11("button", { type: "button", className: "as-icon-btn", onClick: handleGenerateExample, children: [
          /* @__PURE__ */ jsx11(Sparkles, { size: 11 }),
          /* @__PURE__ */ jsx11("span", { children: t("generateExample") })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs11("div", { className: "as-pane-scroll", children: [
      subTab === "params" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", flexDirection: "column", gap: 14 }, children: [
        effectivePathParams.length > 0 && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
          /* @__PURE__ */ jsxs11("div", { className: "as-param-section-head", children: [
            /* @__PURE__ */ jsx11("span", { children: t("docPathParams") }),
            /* @__PURE__ */ jsx11("span", { className: "as-param-section-count", children: effectivePathParams.length })
          ] }),
          /* @__PURE__ */ jsx11(
            ParamGrid,
            {
              mode: "path",
              rows: effectivePathParams,
              activeEnv,
              t,
              onUpdatePathParam: updatePathParam,
              ariaLabel: t("docPathParams")
            }
          )
        ] }),
        /* @__PURE__ */ jsxs11("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
          effectivePathParams.length > 0 && /* @__PURE__ */ jsxs11("div", { className: "as-param-section-head", children: [
            /* @__PURE__ */ jsx11("span", { children: t("docQueryParams") }),
            /* @__PURE__ */ jsx11("span", { className: "as-param-section-count", children: ep.params.filter((p) => p.enabled && p.key).length })
          ] }),
          /* @__PURE__ */ jsx11(
            ParamGrid,
            {
              mode: "query",
              rows: ep.params,
              activeEnv,
              t,
              onChangeRows: (nextRows) => actions.updateActiveEndpoint((cur) => ({ ...cur, params: nextRows })),
              ariaLabel: t("docQueryParams")
            }
          )
        ] })
      ] }),
      subTab === "headers" && /* @__PURE__ */ jsx11(
        ParamGrid,
        {
          mode: "header",
          rows: ep.headers,
          activeEnv,
          t,
          onChangeRows: (nextRows) => actions.updateActiveEndpoint((cur) => ({ ...cur, headers: nextRows })),
          ariaLabel: t("tabHeaders")
        }
      ),
      subTab === "cookies" && /* @__PURE__ */ jsx11(
        CookiesTabPanel,
        {
          ep,
          activeEnv,
          cookieJar: store.cookies,
          actions,
          ui,
          t
        }
      ),
      subTab === "prereq" && /* @__PURE__ */ jsx11(
        PreRequestTabPanel,
        {
          ep,
          collections: store.collections,
          actions,
          ui,
          t
        }
      ),
      subTab === "settings" && /* @__PURE__ */ jsx11(
        RequestSettingsTabPanel,
        {
          ep,
          actions,
          ui,
          t
        }
      ),
      subTab === "auth" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", flexDirection: "column", gap: 8, maxWidth: 460 }, children: [
        /* @__PURE__ */ jsxs11(
          "select",
          {
            "aria-label": "Auth Type",
            className: "as-env-select",
            style: { maxWidth: 200 },
            value: ep.auth.type,
            onChange: (e) => {
              const nextType = e.target.value;
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: nextType === "bearer" ? { type: "bearer", token: "{{token}}" } : nextType === "basic" ? { type: "basic", username: "", password: "" } : nextType === "apikey" ? { type: "apikey", key: "X-API-Key", value: "", in: "header" } : { type: "none" }
              }));
            },
            children: [
              /* @__PURE__ */ jsx11("option", { value: "none", children: "No Auth" }),
              /* @__PURE__ */ jsx11("option", { value: "bearer", children: "Bearer Token" }),
              /* @__PURE__ */ jsx11("option", { value: "basic", children: "Basic Auth" }),
              /* @__PURE__ */ jsx11("option", { value: "apikey", children: "API Key" })
            ]
          }
        ),
        ep.auth.type === "bearer" && /* @__PURE__ */ jsx11(
          Input,
          {
            value: ep.auth.token,
            placeholder: "Bearer token or {{accessToken}}",
            className: "h-8 font-mono text-xs",
            onChange: (e) => actions.updateActiveEndpoint((cur) => ({
              ...cur,
              auth: { type: "bearer", token: e.target.value }
            }))
          }
        ),
        ep.auth.type === "basic" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", gap: 6 }, children: [
          /* @__PURE__ */ jsx11(
            Input,
            {
              value: ep.auth.username,
              placeholder: "Username",
              className: "h-8 flex-1 text-xs",
              onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: cur.auth.type === "basic" ? { ...cur.auth, username: e.target.value } : { type: "basic", username: e.target.value, password: "" }
              }))
            }
          ),
          /* @__PURE__ */ jsx11(
            Input,
            {
              type: "password",
              value: ep.auth.password,
              placeholder: "Password or {{secretPassword}}",
              className: "h-8 flex-1 text-xs",
              onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: cur.auth.type === "basic" ? { ...cur.auth, password: e.target.value } : { type: "basic", username: "", password: e.target.value }
              }))
            }
          )
        ] }),
        ep.auth.type === "apikey" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", gap: 6 }, children: [
          /* @__PURE__ */ jsx11(
            Input,
            {
              value: ep.auth.key,
              placeholder: "Key (e.g. X-API-Key)",
              className: "h-8 flex-1 text-xs",
              onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: cur.auth.type === "apikey" ? { ...cur.auth, key: e.target.value } : { type: "apikey", key: e.target.value, value: "", in: "header" }
              }))
            }
          ),
          /* @__PURE__ */ jsx11(
            Input,
            {
              value: ep.auth.value,
              placeholder: "Value or {{apiKey}}",
              className: "h-8 flex-1 text-xs",
              onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: cur.auth.type === "apikey" ? { ...cur.auth, value: e.target.value } : { type: "apikey", key: "X-API-Key", value: e.target.value, in: "header" }
              }))
            }
          ),
          /* @__PURE__ */ jsxs11(
            "select",
            {
              className: "as-env-select",
              value: ep.auth.in,
              onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: cur.auth.type === "apikey" ? { ...cur.auth, in: e.target.value === "query" ? "query" : "header" } : { type: "apikey", key: "X-API-Key", value: "", in: "header" }
              })),
              children: [
                /* @__PURE__ */ jsx11("option", { value: "header", children: "Header" }),
                /* @__PURE__ */ jsx11("option", { value: "query", children: "Query" })
              ]
            }
          )
        ] })
      ] }),
      subTab === "body" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", flexDirection: "column", gap: 8, height: "100%" }, children: [
        /* @__PURE__ */ jsx11("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: ["none", "json", "graphql", "text", "form-urlencoded"].map((mode) => /* @__PURE__ */ jsxs11("label", { style: { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5 }, children: [
          /* @__PURE__ */ jsx11(
            "input",
            {
              type: "radio",
              name: `body-mode-${activeTab.tabId}`,
              checked: ep.body.mode === mode,
              onChange: () => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                method: mode === "graphql" && cur.method === "GET" ? "POST" : cur.method,
                body: {
                  ...cur.body,
                  mode,
                  ...mode === "graphql" && !cur.body.graphql ? { graphql: { query: "", variables: "" } } : {}
                }
              }))
            }
          ),
          /* @__PURE__ */ jsx11("span", { children: mode === "graphql" ? "GraphQL" : mode })
        ] }, mode)) }),
        ep.body.mode === "graphql" ? (() => {
          const gql = ep.body.graphql ?? { query: "", variables: "", operationName: "" };
          let varsError = null;
          if (gql.variables && gql.variables.trim()) {
            try {
              const parsed = JSON.parse(gql.variables);
              if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                varsError = t("gqlVariablesObjectError");
              }
            } catch (err) {
              varsError = err instanceof Error ? err.message : t("gqlVariablesInvalidJson");
            }
          }
          return /* @__PURE__ */ jsxs11("div", { className: "as-gql-editor", children: [
            /* @__PURE__ */ jsxs11("div", { className: "as-gql-toolbar", children: [
              /* @__PURE__ */ jsx11(
                Input,
                {
                  value: gql.operationName ?? "",
                  placeholder: t("gqlOperationNamePlaceholder"),
                  "aria-label": t("gqlOperationNameLabel"),
                  spellCheck: false,
                  className: "h-7 flex-1 font-mono text-xs",
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    body: {
                      ...cur.body,
                      graphql: {
                        query: cur.body.graphql?.query ?? "",
                        variables: cur.body.graphql?.variables ?? "",
                        operationName: e.target.value
                      }
                    }
                  }))
                }
              ),
              /* @__PURE__ */ jsx11(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  title: t("gqlIntrospectTooltip"),
                  onClick: () => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    method: cur.method === "GET" ? "POST" : cur.method,
                    body: {
                      ...cur.body,
                      mode: "graphql",
                      graphql: {
                        query: GRAPHQL_INTROSPECTION_QUERY,
                        variables: cur.body.graphql?.variables ?? "",
                        operationName: "IntrospectionQuery"
                      }
                    }
                  })),
                  children: /* @__PURE__ */ jsx11("span", { children: t("gqlIntrospectBtn") })
                }
              ),
              /* @__PURE__ */ jsxs11(
                "button",
                {
                  type: "button",
                  className: `as-icon-btn ${gqlExplorerOpen ? "as-gql-schema-btn-active" : ""}`,
                  "aria-expanded": gqlExplorerOpen,
                  "aria-controls": gqlExplorerOpen ? "as-gql-explorer-panel" : void 0,
                  onClick: () => setGqlExplorerOpen((v) => !v),
                  children: [
                    /* @__PURE__ */ jsx11(BookOpen, { size: 11 }),
                    /* @__PURE__ */ jsx11("span", { children: t("gqlSchemaBtn") }),
                    store.graphqlSchemas[activeTab.tabId] && /* @__PURE__ */ jsx11("span", { className: "as-gql-schema-count as-tabular", children: store.graphqlSchemas[activeTab.tabId].schema.stats.totalTypes })
                  ]
                }
              ),
              /* @__PURE__ */ jsx11(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  disabled: !gql.variables?.trim() || Boolean(varsError),
                  onClick: () => {
                    if (!gql.variables?.trim()) return;
                    try {
                      const formatted = JSON.stringify(JSON.parse(gql.variables), null, 2);
                      actions.updateActiveEndpoint((cur) => ({
                        ...cur,
                        body: {
                          ...cur.body,
                          graphql: {
                            query: cur.body.graphql?.query ?? "",
                            variables: formatted,
                            operationName: cur.body.graphql?.operationName
                          }
                        }
                      }));
                    } catch {
                    }
                  },
                  children: /* @__PURE__ */ jsx11("span", { children: t("gqlFormatVarsBtn") })
                }
              )
            ] }),
            gqlExplorerOpen && /* @__PURE__ */ jsx11(
              GraphqlSchemaExplorer,
              {
                ui,
                t,
                schemaEntry: store.graphqlSchemas[activeTab.tabId] ?? null,
                introspecting: store.graphqlIntrospectingTabId === activeTab.tabId,
                error: store.graphqlSchemaErrors[activeTab.tabId] ?? null,
                responseBodyText: activeTab.response?.body ?? null,
                onFetchSchema: actions.introspectActiveGraphql,
                onLoadSchemaText: actions.loadGraphqlSchemaFromText,
                onClearSchema: actions.clearActiveGraphqlSchema,
                onApplyOperation: (generated) => actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  method: cur.method === "GET" ? "POST" : cur.method,
                  body: {
                    ...cur.body,
                    mode: "graphql",
                    graphql: {
                      query: generated.query,
                      variables: generated.variables,
                      operationName: generated.operationName
                    }
                  }
                })),
                onInsertSnippet: (snippet, rootKind, field) => actions.updateActiveEndpoint((cur) => {
                  const existing = cur.body.graphql?.query ?? "";
                  const nextQuery = insertGraphqlFieldSnippet(existing, snippet, rootKind, field);
                  return {
                    ...cur,
                    method: cur.method === "GET" ? "POST" : cur.method,
                    body: {
                      ...cur.body,
                      mode: "graphql",
                      graphql: {
                        query: nextQuery,
                        variables: cur.body.graphql?.variables ?? "",
                        operationName: cur.body.graphql?.operationName
                      }
                    }
                  };
                }),
                onClose: () => setGqlExplorerOpen(false)
              },
              activeTab.tabId
            ),
            /* @__PURE__ */ jsxs11("div", { className: "as-gql-split", children: [
              /* @__PURE__ */ jsxs11("div", { className: "as-gql-pane", children: [
                /* @__PURE__ */ jsx11("div", { className: "as-gql-pane-label", children: t("gqlQueryLabel") }),
                /* @__PURE__ */ jsx11(
                  "textarea",
                  {
                    className: "as-textarea as-gql-textarea",
                    spellCheck: false,
                    autoComplete: "off",
                    "aria-label": t("gqlQueryLabel"),
                    placeholder: "query GetUser($id: ID!) {\n  user(id: $id) {\n    id\n    name\n  }\n}",
                    value: gql.query,
                    onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      body: {
                        ...cur.body,
                        graphql: {
                          query: e.target.value,
                          variables: cur.body.graphql?.variables ?? "",
                          operationName: cur.body.graphql?.operationName
                        }
                      }
                    }))
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs11("div", { className: "as-gql-pane", children: [
                /* @__PURE__ */ jsx11("div", { className: "as-gql-pane-label", children: t("gqlVariablesLabel") }),
                /* @__PURE__ */ jsx11(
                  "textarea",
                  {
                    className: "as-textarea as-gql-textarea",
                    spellCheck: false,
                    autoComplete: "off",
                    "aria-label": t("gqlVariablesLabel"),
                    placeholder: '{\n  "id": "1"\n}',
                    value: gql.variables ?? "",
                    onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      body: {
                        ...cur.body,
                        graphql: {
                          query: cur.body.graphql?.query ?? "",
                          variables: e.target.value,
                          operationName: cur.body.graphql?.operationName
                        }
                      }
                    }))
                  }
                ),
                varsError && /* @__PURE__ */ jsx11("div", { className: "as-ws-inline-error", role: "alert", children: varsError })
              ] })
            ] })
          ] });
        })() : ep.body.mode === "json" || ep.body.mode === "text" || ep.body.mode === "raw" ? /* @__PURE__ */ jsx11(
          "textarea",
          {
            className: "as-textarea",
            spellCheck: false,
            value: ep.body.content,
            placeholder: ep.body.mode === "json" ? '{\n  "key": "value"\n}' : "Raw body\u2026",
            onChange: (e) => actions.updateActiveEndpoint((cur) => ({
              ...cur,
              body: { ...cur.body, content: e.target.value }
            }))
          }
        ) : ep.body.mode === "form-urlencoded" ? /* @__PURE__ */ jsxs11("div", { className: "as-kv-grid", children: [
          (ep.body.formRows ?? []).map((row) => /* @__PURE__ */ jsxs11("div", { className: "as-kv-row", children: [
            /* @__PURE__ */ jsx11(
              "input",
              {
                type: "checkbox",
                checked: row.enabled,
                onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: {
                    ...cur.body,
                    formRows: (cur.body.formRows ?? []).map(
                      (r) => r.id === row.id ? { ...r, enabled: e.target.checked } : r
                    )
                  }
                }))
              }
            ),
            /* @__PURE__ */ jsx11(
              Input,
              {
                value: row.key,
                placeholder: "Field",
                className: "h-7 flex-1 text-xs",
                onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: {
                    ...cur.body,
                    formRows: (cur.body.formRows ?? []).map(
                      (r) => r.id === row.id ? { ...r, key: e.target.value } : r
                    )
                  }
                }))
              }
            ),
            /* @__PURE__ */ jsx11(
              Input,
              {
                value: row.value,
                placeholder: "Value",
                className: "h-7 flex-1 text-xs",
                onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  body: {
                    ...cur.body,
                    formRows: (cur.body.formRows ?? []).map(
                      (r) => r.id === row.id ? { ...r, value: e.target.value } : r
                    )
                  }
                }))
              }
            )
          ] }, row.id)),
          /* @__PURE__ */ jsx11("div", { children: /* @__PURE__ */ jsxs11(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              onClick: () => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: {
                  ...cur.body,
                  formRows: [
                    ...cur.body.formRows ?? [],
                    { id: makeRowId2("form"), key: "", value: "", enabled: true }
                  ]
                }
              })),
              children: [
                /* @__PURE__ */ jsx11(Plus, { size: 11 }),
                /* @__PURE__ */ jsx11("span", { children: "Add Field" })
              ]
            }
          ) })
        ] }) : /* @__PURE__ */ jsx11("div", { style: { color: "var(--ui-muted-foreground)", fontSize: 11.5 }, children: "This request does not have a body." })
      ] }),
      subTab === "rules" && /* @__PURE__ */ jsxs11("div", { style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
        /* @__PURE__ */ jsxs11("div", { children: [
          /* @__PURE__ */ jsx11("div", { style: { fontWeight: 600, marginBottom: 6 }, children: "Post-Response Extractions (JSONPath / Header \u2192 Active Env)" }),
          /* @__PURE__ */ jsxs11("div", { className: "as-kv-grid", children: [
            ep.extractions.map((rule) => /* @__PURE__ */ jsxs11("div", { className: "as-kv-row", children: [
              /* @__PURE__ */ jsx11(
                "input",
                {
                  type: "checkbox",
                  checked: rule.enabled,
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map(
                      (r) => r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsxs11(
                "select",
                {
                  className: "as-env-select",
                  value: rule.source,
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map(
                      (r) => r.id === rule.id ? { ...r, source: e.target.value } : r
                    )
                  })),
                  children: [
                    /* @__PURE__ */ jsx11("option", { value: "jsonpath", children: "JSONPath" }),
                    /* @__PURE__ */ jsx11("option", { value: "header", children: "Header" }),
                    /* @__PURE__ */ jsx11("option", { value: "status", children: "Status" })
                  ]
                }
              ),
              /* @__PURE__ */ jsx11(
                Input,
                {
                  value: rule.expression,
                  placeholder: "$.data.token",
                  className: "h-7 flex-1 font-mono text-xs",
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map(
                      (r) => r.id === rule.id ? { ...r, expression: e.target.value } : r
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsx11(
                Input,
                {
                  value: rule.targetVar,
                  placeholder: "targetVar",
                  className: "h-7 w-28 font-mono text-xs",
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map(
                      (r) => r.id === rule.id ? { ...r, targetVar: e.target.value } : r
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsxs11("label", { style: { display: "inline-flex", alignItems: "center", gap: 3, fontSize: 11 }, children: [
                /* @__PURE__ */ jsx11(
                  "input",
                  {
                    type: "checkbox",
                    checked: Boolean(rule.secret),
                    onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      extractions: cur.extractions.map(
                        (r) => r.id === rule.id ? { ...r, secret: e.target.checked } : r
                      )
                    }))
                  }
                ),
                /* @__PURE__ */ jsx11("span", { children: "Secret" })
              ] }),
              /* @__PURE__ */ jsx11(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  "aria-label": t("tryItRemoveRow"),
                  title: t("tryItRemoveRow"),
                  onClick: () => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.filter((r) => r.id !== rule.id)
                  })),
                  children: /* @__PURE__ */ jsx11(Trash, { size: 11, "aria-hidden": "true" })
                }
              )
            ] }, rule.id)),
            /* @__PURE__ */ jsx11("div", { children: /* @__PURE__ */ jsxs11(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                onClick: () => actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  extractions: [
                    ...cur.extractions,
                    {
                      id: makeRowId2("ext"),
                      enabled: true,
                      source: "jsonpath",
                      expression: "$.data.token",
                      targetVar: "token",
                      secret: true
                    }
                  ]
                })),
                children: [
                  /* @__PURE__ */ jsx11(Plus, { size: 11 }),
                  /* @__PURE__ */ jsx11("span", { children: "Add Extraction" })
                ]
              }
            ) })
          ] })
        ] }),
        /* @__PURE__ */ jsxs11("div", { children: [
          /* @__PURE__ */ jsx11("div", { style: { fontWeight: 600, marginBottom: 6 }, children: "Assertions" }),
          /* @__PURE__ */ jsxs11("div", { className: "as-kv-grid", children: [
            ep.assertions.map((rule) => /* @__PURE__ */ jsxs11("div", { className: "as-kv-row", children: [
              /* @__PURE__ */ jsx11(
                "input",
                {
                  type: "checkbox",
                  checked: rule.enabled,
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.map(
                      (r) => r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsxs11(
                "select",
                {
                  className: "as-env-select",
                  value: rule.type,
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.map(
                      (r) => r.id === rule.id ? { ...r, type: e.target.value } : r
                    )
                  })),
                  children: [
                    /* @__PURE__ */ jsx11("option", { value: "status", children: "Status ==" }),
                    /* @__PURE__ */ jsx11("option", { value: "jsonpath-exists", children: "JSONPath Exists" }),
                    /* @__PURE__ */ jsx11("option", { value: "jsonpath-equals", children: "JSONPath ==" }),
                    /* @__PURE__ */ jsx11("option", { value: "jsonpath-contains", children: "JSONPath Contains" }),
                    /* @__PURE__ */ jsx11("option", { value: "latency-lt", children: "Latency < (ms)" })
                  ]
                }
              ),
              rule.type.startsWith("jsonpath") && /* @__PURE__ */ jsx11(
                Input,
                {
                  value: rule.expression ?? "",
                  placeholder: "$.code",
                  className: "h-7 flex-1 font-mono text-xs",
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.map(
                      (r) => r.id === rule.id ? { ...r, expression: e.target.value } : r
                    )
                  }))
                }
              ),
              rule.type !== "jsonpath-exists" && /* @__PURE__ */ jsx11(
                Input,
                {
                  value: rule.expected,
                  placeholder: rule.type === "status" ? "200" : "expected",
                  className: "h-7 w-28 font-mono text-xs",
                  onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.map(
                      (r) => r.id === rule.id ? { ...r, expected: e.target.value } : r
                    )
                  }))
                }
              ),
              /* @__PURE__ */ jsx11(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  "aria-label": t("tryItRemoveRow"),
                  title: t("tryItRemoveRow"),
                  onClick: () => actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.filter((r) => r.id !== rule.id)
                  })),
                  children: /* @__PURE__ */ jsx11(Trash, { size: 11, "aria-hidden": "true" })
                }
              )
            ] }, rule.id)),
            /* @__PURE__ */ jsx11("div", { children: /* @__PURE__ */ jsxs11(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                onClick: () => actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  assertions: [
                    ...cur.assertions,
                    { id: makeRowId2("asr"), enabled: true, type: "status", expected: "200" }
                  ]
                })),
                children: [
                  /* @__PURE__ */ jsx11(Plus, { size: 11 }),
                  /* @__PURE__ */ jsx11("span", { children: "Add Assertion" })
                ]
              }
            ) })
          ] })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs11("div", { className: "as-rules-bar", children: [
      /* @__PURE__ */ jsx11("span", { children: activeExtractionCount === 0 && activeAssertionCount === 0 ? t("rulesSummaryEmpty") : `Extractions: ${activeExtractionCount} \xB7 Assertions: ${activeAssertionCount}${ep.extractions.filter((r) => r.enabled && r.targetVar).slice(0, 2).map((r) => ` | ${r.expression}\u2192{{${r.targetVar}}}`).join("")}` }),
      ep.responseSchema && /* @__PURE__ */ jsx11("span", { style: { fontSize: 10.5, color: "var(--ui-primary, #2563eb)" }, children: "OpenAPI Schema Linked" })
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/components/ResponseViewer.tsx
import { useEffect as useEffect10, useRef as useRef10, useState as useState12 } from "react";

// examples/plugins/api-studio/src/client/components/JsonTreeViewer.tsx
import { useCallback, useEffect as useEffect9, useMemo as useMemo11, useRef as useRef9, useState as useState11 } from "react";
import { Fragment as Fragment5, jsx as jsx12, jsxs as jsxs12 } from "react/jsx-runtime";
function collectCollapsiblePaths(val, path = "$", out = /* @__PURE__ */ new Set(), depth = 0) {
  if (depth > 20 || val === null || typeof val !== "object") return out;
  if (Array.isArray(val)) {
    if (val.length > 0) {
      out.add(path);
      val.forEach((item, idx) => collectCollapsiblePaths(item, `${path}[${idx}]`, out, depth + 1));
    }
  } else {
    const entries = Object.entries(val);
    if (entries.length > 0) {
      out.add(path);
      for (const [k, v] of entries) {
        collectCollapsiblePaths(v, `${path}.${k}`, out, depth + 1);
      }
    }
  }
  return out;
}
var MAX_JSON_TREE_DEPTH = 20;
var MAX_JSON_TREE_LINES = 2500;
function buildJsonLines(value, collapsedPaths) {
  const lines = [];
  let lineNo = 1;
  let truncated = false;
  function pushLine(line) {
    if (lines.length >= MAX_JSON_TREE_LINES) {
      truncated = true;
      return false;
    }
    lines.push({ lineNo: lineNo++, ...line });
    return true;
  }
  function visit3(val, path, indent, keyName, trailingComma) {
    if (truncated) return;
    const keyPrefix = keyName !== void 0 ? `"${keyName}": ` : "";
    const comma = trailingComma ? "," : "";
    if (indent >= MAX_JSON_TREE_DEPTH && val !== null && typeof val === "object") {
      let compact = "";
      try {
        compact = JSON.stringify(val) ?? "";
      } catch {
        compact = "[Object]";
      }
      if (compact.length > 200) compact = `${compact.slice(0, 200)}\u2026`;
      pushLine({
        indent,
        keyName,
        valueKind: "raw",
        valueText: compact,
        trailingComma,
        searchableText: `${keyPrefix}${compact}${comma}`
      });
      return;
    }
    if (val === null) {
      pushLine({
        indent,
        keyName,
        valueKind: "null",
        valueText: "null",
        trailingComma,
        searchableText: `${keyPrefix}null${comma}`
      });
      return;
    }
    if (typeof val === "string") {
      const encoded = JSON.stringify(val);
      pushLine({
        indent,
        keyName,
        valueKind: "string",
        valueText: encoded,
        trailingComma,
        searchableText: `${keyPrefix}${encoded}${comma}`
      });
      return;
    }
    if (typeof val === "number") {
      const str = String(val);
      pushLine({
        indent,
        keyName,
        valueKind: "number",
        valueText: str,
        trailingComma,
        searchableText: `${keyPrefix}${str}${comma}`
      });
      return;
    }
    if (typeof val === "boolean") {
      const str = val ? "true" : "false";
      pushLine({
        indent,
        keyName,
        valueKind: "boolean",
        valueText: str,
        trailingComma,
        searchableText: `${keyPrefix}${str}${comma}`
      });
      return;
    }
    if (Array.isArray(val)) {
      if (val.length === 0) {
        pushLine({
          indent,
          keyName,
          valueKind: "punct",
          valueText: "[]",
          trailingComma,
          searchableText: `${keyPrefix}[]${comma}`
        });
        return;
      }
      const isCollapsed = collapsedPaths.has(path);
      if (isCollapsed) {
        const summary = `[ ${val.length} items ]`;
        pushLine({
          indent,
          nodePath: path,
          collapsible: true,
          collapsed: true,
          keyName,
          valueKind: "punct",
          valueText: summary,
          trailingComma,
          summaryText: summary,
          searchableText: `${keyPrefix}${summary}${comma}`
        });
        return;
      }
      pushLine({
        indent,
        nodePath: path,
        collapsible: true,
        collapsed: false,
        keyName,
        valueKind: "punct",
        valueText: "[",
        trailingComma: false,
        searchableText: `${keyPrefix}[`
      });
      val.forEach((item, idx) => {
        visit3(item, `${path}[${idx}]`, indent + 1, void 0, idx < val.length - 1);
      });
      pushLine({
        indent,
        valueKind: "punct",
        valueText: "]",
        trailingComma,
        searchableText: `]${comma}`
      });
      return;
    }
    if (typeof val === "object") {
      const entries = Object.entries(val);
      if (entries.length === 0) {
        pushLine({
          indent,
          keyName,
          valueKind: "punct",
          valueText: "{}",
          trailingComma,
          searchableText: `${keyPrefix}{}${comma}`
        });
        return;
      }
      const isCollapsed = collapsedPaths.has(path);
      if (isCollapsed) {
        const summary = `{ ${entries.length} keys }`;
        pushLine({
          indent,
          nodePath: path,
          collapsible: true,
          collapsed: true,
          keyName,
          valueKind: "punct",
          valueText: summary,
          trailingComma,
          summaryText: summary,
          searchableText: `${keyPrefix}${summary}${comma}`
        });
        return;
      }
      pushLine({
        indent,
        nodePath: path,
        collapsible: true,
        collapsed: false,
        keyName,
        valueKind: "punct",
        valueText: "{",
        trailingComma: false,
        searchableText: `${keyPrefix}{`
      });
      entries.forEach(([k, v], idx) => {
        visit3(v, `${path}.${k}`, indent + 1, k, idx < entries.length - 1);
      });
      pushLine({
        indent,
        valueKind: "punct",
        valueText: "}",
        trailingComma,
        searchableText: `}${comma}`
      });
    }
  }
  visit3(value, "$", 0, void 0, false);
  return { lines, truncated };
}
function renderHighlightedText(text, query) {
  if (!query) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const nodes = [];
  let cursor = 0;
  let idx = lowerText.indexOf(lowerQuery, cursor);
  let keyIdx = 0;
  while (idx >= 0) {
    if (idx > cursor) {
      nodes.push(text.slice(cursor, idx));
    }
    nodes.push(
      /* @__PURE__ */ jsx12("mark", { className: "as-jtv-mark", children: text.slice(idx, idx + query.length) }, keyIdx++)
    );
    cursor = idx + query.length;
    idx = lowerText.indexOf(lowerQuery, cursor);
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}
function JsonTreeViewer({
  body,
  contentType,
  t,
  extraToolbar
}) {
  const [viewMode, setViewMode] = useState11("pretty");
  const [collapsedPaths, setCollapsedPaths] = useState11(() => /* @__PURE__ */ new Set());
  const [searchOpen, setSearchOpen] = useState11(false);
  const [searchQuery, setSearchQuery] = useState11("");
  const [activeMatchIdx, setActiveMatchIdx] = useState11(0);
  const searchInputRef = useRef9(null);
  const searchBtnRef = useRef9(null);
  const searchFocusTimerRef = useRef9(null);
  const lineRefs = useRef9({});
  useEffect9(() => {
    return () => {
      if (searchFocusTimerRef.current) clearTimeout(searchFocusTimerRef.current);
    };
  }, []);
  const parsedJson = useMemo11(() => {
    const trimmed = body.trim();
    if (!trimmed) return { ok: false };
    const looksJson = contentType.toLowerCase().includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[");
    if (!looksJson) return { ok: false };
    try {
      return { ok: true, value: JSON.parse(trimmed) };
    } catch {
      return { ok: false };
    }
  }, [body, contentType]);
  useEffect9(() => {
    setCollapsedPaths(/* @__PURE__ */ new Set());
    setActiveMatchIdx(0);
  }, [body]);
  const { lines, truncated: linesTruncated } = useMemo11(() => {
    if (viewMode === "pretty" && parsedJson.ok) {
      return buildJsonLines(parsedJson.value, collapsedPaths);
    }
    const rawLines = body.split("\n");
    const isTrunc = rawLines.length > MAX_JSON_TREE_LINES;
    const sliced = isTrunc ? rawLines.slice(0, MAX_JSON_TREE_LINES) : rawLines;
    return {
      lines: sliced.map((text, idx) => ({
        lineNo: idx + 1,
        indent: 0,
        valueKind: "raw",
        valueText: text,
        searchableText: text
      })),
      truncated: isTrunc
    };
  }, [viewMode, parsedJson, collapsedPaths, body]);
  const trimmedQuery = searchQuery.trim();
  const matchedLineNumbers = useMemo11(() => {
    if (!trimmedQuery) return [];
    const lower = trimmedQuery.toLowerCase();
    const out = [];
    for (const line of lines) {
      if (line.searchableText.toLowerCase().includes(lower)) {
        out.push(line.lineNo);
      }
    }
    return out;
  }, [lines, trimmedQuery]);
  useEffect9(() => {
    setActiveMatchIdx(0);
  }, [trimmedQuery, viewMode]);
  const activeLineNo = matchedLineNumbers.length > 0 ? matchedLineNumbers[activeMatchIdx % matchedLineNumbers.length] : null;
  useEffect9(() => {
    if (activeLineNo !== null) {
      lineRefs.current[activeLineNo]?.scrollIntoView({ block: "nearest" });
    }
  }, [activeLineNo, activeMatchIdx]);
  const toggleCollapse = useCallback((path) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);
  const handleExpandAll = () => setCollapsedPaths(/* @__PURE__ */ new Set());
  const handleCollapseAll = () => {
    if (!parsedJson.ok) return;
    const all = collectCollapsiblePaths(parsedJson.value);
    all.delete("$");
    setCollapsedPaths(all);
  };
  const openSearch = useCallback(() => {
    setSearchOpen(true);
    if (searchFocusTimerRef.current) clearTimeout(searchFocusTimerRef.current);
    searchFocusTimerRef.current = setTimeout(() => {
      searchFocusTimerRef.current = null;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }, 0);
  }, []);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery("");
    searchBtnRef.current?.focus();
  }, []);
  const handleContainerKeyDown = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      e.stopPropagation();
      openSearch();
    }
  };
  const stepMatch = (delta) => {
    if (matchedLineNumbers.length === 0) return;
    setActiveMatchIdx(
      (prev) => (prev + delta + matchedLineNumbers.length) % matchedLineNumbers.length
    );
  };
  return /* @__PURE__ */ jsxs12(
    "div",
    {
      className: "as-jtv-root",
      tabIndex: -1,
      onKeyDown: handleContainerKeyDown,
      children: [
        /* @__PURE__ */ jsxs12("div", { className: "as-jtv-toolbar", children: [
          /* @__PURE__ */ jsxs12("div", { className: "as-jtv-toolbar-left", children: [
            parsedJson.ok && /* @__PURE__ */ jsxs12(Fragment5, { children: [
              /* @__PURE__ */ jsxs12("div", { className: "as-jtv-mode-group", role: "group", "aria-label": "View mode", children: [
                /* @__PURE__ */ jsx12(
                  "button",
                  {
                    type: "button",
                    className: "as-jtv-btn",
                    "data-active": viewMode === "pretty",
                    onClick: () => setViewMode("pretty"),
                    children: t("jsonPrettyToggle")
                  }
                ),
                /* @__PURE__ */ jsx12(
                  "button",
                  {
                    type: "button",
                    className: "as-jtv-btn",
                    "data-active": viewMode === "raw",
                    onClick: () => setViewMode("raw"),
                    children: t("jsonRawToggle")
                  }
                )
              ] }),
              viewMode === "pretty" && /* @__PURE__ */ jsxs12(Fragment5, { children: [
                /* @__PURE__ */ jsx12(
                  "button",
                  {
                    type: "button",
                    className: "as-jtv-icon-btn",
                    onClick: handleExpandAll,
                    title: t("jsonExpandAll"),
                    "aria-label": t("jsonExpandAll"),
                    children: /* @__PURE__ */ jsx12(ChevronsUpDown, { size: 12, "aria-hidden": "true" })
                  }
                ),
                /* @__PURE__ */ jsx12(
                  "button",
                  {
                    type: "button",
                    className: "as-jtv-icon-btn",
                    onClick: handleCollapseAll,
                    title: t("jsonCollapseAll"),
                    "aria-label": t("jsonCollapseAll"),
                    children: /* @__PURE__ */ jsx12(ChevronsDownUp, { size: 12, "aria-hidden": "true" })
                  }
                )
              ] })
            ] }),
            /* @__PURE__ */ jsx12(
              "button",
              {
                ref: searchBtnRef,
                type: "button",
                className: "as-jtv-icon-btn",
                "data-active": searchOpen,
                onClick: () => searchOpen ? closeSearch() : openSearch(),
                title: `${t("jsonSearchPlaceholder")} (Ctrl+F)`,
                "aria-label": t("jsonSearchPlaceholder"),
                children: /* @__PURE__ */ jsx12(Search, { size: 12, "aria-hidden": "true" })
              }
            )
          ] }),
          /* @__PURE__ */ jsx12("div", { className: "as-jtv-toolbar-right", children: extraToolbar })
        ] }),
        searchOpen && /* @__PURE__ */ jsxs12("div", { className: "as-jtv-searchbar", children: [
          /* @__PURE__ */ jsx12(Search, { size: 12, "aria-hidden": "true", className: "as-jtv-search-icon" }),
          /* @__PURE__ */ jsx12(
            "input",
            {
              ref: searchInputRef,
              type: "text",
              className: "as-jtv-search-input",
              value: searchQuery,
              onChange: (e) => setSearchQuery(e.target.value),
              onKeyDown: (e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  closeSearch();
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  stepMatch(e.shiftKey ? -1 : 1);
                }
              },
              placeholder: t("jsonSearchPlaceholder"),
              spellCheck: false
            }
          ),
          trimmedQuery && /* @__PURE__ */ jsx12("span", { className: "as-jtv-match-count as-tabular", children: matchedLineNumbers.length > 0 ? `${activeMatchIdx % matchedLineNumbers.length + 1}/${matchedLineNumbers.length}` : t("jsonNoMatches") }),
          /* @__PURE__ */ jsx12(
            "button",
            {
              type: "button",
              className: "as-jtv-icon-btn",
              disabled: matchedLineNumbers.length === 0,
              onClick: () => stepMatch(-1),
              "aria-label": "Previous match",
              children: "\u2191"
            }
          ),
          /* @__PURE__ */ jsx12(
            "button",
            {
              type: "button",
              className: "as-jtv-icon-btn",
              disabled: matchedLineNumbers.length === 0,
              onClick: () => stepMatch(1),
              "aria-label": "Next match",
              children: "\u2193"
            }
          ),
          /* @__PURE__ */ jsx12(
            "button",
            {
              type: "button",
              className: "as-jtv-icon-btn",
              onClick: closeSearch,
              "aria-label": "Close search",
              children: /* @__PURE__ */ jsx12(X, { size: 12, "aria-hidden": "true" })
            }
          )
        ] }),
        /* @__PURE__ */ jsxs12("div", { className: "as-jtv-scroll", role: "region", "aria-label": "Response body viewer", children: [
          lines.map((line) => {
            const isMatch = activeLineNo === line.lineNo;
            return /* @__PURE__ */ jsxs12(
              "div",
              {
                ref: (el) => {
                  lineRefs.current[line.lineNo] = el;
                },
                className: "as-jtv-line",
                "data-active-match": isMatch ? "true" : void 0,
                children: [
                  /* @__PURE__ */ jsx12("span", { className: "as-jtv-lineno as-tabular", "aria-hidden": "true", children: line.lineNo }),
                  /* @__PURE__ */ jsx12("span", { className: "as-jtv-fold-col", children: line.collapsible && line.nodePath ? /* @__PURE__ */ jsx12(
                    "button",
                    {
                      type: "button",
                      className: "as-jtv-fold-btn",
                      onClick: () => toggleCollapse(line.nodePath),
                      "aria-label": line.collapsed ? "Expand node" : "Collapse node",
                      "aria-expanded": !line.collapsed,
                      children: line.collapsed ? /* @__PURE__ */ jsx12(ChevronRight, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx12(ChevronDown, { size: 11, "aria-hidden": "true" })
                    }
                  ) : null }),
                  /* @__PURE__ */ jsxs12(
                    "span",
                    {
                      className: "as-jtv-code",
                      style: { paddingLeft: line.indent * 16 },
                      children: [
                        line.keyName !== void 0 && /* @__PURE__ */ jsxs12(Fragment5, { children: [
                          /* @__PURE__ */ jsxs12("span", { className: "as-jtv-key", children: [
                            '"',
                            renderHighlightedText(line.keyName, trimmedQuery),
                            '"'
                          ] }),
                          /* @__PURE__ */ jsx12("span", { className: "as-jtv-punct", children: ": " })
                        ] }),
                        /* @__PURE__ */ jsx12("span", { className: `as-jtv-val as-jtv-val-${line.valueKind ?? "raw"}`, children: renderHighlightedText(line.valueText, trimmedQuery) }),
                        line.trailingComma && /* @__PURE__ */ jsx12("span", { className: "as-jtv-punct", children: "," })
                      ]
                    }
                  )
                ]
              },
              line.lineNo
            );
          }),
          linesTruncated && /* @__PURE__ */ jsx12("div", { className: "as-muted-note", style: { padding: "8px 12px", fontSize: 12 }, children: t("jsonTruncatedNotice") })
        ] })
      ]
    }
  );
}

// examples/plugins/api-studio/src/client/components/ResponseViewer.tsx
import { Fragment as Fragment6, jsx as jsx13, jsxs as jsxs13 } from "react/jsx-runtime";
function formatBytes3(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
function formatBodyForDisplay(body, contentType) {
  if (contentType.includes("json") || body.trim().startsWith("{") || body.trim().startsWith("[")) {
    try {
      return { code: JSON.stringify(JSON.parse(body), null, 2), language: "json" };
    } catch {
      return { code: body, language: "json" };
    }
  }
  if (contentType.includes("html")) return { code: body, language: "html" };
  if (contentType.includes("xml")) return { code: body, language: "xml" };
  return { code: body, language: "text" };
}
function ResponseViewer({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t
}) {
  const { Button, Badge, Switch, CodeViewer, SchemaViewer } = ui;
  const [subTab, setSubTab] = useState12("body");
  const [runnerFilter, setRunnerFilter] = useState12("all");
  const subTabRefs = useRef10({});
  useEffect10(() => {
    setRunnerFilter("all");
  }, [store.batchRun?.runId]);
  if (store.batchRun) {
    const run = store.batchRun;
    const passed = run.items.filter((i) => i.passed).length;
    const failed = run.items.length - passed;
    const failedEndpointIds = run.items.filter((i) => !i.passed).map((i) => i.endpointId);
    const filteredItems = runnerFilter === "all" ? run.items : runnerFilter === "passed" ? run.items.filter((i) => i.passed) : run.items.filter((i) => !i.passed);
    const buildCurrentSummary = () => run.summary ?? {
      runId: run.runId,
      collectionId: run.collectionId,
      collectionName: run.collectionName,
      folderName: run.folderName,
      startedAt: (/* @__PURE__ */ new Date()).toISOString(),
      finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
      durationMs: run.items.reduce((s, i) => s + i.durationMs, 0),
      total: run.total || run.items.length,
      passed,
      failed,
      items: run.items
    };
    const handleSendFailuresToAi = async () => {
      const prompt = buildCollectionFailurePrompt(buildCurrentSummary());
      const res = await sdk.workbench.chat.insertToComposer({
        text: prompt,
        mode: "replace",
        focus: true
      });
      if (res.ok) {
        sdk.ui.toast({ message: "Inserted failure report into chat composer", tone: "success" });
      } else {
        sdk.ui.toast({ message: res.message || `Failed: ${res.reason}`, tone: "error" });
      }
    };
    const handleDownloadRunReport = (format) => {
      if (typeof document === "undefined" || typeof URL === "undefined") return;
      const summary = buildCurrentSummary();
      const content = format === "markdown" ? exportCollectionRunAsMarkdown(summary) : exportCollectionRunAsJson(summary);
      const filename = buildRunReportDownloadFilename(run.collectionName, format);
      const mime = format === "markdown" ? "text/markdown;charset=utf-8" : "application/json;charset=utf-8";
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
    };
    const filterOptions = [
      { id: "all", label: t("runnerFilterAll"), count: run.items.length },
      { id: "passed", label: t("runnerFilterPassed"), count: passed },
      { id: "failed", label: t("runnerFilterFailed"), count: failed }
    ];
    const handleFilterKeyDown = (e, idx) => {
      let nextIdx = -1;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % filterOptions.length;
      else if (e.key === "ArrowLeft")
        nextIdx = (idx - 1 + filterOptions.length) % filterOptions.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = filterOptions.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const opt = filterOptions[nextIdx];
        if (opt) {
          setRunnerFilter(opt.id);
          const tablist = e.currentTarget.parentElement;
          const btns = tablist?.querySelectorAll('[role="tab"]');
          btns?.[nextIdx]?.focus();
        }
      }
    };
    return /* @__PURE__ */ jsxs13("section", { className: "as-pane", "aria-label": "Collection Runner Output", children: [
      /* @__PURE__ */ jsxs13("div", { className: "as-resp-meta", children: [
        /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }, children: [
          run.running && /* @__PURE__ */ jsx13(LoaderCircle, { size: 13, className: "as-spin", "aria-hidden": "true" }),
          /* @__PURE__ */ jsxs13("strong", { children: [
            run.collectionName,
            run.folderName ? ` / ${run.folderName}` : ""
          ] }),
          /* @__PURE__ */ jsxs13(Badge, { variant: "secondary", className: "as-tabular", children: [
            run.items.length,
            "/",
            run.total || run.items.length
          ] }),
          /* @__PURE__ */ jsxs13(Badge, { variant: failed > 0 ? "destructive" : "default", className: "as-tabular", children: [
            passed,
            " Pass / ",
            failed,
            " Fail"
          ] })
        ] }),
        /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }, children: [
          run.running ? /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "destructive", size: "xs", onClick: actions.cancelCollectionRun, children: [
            /* @__PURE__ */ jsx13(Square, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx13("span", { children: t("stopRun") })
          ] }) : /* @__PURE__ */ jsxs13(Fragment6, { children: [
            /* @__PURE__ */ jsxs13(
              Button,
              {
                type: "button",
                variant: "outline",
                size: "xs",
                onClick: () => void actions.runCollectionStream(run.collectionId, run.folderId),
                children: [
                  /* @__PURE__ */ jsx13(RotateCcw, { size: 11, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx13("span", { children: t("runnerRerunAll") })
                ]
              }
            ),
            failedEndpointIds.length > 0 && /* @__PURE__ */ jsxs13(
              Button,
              {
                type: "button",
                variant: "outline",
                size: "xs",
                onClick: () => void actions.runCollectionStream(
                  run.collectionId,
                  run.folderId,
                  failedEndpointIds
                ),
                children: [
                  /* @__PURE__ */ jsx13(RotateCcw, { size: 11, "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx13("span", { children: t("runnerRerunFailed") })
                ]
              }
            ),
            run.items.length > 0 && /* @__PURE__ */ jsxs13(Fragment6, { children: [
              /* @__PURE__ */ jsxs13(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: () => handleDownloadRunReport("markdown"),
                  children: [
                    /* @__PURE__ */ jsx13(Download, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx13("span", { children: t("runnerExportMd") })
                  ]
                }
              ),
              /* @__PURE__ */ jsxs13(
                Button,
                {
                  type: "button",
                  variant: "outline",
                  size: "xs",
                  onClick: () => handleDownloadRunReport("json"),
                  children: [
                    /* @__PURE__ */ jsx13(Download, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx13("span", { children: t("runnerExportJson") })
                  ]
                }
              )
            ] }),
            failed > 0 && /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "default", size: "xs", onClick: () => void handleSendFailuresToAi(), children: [
              /* @__PURE__ */ jsx13(Sparkles, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx13("span", { children: t("sendFailedToAi") })
            ] })
          ] }),
          /* @__PURE__ */ jsx13("button", { type: "button", className: "as-icon-btn", onClick: actions.clearBatchRun, "aria-label": "Close Batch Run", children: /* @__PURE__ */ jsx13(X, { size: 12, "aria-hidden": "true" }) })
        ] })
      ] }),
      /* @__PURE__ */ jsx13("div", { className: "as-runner-toolbar", children: /* @__PURE__ */ jsx13("div", { className: "as-export-tabs", role: "tablist", "aria-label": "Filter run results", children: filterOptions.map((opt, idx) => {
        const selected = runnerFilter === opt.id;
        return /* @__PURE__ */ jsxs13(
          "button",
          {
            id: `as-runner-filter-${opt.id}`,
            type: "button",
            role: "tab",
            "aria-selected": selected,
            "aria-controls": "as-runner-results-panel",
            tabIndex: selected ? 0 : -1,
            className: "as-export-fmt-btn as-tabular",
            "data-active": selected,
            onKeyDown: (e) => handleFilterKeyDown(e, idx),
            onClick: () => setRunnerFilter(opt.id),
            children: [
              opt.label,
              " (",
              opt.count,
              ")"
            ]
          },
          opt.id
        );
      }) }) }),
      run.error && /* @__PURE__ */ jsx13("div", { className: "as-diag-banner", children: run.error }),
      /* @__PURE__ */ jsx13(
        "div",
        {
          id: "as-runner-results-panel",
          role: "tabpanel",
          "aria-labelledby": `as-runner-filter-${runnerFilter}`,
          className: "as-pane-scroll",
          children: filteredItems.length === 0 && run.items.length > 0 ? /* @__PURE__ */ jsxs13("div", { className: "as-empty", children: [
            /* @__PURE__ */ jsx13("p", { children: t("runnerEmptyFilter") }),
            /* @__PURE__ */ jsx13(Button, { type: "button", variant: "outline", size: "xs", onClick: () => setRunnerFilter("all"), children: t("runnerFilterAll") })
          ] }) : /* @__PURE__ */ jsx13("div", { style: { display: "flex", flexDirection: "column", gap: 5 }, children: filteredItems.map((item) => /* @__PURE__ */ jsxs13(
            "button",
            {
              type: "button",
              className: "as-runner-row",
              "data-passed": item.passed,
              title: t("runnerOpenEndpoint"),
              onClick: () => {
                const col = store.collections.find((c) => c.id === run.collectionId);
                const ep2 = col?.endpoints.find((e) => e.id === item.endpointId);
                if (col && ep2) actions.openEndpointTab(col.id, ep2);
              },
              children: [
                /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, children: [
                  item.passed ? /* @__PURE__ */ jsx13(CircleCheck, { size: 13, className: "as-runner-icon-pass", "aria-hidden": "true" }) : /* @__PURE__ */ jsx13(CircleX, { size: 13, className: "as-runner-icon-fail", "aria-hidden": "true" }),
                  /* @__PURE__ */ jsx13("span", { className: "as-method", "data-method": item.method, children: item.method }),
                  /* @__PURE__ */ jsx13("span", { className: "as-tree-label", style: { fontWeight: 500 }, children: item.endpointName }),
                  /* @__PURE__ */ jsx13("span", { className: "as-tree-label", style: { color: "var(--ui-muted-foreground)" }, children: item.url })
                ] }),
                /* @__PURE__ */ jsxs13("div", { className: "as-runner-metrics", children: [
                  /* @__PURE__ */ jsx13("span", { children: item.status !== null ? `HTTP ${item.status}` : "ERR" }),
                  /* @__PURE__ */ jsxs13("span", { children: [
                    item.durationMs,
                    "ms"
                  ] }),
                  item.assertionsTotal > 0 && /* @__PURE__ */ jsxs13(Badge, { variant: item.assertionsPassed === item.assertionsTotal ? "secondary" : "destructive", children: [
                    item.assertionsPassed,
                    "/",
                    item.assertionsTotal
                  ] }),
                  item.schemaValid === false && /* @__PURE__ */ jsxs13(Badge, { variant: "destructive", children: [
                    "Schema (",
                    item.schemaViolations?.length ?? 0,
                    ")"
                  ] })
                ] })
              ]
            },
            `${item.endpointId}-${item.index}`
          )) })
        }
      )
    ] });
  }
  const resp = activeTab.response;
  const ep = activeTab.endpoint;
  const validationEnabled = ep.validationEnabled !== false;
  const expectedStatus = ep.expectedResponseStatus ?? "auto";
  const docResponses = ep.docMeta?.responses ?? [];
  const statusOptions = docResponses.filter((r) => Boolean(r.schema));
  const activeSchema = (expectedStatus !== "auto" ? docResponses.find((r) => r.statusCode === expectedStatus)?.schema : resp?.schemaValidation?.statusCode ? docResponses.find((r) => r.statusCode === resp.schemaValidation?.statusCode)?.schema : void 0) ?? ep.responseSchema;
  const handleCopyCurl = async () => {
    const curl = resp?.redactedCurl || buildRedactedCurl(ep, resp?.resolvedUrl || ep.url);
    try {
      await navigator.clipboard.writeText(curl);
      sdk.ui.toast({ message: t("copied"), tone: "success", durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: curl, tone: "info", durationMs: 4e3 });
    }
  };
  const handleDownloadBody = () => {
    if (!resp || typeof document === "undefined" || typeof URL === "undefined") return;
    const filename = buildResponseDownloadFilename(
      ep.name || "response",
      resp.contentType || ""
    );
    const blob = new Blob([resp.body], {
      type: resp.contentType || "text/plain;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  };
  const handleAskAi = async () => {
    if (!resp) return;
    const prompt = buildAskAiDiagnosticPrompt({
      endpoint: ep,
      response: resp,
      locale: store.locale
    });
    const res = await sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: "replace",
      focus: true
    });
    if (res.ok) {
      sdk.ui.toast({ message: "Inserted redacted diagnostic into chat composer", tone: "success" });
    } else {
      sdk.ui.toast({ message: res.message || `Cannot insert: ${res.reason}`, tone: "error" });
    }
  };
  const renderResponseHeaderBar = () => /* @__PURE__ */ jsxs13("div", { className: "as-resp-header-bar", children: [
    /* @__PURE__ */ jsxs13("div", { className: "as-resp-header-left", children: [
      /* @__PURE__ */ jsx13("span", { className: "as-resp-header-title", children: t("respHeaderTitle") }),
      /* @__PURE__ */ jsxs13("label", { className: "as-resp-validate-toggle", children: [
        /* @__PURE__ */ jsx13(
          Switch,
          {
            checked: validationEnabled,
            onCheckedChange: (checked) => actions.updateActiveEndpoint((cur) => ({
              ...cur,
              validationEnabled: checked
            })),
            "aria-label": t("respValidateToggle")
          }
        ),
        /* @__PURE__ */ jsx13("span", { children: t("respValidateToggle") })
      ] }),
      (statusOptions.length > 0 || ep.responseSchema) && /* @__PURE__ */ jsxs13(
        "select",
        {
          className: "as-resp-status-select",
          "aria-label": t("respExpectedStatusLabel"),
          disabled: !validationEnabled,
          value: expectedStatus,
          onChange: (e) => actions.updateActiveEndpoint((cur) => ({
            ...cur,
            expectedResponseStatus: e.target.value
          })),
          children: [
            /* @__PURE__ */ jsx13("option", { value: "auto", children: t("respStatusAuto") }),
            statusOptions.map((item) => /* @__PURE__ */ jsx13("option", { value: item.statusCode, children: item.description ? `${item.description} (${item.statusCode})` : `HTTP ${item.statusCode}` }, item.statusCode))
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsx13("div", { className: "as-resp-header-right", children: /* @__PURE__ */ jsx13(
      "button",
      {
        type: "button",
        className: "as-icon-btn",
        style: { height: 22, padding: "0 6px" },
        onClick: actions.toggleSplitDirection,
        title: store.splitDirection === "vertical" ? t("splitHorizontal") : t("splitVertical"),
        "aria-label": "Toggle Split Layout",
        children: store.splitDirection === "vertical" ? /* @__PURE__ */ jsx13(Columns2, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx13(Rows2, { size: 12, "aria-hidden": "true" })
      }
    ) })
  ] });
  if (!resp) {
    return /* @__PURE__ */ jsxs13("section", { className: "as-pane", "aria-label": "Response Viewer", children: [
      renderResponseHeaderBar(),
      /* @__PURE__ */ jsxs13(
        "div",
        {
          style: {
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: 20,
            color: "var(--ui-muted-foreground)",
            textAlign: "center"
          },
          children: [
            /* @__PURE__ */ jsx13("div", { children: t("noResponseYet") }),
            /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "outline", size: "xs", onClick: () => void handleCopyCurl(), children: [
              /* @__PURE__ */ jsx13(Copy, { size: 11 }),
              /* @__PURE__ */ jsx13("span", { children: t("copyCurl") })
            ] })
          ]
        }
      )
    ] });
  }
  const failedAssertions = resp.assertions.filter((a) => !a.passed);
  const schemaFailed = Boolean(resp.schemaValidation?.checked && !resp.schemaValidation.valid);
  const isAnomaly = Boolean(resp.error) || resp.status !== null && resp.status >= 400 || failedAssertions.length > 0 || schemaFailed;
  const formattedBody = formatBodyForDisplay(resp.body, resp.contentType);
  let parsedRespJson = { ok: false };
  if (resp.body.trim().startsWith("{") || resp.body.trim().startsWith("[") || resp.contentType.includes("json")) {
    try {
      parsedRespJson = { ok: true, value: JSON.parse(resp.body) };
    } catch {
      parsedRespJson = { ok: false };
    }
  }
  const handleExtractToSpec = () => {
    if (!parsedRespJson.ok) return;
    const statusKey = resp.status !== null ? String(resp.status) : "200";
    const inferredSchema = inferJsonSchemaFromValue(parsedRespJson.value);
    const contentType = resp.contentType.split(";")[0]?.trim() || "application/json";
    actions.updateActiveEndpoint((cur) => {
      const existingResponses = cur.docMeta?.responses ?? [];
      const nextEntry = {
        statusCode: statusKey,
        description: resp.statusText || (statusKey.startsWith("2") ? "OK" : `HTTP ${statusKey}`),
        contentType,
        schema: inferredSchema,
        example: parsedRespJson.value
      };
      const hasStatus = existingResponses.some((r) => r.statusCode === statusKey);
      const nextResponses = hasStatus ? existingResponses.map((r) => r.statusCode === statusKey ? { ...r, ...nextEntry } : r) : [...existingResponses, nextEntry];
      return {
        ...cur,
        ...statusKey.startsWith("2") ? { responseSchema: inferredSchema } : {},
        docMeta: {
          ...cur.docMeta ?? {},
          responses: nextResponses
        }
      };
    });
    sdk.ui.toast({
      message: t("extractToSpecDone").replace("{status}", statusKey),
      tone: "success",
      durationMs: 2400
    });
  };
  const headersText = Object.entries(resp.headers).map(([k, v]) => `${k}: ${v}`).join("\n");
  const parsedCookies = parseSetCookieHeaders(resp.headers);
  const actualReq = resp.actualRequest;
  const actualReqHeadersText = actualReq ? Object.entries(actualReq.headers).map(([k, v]) => `${k}: ${v}`).join("\n") : "";
  const actualReqContentType = actualReq ? Object.entries(actualReq.headers).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "" : "";
  const formattedActualBody = actualReq?.body !== void 0 ? formatBodyForDisplay(actualReq.body, actualReqContentType) : null;
  return /* @__PURE__ */ jsxs13("section", { className: "as-pane", "aria-label": "Response Viewer", children: [
    renderResponseHeaderBar(),
    isAnomaly && /* @__PURE__ */ jsxs13("div", { className: "as-diag-banner", role: "alert", children: [
      /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, children: [
        /* @__PURE__ */ jsx13(TriangleExclamationPoint, { size: 14, style: { flexShrink: 0 } }),
        /* @__PURE__ */ jsx13("span", { className: "as-tree-label", children: resp.error ? resp.error : resp.status !== null && resp.status >= 400 ? `HTTP ${resp.status} ${resp.statusText}` : failedAssertions.length > 0 ? `${failedAssertions.length} assertion(s) failed` : `${resp.schemaValidation?.violations.length ?? 0} schema violation(s)` })
      ] }),
      /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }, children: [
        /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "default", size: "xs", onClick: () => void handleAskAi(), children: [
          /* @__PURE__ */ jsx13(Sparkles, { size: 11 }),
          /* @__PURE__ */ jsx13("span", { children: t("askAi") })
        ] }),
        /* @__PURE__ */ jsxs13(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            onClick: handleDownloadBody,
            title: t("respDownload"),
            children: [
              /* @__PURE__ */ jsx13(Download, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx13("span", { children: t("respDownload") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "outline", size: "xs", onClick: () => void handleCopyCurl(), children: [
          /* @__PURE__ */ jsx13(Copy, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx13("span", { children: t("copyCurl") })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs13("div", { className: "as-resp-meta", children: [
      /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }, children: [
        /* @__PURE__ */ jsx13(Badge, { variant: resp.ok ? "default" : "destructive", children: resp.status !== null ? `${resp.status} ${resp.statusText}` : resp.statusText || "Error" }),
        /* @__PURE__ */ jsxs13("span", { style: { fontSize: 11, color: "var(--ui-muted-foreground)" }, children: [
          resp.durationMs,
          "ms \xB7 ",
          formatBytes3(resp.sizeBytes),
          resp.truncated ? " (truncated 512KB)" : ""
        ] }),
        resp.assertions.length > 0 && /* @__PURE__ */ jsxs13(Badge, { variant: failedAssertions.length === 0 ? "secondary" : "destructive", children: [
          resp.assertions.length - failedAssertions.length,
          "/",
          resp.assertions.length,
          " Assertions"
        ] }),
        resp.schemaValidation?.checked && /* @__PURE__ */ jsx13(Badge, { variant: resp.schemaValidation.valid ? "secondary" : "destructive", children: resp.schemaValidation.valid ? /* @__PURE__ */ jsxs13("span", { style: { display: "inline-flex", alignItems: "center", gap: 3 }, children: [
          /* @__PURE__ */ jsx13(ShieldCheck, { size: 11 }),
          " ",
          t("schemaOk"),
          resp.schemaValidation.statusCode ? ` (${resp.schemaValidation.statusCode})` : ""
        ] }) : /* @__PURE__ */ jsxs13("span", { style: { display: "inline-flex", alignItems: "center", gap: 3 }, children: [
          /* @__PURE__ */ jsx13(ShieldExclamationPoint, { size: 11 }),
          " ",
          t("schemaFail"),
          " (",
          resp.schemaValidation.violations.length,
          ")"
        ] }) })
      ] }),
      !isAnomaly && /* @__PURE__ */ jsxs13("div", { style: { display: "flex", alignItems: "center", gap: 5 }, children: [
        /* @__PURE__ */ jsxs13(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            onClick: handleDownloadBody,
            title: t("respDownload"),
            children: [
              /* @__PURE__ */ jsx13(Download, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx13("span", { children: t("respDownload") })
            ]
          }
        ),
        /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "outline", size: "xs", onClick: () => void handleCopyCurl(), children: [
          /* @__PURE__ */ jsx13(Copy, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx13("span", { children: t("copyCurl") })
        ] }),
        /* @__PURE__ */ jsxs13(Button, { type: "button", variant: "ghost", size: "xs", onClick: () => void handleAskAi(), children: [
          /* @__PURE__ */ jsx13(Sparkles, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx13("span", { children: t("askAi") })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsx13("div", { className: "as-subtabs", children: /* @__PURE__ */ jsx13(
      "div",
      {
        className: "as-subtabs-left",
        role: "tablist",
        onKeyDown: (e) => {
          const order = [
            "body",
            "cookies",
            "headers",
            "actual",
            "assertions",
            "schema"
          ];
          const idx = order.indexOf(subTab);
          if (e.key === "ArrowRight") {
            e.preventDefault();
            const next = order[(idx + 1) % order.length];
            setSubTab(next);
            subTabRefs.current[next]?.focus();
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            const prev = order[(idx - 1 + order.length) % order.length];
            setSubTab(prev);
            subTabRefs.current[prev]?.focus();
          } else if (e.key === "Home") {
            e.preventDefault();
            const first = order[0];
            setSubTab(first);
            subTabRefs.current[first]?.focus();
          } else if (e.key === "End") {
            e.preventDefault();
            const last = order[order.length - 1];
            setSubTab(last);
            subTabRefs.current[last]?.focus();
          }
        },
        children: [
          ["body", t("respBody")],
          [
            "cookies",
            `${t("respCookies")}${parsedCookies.length > 0 ? ` (${parsedCookies.length})` : ""}`
          ],
          ["headers", `${t("respHeaders")} (${Object.keys(resp.headers).length})`],
          ["actual", t("respActualRequest")],
          ["assertions", `${t("respAssertions")} (${resp.assertions.length})`],
          [
            "schema",
            `${t("respSchema")}${resp.schemaValidation?.violations.length ? ` (${resp.schemaValidation.violations.length})` : ""}`
          ]
        ].map(([id, label]) => /* @__PURE__ */ jsx13(
          "button",
          {
            ref: (el) => {
              subTabRefs.current[id] = el;
            },
            type: "button",
            role: "tab",
            "aria-selected": subTab === id,
            tabIndex: subTab === id ? 0 : -1,
            className: "as-subtab-btn",
            "data-active": subTab === id,
            onClick: () => setSubTab(id),
            children: label
          },
          id
        ))
      }
    ) }),
    /* @__PURE__ */ jsxs13("div", { className: "as-pane-scroll", children: [
      subTab === "body" && /* @__PURE__ */ jsx13(
        JsonTreeViewer,
        {
          body: resp.body || (resp.error ? `Error: ${resp.error}` : "(empty body)"),
          contentType: resp.contentType,
          t,
          extraToolbar: parsedRespJson.ok ? /* @__PURE__ */ jsxs13(
            "button",
            {
              type: "button",
              className: "as-jtv-extract-btn",
              onClick: handleExtractToSpec,
              title: t("extractToSpecTitle"),
              children: [
                /* @__PURE__ */ jsx13(FileCodeCorner, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx13("span", { children: t("extractToSpec") })
              ]
            }
          ) : null
        }
      ),
      subTab === "cookies" && (parsedCookies.length === 0 ? /* @__PURE__ */ jsx13("div", { style: { color: "var(--ui-muted-foreground)", fontSize: 12 }, children: t("respNoCookies") }) : /* @__PURE__ */ jsx13("div", { className: "as-cookie-table-wrap", children: /* @__PURE__ */ jsxs13("table", { className: "as-cookie-table", children: [
        /* @__PURE__ */ jsx13("thead", { children: /* @__PURE__ */ jsxs13("tr", { children: [
          /* @__PURE__ */ jsx13("th", { children: t("cookieName") }),
          /* @__PURE__ */ jsx13("th", { children: t("cookieValue") }),
          /* @__PURE__ */ jsx13("th", { children: t("cookiePath") }),
          /* @__PURE__ */ jsx13("th", { children: t("cookieFlags") })
        ] }) }),
        /* @__PURE__ */ jsx13("tbody", { children: parsedCookies.map((c, idx) => /* @__PURE__ */ jsxs13("tr", { children: [
          /* @__PURE__ */ jsx13("td", { children: /* @__PURE__ */ jsx13("code", { children: c.name }) }),
          /* @__PURE__ */ jsx13("td", { className: "as-cookie-val", children: /* @__PURE__ */ jsx13("code", { children: c.value }) }),
          /* @__PURE__ */ jsx13("td", { children: [c.domain, c.path].filter(Boolean).join("") || "/" }),
          /* @__PURE__ */ jsx13("td", { children: /* @__PURE__ */ jsxs13("div", { className: "as-cookie-flags", children: [
            c.httpOnly && /* @__PURE__ */ jsx13("span", { className: "as-doc-meta-chip", children: "HttpOnly" }),
            c.secure && /* @__PURE__ */ jsx13("span", { className: "as-doc-meta-chip", children: "Secure" }),
            c.sameSite && /* @__PURE__ */ jsxs13("span", { className: "as-doc-meta-chip", children: [
              "SameSite=",
              c.sameSite
            ] }),
            c.maxAge && /* @__PURE__ */ jsxs13("span", { className: "as-doc-meta-chip", children: [
              "Max-Age=",
              c.maxAge
            ] }),
            c.expires && /* @__PURE__ */ jsxs13("span", { className: "as-doc-meta-chip", children: [
              "Expires=",
              c.expires
            ] })
          ] }) })
        ] }, `${c.name}-${idx}`)) })
      ] }) })),
      subTab === "headers" && /* @__PURE__ */ jsx13(
        CodeViewer,
        {
          code: headersText || "(no response headers)",
          language: "http-headers",
          showLineNumbers: false,
          wrapLines: true,
          maxHeightClassName: "max-h-96"
        }
      ),
      subTab === "actual" && (!actualReq ? /* @__PURE__ */ jsx13("div", { style: { color: "var(--ui-muted-foreground)", fontSize: 12 }, children: t("actualReqEmpty") }) : /* @__PURE__ */ jsxs13("div", { className: "as-actual-req", children: [
        resp.preProcessorResults && resp.preProcessorResults.length > 0 && /* @__PURE__ */ jsxs13("div", { className: "as-actual-section", children: [
          /* @__PURE__ */ jsxs13("div", { className: "as-actual-section-title", children: [
            t("preReqResultsTitle"),
            " (",
            resp.preProcessorResults.length,
            ")"
          ] }),
          /* @__PURE__ */ jsx13("div", { className: "as-prereq-log-list", children: resp.preProcessorResults.map((pr, idx) => /* @__PURE__ */ jsxs13("div", { className: "as-prereq-log-row", "data-ok": pr.ok, children: [
            /* @__PURE__ */ jsx13("span", { className: "as-prereq-log-status", children: pr.ok ? "\u2713" : "\u2715" }),
            /* @__PURE__ */ jsx13("span", { className: "as-prereq-log-summary", children: pr.summary }),
            /* @__PURE__ */ jsxs13("span", { className: "as-prereq-log-ms as-tabular", children: [
              pr.durationMs,
              "ms"
            ] })
          ] }, `${pr.stepId}-${idx}`)) })
        ] }),
        /* @__PURE__ */ jsxs13("div", { className: "as-actual-section", children: [
          /* @__PURE__ */ jsx13("div", { className: "as-actual-section-title", children: t("actualReqUrl") }),
          /* @__PURE__ */ jsxs13("div", { className: "as-actual-url-line", children: [
            /* @__PURE__ */ jsx13("span", { className: "as-method-text", "data-method": actualReq.method, children: actualReq.method }),
            /* @__PURE__ */ jsx13("code", { className: "as-actual-url-code", children: actualReq.url })
          ] })
        ] }),
        /* @__PURE__ */ jsxs13("div", { className: "as-actual-section", children: [
          /* @__PURE__ */ jsxs13("div", { className: "as-actual-section-title", children: [
            t("actualReqHeaders"),
            " (",
            Object.keys(actualReq.headers).length,
            ")"
          ] }),
          /* @__PURE__ */ jsx13(
            CodeViewer,
            {
              code: actualReqHeadersText || "(no outbound headers)",
              language: "http-headers",
              showLineNumbers: false,
              wrapLines: true,
              maxHeightClassName: "max-h-60"
            }
          )
        ] }),
        actualReq.cookies.length > 0 && /* @__PURE__ */ jsxs13("div", { className: "as-actual-section", children: [
          /* @__PURE__ */ jsxs13("div", { className: "as-actual-section-title", children: [
            t("actualReqCookies"),
            " (",
            actualReq.cookies.length,
            ")"
          ] }),
          /* @__PURE__ */ jsx13("div", { className: "as-cookie-table-wrap", children: /* @__PURE__ */ jsxs13("table", { className: "as-cookie-table", children: [
            /* @__PURE__ */ jsx13("thead", { children: /* @__PURE__ */ jsxs13("tr", { children: [
              /* @__PURE__ */ jsx13("th", { children: t("cookieName") }),
              /* @__PURE__ */ jsx13("th", { children: t("cookieValue") })
            ] }) }),
            /* @__PURE__ */ jsx13("tbody", { children: actualReq.cookies.map((c, idx) => /* @__PURE__ */ jsxs13("tr", { children: [
              /* @__PURE__ */ jsx13("td", { children: /* @__PURE__ */ jsx13("code", { children: c.name }) }),
              /* @__PURE__ */ jsx13("td", { className: "as-cookie-val", children: /* @__PURE__ */ jsx13("code", { children: c.value }) })
            ] }, `${c.name}-${idx}`)) })
          ] }) })
        ] }),
        formattedActualBody && /* @__PURE__ */ jsxs13("div", { className: "as-actual-section", children: [
          /* @__PURE__ */ jsxs13("div", { className: "as-actual-section-title", children: [
            t("actualReqBody"),
            actualReq.bodyTruncated && /* @__PURE__ */ jsxs13("span", { className: "as-actual-truncated-badge", children: [
              " \xB7 ",
              t("actualReqTruncated")
            ] })
          ] }),
          /* @__PURE__ */ jsx13(
            CodeViewer,
            {
              code: formattedActualBody.code || "(empty body)",
              language: formattedActualBody.language,
              showLineNumbers: true,
              wrapLines: true,
              maxHeightClassName: "max-h-72"
            }
          )
        ] })
      ] })),
      subTab === "assertions" && /* @__PURE__ */ jsxs13("div", { style: { display: "flex", flexDirection: "column", gap: 10 }, children: [
        resp.assertions.length === 0 ? /* @__PURE__ */ jsx13("div", { style: { color: "var(--ui-muted-foreground)" }, children: "No assertions configured." }) : resp.assertions.map((a) => /* @__PURE__ */ jsxs13(
          "div",
          {
            style: {
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 8px",
              borderRadius: 6,
              border: "1px solid var(--ui-border, #e4e5e9)"
            },
            children: [
              a.passed ? /* @__PURE__ */ jsx13(CircleCheck, { size: 13, style: { color: "#16a34a" } }) : /* @__PURE__ */ jsx13(CircleX, { size: 13, style: { color: "#dc2626" } }),
              /* @__PURE__ */ jsx13("span", { children: a.message })
            ]
          },
          a.ruleId
        )),
        resp.extractions.length > 0 && /* @__PURE__ */ jsxs13("div", { children: [
          /* @__PURE__ */ jsx13("div", { style: { fontWeight: 600, marginBottom: 4 }, children: "Post-Response Extractions" }),
          resp.extractions.map((ex) => /* @__PURE__ */ jsxs13("div", { style: { fontSize: 11.5, padding: "2px 0" }, children: [
            ex.ok ? "\u2713" : "\u2717",
            " ",
            /* @__PURE__ */ jsx13("code", { children: `{{${ex.targetVar}}}` }),
            " =",
            " ",
            /* @__PURE__ */ jsx13("code", { children: ex.ok ? ex.valuePreview : ex.error })
          ] }, ex.ruleId))
        ] })
      ] }),
      subTab === "schema" && /* @__PURE__ */ jsxs13("div", { style: { display: "flex", flexDirection: "column", gap: 8 }, children: [
        resp.schemaValidation?.violations.length ? /* @__PURE__ */ jsx13("div", { style: { display: "flex", flexDirection: "column", gap: 4 }, children: resp.schemaValidation.violations.map((v, idx) => /* @__PURE__ */ jsxs13(
          "div",
          {
            style: {
              padding: "5px 8px",
              borderRadius: 6,
              background: "color-mix(in srgb, #dc2626 10%, transparent)",
              color: "#b91c1c",
              fontSize: 11.5
            },
            children: [
              /* @__PURE__ */ jsx13("code", { children: v.path }),
              " (",
              v.kind,
              "): ",
              v.message
            ]
          },
          `${v.path}-${idx}`
        )) }) : resp.schemaValidation?.checked ? /* @__PURE__ */ jsxs13("div", { style: { color: "#15803d", fontWeight: 500 }, children: [
          "\u2713 Response matches OpenAPI response schema",
          resp.schemaValidation.statusCode ? ` (${resp.schemaValidation.statusCode})` : "",
          "."
        ] }) : !activeSchema ? /* @__PURE__ */ jsx13("div", { style: { color: "var(--ui-muted-foreground)" }, children: "No OpenAPI response schema attached to this endpoint." }) : null,
        activeSchema && /* @__PURE__ */ jsx13(
          SchemaViewer,
          {
            schema: activeSchema,
            contentType: resp.contentType?.split(";")[0]?.trim() || "application/json",
            defaultExpandDepth: 2,
            maxHeightClassName: "max-h-80"
          }
        )
      ] })
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/components/Sidebar.tsx
import { useEffect as useEffect11, useRef as useRef11, useState as useState13 } from "react";
import { jsx as jsx14, jsxs as jsxs14 } from "react/jsx-runtime";
var FILTER_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
function isMacPlatform() {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
}
function formatShortMethod(method) {
  switch (method) {
    case "DELETE":
      return "DEL";
    case "PATCH":
      return "PAT";
    case "OPTIONS":
      return "OPT";
    default:
      return method;
  }
}
function Sidebar({
  store,
  actions,
  ui,
  t,
  focusSearchSeq = 0
}) {
  const { Button } = ui;
  const [search, setSearch] = useState13("");
  const [methodFilter, setMethodFilter] = useState13("ALL");
  const [deprecatedFilter, setDeprecatedFilter] = useState13("all");
  const [filterOpen, setFilterOpen] = useState13(false);
  const [createMenuOpen, setCreateMenuOpen] = useState13(false);
  const [inlinePrompt, setInlinePrompt] = useState13(null);
  const [collapsedCols, setCollapsedCols] = useState13({});
  const [collapsedFolders, setCollapsedFolders] = useState13({});
  const searchInputRef = useRef11(null);
  const filterWrapRef = useRef11(null);
  const filterTriggerRef = useRef11(null);
  const createWrapRef = useRef11(null);
  const createTriggerRef = useRef11(null);
  const lastHandledSeqRef = useRef11(0);
  useEffect11(() => {
    if (focusSearchSeq > 0 && focusSearchSeq !== lastHandledSeqRef.current && !store.sidebarCollapsed) {
      lastHandledSeqRef.current = focusSearchSeq;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  }, [focusSearchSeq, store.sidebarCollapsed]);
  useEffect11(() => {
    if (!filterOpen && !createMenuOpen) return;
    const onDocMouseDown = (e) => {
      const target = e.target;
      if (filterOpen && filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setFilterOpen(false);
      }
      if (createMenuOpen && createWrapRef.current && !createWrapRef.current.contains(target)) {
        setCreateMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (filterOpen) {
          setFilterOpen(false);
          filterTriggerRef.current?.focus();
        }
        if (createMenuOpen) {
          setCreateMenuOpen(false);
          createTriggerRef.current?.focus();
        }
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filterOpen, createMenuOpen]);
  if (store.sidebarCollapsed) return null;
  const shortcutLabel = isMacPlatform() ? "\u2318K" : "Ctrl+K";
  const activeTab = store.tabs.find((tab) => tab.tabId === store.activeTabId);
  const activeEndpointId = activeTab?.endpoint.id ?? null;
  const targetCollectionId = activeTab?.collectionId ?? store.collections[0]?.id ?? null;
  const keyword = search.trim().toLowerCase();
  const hasActiveFilter = methodFilter !== "ALL" || deprecatedFilter !== "all";
  const matchesFilters = (ep) => {
    if (methodFilter !== "ALL" && ep.method !== methodFilter) return false;
    const isDep = Boolean(ep.docMeta?.deprecated);
    if (deprecatedFilter === "only" && !isDep) return false;
    if (deprecatedFilter === "hide" && isDep) return false;
    if (!keyword) return true;
    return ep.name.toLowerCase().includes(keyword) || ep.url.toLowerCase().includes(keyword) || ep.method.toLowerCase().includes(keyword) || (ep.docMeta?.tags ?? []).some((tag) => tag.toLowerCase().includes(keyword));
  };
  const resetAllFilters = () => {
    setSearch("");
    setMethodFilter("ALL");
    setDeprecatedFilter("all");
  };
  const handleCreateHttp = () => {
    setCreateMenuOpen(false);
    if (targetCollectionId) {
      void actions.createNewEndpointInCollection(targetCollectionId, null);
    } else {
      actions.openScratchTab({ name: t("unsavedRequest") });
    }
  };
  const handleCreateGraphql = () => {
    setCreateMenuOpen(false);
    const preset = {
      name: "GraphQL Query",
      method: "POST",
      url: "{{baseUrl}}/graphql",
      body: {
        mode: "graphql",
        content: "",
        graphql: { query: "query {\n  __typename\n}", variables: "{}" }
      }
    };
    if (targetCollectionId) {
      void actions.createNewEndpointInCollection(targetCollectionId, null, preset);
    } else {
      actions.openScratchTab(preset);
    }
  };
  const handleSubmitInlinePrompt = async (e) => {
    e.preventDefault();
    if (!inlinePrompt) return;
    const name = inlinePrompt.value.trim();
    if (!name) {
      setInlinePrompt(null);
      return;
    }
    if (inlinePrompt.kind === "collection") {
      await actions.createNewCollection(name);
    } else if (targetCollectionId) {
      await actions.createNewFolder(targetCollectionId, name);
    } else {
      await actions.createNewCollection(name);
    }
    setInlinePrompt(null);
  };
  return /* @__PURE__ */ jsxs14("aside", { className: "as-sidebar", "aria-label": "API Collections & History", children: [
    /* @__PURE__ */ jsxs14("div", { className: "as-sidebar-search", children: [
      /* @__PURE__ */ jsxs14("div", { className: "as-sidebar-search-wrap", children: [
        /* @__PURE__ */ jsx14(Search, { size: 12, className: "as-sidebar-search-icon", "aria-hidden": "true" }),
        /* @__PURE__ */ jsx14(
          "input",
          {
            ref: searchInputRef,
            type: "text",
            spellCheck: false,
            value: search,
            placeholder: t("searchPlaceholder"),
            "aria-label": t("searchPlaceholder"),
            className: "as-sidebar-search-input",
            onChange: (e) => setSearch(e.target.value),
            onKeyDown: (e) => {
              if (e.key === "Escape") {
                setSearch("");
                e.currentTarget.blur();
              }
            }
          }
        ),
        search ? /* @__PURE__ */ jsx14(
          "button",
          {
            type: "button",
            className: "as-search-clear-btn",
            "aria-label": t("clearSearch"),
            title: t("clearSearch"),
            onClick: () => {
              setSearch("");
              searchInputRef.current?.focus();
            },
            children: /* @__PURE__ */ jsx14(X, { size: 11, "aria-hidden": "true" })
          }
        ) : /* @__PURE__ */ jsx14("kbd", { className: "as-kbd-hint", "aria-hidden": "true", children: shortcutLabel })
      ] }),
      /* @__PURE__ */ jsxs14("div", { className: "as-dropdown-wrap", ref: filterWrapRef, children: [
        /* @__PURE__ */ jsxs14(
          "button",
          {
            ref: filterTriggerRef,
            type: "button",
            className: "as-sidebar-tool-btn",
            "data-active": hasActiveFilter,
            "aria-expanded": filterOpen,
            "aria-label": t("sidebarFilterBtn"),
            title: t("sidebarFilterBtn"),
            onClick: () => setFilterOpen((v) => !v),
            children: [
              /* @__PURE__ */ jsx14(Funnel, { size: 12, "aria-hidden": "true" }),
              hasActiveFilter && /* @__PURE__ */ jsx14("span", { className: "as-filter-dot", "aria-hidden": "true" })
            ]
          }
        ),
        filterOpen && /* @__PURE__ */ jsxs14("div", { className: "as-filter-popover", role: "dialog", "aria-label": t("sidebarFilterBtn"), children: [
          /* @__PURE__ */ jsxs14("div", { className: "as-filter-section", children: [
            /* @__PURE__ */ jsx14("div", { className: "as-filter-title", children: t("sidebarFilterMethod") }),
            /* @__PURE__ */ jsxs14("div", { className: "as-filter-pills", children: [
              /* @__PURE__ */ jsx14(
                "button",
                {
                  type: "button",
                  className: "as-filter-pill",
                  "data-active": methodFilter === "ALL",
                  onClick: () => setMethodFilter("ALL"),
                  children: t("sidebarFilterAll")
                }
              ),
              FILTER_METHODS.map((m) => /* @__PURE__ */ jsx14(
                "button",
                {
                  type: "button",
                  className: "as-filter-pill",
                  "data-active": methodFilter === m,
                  onClick: () => setMethodFilter(m),
                  children: formatShortMethod(m)
                },
                m
              ))
            ] })
          ] }),
          /* @__PURE__ */ jsxs14("div", { className: "as-filter-section", children: [
            /* @__PURE__ */ jsx14("div", { className: "as-filter-title", children: t("sidebarFilterDeprecated") }),
            /* @__PURE__ */ jsx14("div", { className: "as-filter-pills", children: [
              ["all", t("sidebarFilterDepAll")],
              ["only", t("sidebarFilterDepOnly")],
              ["hide", t("sidebarFilterDepHide")]
            ].map(([val, label]) => /* @__PURE__ */ jsx14(
              "button",
              {
                type: "button",
                className: "as-filter-pill",
                "data-active": deprecatedFilter === val,
                onClick: () => setDeprecatedFilter(val),
                children: label
              },
              val
            )) })
          ] }),
          hasActiveFilter && /* @__PURE__ */ jsx14(
            "button",
            {
              type: "button",
              className: "as-filter-reset-btn",
              onClick: () => {
                setMethodFilter("ALL");
                setDeprecatedFilter("all");
              },
              children: t("sidebarFilterReset")
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs14("div", { className: "as-dropdown-wrap", ref: createWrapRef, children: [
        /* @__PURE__ */ jsx14(
          "button",
          {
            ref: createTriggerRef,
            type: "button",
            className: "as-sidebar-create-btn",
            "aria-expanded": createMenuOpen,
            "aria-haspopup": "menu",
            "aria-label": t("newBtn"),
            title: t("newBtn"),
            onClick: () => setCreateMenuOpen((v) => !v),
            children: /* @__PURE__ */ jsx14(Plus, { size: 13, "aria-hidden": "true" })
          }
        ),
        createMenuOpen && /* @__PURE__ */ jsxs14("div", { className: "as-dropdown-menu as-create-menu", role: "menu", children: [
          /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: handleCreateHttp,
              children: [
                /* @__PURE__ */ jsx14(Globe, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { children: t("createMenuHttp") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: handleCreateGraphql,
              children: [
                /* @__PURE__ */ jsx14(Braces, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { children: t("createMenuGraphql") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setCreateMenuOpen(false);
                actions.setActiveModal("ws");
              },
              children: [
                /* @__PURE__ */ jsx14(PlugZap, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { children: t("createMenuWs") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setCreateMenuOpen(false);
                actions.setActiveModal("sse");
              },
              children: [
                /* @__PURE__ */ jsx14(Activity, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { children: t("createMenuSse") })
              ]
            }
          ),
          /* @__PURE__ */ jsx14("div", { className: "as-dropdown-sep", role: "separator" }),
          targetCollectionId && /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setCreateMenuOpen(false);
                setInlinePrompt({ kind: "folder", value: "" });
              },
              children: [
                /* @__PURE__ */ jsx14(FolderPlus, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { children: t("createMenuFolder") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setCreateMenuOpen(false);
                setInlinePrompt({ kind: "collection", value: "" });
              },
              children: [
                /* @__PURE__ */ jsx14(Layers, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { children: t("createMenuCollection") })
              ]
            }
          )
        ] })
      ] })
    ] }),
    inlinePrompt && /* @__PURE__ */ jsxs14("form", { className: "as-sidebar-inline-prompt", onSubmit: (e) => void handleSubmitInlinePrompt(e), children: [
      /* @__PURE__ */ jsx14(
        "input",
        {
          type: "text",
          autoFocus: true,
          className: "as-sidebar-search-input",
          value: inlinePrompt.value,
          placeholder: inlinePrompt.kind === "folder" ? t("newFolderPrompt") : t("newCollectionPrompt"),
          onChange: (e) => setInlinePrompt({ ...inlinePrompt, value: e.target.value }),
          onKeyDown: (e) => {
            if (e.key === "Escape") setInlinePrompt(null);
          }
        }
      ),
      /* @__PURE__ */ jsx14("button", { type: "submit", className: "as-icon-btn", style: { height: 24, padding: "0 7px" }, children: "OK" }),
      /* @__PURE__ */ jsx14(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          style: { height: 24, padding: "0 5px" },
          onClick: () => setInlinePrompt(null),
          "aria-label": t("close"),
          children: /* @__PURE__ */ jsx14(X, { size: 11 })
        }
      )
    ] }),
    /* @__PURE__ */ jsx14("div", { className: "as-sidebar-list", children: store.sidebarMode === "collections" ? store.collections.length === 0 ? /* @__PURE__ */ jsxs14("div", { className: "as-sidebar-empty", children: [
      /* @__PURE__ */ jsx14("p", { className: "as-sidebar-empty-text", children: t("emptyCollections") }),
      /* @__PURE__ */ jsxs14(
        Button,
        {
          type: "button",
          variant: "outline",
          size: "xs",
          onClick: () => actions.setActiveModal("import-spec"),
          children: [
            /* @__PURE__ */ jsx14(Plus, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx14("span", { children: t("importBtn") })
          ]
        }
      )
    ] }) : (keyword || hasActiveFilter) && !store.collections.some((c) => c.endpoints.some(matchesFilters)) ? /* @__PURE__ */ jsxs14("div", { className: "as-sidebar-empty", children: [
      /* @__PURE__ */ jsx14("p", { className: "as-sidebar-empty-text", children: t("noMatchingEndpoints") }),
      /* @__PURE__ */ jsx14(
        Button,
        {
          type: "button",
          variant: "outline",
          size: "xs",
          onClick: () => {
            resetAllFilters();
            searchInputRef.current?.focus();
          },
          children: /* @__PURE__ */ jsx14("span", { children: t("sidebarFilterReset") })
        }
      )
    ] }) : store.collections.map((col) => {
      const colCollapsed = Boolean(collapsedCols[col.id]);
      const visibleEndpoints = col.endpoints.filter(matchesFilters);
      if ((keyword || hasActiveFilter) && visibleEndpoints.length === 0) return null;
      const rootEndpoints = visibleEndpoints.filter((ep) => !ep.folderId);
      return /* @__PURE__ */ jsxs14("div", { style: { display: "flex", flexDirection: "column", gap: 1 }, children: [
        /* @__PURE__ */ jsxs14("div", { className: "as-tree-row", children: [
          /* @__PURE__ */ jsxs14(
            "button",
            {
              type: "button",
              className: "as-tree-toggle",
              "aria-expanded": !colCollapsed,
              onClick: () => setCollapsedCols((prev) => ({ ...prev, [col.id]: !prev[col.id] })),
              children: [
                colCollapsed ? /* @__PURE__ */ jsx14(ChevronRight, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx14(ChevronDown, { size: 12, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx14("span", { className: "as-tree-label", style: { fontWeight: 600 }, children: col.name }),
                /* @__PURE__ */ jsxs14("span", { className: "as-tree-count as-tabular", children: [
                  "(",
                  visibleEndpoints.length,
                  ")"
                ] })
              ]
            }
          ),
          /* @__PURE__ */ jsx14(
            "button",
            {
              type: "button",
              className: "as-hover-run",
              title: t("exportCollection"),
              "aria-label": `${t("exportCollection")} ${col.name}`,
              onClick: () => {
                actions.openExportCollectionModal(col.id);
              },
              children: /* @__PURE__ */ jsx14(Download, { size: 11, "aria-hidden": "true" })
            }
          ),
          /* @__PURE__ */ jsx14(
            "button",
            {
              type: "button",
              className: "as-hover-run",
              title: t("runCollection"),
              "aria-label": `${t("runCollection")} ${col.name}`,
              onClick: () => {
                void actions.runCollectionStream(col.id, null);
              },
              children: /* @__PURE__ */ jsx14(Play, { size: 11, "aria-hidden": "true" })
            }
          )
        ] }),
        !colCollapsed && /* @__PURE__ */ jsxs14("div", { style: { paddingLeft: 10, display: "flex", flexDirection: "column", gap: 1 }, children: [
          col.folders.map((folder) => {
            const folderEndpoints = visibleEndpoints.filter(
              (ep) => ep.folderId === folder.id
            );
            const totalInFolder = col.endpoints.filter(
              (ep) => ep.folderId === folder.id
            ).length;
            if ((keyword || hasActiveFilter) && folderEndpoints.length === 0) return null;
            const fldCollapsed = Boolean(collapsedFolders[folder.id]);
            return /* @__PURE__ */ jsxs14("div", { children: [
              /* @__PURE__ */ jsxs14("div", { className: "as-tree-row", children: [
                /* @__PURE__ */ jsxs14(
                  "button",
                  {
                    type: "button",
                    className: "as-tree-toggle",
                    "aria-expanded": !fldCollapsed,
                    onClick: () => setCollapsedFolders((prev) => ({
                      ...prev,
                      [folder.id]: !prev[folder.id]
                    })),
                    children: [
                      fldCollapsed ? /* @__PURE__ */ jsx14(Folder, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx14(FolderOpen, { size: 12, "aria-hidden": "true" }),
                      /* @__PURE__ */ jsx14("span", { className: "as-tree-label", children: folder.name }),
                      /* @__PURE__ */ jsxs14("span", { className: "as-tree-count as-tabular", children: [
                        "(",
                        keyword || hasActiveFilter ? folderEndpoints.length : totalInFolder,
                        ")"
                      ] })
                    ]
                  }
                ),
                /* @__PURE__ */ jsx14(
                  "button",
                  {
                    type: "button",
                    className: "as-hover-run",
                    title: t("runFolder"),
                    "aria-label": `${t("runFolder")} ${folder.name}`,
                    onClick: () => {
                      void actions.runCollectionStream(col.id, folder.id);
                    },
                    children: /* @__PURE__ */ jsx14(Play, { size: 11, "aria-hidden": "true" })
                  }
                )
              ] }),
              !fldCollapsed && /* @__PURE__ */ jsx14("div", { style: { paddingLeft: 12 }, children: folderEndpoints.map((ep) => {
                const isDep = Boolean(ep.docMeta?.deprecated);
                return /* @__PURE__ */ jsx14(
                  "button",
                  {
                    type: "button",
                    className: "as-tree-row as-tree-item-btn",
                    "data-active": ep.id === activeEndpointId,
                    "data-deprecated": isDep,
                    onClick: () => actions.openEndpointTab(col.id, ep),
                    children: /* @__PURE__ */ jsxs14("span", { className: "as-tree-main", children: [
                      /* @__PURE__ */ jsx14(
                        "span",
                        {
                          className: "as-method-text",
                          "data-method": ep.method,
                          "data-deprecated": isDep,
                          children: formatShortMethod(ep.method)
                        }
                      ),
                      /* @__PURE__ */ jsx14(
                        "span",
                        {
                          className: "as-tree-label",
                          title: isDep ? `${ep.url} (${t("deprecatedBadge")})` : ep.url,
                          children: ep.name
                        }
                      )
                    ] })
                  },
                  ep.id
                );
              }) })
            ] }, folder.id);
          }),
          rootEndpoints.map((ep) => {
            const isDep = Boolean(ep.docMeta?.deprecated);
            return /* @__PURE__ */ jsx14(
              "button",
              {
                type: "button",
                className: "as-tree-row as-tree-item-btn",
                "data-active": ep.id === activeEndpointId,
                "data-deprecated": isDep,
                onClick: () => actions.openEndpointTab(col.id, ep),
                children: /* @__PURE__ */ jsxs14("span", { className: "as-tree-main", children: [
                  /* @__PURE__ */ jsx14(
                    "span",
                    {
                      className: "as-method-text",
                      "data-method": ep.method,
                      "data-deprecated": isDep,
                      children: formatShortMethod(ep.method)
                    }
                  ),
                  /* @__PURE__ */ jsx14(
                    "span",
                    {
                      className: "as-tree-label",
                      title: isDep ? `${ep.url} (${t("deprecatedBadge")})` : ep.url,
                      children: ep.name
                    }
                  )
                ] })
              },
              ep.id
            );
          })
        ] })
      ] }, col.id);
    }) : store.history.length === 0 ? /* @__PURE__ */ jsx14("div", { style: { padding: "16px 8px", color: "var(--ui-muted-foreground)", fontSize: 11.5 }, children: t("emptyHistory") }) : (() => {
      const filteredHistory = store.history.filter(
        (h) => (methodFilter === "ALL" || h.method === methodFilter) && (!keyword || h.url.toLowerCase().includes(keyword) || (h.endpointName ?? "").toLowerCase().includes(keyword))
      );
      if ((keyword || methodFilter !== "ALL") && filteredHistory.length === 0) {
        return /* @__PURE__ */ jsxs14("div", { className: "as-sidebar-empty", children: [
          /* @__PURE__ */ jsx14("p", { className: "as-sidebar-empty-text", children: t("noMatchingEndpoints") }),
          /* @__PURE__ */ jsx14(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "xs",
              onClick: () => {
                resetAllFilters();
                searchInputRef.current?.focus();
              },
              children: /* @__PURE__ */ jsx14("span", { children: t("sidebarFilterReset") })
            }
          )
        ] });
      }
      return /* @__PURE__ */ jsxs14("div", { style: { display: "flex", flexDirection: "column", gap: 3 }, children: [
        /* @__PURE__ */ jsx14("div", { style: { display: "flex", justifyContent: "flex-end", paddingBottom: 2 }, children: /* @__PURE__ */ jsxs14(
          "button",
          {
            type: "button",
            className: "as-icon-btn",
            onClick: () => void actions.clearHistory(),
            title: t("clearHistory"),
            children: [
              /* @__PURE__ */ jsx14(Trash, { size: 11, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx14("span", { children: t("clearHistory") })
            ]
          }
        ) }),
        filteredHistory.map((item) => /* @__PURE__ */ jsxs14(
          "button",
          {
            type: "button",
            className: "as-tree-row as-tree-item-btn",
            onClick: () => actions.openScratchTab({
              name: item.endpointName || `${item.method} ${item.url}`,
              method: item.requestSnapshot.method,
              url: item.requestSnapshot.url,
              headers: item.requestSnapshot.headers,
              ...item.requestSnapshot.pathParams ? { pathParams: item.requestSnapshot.pathParams } : {},
              params: item.requestSnapshot.params,
              body: item.requestSnapshot.body
            }),
            children: [
              /* @__PURE__ */ jsxs14("span", { className: "as-tree-main", children: [
                /* @__PURE__ */ jsx14("span", { className: "as-method-text", "data-method": item.method, children: formatShortMethod(item.method) }),
                /* @__PURE__ */ jsx14("span", { className: "as-tree-label", title: item.url, children: item.endpointName || item.url })
              ] }),
              /* @__PURE__ */ jsx14(
                "span",
                {
                  style: {
                    fontSize: 10.5,
                    fontFamily: "var(--font-mono, monospace)",
                    fontVariantNumeric: "tabular-nums",
                    color: item.ok ? "var(--ui-success, #15803d)" : "var(--ui-destructive, #b91c1c)",
                    flexShrink: 0
                  },
                  children: item.status ?? "ERR"
                }
              )
            ]
          },
          item.id
        ))
      ] });
    })() }),
    /* @__PURE__ */ jsx14("div", { className: "as-sidebar-footer", children: /* @__PURE__ */ jsxs14("div", { className: "as-segmented", role: "tablist", "aria-label": "Sidebar View", children: [
      /* @__PURE__ */ jsxs14(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": store.sidebarMode === "collections",
          className: "as-segmented-btn",
          "data-active": store.sidebarMode === "collections",
          onClick: () => actions.setSidebarMode("collections"),
          children: [
            /* @__PURE__ */ jsx14(Layers, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx14("span", { children: t("collections") })
          ]
        }
      ),
      /* @__PURE__ */ jsxs14(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": store.sidebarMode === "history",
          className: "as-segmented-btn",
          "data-active": store.sidebarMode === "history",
          onClick: () => actions.setSidebarMode("history"),
          children: [
            /* @__PURE__ */ jsx14(Clock, { size: 11, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx14("span", { children: t("history") })
          ]
        }
      )
    ] }) })
  ] });
}

// examples/plugins/api-studio/src/client/components/TopBar.tsx
import { useEffect as useEffect12, useRef as useRef12, useState as useState14 } from "react";
import { jsx as jsx15, jsxs as jsxs15 } from "react/jsx-runtime";
function isMacPlatform2() {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
}
function TopBar({
  store,
  actions,
  sdk,
  t,
  onFocusSearch
}) {
  const [importOpen, setImportOpen] = useState14(false);
  const [busyAction, setBusyAction] = useState14(false);
  const menuRef = useRef12(null);
  const importTriggerRef = useRef12(null);
  useEffect12(() => {
    if (!importOpen) return;
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setImportOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setImportOpen(false);
        importTriggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [importOpen]);
  const activeEnv = store.environments.find((e) => e.id === store.activeEnvId) ?? null;
  const hasSecrets = Boolean(activeEnv?.variables.some((v) => v.secret && v.hasSecret));
  const shortcutLabel = isMacPlatform2() ? "\u2318K" : "Ctrl+K";
  const handleScanWorkspace = async () => {
    setImportOpen(false);
    setBusyAction(true);
    try {
      const res = await actions.scanWorkspace();
      sdk.ui.toast({ message: res.message, tone: "success", durationMs: 3e3 });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setBusyAction(false);
    }
  };
  const handleSyncApifox = async () => {
    setImportOpen(false);
    if (!store.apifox.projectId || !store.apifox.hasToken) {
      actions.setActiveModal("settings");
      sdk.ui.toast({
        message: "Configure Apifox Project ID and Access Token first.",
        tone: "info"
      });
      return;
    }
    setBusyAction(true);
    try {
      const res = await actions.syncApifox();
      sdk.ui.toast({ message: res.message, tone: "success", durationMs: 3e3 });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: "error"
      });
    } finally {
      setBusyAction(false);
    }
  };
  return /* @__PURE__ */ jsxs15("header", { className: "as-topbar", children: [
    /* @__PURE__ */ jsxs15("div", { className: "as-topbar-group", children: [
      /* @__PURE__ */ jsxs15("span", { className: "as-brand", children: [
        /* @__PURE__ */ jsx15(Globe, { size: 14, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx15("span", { children: t("appTitle") })
      ] }),
      onFocusSearch && /* @__PURE__ */ jsxs15(
        "button",
        {
          type: "button",
          className: "as-topbar-search-pill",
          onClick: onFocusSearch,
          title: `${t("quickSearchHint")} (${shortcutLabel})`,
          children: [
            /* @__PURE__ */ jsx15(Search, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx15("span", { children: t("quickSearchHint") }),
            /* @__PURE__ */ jsx15("kbd", { className: "as-kbd-hint", "aria-hidden": "true", children: shortcutLabel })
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsxs15("div", { className: "as-topbar-group", children: [
      /* @__PURE__ */ jsxs15("div", { className: "as-dropdown-wrap", ref: menuRef, children: [
        /* @__PURE__ */ jsxs15(
          "button",
          {
            ref: importTriggerRef,
            type: "button",
            className: "as-icon-btn",
            disabled: busyAction,
            onClick: () => setImportOpen((v) => !v),
            "aria-expanded": importOpen,
            "aria-haspopup": "menu",
            children: [
              /* @__PURE__ */ jsx15(Plus, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx15("span", { children: t("importBtn") }),
              /* @__PURE__ */ jsx15(ChevronDown, { size: 11, "aria-hidden": "true" })
            ]
          }
        ),
        importOpen && /* @__PURE__ */ jsxs15("div", { className: "as-dropdown-menu", role: "menu", children: [
          /* @__PURE__ */ jsxs15(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setImportOpen(false);
                importTriggerRef.current?.focus();
                actions.setActiveModal("import-curl");
              },
              children: [
                /* @__PURE__ */ jsx15(Terminal, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx15("span", { children: t("importCurl") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs15(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setImportOpen(false);
                importTriggerRef.current?.focus();
                actions.setActiveModal("import-spec");
              },
              children: [
                /* @__PURE__ */ jsx15(FileCodeCorner, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx15("span", { children: t("importSpec") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs15(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => {
                setImportOpen(false);
                importTriggerRef.current?.focus();
                actions.setActiveModal("import-hub");
              },
              children: [
                /* @__PURE__ */ jsx15(Library, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx15("span", { children: t("importHub") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs15(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => void handleScanWorkspace(),
              children: [
                /* @__PURE__ */ jsx15(FolderSearch, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx15("span", { children: t("scanWorkspace") })
              ]
            }
          ),
          /* @__PURE__ */ jsxs15(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "as-dropdown-item",
              onClick: () => void handleSyncApifox(),
              children: [
                /* @__PURE__ */ jsx15(CloudDownload, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx15("span", { children: t("syncApifox") })
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs15("div", { className: "as-env-capsule", children: [
        /* @__PURE__ */ jsx15(
          "button",
          {
            type: "button",
            className: "as-env-lock-btn",
            onClick: () => actions.setActiveModal("env"),
            title: t("manageEnvs"),
            "aria-label": t("manageEnvs"),
            "data-active": hasSecrets,
            children: /* @__PURE__ */ jsx15(Lock, { size: 12, "aria-hidden": "true" })
          }
        ),
        /* @__PURE__ */ jsxs15(
          "select",
          {
            "aria-label": "Active Environment",
            className: "as-env-select as-env-select-inline",
            value: store.activeEnvId ?? "",
            onChange: (e) => {
              if (e.target.value === "__manage__") {
                actions.setActiveModal("env");
                return;
              }
              void actions.setActiveEnv(e.target.value || null);
            },
            children: [
              /* @__PURE__ */ jsx15("option", { value: "", children: t("noEnv") }),
              store.environments.map((env) => /* @__PURE__ */ jsx15("option", { value: env.id, children: env.name }, env.id)),
              /* @__PURE__ */ jsx15("option", { value: "__manage__", children: t("manageEnvs") })
            ]
          }
        )
      ] }),
      /* @__PURE__ */ jsx15(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          onClick: () => actions.setActiveModal("settings"),
          title: t("settings"),
          "aria-label": t("settings"),
          children: /* @__PURE__ */ jsx15(Settings, { size: 13, "aria-hidden": "true" })
        }
      )
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/components/TryItDrawer.tsx
import { useEffect as useEffect13, useMemo as useMemo12, useRef as useRef13, useState as useState15 } from "react";
import { Fragment as Fragment7, jsx as jsx16, jsxs as jsxs16 } from "react/jsx-runtime";
function makeRowId3(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
function formatBytes4(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function detectLanguage(contentType, body) {
  const lower = contentType.toLowerCase();
  if (lower.includes("json")) return "json";
  if (lower.includes("html")) return "html";
  if (lower.includes("xml")) return "xml";
  const trimmed = body.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  return "text";
}
function formatBodyForDisplay2(body, lang) {
  if (lang !== "json" || !body.trim()) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}
function TryItDrawer({
  activeTab,
  actions,
  sdk,
  ui,
  t
}) {
  const { Button, CodeViewer, Input, SchemaViewer } = ui;
  const ep = activeTab.endpoint;
  const resp = activeTab.response;
  const currentCookieHeaderValue = useMemo12(
    () => ep.headers.find((h) => h.enabled && h.key.trim().toLowerCase() === "cookie")?.value ?? "",
    [ep.headers]
  );
  const [showSecret, setShowSecret] = useState15(false);
  const [respTab, setRespTab] = useState15("body");
  const [bodyView, setBodyView] = useState15("pretty");
  const [copiedCurl, setCopiedCurl] = useState15(false);
  const [expandedSections, setExpandedSections] = useState15({ query: false, headers: false, cookies: false, body: false });
  const [cookieRows, setCookieRows] = useState15(
    () => parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: `ck-init-${idx}`,
      ...item
    }))
  );
  const cookieRowsRef = useRef13(cookieRows);
  cookieRowsRef.current = cookieRows;
  const lastSyncedCookieRef = useRef13(currentCookieHeaderValue);
  const copyTimerRef = useRef13(null);
  const tabRefs = useRef13({});
  useEffect13(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  useEffect13(() => {
    setRespTab("body");
    setBodyView("pretty");
    setShowSecret(false);
    setExpandedSections({ query: false, headers: false, cookies: false, body: false });
    const parsed = parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: `ck-${ep.id}-${idx}`,
      ...item
    }));
    cookieRowsRef.current = parsed;
    setCookieRows(parsed);
    lastSyncedCookieRef.current = currentCookieHeaderValue;
  }, [ep.id]);
  useEffect13(() => {
    if (currentCookieHeaderValue === lastSyncedCookieRef.current) return;
    lastSyncedCookieRef.current = currentCookieHeaderValue;
    const preservedDrafts = cookieRowsRef.current.filter((r) => !r.enabled || !r.key.trim());
    const existingActive = cookieRowsRef.current.filter((r) => r.enabled && r.key.trim());
    const parsedActive = parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: existingActive[idx]?.id ?? makeRowId3("ck"),
      ...item
    }));
    const merged = [...parsedActive, ...preservedDrafts];
    cookieRowsRef.current = merged;
    setCookieRows(merged);
  }, [currentCookieHeaderValue]);
  const updateCookieRows = (updater) => {
    const next = updater(cookieRowsRef.current);
    cookieRowsRef.current = next;
    setCookieRows(next);
    const serialized = serializeRequestCookieHeader(next);
    lastSyncedCookieRef.current = serialized;
    actions.updateActiveEndpoint((cur) => {
      const firstCookieIdx = cur.headers.findIndex(
        (h) => h.key.trim().toLowerCase() === "cookie"
      );
      if (!serialized) {
        if (firstCookieIdx < 0) return cur;
        return {
          ...cur,
          headers: cur.headers.filter((_, i) => i !== firstCookieIdx)
        };
      }
      if (firstCookieIdx >= 0) {
        return {
          ...cur,
          headers: cur.headers.map(
            (h, i) => i === firstCookieIdx ? { ...h, key: h.key.trim() || "Cookie", value: serialized, enabled: true } : h
          )
        };
      }
      return {
        ...cur,
        headers: [
          ...cur.headers,
          { id: makeRowId3("h"), key: "Cookie", value: serialized, enabled: true }
        ]
      };
    });
  };
  const showQuerySection = ep.params.length > 0 || expandedSections.query;
  const showHeadersSection = ep.headers.length > 0 || expandedSections.headers;
  const showCookiesSection = cookieRows.length > 0 || expandedSections.cookies;
  const showBodyEditor = expandedSections.body || ep.body.mode !== "none" || ep.method === "POST" || ep.method === "PUT" || ep.method === "PATCH";
  const respLang = useMemo12(
    () => resp ? detectLanguage(resp.contentType, resp.body) : "text",
    [resp]
  );
  const respFormatted = useMemo12(
    () => resp ? formatBodyForDisplay2(resp.body, respLang) : "",
    [resp, respLang]
  );
  const headerEntries = useMemo12(
    () => resp ? Object.entries(resp.headers) : [],
    [resp]
  );
  const parsedCookies = useMemo12(
    () => resp ? parseSetCookieHeaders(resp.headers) : [],
    [resp]
  );
  const availableRespTabs = useMemo12(
    () => ep.responseSchema ? ["body", "cookies", "headers", "schema"] : ["body", "cookies", "headers"],
    [ep.responseSchema]
  );
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const updatePathParamValue = (key, value) => {
    actions.updateActiveEndpoint((cur) => {
      const synced = syncPathParams(cur.url, cur.pathParams, cur.docMeta?.parameters);
      return {
        ...cur,
        pathParams: synced.map((row) => row.key === key ? { ...row, value, enabled: true } : row)
      };
    });
  };
  const updateRows = (field, updater) => {
    actions.updateActiveEndpoint((cur) => ({ ...cur, [field]: updater(cur[field]) }));
  };
  const setAuthType = (nextType) => {
    setShowSecret(false);
    actions.updateActiveEndpoint((cur) => {
      if (nextType === "none") return { ...cur, auth: { type: "none" } };
      if (nextType === "bearer") return { ...cur, auth: { type: "bearer", token: "" } };
      if (nextType === "basic") return { ...cur, auth: { type: "basic", username: "", password: "" } };
      return { ...cur, auth: { type: "apikey", key: "X-API-Key", value: "", in: "header" } };
    });
  };
  const handleCopyCurl = () => {
    if (!resp?.redactedCurl || typeof navigator === "undefined" || !navigator.clipboard) {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
      return;
    }
    void navigator.clipboard.writeText(resp.redactedCurl).then(() => {
      setCopiedCurl(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCurl(false), 1600);
      sdk.ui.toast({ message: t("copied"), tone: "success", durationMs: 1600 });
    }).catch(() => {
      sdk.ui.toast({ message: t("docCopyFailed"), tone: "error" });
    });
  };
  const handleAskAi = () => {
    if (!resp) return;
    const prompt = buildAskAiDiagnosticPrompt({ endpoint: ep, response: resp });
    void sdk.workbench.chat.insertToComposer({
      text: prompt,
      mode: "replace",
      focus: true
    });
  };
  const handleDownloadBody = () => {
    if (!resp || typeof document === "undefined" || typeof URL === "undefined") return;
    const filename = buildResponseDownloadFilename(
      ep.name || "response",
      resp.contentType || ""
    );
    const blob = new Blob([resp.body], {
      type: resp.contentType || "text/plain;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  };
  const statusTone2 = !resp || resp.status === null ? "err" : resp.status >= 200 && resp.status < 300 ? "ok" : resp.status >= 400 ? "err" : "warn";
  return /* @__PURE__ */ jsxs16("aside", { className: "as-tryit-drawer", "aria-label": t("tryItOut"), children: [
    /* @__PURE__ */ jsxs16("div", { className: "as-tryit-header", children: [
      /* @__PURE__ */ jsx16("span", { className: "as-tryit-title", children: t("tryItOut") }),
      /* @__PURE__ */ jsx16(
        "button",
        {
          type: "button",
          className: "as-icon-btn",
          style: { height: 22, padding: "0 5px" },
          onClick: () => actions.toggleTryItDrawer(false),
          title: t("close"),
          "aria-label": t("close"),
          children: /* @__PURE__ */ jsx16(X, { size: 12, "aria-hidden": "true" })
        }
      )
    ] }),
    /* @__PURE__ */ jsxs16("div", { className: "as-tryit-sendbar", children: [
      /* @__PURE__ */ jsx16("span", { className: "as-method", "data-method": ep.method, children: ep.method }),
      /* @__PURE__ */ jsx16(
        Input,
        {
          value: ep.url,
          spellCheck: false,
          "aria-label": t("tryItUrlLabel"),
          placeholder: "https://api.example.com/...",
          className: "h-7 flex-1 font-mono text-xs",
          onChange: (e) => actions.updateActiveEndpoint((cur) => ({ ...cur, url: e.target.value })),
          onKeyDown: (e) => {
            if (e.key === "Enter" && !activeTab.sending && ep.url.trim()) {
              e.preventDefault();
              void actions.sendActiveRequest();
            }
          }
        }
      ),
      /* @__PURE__ */ jsxs16(
        Button,
        {
          size: "sm",
          className: "h-7 px-2.5 text-xs",
          disabled: activeTab.sending || !ep.url.trim(),
          onClick: () => void actions.sendActiveRequest(),
          children: [
            activeTab.sending ? /* @__PURE__ */ jsx16(LoaderCircle, { size: 12, className: "as-spin", "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(Send, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx16("span", { style: { marginLeft: 4 }, children: activeTab.sending ? t("sending") : t("send") })
          ]
        }
      )
    ] }),
    /* @__PURE__ */ jsxs16("div", { className: "as-tryit-inputs", children: [
      /* @__PURE__ */ jsxs16("div", { className: "as-tryit-section", children: [
        /* @__PURE__ */ jsxs16("div", { className: "as-tryit-sec-head", children: [
          /* @__PURE__ */ jsx16("span", { children: t("docAuthorization") }),
          /* @__PURE__ */ jsxs16(
            "select",
            {
              "aria-label": t("docAuthorization"),
              className: "as-tryit-mini-select",
              value: ep.auth.type,
              onChange: (e) => setAuthType(e.target.value),
              children: [
                /* @__PURE__ */ jsx16("option", { value: "none", children: t("tryItAuthNone") }),
                /* @__PURE__ */ jsx16("option", { value: "bearer", children: "Bearer" }),
                /* @__PURE__ */ jsx16("option", { value: "apikey", children: "API Key" }),
                /* @__PURE__ */ jsx16("option", { value: "basic", children: "Basic" })
              ]
            }
          )
        ] }),
        ep.auth.type === "bearer" && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-auth-row", children: [
          /* @__PURE__ */ jsx16(
            Input,
            {
              type: showSecret ? "text" : "password",
              value: ep.auth.token,
              placeholder: ep.auth.hasStoredSecret ? t("tryItStoredSecretPlaceholder") : "Token",
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => actions.updateActiveEndpoint((cur) => ({
                ...cur,
                auth: { type: "bearer", token: e.target.value, hasStoredSecret: false }
              }))
            }
          ),
          /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              style: { height: 26, padding: "0 6px" },
              onClick: () => setShowSecret((v) => !v),
              title: t("tryItToggleSecret"),
              "aria-label": t("tryItToggleSecret"),
              "aria-pressed": showSecret,
              children: showSecret ? /* @__PURE__ */ jsx16(EyeOff, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(Eye, { size: 12, "aria-hidden": "true" })
            }
          )
        ] }),
        ep.auth.type === "apikey" && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-auth-stack", children: [
          /* @__PURE__ */ jsxs16("div", { className: "as-tryit-auth-row", children: [
            /* @__PURE__ */ jsx16(
              Input,
              {
                value: ep.auth.key,
                placeholder: t("tryItKeyPlaceholder"),
                className: "h-7 flex-1 font-mono text-xs",
                onChange: (e) => actions.updateActiveEndpoint(
                  (cur) => cur.auth.type === "apikey" ? { ...cur, auth: { ...cur.auth, key: e.target.value } } : cur
                )
              }
            ),
            /* @__PURE__ */ jsxs16(
              "select",
              {
                "aria-label": t("tryItApiKeyLocation"),
                className: "as-tryit-mini-select",
                value: ep.auth.in,
                onChange: (e) => actions.updateActiveEndpoint(
                  (cur) => cur.auth.type === "apikey" ? { ...cur, auth: { ...cur.auth, in: e.target.value } } : cur
                ),
                children: [
                  /* @__PURE__ */ jsx16("option", { value: "header", children: "Header" }),
                  /* @__PURE__ */ jsx16("option", { value: "query", children: "Query" })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ jsxs16("div", { className: "as-tryit-auth-row", children: [
            /* @__PURE__ */ jsx16(
              Input,
              {
                type: showSecret ? "text" : "password",
                value: ep.auth.value,
                placeholder: ep.auth.hasStoredSecret ? t("tryItStoredSecretPlaceholder") : t("tryItValuePlaceholder"),
                className: "h-7 flex-1 font-mono text-xs",
                onChange: (e) => actions.updateActiveEndpoint(
                  (cur) => cur.auth.type === "apikey" ? {
                    ...cur,
                    auth: {
                      ...cur.auth,
                      value: e.target.value,
                      hasStoredSecret: false
                    }
                  } : cur
                )
              }
            ),
            /* @__PURE__ */ jsx16(
              "button",
              {
                type: "button",
                className: "as-icon-btn",
                style: { height: 26, padding: "0 6px" },
                onClick: () => setShowSecret((v) => !v),
                title: t("tryItToggleSecret"),
                "aria-label": t("tryItToggleSecret"),
                "aria-pressed": showSecret,
                children: showSecret ? /* @__PURE__ */ jsx16(EyeOff, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(Eye, { size: 12, "aria-hidden": "true" })
              }
            )
          ] })
        ] }),
        ep.auth.type === "basic" && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-auth-row", children: [
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: ep.auth.username,
              placeholder: t("tryItUsernamePlaceholder"),
              className: "h-7 flex-1 text-xs",
              onChange: (e) => actions.updateActiveEndpoint(
                (cur) => cur.auth.type === "basic" ? { ...cur, auth: { ...cur.auth, username: e.target.value } } : cur
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              type: showSecret ? "text" : "password",
              value: ep.auth.password,
              placeholder: ep.auth.hasStoredSecret ? t("tryItStoredSecretPlaceholder") : t("tryItPasswordPlaceholder"),
              className: "h-7 flex-1 text-xs",
              onChange: (e) => actions.updateActiveEndpoint(
                (cur) => cur.auth.type === "basic" ? {
                  ...cur,
                  auth: {
                    ...cur.auth,
                    password: e.target.value,
                    hasStoredSecret: false
                  }
                } : cur
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-icon-btn",
              style: { height: 26, padding: "0 6px" },
              onClick: () => setShowSecret((v) => !v),
              title: t("tryItToggleSecret"),
              "aria-label": t("tryItToggleSecret"),
              "aria-pressed": showSecret,
              children: showSecret ? /* @__PURE__ */ jsx16(EyeOff, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(Eye, { size: 12, "aria-hidden": "true" })
            }
          )
        ] })
      ] }),
      effectivePathParams.length > 0 && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-section", children: [
        /* @__PURE__ */ jsx16("div", { className: "as-tryit-sec-head", children: /* @__PURE__ */ jsx16("span", { children: t("docPathParams") }) }),
        effectivePathParams.map((row) => /* @__PURE__ */ jsxs16("div", { className: "as-tryit-kv-row", children: [
          /* @__PURE__ */ jsxs16(
            "div",
            {
              className: "as-path-param-key as-path-param-key-compact",
              title: row.description ? `${row.key}: ${row.description}` : row.key,
              children: [
                /* @__PURE__ */ jsx16("span", { className: "font-mono", children: `{${row.key}}` }),
                row.required !== false && /* @__PURE__ */ jsx16("span", { className: "as-path-param-req", "aria-hidden": "true", children: "*" })
              ]
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.value,
              placeholder: row.description || t("tryItValuePlaceholder"),
              "aria-label": `Path param ${row.key}`,
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updatePathParamValue(row.key, e.target.value)
            }
          )
        ] }, row.key))
      ] }),
      (!showQuerySection || !showHeadersSection || !showCookiesSection || !showBodyEditor) && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-chip-bar", role: "group", "aria-label": "Add request sections", children: [
        !showQuerySection && /* @__PURE__ */ jsx16(
          "button",
          {
            type: "button",
            className: "as-tryit-chip",
            onClick: () => {
              setExpandedSections((s) => ({ ...s, query: true }));
              updateRows("params", (list) => [
                ...list,
                { id: makeRowId3("p"), key: "", value: "", enabled: true }
              ]);
            },
            children: t("tryItChipQuery")
          }
        ),
        !showHeadersSection && /* @__PURE__ */ jsx16(
          "button",
          {
            type: "button",
            className: "as-tryit-chip",
            onClick: () => {
              setExpandedSections((s) => ({ ...s, headers: true }));
              updateRows("headers", (list) => [
                ...list,
                { id: makeRowId3("h"), key: "", value: "", enabled: true }
              ]);
            },
            children: t("tryItChipHeader")
          }
        ),
        !showCookiesSection && /* @__PURE__ */ jsx16(
          "button",
          {
            type: "button",
            className: "as-tryit-chip",
            onClick: () => {
              setExpandedSections((s) => ({ ...s, cookies: true }));
              updateCookieRows((list) => [
                ...list,
                { id: makeRowId3("ck"), key: "", value: "", enabled: true }
              ]);
            },
            children: t("tryItChipCookie")
          }
        ),
        !showBodyEditor && /* @__PURE__ */ jsx16(
          "button",
          {
            type: "button",
            className: "as-tryit-chip",
            onClick: () => {
              setExpandedSections((s) => ({ ...s, body: true }));
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                body: cur.body.mode === "none" ? { ...cur.body, mode: "json" } : cur.body
              }));
            },
            children: t("tryItChipBody")
          }
        )
      ] }),
      showQuerySection && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-section", children: [
        /* @__PURE__ */ jsxs16("div", { className: "as-tryit-sec-head", children: [
          /* @__PURE__ */ jsx16("span", { children: t("docQueryParams") }),
          /* @__PURE__ */ jsxs16(
            "button",
            {
              type: "button",
              className: "as-tryit-link-btn",
              onClick: () => updateRows("params", (list) => [
                ...list,
                { id: makeRowId3("p"), key: "", value: "", enabled: true }
              ]),
              children: [
                /* @__PURE__ */ jsx16(Plus, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx16("span", { children: t("tryItAddParam") })
              ]
            }
          )
        ] }),
        ep.params.map((row) => /* @__PURE__ */ jsxs16("div", { className: "as-tryit-kv-row", children: [
          /* @__PURE__ */ jsx16(
            "input",
            {
              type: "checkbox",
              checked: row.enabled,
              "aria-label": `${t("tryItEnableRow")} ${row.key || ""}`.trim(),
              onChange: (e) => updateRows(
                "params",
                (list) => list.map((r) => r.id === row.id ? { ...r, enabled: e.target.checked } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.key,
              placeholder: t("tryItKeyPlaceholder"),
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updateRows(
                "params",
                (list) => list.map((r) => r.id === row.id ? { ...r, key: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.value,
              placeholder: t("tryItValuePlaceholder"),
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updateRows(
                "params",
                (list) => list.map((r) => r.id === row.id ? { ...r, value: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-tryit-del-btn",
              "aria-label": t("tryItRemoveRow"),
              onClick: () => {
                if (ep.params.length <= 1) {
                  setExpandedSections((s) => ({ ...s, query: false }));
                }
                updateRows("params", (list) => list.filter((r) => r.id !== row.id));
              },
              children: /* @__PURE__ */ jsx16(Trash, { size: 11, "aria-hidden": "true" })
            }
          )
        ] }, row.id))
      ] }),
      showHeadersSection && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-section", children: [
        /* @__PURE__ */ jsxs16("div", { className: "as-tryit-sec-head", children: [
          /* @__PURE__ */ jsx16("span", { children: t("tabHeaders") }),
          /* @__PURE__ */ jsxs16(
            "button",
            {
              type: "button",
              className: "as-tryit-link-btn",
              onClick: () => updateRows("headers", (list) => [
                ...list,
                { id: makeRowId3("h"), key: "", value: "", enabled: true }
              ]),
              children: [
                /* @__PURE__ */ jsx16(Plus, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx16("span", { children: t("tryItAddHeader") })
              ]
            }
          )
        ] }),
        ep.headers.map((row) => /* @__PURE__ */ jsxs16("div", { className: "as-tryit-kv-row", children: [
          /* @__PURE__ */ jsx16(
            "input",
            {
              type: "checkbox",
              checked: row.enabled,
              "aria-label": `${t("tryItEnableRow")} ${row.key || ""}`.trim(),
              onChange: (e) => updateRows(
                "headers",
                (list) => list.map((r) => r.id === row.id ? { ...r, enabled: e.target.checked } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.key,
              placeholder: t("tryItHeaderPlaceholder"),
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updateRows(
                "headers",
                (list) => list.map((r) => r.id === row.id ? { ...r, key: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.value,
              placeholder: t("tryItValuePlaceholder"),
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updateRows(
                "headers",
                (list) => list.map((r) => r.id === row.id ? { ...r, value: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-tryit-del-btn",
              "aria-label": t("tryItRemoveRow"),
              onClick: () => {
                if (ep.headers.length <= 1) {
                  setExpandedSections((s) => ({ ...s, headers: false }));
                }
                updateRows("headers", (list) => list.filter((r) => r.id !== row.id));
              },
              children: /* @__PURE__ */ jsx16(Trash, { size: 11, "aria-hidden": "true" })
            }
          )
        ] }, row.id))
      ] }),
      showCookiesSection && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-section", children: [
        /* @__PURE__ */ jsxs16("div", { className: "as-tryit-sec-head", children: [
          /* @__PURE__ */ jsx16("span", { children: t("tryItCookies") }),
          /* @__PURE__ */ jsxs16(
            "button",
            {
              type: "button",
              className: "as-tryit-link-btn",
              onClick: () => updateCookieRows((list) => [
                ...list,
                { id: makeRowId3("ck"), key: "", value: "", enabled: true }
              ]),
              children: [
                /* @__PURE__ */ jsx16(Plus, { size: 11, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx16("span", { children: t("tryItAddCookie") })
              ]
            }
          )
        ] }),
        cookieRows.map((row) => /* @__PURE__ */ jsxs16("div", { className: "as-tryit-kv-row", children: [
          /* @__PURE__ */ jsx16(
            "input",
            {
              type: "checkbox",
              checked: row.enabled,
              "aria-label": `${t("tryItEnableRow")} ${row.key || ""}`.trim(),
              onChange: (e) => updateCookieRows(
                (list) => list.map((r) => r.id === row.id ? { ...r, enabled: e.target.checked } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.key,
              placeholder: t("tryItCookiePlaceholder"),
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updateCookieRows(
                (list) => list.map((r) => r.id === row.id ? { ...r, key: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            Input,
            {
              value: row.value,
              placeholder: t("tryItValuePlaceholder"),
              className: "h-7 flex-1 font-mono text-xs",
              onChange: (e) => updateCookieRows(
                (list) => list.map((r) => r.id === row.id ? { ...r, value: e.target.value } : r)
              )
            }
          ),
          /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-tryit-del-btn",
              "aria-label": t("tryItRemoveRow"),
              onClick: () => {
                if (cookieRows.length <= 1) {
                  setExpandedSections((s) => ({ ...s, cookies: false }));
                }
                updateCookieRows((list) => list.filter((r) => r.id !== row.id));
              },
              children: /* @__PURE__ */ jsx16(Trash, { size: 11, "aria-hidden": "true" })
            }
          )
        ] }, row.id))
      ] }),
      showBodyEditor && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-section", children: [
        /* @__PURE__ */ jsxs16("div", { className: "as-tryit-sec-head", children: [
          /* @__PURE__ */ jsx16("span", { children: t("tabBody") }),
          /* @__PURE__ */ jsx16("span", { className: "as-doc-chip-muted", children: ep.body.mode === "none" ? "json" : ep.body.mode })
        ] }),
        /* @__PURE__ */ jsx16(
          "textarea",
          {
            className: "as-tryit-textarea",
            rows: 4,
            spellCheck: false,
            value: ep.body.content,
            placeholder: '{"key": "value"}',
            onChange: (e) => actions.updateActiveEndpoint((cur) => ({
              ...cur,
              body: {
                ...cur.body,
                mode: cur.body.mode === "none" ? "json" : cur.body.mode,
                content: e.target.value
              }
            }))
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs16("div", { className: "as-tryit-resp", children: [
      /* @__PURE__ */ jsxs16("div", { className: "as-tryit-resp-bar", children: [
        /* @__PURE__ */ jsxs16(
          "div",
          {
            className: "as-tryit-resp-tabs",
            role: "tablist",
            "aria-label": t("docResponses"),
            onKeyDown: (e) => {
              const curIdx = availableRespTabs.indexOf(respTab);
              if (e.key === "ArrowRight") {
                e.preventDefault();
                const next = availableRespTabs[(curIdx + 1) % availableRespTabs.length];
                setRespTab(next);
                tabRefs.current[next]?.focus();
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                const prev = availableRespTabs[(curIdx - 1 + availableRespTabs.length) % availableRespTabs.length];
                setRespTab(prev);
                tabRefs.current[prev]?.focus();
              } else if (e.key === "Home") {
                e.preventDefault();
                const first = availableRespTabs[0];
                setRespTab(first);
                tabRefs.current[first]?.focus();
              } else if (e.key === "End") {
                e.preventDefault();
                const last = availableRespTabs[availableRespTabs.length - 1];
                setRespTab(last);
                tabRefs.current[last]?.focus();
              }
            },
            children: [
              /* @__PURE__ */ jsx16(
                "button",
                {
                  ref: (el) => {
                    tabRefs.current.body = el;
                  },
                  id: `as-tryit-tab-body-${ep.id}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": respTab === "body",
                  "aria-controls": `as-tryit-panel-${ep.id}`,
                  tabIndex: respTab === "body" ? 0 : -1,
                  className: "as-tryit-tab",
                  "data-active": respTab === "body",
                  onClick: () => setRespTab("body"),
                  children: t("respBody")
                }
              ),
              /* @__PURE__ */ jsxs16(
                "button",
                {
                  ref: (el) => {
                    tabRefs.current.cookies = el;
                  },
                  id: `as-tryit-tab-cookies-${ep.id}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": respTab === "cookies",
                  "aria-controls": `as-tryit-panel-${ep.id}`,
                  tabIndex: respTab === "cookies" ? 0 : -1,
                  className: "as-tryit-tab",
                  "data-active": respTab === "cookies",
                  onClick: () => setRespTab("cookies"),
                  children: [
                    t("respCookies"),
                    parsedCookies.length > 0 ? ` (${parsedCookies.length})` : ""
                  ]
                }
              ),
              /* @__PURE__ */ jsxs16(
                "button",
                {
                  ref: (el) => {
                    tabRefs.current.headers = el;
                  },
                  id: `as-tryit-tab-headers-${ep.id}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": respTab === "headers",
                  "aria-controls": `as-tryit-panel-${ep.id}`,
                  tabIndex: respTab === "headers" ? 0 : -1,
                  className: "as-tryit-tab",
                  "data-active": respTab === "headers",
                  onClick: () => setRespTab("headers"),
                  children: [
                    t("respHeaders"),
                    headerEntries.length > 0 ? ` (${headerEntries.length})` : ""
                  ]
                }
              ),
              ep.responseSchema && /* @__PURE__ */ jsx16(
                "button",
                {
                  ref: (el) => {
                    tabRefs.current.schema = el;
                  },
                  id: `as-tryit-tab-schema-${ep.id}`,
                  type: "button",
                  role: "tab",
                  "aria-selected": respTab === "schema",
                  "aria-controls": `as-tryit-panel-${ep.id}`,
                  tabIndex: respTab === "schema" ? 0 : -1,
                  className: "as-tryit-tab",
                  "data-active": respTab === "schema",
                  onClick: () => setRespTab("schema"),
                  children: t("respSchema")
                }
              )
            ]
          }
        ),
        resp && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-resp-meta", children: [
          /* @__PURE__ */ jsx16("span", { className: "as-status-badge", "data-tone": statusTone2, children: resp.status ?? "ERR" }),
          /* @__PURE__ */ jsxs16("span", { className: "as-muted", children: [
            resp.durationMs,
            "ms"
          ] }),
          /* @__PURE__ */ jsx16("span", { className: "as-muted", children: formatBytes4(resp.sizeBytes) }),
          /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-tryit-del-btn",
              onClick: handleDownloadBody,
              title: t("respDownload"),
              "aria-label": t("respDownload"),
              children: /* @__PURE__ */ jsx16(Download, { size: 11, "aria-hidden": "true" })
            }
          ),
          resp.redactedCurl && /* @__PURE__ */ jsx16(
            "button",
            {
              type: "button",
              className: "as-tryit-del-btn",
              onClick: handleCopyCurl,
              title: t("copyCurl"),
              "aria-label": t("copyCurl"),
              children: copiedCurl ? /* @__PURE__ */ jsx16(Check, { size: 11, "aria-hidden": "true" }) : /* @__PURE__ */ jsx16(Copy, { size: 11, "aria-hidden": "true" })
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsx16(
        "div",
        {
          id: `as-tryit-panel-${ep.id}`,
          role: "tabpanel",
          "aria-labelledby": `as-tryit-tab-${respTab}-${ep.id}`,
          className: "as-tryit-resp-body",
          children: !resp ? /* @__PURE__ */ jsx16("div", { className: "as-tryit-resp-empty", children: t("tryItResponseEmpty") }) : /* @__PURE__ */ jsxs16(Fragment7, { children: [
            (resp.error || !resp.ok) && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-err-strip", role: "alert", children: [
              /* @__PURE__ */ jsx16("span", { className: "as-tryit-err-text", children: resp.error || `HTTP ${resp.status ?? ""} ${resp.statusText}` }),
              /* @__PURE__ */ jsxs16(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  style: { height: 22, padding: "0 6px" },
                  onClick: handleAskAi,
                  children: [
                    /* @__PURE__ */ jsx16(Sparkles, { size: 11, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx16("span", { children: t("askAi") })
                  ]
                }
              )
            ] }),
            respTab === "body" && /* @__PURE__ */ jsxs16("div", { className: "as-tryit-body-wrap", children: [
              /* @__PURE__ */ jsx16("div", { className: "as-tryit-body-toolbar", children: /* @__PURE__ */ jsxs16("div", { className: "as-doc-mini-seg", role: "group", "aria-label": t("respViewModeLabel"), children: [
                /* @__PURE__ */ jsx16(
                  "button",
                  {
                    type: "button",
                    className: "as-doc-mini-seg-btn",
                    "data-active": bodyView === "pretty",
                    "aria-pressed": bodyView === "pretty",
                    onClick: () => setBodyView("pretty"),
                    children: t("respPretty")
                  }
                ),
                /* @__PURE__ */ jsx16(
                  "button",
                  {
                    type: "button",
                    className: "as-doc-mini-seg-btn",
                    "data-active": bodyView === "raw",
                    "aria-pressed": bodyView === "raw",
                    onClick: () => setBodyView("raw"),
                    children: t("respRaw")
                  }
                )
              ] }) }),
              /* @__PURE__ */ jsx16(
                CodeViewer,
                {
                  code: bodyView === "pretty" ? respFormatted || t("tryItEmptyBody") : resp.body || t("tryItEmptyBody"),
                  language: bodyView === "pretty" ? respLang : "text",
                  maxHeightClassName: "max-h-64"
                }
              )
            ] }),
            respTab === "cookies" && (parsedCookies.length === 0 ? /* @__PURE__ */ jsx16("div", { className: "as-tryit-resp-empty", children: t("respNoCookies") }) : /* @__PURE__ */ jsx16("div", { className: "as-tryit-headers-list", children: parsedCookies.map((c, idx) => /* @__PURE__ */ jsxs16("div", { className: "as-tryit-header-row", children: [
              /* @__PURE__ */ jsx16("code", { className: "as-tryit-header-k", children: c.name }),
              /* @__PURE__ */ jsxs16("span", { className: "as-tryit-header-v", children: [
                c.value,
                c.domain || c.path ? ` \xB7 ${[c.domain, c.path].filter(Boolean).join("")}` : "",
                c.httpOnly ? " \xB7 HttpOnly" : "",
                c.secure ? " \xB7 Secure" : "",
                c.sameSite ? ` \xB7 SameSite=${c.sameSite}` : "",
                c.maxAge ? ` \xB7 Max-Age=${c.maxAge}` : "",
                c.expires ? ` \xB7 Expires=${c.expires}` : ""
              ] })
            ] }, `${c.name}-${idx}`)) })),
            respTab === "headers" && /* @__PURE__ */ jsx16("div", { className: "as-tryit-headers-list", children: headerEntries.map(([k, v]) => /* @__PURE__ */ jsxs16("div", { className: "as-tryit-header-row", children: [
              /* @__PURE__ */ jsx16("code", { className: "as-tryit-header-k", children: k }),
              /* @__PURE__ */ jsx16("span", { className: "as-tryit-header-v", children: v })
            ] }, k)) }),
            respTab === "schema" && ep.responseSchema && /* @__PURE__ */ jsx16(
              SchemaViewer,
              {
                schema: ep.responseSchema,
                contentType: (resp.contentType || "application/json").split(";")[0]?.trim() || "application/json",
                defaultExpandDepth: 2
              }
            )
          ] })
        }
      )
    ] })
  ] });
}

// examples/plugins/api-studio/src/client/i18n.ts
function detectDefaultLocale() {
  if (typeof document !== "undefined") {
    const htmlLang = document.documentElement?.lang?.toLowerCase() ?? "";
    if (htmlLang.startsWith("zh")) return "zh";
    if (htmlLang.startsWith("en")) return "en";
  }
  if (typeof navigator !== "undefined") {
    const navLang = (navigator.language || "").toLowerCase();
    if (navLang.startsWith("zh")) return "zh";
  }
  return "en";
}
var MESSAGES = {
  zh: {
    appTitle: "API Studio",
    noEnv: "\u65E0\u73AF\u5883",
    manageEnvs: "\u7BA1\u7406\u73AF\u5883\u2026",
    importBtn: "\u5BFC\u5165",
    importCurl: "\u7C98\u8D34 cURL",
    importSpec: "\u5BFC\u5165 OpenAPI / Swagger / Postman",
    scanWorkspace: "\u626B\u63CF\u9879\u76EE OpenAPI",
    syncApifox: "\u540C\u6B65 Apifox \u9879\u76EE",
    splitHorizontal: "\u5DE6\u53F3\u5206\u680F",
    splitVertical: "\u4E0A\u4E0B\u5206\u680F",
    mockOn: "Mock \u8FD0\u884C\u4E2D",
    mockOff: "Mock",
    settings: "\u8BBE\u7F6E",
    searchPlaceholder: "\u641C\u7D22\u63A5\u53E3\u6216\u8DEF\u5F84\u2026",
    newBtn: "\u65B0\u5EFA",
    collections: "\u96C6\u5408",
    history: "\u5386\u53F2",
    emptyCollections: "\u6682\u65E0\u63A5\u53E3\u96C6\u5408\uFF0C\u70B9\u51FB\u4E0A\u65B9\u300C+ \u5BFC\u5165\u300D\u6216\u300C+ \u65B0\u5EFA\u300D\u5F00\u59CB\u3002",
    emptyHistory: "\u6682\u65E0\u8BF7\u6C42\u5386\u53F2\u3002",
    send: "\u53D1\u9001",
    sending: "\u8BF7\u6C42\u4E2D\u2026",
    save: "\u4FDD\u5B58",
    format: "\u683C\u5F0F\u5316",
    generateExample: "\u751F\u6210\u793A\u4F8B",
    tabParams: "Params",
    tabHeaders: "Headers",
    tabAuth: "Auth",
    tabBody: "Body",
    tabRules: "\u63D0\u53D6\u4E0E\u65AD\u8A00",
    respBody: "Body",
    respHeaders: "Headers",
    respAssertions: "Assertions",
    respSchema: "Schema",
    askAi: "Ask AI \u6392\u67E5",
    copyCurl: "\u590D\u5236 cURL",
    copied: "\u5DF2\u590D\u5236",
    sendFailedToAi: "\u628A\u5931\u8D25\u9879\u53D1\u7ED9 AI",
    runFolder: "\u8FD0\u884C\u76EE\u5F55",
    runCollection: "\u8FD0\u884C\u96C6\u5408",
    stopRun: "\u505C\u6B62\u8FD0\u884C",
    noResponseYet: "\u70B9\u51FB\u300C\u53D1\u9001\u300D\u53D1\u8D77 HTTP \u8BF7\u6C42\uFF0C\u6216\u60AC\u505C\u96C6\u5408/\u76EE\u5F55\u884C\u70B9\u51FB \u25B6 \u6279\u91CF\u56DE\u5F52\u3002",
    schemaOk: "\u5951\u7EA6\u901A\u8FC7",
    schemaFail: "\u5951\u7EA6\u4E0D\u7B26",
    diagnosticTitle: "\u68C0\u6D4B\u5230\u63A5\u53E3\u5F02\u5E38",
    rulesSummaryEmpty: "\u63D0\u53D6\u4E0E\u65AD\u8A00\uFF1A\u672A\u914D\u7F6E\u89C4\u5219",
    envModalTitle: "\u73AF\u5883\u4E0E\u52A0\u5BC6\u53D8\u91CF\u7BA1\u7406",
    importModalTitle: "\u5BFC\u5165 API \u5B9A\u4E49",
    mockModalTitle: "\u672C\u5730 Mock Server \u4E0E CLI \u6865\u63A5",
    settingsModalTitle: "API Studio \u8BBE\u7F6E",
    close: "\u5173\u95ED",
    addVar: "\u6DFB\u52A0\u53D8\u91CF",
    addEnv: "\u65B0\u5EFA\u73AF\u5883",
    secretLabel: "Secret (AES-256-GCM)",
    startMock: "\u542F\u52A8\u5185\u7F6E Mock (127.0.0.1)",
    stopMock: "\u505C\u6B62 Mock",
    useMockBaseUrl: "\u8BBE\u4E3A\u5F53\u524D\u73AF\u5883 baseUrl",
    startScalarMock: "\u5728\u5185\u7F6E\u7EC8\u7AEF\u542F\u52A8 @scalar/cli Mock\uFF08\u957F\u9A7B\uFF09",
    cliBridgeTitle: "\u5DE5\u4F5C\u533A\u5916\u90E8 CLI \u6865\u63A5\uFF08Bruno / Apifox\uFF09",
    runInTerminal: "\u5728\u7EC8\u7AEF\u8FD0\u884C",
    askAiCliError: "CLI \u5931\u8D25\uFF1FAsk AI \u6392\u67E5",
    rescanCli: "\u91CD\u65B0\u626B\u63CF\u5DE5\u4F5C\u533A",
    apifoxTokenLabel: "Apifox Access Token\uFF08AES-256-GCM \u52A0\u5BC6\u5B58\u50A8\uFF09",
    apifoxProjectId: "Apifox Project ID",
    apifoxBranchId: "\u5206\u652F ID\uFF08\u53EF\u9009\uFF09",
    apifoxFolderId: "\u76EE\u5F55 ID\uFF08\u53EF\u9009\uFF09",
    saveConfig: "\u4FDD\u5B58\u914D\u7F6E",
    syncNow: "\u7ACB\u5373\u540C\u6B65 Apifox",
    languageLabel: "\u754C\u9762\u8BED\u8A00",
    unsavedRequest: "\u4E34\u65F6\u8BF7\u6C42",
    openStudioTooltip: "\u6253\u5F00 API Studio",
    mockStatusTooltip: "API Studio Mock \u670D\u52A1\u8FD0\u884C\u4E2D\uFF1A{url}\uFF08{count} \u6761\u8DEF\u7531\uFF09",
    modeDoc: "\u6587\u6863",
    modeDebug: "\u8C03\u8BD5",
    tryItOut: "\u5728\u7EBF\u8FD0\u884C",
    openInDebugger: "\u5B8C\u6574\u8C03\u8BD5",
    copyUrl: "\u590D\u5236\u8DEF\u5F84",
    deprecatedBadge: "\u5DF2\u5F03\u7528",
    docRequestParams: "\u8BF7\u6C42\u53C2\u6570",
    docAuthorization: "\u9274\u6743",
    docPathParams: "Path \u53C2\u6570",
    docQueryParams: "Query \u53C2\u6570",
    docHeaderParams: "Header \u53C2\u6570",
    docCookieParams: "Cookie \u53C2\u6570",
    docRequestBody: "Body \u53C2\u6570",
    docResponses: "\u8FD4\u56DE\u54CD\u5E94",
    docRequired: "\u5FC5\u9700",
    docOptional: "\u53EF\u9009",
    docExample: "\u793A\u4F8B",
    docDefault: "\u9ED8\u8BA4",
    docNoParams: "\u6B64\u63A5\u53E3\u672A\u58F0\u660E\u8BF7\u6C42\u53C2\u6570\u3002",
    docNoResponses: "\u6B64\u63A5\u53E3\u6682\u672A\u5173\u8054\u54CD\u5E94 Schema\uFF0C\u53EF\u5728\u53F3\u4FA7\u300C\u5728\u7EBF\u8FD0\u884C\u300D\u53D1\u9001\u5B9E\u65F6\u8BF7\u6C42\u67E5\u770B\u54CD\u5E94\u3002",
    docNoResponseSchema: "\u8BE5\u72B6\u6001\u7801\u672A\u5B9A\u4E49\u54CD\u5E94\u4F53 Schema\u3002",
    docBearerGuide: "\u5728 Header \u6DFB\u52A0\u53C2\u6570 Authorization\uFF0C\u5176\u503C\u4E3A\u5728 Bearer \u4E4B\u540E\u62FC\u63A5 Token",
    docBasicGuide: "\u5728 Header \u6DFB\u52A0\u53C2\u6570 Authorization\uFF0C\u4F7F\u7528 HTTP Basic Base64 \u51ED\u636E",
    docApiKeyGuide: "\u5728 {location} \u6DFB\u52A0\u53C2\u6570 {param} \u4F20\u9012 API Key",
    docOAuthGuide: "\u5728 Header \u6DFB\u52A0\u53C2\u6570 Authorization\uFF0C\u4F7F\u7528 OAuth 2.0 Bearer Token",
    docScopes: "\u6743\u9650\u8303\u56F4",
    tryItAuthNone: "\u65E0\u9274\u6743",
    tryItAddParam: "\u6DFB\u52A0\u53C2\u6570",
    tryItAddHeader: "\u6DFB\u52A0 Header",
    tryItResponseEmpty: "\u70B9\u51FB\u4E0A\u65B9\u300C\u53D1\u9001\u300D\u53D1\u8D77\u5B9E\u65F6\u8BF7\u6C42\u3002",
    tryItToggleSecret: "\u663E\u793A/\u9690\u85CF\u51ED\u636E",
    workspaceModeLabel: "\u5DE5\u4F5C\u533A\u6A21\u5F0F",
    docAriaLabel: "\u63A5\u53E3\u6587\u6863",
    tryItUrlLabel: "\u5728\u7EBF\u8FD0\u884C\u8BF7\u6C42\u5730\u5740",
    tryItApiKeyLocation: "API Key \u4F4D\u7F6E",
    tryItStoredSecretPlaceholder: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\uFF08\u5DF2\u52A0\u5BC6\u4FDD\u5B58\uFF09",
    tryItEmptyBody: "\uFF08\u7A7A\u54CD\u5E94\u4F53\uFF09",
    tryItRemoveRow: "\u5220\u9664\u884C",
    tryItEnableRow: "\u542F\u7528\u884C",
    tryItKeyPlaceholder: "\u53C2\u6570\u540D",
    tryItHeaderPlaceholder: "\u8BF7\u6C42\u5934\u540D",
    tryItValuePlaceholder: "\u53C2\u6570\u503C",
    tryItUsernamePlaceholder: "\u7528\u6237\u540D",
    tryItPasswordPlaceholder: "\u5BC6\u7801",
    docSendToAi: "MCP / \u4EA4\u7ED9 AI",
    docCopyPage: "\u590D\u5236\u9875\u9762",
    docCopyMarkdown: "\u590D\u5236 Markdown \u6587\u6863",
    docCopyOpenApi: "\u590D\u5236 OpenAPI 3.0 \u7247\u6BB5",
    docCopyCurl: "\u590D\u5236 cURL \u547D\u4EE4",
    docCopyTs: "\u590D\u5236 TypeScript \u7C7B\u578B",
    docSentToAiToast: "\u5DF2\u5C06\u63A5\u53E3\u5951\u7EA6\u6CE8\u5165 AI \u5BF9\u8BDD\u6846",
    docCopyFailed: "\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u526A\u8D34\u677F\u6743\u9650",
    docInsertFailed: "\u65E0\u6CD5\u6CE8\u5165\u5BF9\u8BDD\u8F93\u5165\u6846",
    docResponseFallback: "\u54CD\u5E94",
    respCookies: "Cookie",
    respNoCookies: "\u672C\u6B21\u54CD\u5E94\u672A\u8FD4\u56DE Set-Cookie\u3002",
    respDownload: "\u4E0B\u8F7D\u54CD\u5E94",
    cookiePath: "\u8DEF\u5F84 / \u57DF",
    cookieFlags: "\u5C5E\u6027",
    docServerLabel: "\u670D\u52A1\u5730\u5740",
    docCodeSamples: "\u4EE3\u7801\u793A\u4F8B",
    docSchemaTab: "\u7ED3\u6784",
    docExampleTab: "\u793A\u4F8B",
    docAutoExample: "\u81EA\u52A8\u751F\u6210",
    tryItCookies: "Cookie",
    tryItAddCookie: "\u6DFB\u52A0 Cookie",
    tryItCookiePlaceholder: "Cookie \u540D",
    respPretty: "Pretty",
    respRaw: "Raw",
    respViewModeLabel: "\u54CD\u5E94\u89C6\u56FE\u683C\u5F0F",
    clearHistory: "\u6E05\u7A7A",
    clearSearch: "\u6E05\u9664\u641C\u7D22",
    noMatchingEndpoints: "\u672A\u627E\u5230\u5339\u914D\u7684\u63A5\u53E3",
    importHub: "API Hub \u516C\u5171\u6A21\u677F\u5E93",
    hubModalTitle: "API Hub \u516C\u5171\u6A21\u677F\u5E93",
    hubSearchPlaceholder: "\u641C\u7D22\u6A21\u677F\u540D\u79F0\u3001\u5382\u5546\u6216\u6807\u7B7E\u2026",
    hubCategoryAll: "\u5168\u90E8",
    hubCategoryAi: "AI \u6A21\u578B",
    hubCategoryDevtools: "\u5F00\u53D1\u534F\u4F5C",
    hubCategoryPayments: "\u652F\u4ED8\u91D1\u878D",
    hubCategoryDemo: "\u6F14\u793A\u6C99\u76D2",
    hubCategoryLabel: "\u6A21\u677F\u5206\u7C7B",
    hubImportOneClick: "\u4E00\u952E\u5BFC\u5165",
    hubImporting: "\u5BFC\u5165\u4E2D\u2026",
    hubReimport: "\u66F4\u65B0\u5BFC\u5165",
    hubImportedBadge: "\u5DF2\u5BFC\u5165",
    hubEndpointsUnit: "\u4E2A\u63A5\u53E3",
    hubNoMatch: "\u672A\u627E\u5230\u5339\u914D\u7684\u516C\u5171\u6A21\u677F",
    hubBrowseLink: "\u6216\u4ECE API Hub \u516C\u5171\u6A21\u677F\u5E93\u4E00\u952E\u5BFC\u5165",
    importUrlLabel: "\u4ECE\u8FDC\u7A0B URL \u62C9\u53D6\uFF08OpenAPI / Swagger / Postman\uFF09",
    importUrlPlaceholder: "https://petstore3.swagger.io/api/v3/openapi.json",
    importUrlBtn: "\u62C9\u53D6\u5E76\u5BFC\u5165",
    importUrlFetching: "\u62C9\u53D6\u4E2D\u2026",
    importOrDivider: "\u6216\u4E0A\u4F20\u672C\u5730\u6587\u4EF6 / \u7C98\u8D34\u6587\u672C",
    exportCollection: "\u5BFC\u51FA\u96C6\u5408",
    exportModalTitle: "\u5BFC\u51FA API \u96C6\u5408",
    exportFormatLabel: "\u5BFC\u51FA\u683C\u5F0F",
    exportFormatOpenApi: "OpenAPI 3.0 JSON",
    exportFormatPostman: "Postman v2.1 JSON",
    exportRedactedNotice: "\u5BFC\u51FA\u5185\u5BB9\u5DF2\u81EA\u52A8\u8131\u654F\uFF1A\u660E\u6587\u51ED\u636E\u3001\u654F\u611F Header\u3001URL \u51ED\u636E\u4E0E Body \u5BC6\u94A5\u5747\u66FF\u6362\u4E3A ***REDACTED***\uFF0C{{\u53D8\u91CF}} \u5360\u4F4D\u7B26\u5DF2\u4FDD\u7559\u3002",
    exportDownloadJson: "\u4E0B\u8F7D .json",
    exportCopyJson: "\u590D\u5236 JSON",
    exportCollectionEmpty: "\u672A\u627E\u5230\u8981\u5BFC\u51FA\u7684\u96C6\u5408\u3002",
    envNamePlaceholder: "Staging / Prod\u2026",
    envSaveSecret: "\u4FDD\u5B58",
    envSecretLabel: "\u52A0\u5BC6",
    envSecretStoredPlaceholder: "\u2022\u2022\u2022 \u5DF2\u52A0\u5BC6\u5B58\u50A8\uFF08\u8F93\u5165\u65B0\u503C\u4EE5\u8F6E\u6362\uFF09",
    envSecretEnterPlaceholder: "\u8F93\u5165\u654F\u611F\u503C\uFF08\u52A0\u5BC6\u5B58\u50A8\uFF09",
    envDuplicate: "\u590D\u5236\u73AF\u5883",
    envDelete: "\u5220\u9664\u73AF\u5883",
    envImportToggle: "\u5BFC\u5165 .env / Postman",
    envImportPlaceholder: "\u7C98\u8D34 .env \u5185\u5BB9\uFF08KEY=VALUE\uFF09\u6216 Postman Environment JSON\u2026",
    envImportApply: "\u5408\u5E76\u5BFC\u5165",
    envImportSuccess: "\u5DF2\u5BFC\u5165\u73AF\u5883\u53D8\u91CF",
    envExportDotEnv: "\u5BFC\u51FA .env",
    envExportPostman: "\u5BFC\u51FA Postman JSON",
    envExported: "\u5DF2\u5BFC\u51FA\u8131\u654F\u73AF\u5883\u914D\u7F6E",
    runnerFilterAll: "\u5168\u90E8",
    runnerFilterPassed: "\u901A\u8FC7",
    runnerFilterFailed: "\u5931\u8D25",
    runnerRerunAll: "\u5168\u90E8\u91CD\u8DD1",
    runnerRerunFailed: "\u91CD\u8DD1\u5931\u8D25\u9879",
    runnerExportMd: "\u5BFC\u51FA Markdown",
    runnerExportJson: "\u5BFC\u51FA JSON",
    runnerEmptyFilter: "\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u4E0B\u6CA1\u6709\u8BB0\u5F55",
    runnerOpenEndpoint: "\u6253\u5F00\u63A5\u53E3\u8FDB\u884C\u8C03\u8BD5",
    importPreviewBtn: "\u9884\u89C8\u5DEE\u5F02\u5E76\u5BFC\u5165",
    importUrlPreviewBtn: "\u62C9\u53D6\u5E76\u9884\u89C8\u5DEE\u5F02",
    diffPreviewTitle: "\u5BFC\u5165\u524D\u53D8\u66F4\u5DEE\u5F02\u9884\u89C8",
    diffNewCollection: "\u5C06\u65B0\u5EFA\u96C6\u5408",
    diffMergeInto: "\u5C06\u5408\u5E76\u81F3\u73B0\u6709\u96C6\u5408",
    diffPreservedManual: "\u4FDD\u7559\u624B\u52A8\u63A5\u53E3",
    diffFilterAll: "\u5168\u90E8",
    diffFilterAdded: "\u65B0\u589E",
    diffFilterUpdated: "\u53D8\u66F4",
    diffFilterUnchanged: "\u672A\u53D8\u66F4",
    diffSelectAll: "\u5168\u9009",
    diffDeselectAll: "\u6E05\u7A7A\u9009\u62E9",
    diffConfirmMerge: "\u786E\u8BA4\u5408\u5165",
    diffBackToEdit: "\u8FD4\u56DE\u4FEE\u6539",
    diffEmptyFilter: "\u5F53\u524D\u7B5B\u9009\u4E0B\u6CA1\u6709\u63A5\u53E3",
    diffStatusAdded: "\u65B0\u589E",
    diffStatusUpdated: "\u53D8\u66F4",
    diffStatusUnchanged: "\u672A\u53D8\u66F4",
    diffNoChangesNotice: "\u6240\u6709\u63A5\u53E3\u4E0E\u73B0\u6709\u96C6\u5408\u4E00\u81F4\uFF0C\u672A\u68C0\u6D4B\u5230\u5B57\u6BB5\u5DEE\u5F02\u3002",
    gqlQueryLabel: "GraphQL \u67E5\u8BE2 (Query / Mutation)",
    gqlVariablesLabel: "\u53D8\u91CF (Variables JSON)",
    gqlOperationNameLabel: "\u64CD\u4F5C\u540D (Operation Name)",
    gqlOperationNamePlaceholder: "Operation Name\uFF08\u53EF\u9009\uFF09",
    gqlIntrospectBtn: "Introspect",
    gqlIntrospectTooltip: "\u586B\u5165\u6807\u51C6 GraphQL Schema \u5185\u7701\u67E5\u8BE2",
    gqlFormatVarsBtn: "\u683C\u5F0F\u5316\u53D8\u91CF",
    gqlVariablesObjectError: 'GraphQL variables \u5FC5\u987B\u662F JSON \u5BF9\u8C61\uFF08\u5982 {"id": "1"}\uFF09\u3002',
    gqlVariablesInvalidJson: "Variables JSON \u8BED\u6CD5\u65E0\u6548\u3002",
    wsBtn: "WS",
    wsModalTitle: "WebSocket \u5B9E\u65F6\u8C03\u8BD5\u5DE5\u4F5C\u53F0",
    wsUrlLabel: "WebSocket URL",
    wsUrlPlaceholder: "ws://127.0.0.1:8080/ws \u6216 wss://echo.websocket.events",
    wsConnect: "\u8FDE\u63A5",
    wsDisconnect: "\u65AD\u5F00",
    wsStatusConnected: "\u5DF2\u8FDE\u63A5",
    wsStatusConnecting: "\u8FDE\u63A5\u4E2D",
    wsStatusDisconnected: "\u672A\u8FDE\u63A5",
    wsStatusError: "\u8FDE\u63A5\u5F02\u5E38",
    wsHandshakeOptions: "\u63E1\u624B\u9009\u9879\uFF08\u5B50\u534F\u8BAE / Header\uFF09",
    wsSubprotocols: "\u5B50\u534F\u8BAE\uFF08\u9017\u53F7\u5206\u9694\uFF09",
    wsSubprotocolLabel: "\u5B50\u534F\u8BAE",
    wsPayloadFormat: "\u6D88\u606F\u683C\u5F0F",
    wsFormatJson: "\u683C\u5F0F\u5316 JSON",
    wsSend: "\u53D1\u9001",
    wsMessageInputLabel: "WebSocket \u53D1\u9001\u5185\u5BB9",
    wsMessagePlaceholder: "\u8F93\u5165\u8981\u53D1\u9001\u7684\u6587\u672C\u6D88\u606F\uFF08Ctrl/Cmd + Enter \u53D1\u9001\uFF09\u2026",
    wsTimelineFilterLabel: "\u6D88\u606F\u65B9\u5411\u7B5B\u9009",
    wsFilterAll: "\u5168\u90E8",
    wsFilterSent: "\u5DF2\u53D1\u9001",
    wsFilterReceived: "\u5DF2\u63A5\u6536",
    wsFilterSystem: "\u7CFB\u7EDF",
    wsCopyTranscript: "\u590D\u5236\u8131\u654F\u65E5\u5FD7",
    wsClearLog: "\u6E05\u7A7A",
    wsCopyFrame: "\u590D\u5236\u6D88\u606F",
    wsEmptyMessages: "\u8FDE\u63A5 WebSocket \u540E\uFF0C\u53CC\u5411\u5B9E\u65F6\u62A5\u6587\u4E0E\u7CFB\u7EDF\u4E8B\u4EF6\u5C06\u663E\u793A\u5728\u6B64\u5904\u3002",
    wsEmptyFiltered: "\u5F53\u524D\u65B9\u5411\u7B5B\u9009\u4E0B\u6682\u65E0\u6D88\u606F\u3002",
    wsStatusReconnecting: "\u91CD\u8FDE\u4E2D",
    wsCancelReconnect: "\u505C\u6B62\u91CD\u8FDE",
    wsOptionsTitle: "\u8FDE\u63A5\u9009\u9879\uFF08\u5B50\u534F\u8BAE / Header / \u5FC3\u8DF3 / \u91CD\u8FDE\uFF09",
    wsHeartbeatEnable: "\u542F\u7528\u5B9A\u65F6\u5FC3\u8DF3",
    wsHeartbeatModeLabel: "\u5FC3\u8DF3\u6A21\u5F0F",
    wsHeartbeatModePing: "Ping \u5E27",
    wsHeartbeatModePayload: "\u81EA\u5B9A\u4E49\u62A5\u6587",
    wsHeartbeatIntervalMs: "\u95F4\u9694 (ms)",
    wsHeartbeatPayloadPlaceholder: '{"type": "ping"}',
    wsReconnectEnable: "\u65AD\u7EBF\u81EA\u52A8\u91CD\u8FDE\uFF08\u6307\u6570\u9000\u907F\uFF09",
    wsReconnectMaxAttempts: "\u6700\u5927\u91CD\u8BD5",
    wsReconnectInitialDelayMs: "\u521D\u59CB\u5EF6\u8FDF (ms)",
    wsReconnectMaxDelayMs: "\u6700\u5927\u5EF6\u8FDF (ms)",
    wsSavedSessionsLabel: "\u5DF2\u4FDD\u5B58 WS \u4F1A\u8BDD",
    wsSavedSessionsNone: "\u9009\u62E9\u5DF2\u4FDD\u5B58\u4F1A\u8BDD\u2026",
    wsSaveSessionBtn: "\u4FDD\u5B58\u4F1A\u8BDD",
    wsSessionNamePlaceholder: "\u4F1A\u8BDD\u540D\u79F0\uFF08\u5982 Realtime Events\uFF09",
    wsTargetCollectionLabel: "\u76EE\u6807\u96C6\u5408",
    wsConfirmSaveSession: "\u786E\u8BA4\u4FDD\u5B58",
    wsDeleteSession: "\u5220\u9664\u5DF2\u9009\u4F1A\u8BDD",
    wsSearchPlaceholder: "\u6309\u5173\u952E\u8BCD\u641C\u7D22\u62A5\u6587\u2026",
    wsExportMd: "\u5BFC\u51FA MD",
    wsExportJson: "\u5BFC\u51FA JSON",
    sseBtn: "SSE",
    sseModalTitle: "SSE \u5B9E\u65F6\u6D41\u5F0F\u8C03\u8BD5\uFF08Server-Sent Events\uFF09",
    sseStreamCurrent: "\u4EE5 SSE \u6D41\u5F0F\u8C03\u8BD5\u5F53\u524D\u63A5\u53E3",
    sseStatusIdle: "\u7A7A\u95F2",
    sseStatusConnecting: "\u8FDE\u63A5\u4E2D",
    sseStatusStreaming: "\u6D41\u5F0F\u63A5\u6536\u4E2D",
    sseStatusCompleted: "\u5DF2\u5B8C\u6210",
    sseStatusStopped: "\u5DF2\u505C\u6B62",
    sseStatusError: "\u9519\u8BEF",
    sseMethodLabel: "SSE \u8BF7\u6C42\u65B9\u6CD5",
    sseUrlLabel: "SSE \u63A5\u53E3 URL",
    sseUrlPlaceholder: "http://127.0.0.1:8080/v1/chat/completions \u6216\u4EFB\u610F text/event-stream \u5730\u5740",
    sseConnect: "\u5F00\u59CB\u6D41\u5F0F",
    sseStop: "\u505C\u6B62",
    sseRequestConfig: "\u8BF7\u6C42\u5934\u4E0E\u8BF7\u6C42\u4F53\u914D\u7F6E\uFF08\u652F\u6301 {{var}}\uFF09",
    sseAddHeader: "\u65B0\u589E\u8BF7\u6C42\u5934",
    sseBodyPlaceholder: '{"model": "gpt-4o-mini", "stream": true, "messages": [{"role": "user", "content": "Hello"}]}',
    sseMetricsLabel: "SSE \u6D41\u5F0F\u6307\u6807",
    sseElapsed: "\u603B\u8017\u65F6",
    sseEventsCount: "\u4E8B\u4EF6\u6570",
    sseSize: "\u63A5\u6536\u5927\u5C0F",
    sseViewTabsLabel: "SSE \u89C6\u56FE\u5207\u6362",
    sseTabEvents: "\u4E8B\u4EF6\u6D41",
    sseTabAiPreview: "AI \u6587\u672C\u805A\u5408",
    sseTabHeaders: "\u54CD\u5E94\u5934",
    ssePauseScroll: "\u6682\u505C\u6EDA\u52A8",
    sseResumeScroll: "\u6062\u590D\u6EDA\u52A8",
    sseFilterPlaceholder: "\u6309 event \u7C7B\u578B\u3001id \u6216 data \u5185\u5BB9\u7B5B\u9009\u2026",
    sseClearFilter: "\u6E05\u7A7A\u7B5B\u9009",
    sseCopyEvent: "\u590D\u5236\u4E8B\u4EF6\u5185\u5BB9",
    sseEmptyEvents: "\u70B9\u51FB\u300C\u5F00\u59CB\u6D41\u5F0F\u300D\u8FDE\u63A5 SSE \u7AEF\u70B9\uFF0C\u5B9E\u65F6\u67E5\u770B\u5206\u5E27\u4E8B\u4EF6\u4E0E\u9996\u5305\u8017\u65F6\uFF08TTFT\uFF09\u3002",
    sseEmptyFiltered: "\u5F53\u524D\u7B5B\u9009\u6761\u4EF6\u4E0B\u6682\u65E0\u5339\u914D\u7684 SSE \u4E8B\u4EF6\u3002",
    sseAiPreviewEmpty: "\u5F53\u4E8B\u4EF6\u6D41\u5305\u542B OpenAI\u3001Anthropic \u6216 Gemini \u589E\u91CF\u5757\u65F6\uFF0C\u6B64\u5904\u5C06\u5B9E\u65F6\u62FC\u63A5\u8F93\u51FA\u6587\u672C\u4E0E\u601D\u8003\u8FC7\u7A0B\u3002",
    sseReasoningBlock: "\u601D\u8003\u8FC7\u7A0B\uFF08Reasoning / Thinking\uFF09",
    sseAggregatedOutput: "\u805A\u5408\u6587\u672C\u8F93\u51FA",
    sseEmptyHeaders: "\u8FDE\u63A5\u5EFA\u7ACB\u540E\u5C06\u5728\u6B64\u5C55\u793A\u8131\u654F\u540E\u7684\u54CD\u5E94\u5934\u3002",
    sseInsertedToAi: "\u5DF2\u5C06\u8131\u654F\u540E\u7684 SSE \u8BCA\u65AD\u4E0A\u4E0B\u6587\u5199\u5165\u804A\u5929\u8F93\u5165\u6846",
    gqlSchemaBtn: "Schema \u6D4F\u89C8\u5668",
    gqlExplorerTitle: "GraphQL Schema \u6D4F\u89C8\u5668",
    gqlFetchSchemaBtn: "\u62C9\u53D6 Schema",
    gqlFetchingSchema: "\u62C9\u53D6\u4E2D\u2026",
    gqlFetchSchemaTooltip: "\u5728\u4E0D\u8986\u76D6\u5F53\u524D\u67E5\u8BE2\u7684\u60C5\u51B5\u4E0B\uFF0C\u5411\u5F53\u524D\u63A5\u53E3\u5B89\u5168\u53D1\u9001 Introspection \u67E5\u8BE2\u62C9\u53D6 Schema",
    gqlLoadFromResponseBtn: "\u4ECE\u54CD\u5E94\u8F7D\u5165",
    gqlPasteSchemaBtn: "\u7C98\u8D34 JSON",
    gqlPasteSchemaPlaceholder: "\u7C98\u8D34 GraphQL Introspection \u54CD\u5E94 JSON\uFF08\u542B data.__schema \u6216 __schema\uFF09\u2026",
    gqlParseSchemaBtn: "\u89E3\u6790 Schema",
    gqlClearSchemaBtn: "\u6E05\u7A7A Schema",
    gqlExplorerEmpty: "\u70B9\u51FB\u201C\u62C9\u53D6 Schema\u201D\u5411\u5F53\u524D GraphQL \u63A5\u53E3\u83B7\u53D6\u6587\u6863\uFF0C\u6216\u7C98\u8D34 Introspection JSON\u3002",
    gqlExplorerSearchPlaceholder: "\u641C\u7D22 Query\u3001Mutation\u3001\u7C7B\u578B\u6216\u5B57\u6BB5\u2026",
    gqlClearSearch: "\u6E05\u7A7A\u641C\u7D22",
    gqlExplorerTabQueries: "Queries",
    gqlExplorerTabMutations: "Mutations",
    gqlExplorerTabSubscriptions: "Subscriptions",
    gqlExplorerTabTypes: "Types",
    gqlExplorerNoMatches: "\u672A\u627E\u5230\u5339\u914D\u7684 Operation\u3001\u7C7B\u578B\u6216\u5B57\u6BB5\u3002",
    gqlExplorerNoItems: "\u5F53\u524D\u5206\u7C7B\u4E0B\u6682\u65E0\u6761\u76EE\u3002",
    gqlExplorerSelectHint: "\u9009\u62E9\u5DE6\u4FA7\u4EFB\u610F Operation \u6216\u7C7B\u578B\u4EE5\u67E5\u770B\u53C2\u6570\u3001\u5B57\u6BB5\u8BE6\u60C5\u5E76\u4E00\u952E\u751F\u6210\u67E5\u8BE2\u3002",
    gqlBackBtn: "\u8FD4\u56DE",
    gqlGenerateOpBtn: "\u751F\u6210\u67E5\u8BE2\u4E0E\u53D8\u91CF",
    gqlInsertFieldBtn: "\u63D2\u5165\u5B57\u6BB5",
    gqlDeprecated: "\u5DF2\u5E9F\u5F03",
    gqlArgumentsTitle: "\u53C2\u6570 (Arguments)",
    gqlImplementsTitle: "\u5B9E\u73B0\u63A5\u53E3 (Implements)",
    gqlPossibleTypesTitle: "\u53EF\u80FD\u7C7B\u578B (Possible Types)",
    gqlFieldsTitle: "\u5B57\u6BB5 (Fields)",
    gqlInputFieldsTitle: "\u8F93\u5165\u5B57\u6BB5 (Input Fields)",
    gqlEnumValuesTitle: "\u679A\u4E3E\u503C (Enum Values)",
    quickSearchHint: "\u641C\u7D22\u63A5\u53E3\u2026",
    subViewDebug: "\u8C03\u8BD5",
    subViewDoc: "\u6587\u6863\u9884\u89C8",
    subViewMock: "Mock",
    bottomModeDoc: "\u6587\u6863\u6A21\u5F0F",
    bottomModeDebug: "\u8C03\u8BD5\u6A21\u5F0F",
    cookieManager: "Cookie",
    cookieManagerComingSoon: "\u5168\u5C40 Cookie \u7BA1\u7406\u5668\u5C06\u5728\u4E0B\u4E2A\u8FED\u4EE3\u63A8\u51FA\uFF1B\u53EF\u5728\u54CD\u5E94\u9762\u677F\u300CCookie\u300D\u5B50\u6807\u7B7E\u67E5\u770B\u672C\u6B21 Set-Cookie\u3002",
    endpointMockTitle: "\u672C\u5730 Mock \u9884\u89C8",
    endpointMockNotRunning: "\u672C\u5730 Mock \u670D\u52A1\u5C1A\u672A\u542F\u52A8\uFF0C\u542F\u52A8\u540E\u53EF\u76F4\u63A5\u5411\u4E0B\u65B9\u5730\u5740\u53D1\u8D77\u8BF7\u6C42\u83B7\u53D6\u81EA\u52A8\u751F\u6210\u7684\u793A\u4F8B\u54CD\u5E94\u3002",
    endpointMockTestBtn: "\u5728\u8C03\u8BD5\u4E2D\u8BF7\u6C42 Mock",
    endpointMockPreviewLabel: "\u9884\u671F Mock \u54CD\u5E94\u793A\u4F8B",
    baseUrlChipTooltip: "\u70B9\u51FB\u5207\u6362\u670D\u52A1\u5730\u5740\u6216\u89E3\u9664\u524D\u7F6E URL \u7ED1\u5B9A",
    baseUrlPopoverTitle: "\u524D\u7F6E\u670D\u52A1\u5730\u5740 (Base URL)",
    baseUrlEnvOption: "\u5F53\u524D\u73AF\u5883",
    baseUrlDetach: "\u89E3\u9664\u7ED1\u5B9A\uFF08\u7F16\u8F91\u5B8C\u6574 URL\uFF09",
    baseUrlBindEnv: "\u7ED1\u5B9A\u5F53\u524D\u73AF\u5883 Base URL",
    baseUrlNoServers: "\u672A\u914D\u7F6E\u73AF\u5883 Base URL \u6216\u96C6\u5408 Server\u3002",
    urlPathPlaceholder: "/v1/users/{id} \u6216\u7C98\u8D34\u5B8C\u6574 URL",
    sendMenuAria: "\u66F4\u591A\u53D1\u9001\u9009\u9879",
    paramColName: "\u53C2\u6570\u540D",
    paramColValue: "\u53C2\u6570\u503C",
    paramColType: "\u7C7B\u578B",
    paramColDesc: "\u8BF4\u660E",
    paramGhostKeyPlaceholder: "\u6DFB\u52A0\u53C2\u6570",
    paramGhostHeaderPlaceholder: "\u6DFB\u52A0\u8BF7\u6C42\u5934",
    paramDescPlaceholder: "\u8BF4\u660E\uFF08\u53EF\u9009\uFF09",
    wandTooltip: "\u63D2\u5165\u52A8\u6001\u53D8\u91CF\u6216\u73AF\u5883\u53D8\u91CF",
    wandBuiltins: "\u5185\u7F6E\u52A8\u6001\u503C",
    wandEnvVars: "\u5F53\u524D\u73AF\u5883\u53D8\u91CF",
    wandNoEnvVars: "\u5F53\u524D\u73AF\u5883\u6682\u65E0\u53D8\u91CF",
    sidebarFilterBtn: "\u7B5B\u9009\u63A5\u53E3",
    sidebarFilterMethod: "\u8BF7\u6C42\u65B9\u6CD5",
    sidebarFilterAll: "\u5168\u90E8",
    sidebarFilterDeprecated: "\u63A5\u53E3\u72B6\u6001",
    sidebarFilterDepAll: "\u5168\u90E8",
    sidebarFilterDepOnly: "\u4EC5\u5DF2\u5F03\u7528",
    sidebarFilterDepHide: "\u9690\u85CF\u5DF2\u5F03\u7528",
    sidebarFilterReset: "\u91CD\u7F6E\u7B5B\u9009",
    createMenuHttp: "\u65B0\u5EFA HTTP \u63A5\u53E3",
    createMenuGraphql: "\u65B0\u5EFA GraphQL \u63A5\u53E3",
    createMenuWs: "\u6253\u5F00 WebSocket \u8C03\u8BD5",
    createMenuSse: "\u6253\u5F00 SSE \u6D41\u5F0F\u8C03\u8BD5",
    createMenuFolder: "\u65B0\u5EFA\u76EE\u5F55",
    createMenuCollection: "\u65B0\u5EFA\u96C6\u5408",
    newFolderPrompt: "\u8F93\u5165\u76EE\u5F55\u540D\u79F0\uFF0C\u56DE\u8F66\u786E\u8BA4\u2026",
    newCollectionPrompt: "\u8F93\u5165\u96C6\u5408\u540D\u79F0\uFF0C\u56DE\u8F66\u786E\u8BA4\u2026",
    respHeaderTitle: "\u8FD4\u56DE\u54CD\u5E94",
    respValidateToggle: "\u6821\u9A8C\u54CD\u5E94",
    respExpectedStatusLabel: "\u76EE\u6807\u54CD\u5E94\u5951\u7EA6",
    respStatusAuto: "\u81EA\u52A8\u5339\u914D",
    respActualRequest: "\u5B9E\u9645\u8BF7\u6C42",
    actualReqUrl: "\u8BF7\u6C42\u5730\u5740",
    actualReqHeaders: "\u5B9E\u9645\u8BF7\u6C42\u5934\uFF08\u5DF2\u8131\u654F\uFF09",
    actualReqCookies: "\u53D1\u9001\u7684 Cookie\uFF08\u503C\u5DF2\u8131\u654F\uFF09",
    actualReqBody: "\u5B9E\u9645\u8BF7\u6C42\u4F53\uFF08\u5DF2\u8131\u654F\uFF09",
    actualReqEmpty: "\u53D1\u9001\u8BF7\u6C42\u540E\u5C06\u5728\u6B64\u5C55\u793A\u7ECF\u6A21\u677F\u66FF\u6362\u4E0E\u8131\u654F\u540E\u7684\u6700\u7EC8\u51FA\u7AD9\u8BF7\u6C42\u3002",
    actualReqTruncated: "\u8BF7\u6C42\u4F53\u5DF2\u6309 64 KB \u5B89\u5168\u4E0A\u9650\u622A\u65AD",
    cookiesTab: "Cookies",
    preRequestTab: "\u524D\u7F6E\u64CD\u4F5C",
    settingsTab: "\u8BBE\u7F6E",
    cookieManagerTitle: "Cookie \u7BA1\u7406\u5668",
    cookieManagerHint: "\u81EA\u52A8\u4FDD\u5B58\u54CD\u5E94\u4E2D\u7684 Set-Cookie\uFF0C\u5E76\u6309\u57DF\u540D\u4E0E\u8DEF\u5F84\u5339\u914D\u9644\u52A0\u5230\u540E\u7EED\u8BF7\u6C42\uFF08\u5386\u53F2\u4E0E\u5B9E\u9645\u8BF7\u6C42\u4E2D\u81EA\u52A8\u8131\u654F\uFF09\u3002",
    cookieJarMatching: "\u5F53\u524D URL \u81EA\u52A8\u5339\u914D\u7684 Cookie Jar",
    cookieJarEmpty: "\u6682\u65E0\u5DF2\u4FDD\u5B58\u7684 Cookie",
    cookieJarNoMatch: "\u5F53\u524D\u8BF7\u6C42 URL \u6682\u65E0\u5339\u914D\u7684 Cookie Jar \u6761\u76EE",
    cookiePerRequest: "\u5F53\u524D\u63A5\u53E3\u81EA\u5B9A\u4E49 Cookies\uFF08\u4F18\u5148\u8986\u76D6\u540C\u540D Jar Cookie\uFF09",
    cookieOpenManager: "\u7BA1\u7406\u5168\u5C40 Cookie Jar",
    cookieAdd: "\u65B0\u589E Cookie",
    cookieDomain: "\u57DF\u540D (Domain)",
    cookieName: "\u540D\u79F0",
    cookieValue: "\u503C",
    cookieClearAll: "\u6E05\u7A7A\u5168\u90E8",
    cookieClearDomain: "\u6E05\u7A7A\u8BE5\u57DF\u540D",
    cookieSearchPlaceholder: "\u6309\u57DF\u540D\u6216\u540D\u79F0\u7B5B\u9009 Cookie\u2026",
    cookieRevealValue: "\u663E\u793A/\u9690\u85CF Cookie \u503C",
    preReqTitle: "\u524D\u7F6E\u64CD\u4F5C\u7BA1\u9053\uFF08\u8BF7\u6C42\u53D1\u9001\u524D\u6309\u987A\u5E8F\u6267\u884C\uFF0C\u65E0 eval \u6C99\u7BB1\u98CE\u9669\uFF09",
    preReqEmpty: "\u6682\u65E0\u524D\u7F6E\u64CD\u4F5C\u3002\u53EF\u6DFB\u52A0\u8BBE\u7F6E\u53D8\u91CF\u3001\u7B49\u5F85\u5EF6\u8FDF\u6216\u8C03\u7528\u524D\u7F6E\u63A5\u53E3\uFF08\u5982\u5148\u767B\u5F55\u83B7\u53D6 Token\uFF09\u3002",
    preReqAddSetVar: "+ \u8BBE\u7F6E\u53D8\u91CF",
    preReqAddWait: "+ \u7B49\u5F85\u5EF6\u8FDF",
    preReqAddRunEndpoint: "+ \u8C03\u7528\u524D\u7F6E\u63A5\u53E3",
    preReqSetVarLabel: "\u8BBE\u7F6E\u73AF\u5883\u53D8\u91CF",
    preReqWaitLabel: "\u7B49\u5F85\u5EF6\u8FDF (ms)",
    preReqRunEndpointLabel: "\u8C03\u7528\u524D\u7F6E\u63A5\u53E3",
    preReqVarNamePlaceholder: "\u76EE\u6807\u53D8\u91CF\u540D\uFF0C\u5982 authToken",
    preReqVarValuePlaceholder: "\u53D8\u91CF\u503C\uFF0C\u652F\u6301 {{var}} \u6216 {{$uuid}}",
    preReqSecretFlag: "\u52A0\u5BC6 Secret",
    preReqSelectEndpoint: "\u9009\u62E9\u8981\u9884\u5148\u6267\u884C\u7684\u63A5\u53E3\u2026",
    preReqResultsTitle: "\u524D\u7F6E\u64CD\u4F5C\u6267\u884C\u8BB0\u5F55",
    settingsTitle: "\u5355\u63A5\u53E3\u8BF7\u6C42\u8BBE\u7F6E",
    settingsTimeout: "\u8BF7\u6C42\u8D85\u65F6\u65F6\u95F4 (ms)",
    settingsTimeoutHint: "\u8303\u56F4 500 \u2013 9000 ms\uFF0C\u7559\u7A7A\u4F7F\u7528\u9ED8\u8BA4 8500 ms\u3002",
    settingsFollowRedirects: "\u81EA\u52A8\u8DDF\u968F 3xx \u91CD\u5B9A\u5411",
    settingsFollowRedirectsHint: "\u5173\u95ED\u540E\u76F4\u63A5\u8FD4\u56DE 301/302/307/308 \u54CD\u5E94\u53CA Location \u5934\u3002",
    settingsMaxRedirects: "\u6700\u5927\u91CD\u5B9A\u5411\u8DF3\u6570",
    settingsEncodePath: "\u81EA\u52A8 URL \u7F16\u7801 Path \u53C2\u6570",
    settingsEncodePathHint: "\u9ED8\u8BA4\u5F00\u542F\uFF08encodeURIComponent\uFF09\uFF1B\u82E5\u8DEF\u5F84\u53C2\u6570\u9700\u4FDD\u7559\u659C\u6760\u53EF\u5173\u95ED\u3002",
    settingsUseCookieJar: "\u542F\u7528\u5168\u5C40 Cookie Jar \u81EA\u52A8\u8BFB\u5199",
    settingsUseCookieJarHint: "\u53D1\u9001\u65F6\u81EA\u52A8\u9644\u52A0\u5339\u914D\u7684 Cookie\uFF0C\u6536\u5230\u54CD\u5E94\u65F6\u81EA\u52A8\u4FDD\u5B58 Set-Cookie\u3002",
    settingsSslNote: "TLS / SSL \u6821\u9A8C\u7531 Node \u8FD0\u884C\u65F6\u4E25\u683C\u6267\u884C\uFF1B\u672C\u5730\u5F00\u53D1\u73AF\u5883\u53EF\u901A\u8FC7 127.0.0.1 HTTP \u8C03\u8BD5\u3002",
    extractToSpec: "\u63D0\u53D6\u4E3A\u54CD\u5E94\u5B9A\u4E49",
    extractToSpecTitle: "\u4ECE\u5F53\u524D JSON \u54CD\u5E94\u81EA\u52A8\u63A8\u65AD OpenAPI Schema \u5E76\u4FDD\u5B58\u793A\u4F8B\u5230\u63A5\u53E3\u6587\u6863",
    extractToSpecDone: "\u5DF2\u63D0\u53D6\u54CD\u5E94 Schema \u4E0E\u793A\u4F8B\u81F3\u6587\u6863 ({status})",
    jsonSearchPlaceholder: "\u641C\u7D22\u952E\u540D\u6216\u503C\u2026",
    jsonExpandAll: "\u5168\u90E8\u5C55\u5F00",
    jsonCollapseAll: "\u5168\u90E8\u6298\u53E0",
    jsonNoMatches: "\u65E0\u5339\u914D\u9879",
    jsonRawToggle: "Raw",
    jsonPrettyToggle: "Pretty",
    tryItChipQuery: "+ Query",
    tryItChipHeader: "+ Header",
    tryItChipCookie: "+ Cookie",
    tryItChipBody: "+ Body",
    docFlatRequired: "\u5FC5\u9700",
    splitResetTooltip: "\u62D6\u62FD\u8C03\u6574\u9762\u677F\u6BD4\u4F8B\uFF0C\u53CC\u51FB\u91CD\u7F6E\u4E3A 50/50",
    preReqToggleStep: "\u542F\u7528/\u505C\u7528\u6B65\u9AA4",
    preReqMoveUp: "\u4E0A\u79FB\u6B65\u9AA4",
    preReqMoveDown: "\u4E0B\u79FB\u6B65\u9AA4",
    preReqDeleteStep: "\u5220\u9664\u6B65\u9AA4",
    cookieToggleEnabled: "\u542F\u7528/\u505C\u7528 Cookie",
    jsonTruncatedNotice: "\u54CD\u5E94\u4F53\u8FC7\u5927\uFF0C\u5DF2\u5728 2500 \u884C\u5904\u622A\u65AD\u5C55\u793A\uFF1B\u8BF7\u6298\u53E0\u8282\u70B9\u6216\u5207\u6362\u81F3 Raw \u89C6\u56FE\u67E5\u770B\u5B8C\u6574\u5185\u5BB9\u3002"
  },
  en: {
    appTitle: "API Studio",
    noEnv: "No Env",
    manageEnvs: "Manage Environments\u2026",
    importBtn: "Import",
    importCurl: "Paste cURL",
    importSpec: "Import OpenAPI / Swagger / Postman",
    scanWorkspace: "Scan Workspace OpenAPI",
    syncApifox: "Sync Apifox Project",
    splitHorizontal: "Split Horizontal",
    splitVertical: "Split Vertical",
    mockOn: "Mock Running",
    mockOff: "Mock",
    settings: "Settings",
    searchPlaceholder: "Filter endpoints or paths\u2026",
    newBtn: "New",
    collections: "Collections",
    history: "History",
    emptyCollections: 'No collections yet. Click "+ Import" or "+ New" to get started.',
    emptyHistory: "No request history yet.",
    send: "Send",
    sending: "Sending\u2026",
    save: "Save",
    format: "Format",
    generateExample: "Generate Example",
    tabParams: "Params",
    tabHeaders: "Headers",
    tabAuth: "Auth",
    tabBody: "Body",
    tabRules: "Extract & Assert",
    respBody: "Body",
    respHeaders: "Headers",
    respAssertions: "Assertions",
    respSchema: "Schema",
    askAi: "Ask AI to Debug",
    copyCurl: "Copy cURL",
    copied: "Copied",
    sendFailedToAi: "Send Failures to AI",
    runFolder: "Run Folder",
    runCollection: "Run Collection",
    stopRun: "Stop Run",
    noResponseYet: 'Click "Send" to execute a request, or hover a collection/folder and click \u25B6 to batch run.',
    schemaOk: "Schema OK",
    schemaFail: "Schema Mismatch",
    diagnosticTitle: "Request anomaly detected",
    rulesSummaryEmpty: "Extract & Assert: no active rules",
    envModalTitle: "Environments & Encrypted Secrets",
    importModalTitle: "Import API Definition",
    mockModalTitle: "Local Mock Server & CLI Bridge",
    settingsModalTitle: "API Studio Settings",
    close: "Close",
    addVar: "Add Variable",
    addEnv: "New Environment",
    secretLabel: "Secret (AES-256-GCM)",
    startMock: "Start Built-in Mock (127.0.0.1)",
    stopMock: "Stop Mock",
    useMockBaseUrl: "Set as Active baseUrl",
    startScalarMock: "Run @scalar/cli Mock in Terminal (Long-lived)",
    cliBridgeTitle: "Workspace External CLI Bridge (Bruno / Apifox)",
    runInTerminal: "Run in Terminal",
    askAiCliError: "CLI Failed? Ask AI",
    rescanCli: "Rescan Workspace",
    apifoxTokenLabel: "Apifox Access Token (AES-256-GCM Encrypted)",
    apifoxProjectId: "Apifox Project ID",
    apifoxBranchId: "Branch ID (optional)",
    apifoxFolderId: "Folder ID (optional)",
    saveConfig: "Save Config",
    syncNow: "Sync Apifox Now",
    languageLabel: "Language",
    unsavedRequest: "Scratch Request",
    openStudioTooltip: "Open API Studio",
    mockStatusTooltip: "API Studio Mock Server running at {url} ({count} routes)",
    modeDoc: "Doc",
    modeDebug: "Debug",
    tryItOut: "Try It Out",
    openInDebugger: "Full Debug",
    copyUrl: "Copy URL",
    deprecatedBadge: "Deprecated",
    docRequestParams: "Request Parameters",
    docAuthorization: "Authorization",
    docPathParams: "Path Parameters",
    docQueryParams: "Query Parameters",
    docHeaderParams: "Header Parameters",
    docCookieParams: "Cookie Parameters",
    docRequestBody: "Request Body",
    docResponses: "Responses",
    docRequired: "Required",
    docOptional: "Optional",
    docExample: "Example",
    docDefault: "Default",
    docNoParams: "No request parameters declared for this endpoint.",
    docNoResponses: 'No response schema linked yet. Use "Try It Out" on the right to inspect a live response.',
    docNoResponseSchema: "No response body schema defined for this status code.",
    docBearerGuide: "Add header Authorization with value prefixed by Bearer followed by your token",
    docBasicGuide: "Add header Authorization with HTTP Basic Base64 credentials",
    docApiKeyGuide: "Pass API Key in {location} parameter {param}",
    docOAuthGuide: "Add header Authorization using an OAuth 2.0 Bearer Token",
    docScopes: "Scopes",
    tryItAuthNone: "No Auth",
    tryItAddParam: "Add Param",
    tryItAddHeader: "Add Header",
    tryItResponseEmpty: 'Click "Send" above to execute a live request.',
    tryItToggleSecret: "Toggle credential visibility",
    workspaceModeLabel: "Workspace Mode",
    docAriaLabel: "API Documentation",
    tryItUrlLabel: "Try It Out URL",
    tryItApiKeyLocation: "API Key Location",
    tryItStoredSecretPlaceholder: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (stored)",
    tryItEmptyBody: "(empty response body)",
    tryItRemoveRow: "Remove row",
    tryItEnableRow: "Enable row",
    tryItKeyPlaceholder: "Key",
    tryItHeaderPlaceholder: "Header",
    tryItValuePlaceholder: "Value",
    tryItUsernamePlaceholder: "Username",
    tryItPasswordPlaceholder: "Password",
    docSendToAi: "MCP / Ask AI",
    docCopyPage: "Copy Page",
    docCopyMarkdown: "Copy as Markdown",
    docCopyOpenApi: "Copy OpenAPI 3.0",
    docCopyCurl: "Copy cURL",
    docCopyTs: "Copy TypeScript Types",
    docSentToAiToast: "Inserted API contract into AI composer",
    docCopyFailed: "Clipboard copy failed",
    docInsertFailed: "Cannot insert into chat composer",
    docResponseFallback: "Response",
    respCookies: "Cookies",
    respNoCookies: "No Set-Cookie headers returned.",
    respDownload: "Download",
    cookiePath: "Path / Domain",
    cookieFlags: "Flags",
    docServerLabel: "Server",
    docCodeSamples: "Code Samples",
    docSchemaTab: "Schema",
    docExampleTab: "Example",
    docAutoExample: "Auto-generated",
    tryItCookies: "Cookies",
    tryItAddCookie: "Add Cookie",
    tryItCookiePlaceholder: "Cookie name",
    respPretty: "Pretty",
    respRaw: "Raw",
    respViewModeLabel: "Response view format",
    clearHistory: "Clear",
    clearSearch: "Clear filter",
    noMatchingEndpoints: "No matching endpoints",
    importHub: "API Hub Templates",
    hubModalTitle: "API Hub Public Templates",
    hubSearchPlaceholder: "Search templates, providers, or tags\u2026",
    hubCategoryAll: "All",
    hubCategoryAi: "AI & LLMs",
    hubCategoryDevtools: "DevTools",
    hubCategoryPayments: "Payments",
    hubCategoryDemo: "Sandboxes",
    hubCategoryLabel: "Template categories",
    hubImportOneClick: "Import",
    hubImporting: "Importing\u2026",
    hubReimport: "Re-import",
    hubImportedBadge: "Imported",
    hubEndpointsUnit: "endpoints",
    hubNoMatch: "No matching public templates",
    hubBrowseLink: "Or browse API Hub public templates",
    importUrlLabel: "Import from Remote URL (OpenAPI / Swagger / Postman)",
    importUrlPlaceholder: "https://petstore3.swagger.io/api/v3/openapi.json",
    importUrlBtn: "Fetch & Import",
    importUrlFetching: "Fetching\u2026",
    importOrDivider: "Or upload a local file / paste raw spec",
    exportCollection: "Export Collection",
    exportModalTitle: "Export API Collection",
    exportFormatLabel: "Export format",
    exportFormatOpenApi: "OpenAPI 3.0 JSON",
    exportFormatPostman: "Postman v2.1 JSON",
    exportRedactedNotice: "Secrets are automatically redacted: literal tokens, sensitive headers, URL credentials, and body secrets are replaced with ***REDACTED*** while {{variable}} placeholders are preserved.",
    exportDownloadJson: "Download .json",
    exportCopyJson: "Copy JSON",
    exportCollectionEmpty: "Collection not found.",
    envNamePlaceholder: "Staging / Prod\u2026",
    envSaveSecret: "Save",
    envSecretLabel: "Secret",
    envSecretStoredPlaceholder: "\u2022\u2022\u2022 stored in vault (enter to rotate)",
    envSecretEnterPlaceholder: "Enter secret value",
    envDuplicate: "Duplicate",
    envDelete: "Delete Env",
    envImportToggle: "Import .env / Postman",
    envImportPlaceholder: "Paste .env (KEY=VALUE) or Postman Environment JSON\u2026",
    envImportApply: "Merge Import",
    envImportSuccess: "Imported environment variables",
    envExportDotEnv: "Export .env",
    envExportPostman: "Export Postman JSON",
    envExported: "Exported redacted environment",
    runnerFilterAll: "All",
    runnerFilterPassed: "Passed",
    runnerFilterFailed: "Failed",
    runnerRerunAll: "Re-run All",
    runnerRerunFailed: "Re-run Failed",
    runnerExportMd: "Export MD",
    runnerExportJson: "Export JSON",
    runnerEmptyFilter: "No items match the current filter",
    runnerOpenEndpoint: "Open endpoint in editor",
    importPreviewBtn: "Preview Diff & Import",
    importUrlPreviewBtn: "Fetch & Preview Diff",
    diffPreviewTitle: "Pre-Merge Diff Preview",
    diffNewCollection: "New collection",
    diffMergeInto: "Merging into existing collection",
    diffPreservedManual: "manual endpoints preserved",
    diffFilterAll: "All",
    diffFilterAdded: "Added",
    diffFilterUpdated: "Updated",
    diffFilterUnchanged: "Unchanged",
    diffSelectAll: "Select All",
    diffDeselectAll: "Clear",
    diffConfirmMerge: "Confirm Merge",
    diffBackToEdit: "Back",
    diffEmptyFilter: "No endpoints match this filter",
    diffStatusAdded: "Added",
    diffStatusUpdated: "Updated",
    diffStatusUnchanged: "Unchanged",
    diffNoChangesNotice: "All endpoints match the existing collection with no field changes.",
    gqlQueryLabel: "GraphQL Query / Mutation",
    gqlVariablesLabel: "Variables (JSON)",
    gqlOperationNameLabel: "Operation Name",
    gqlOperationNamePlaceholder: "Operation Name (optional)",
    gqlIntrospectBtn: "Introspect",
    gqlIntrospectTooltip: "Insert standard GraphQL Schema Introspection query",
    gqlFormatVarsBtn: "Format Vars",
    gqlVariablesObjectError: 'GraphQL variables must be a JSON object (e.g. {"id": "1"}).',
    gqlVariablesInvalidJson: "Invalid JSON in variables.",
    wsBtn: "WS",
    wsModalTitle: "WebSocket Live Debugger",
    wsUrlLabel: "WebSocket URL",
    wsUrlPlaceholder: "ws://127.0.0.1:8080/ws or wss://echo.websocket.events",
    wsConnect: "Connect",
    wsDisconnect: "Disconnect",
    wsStatusConnected: "Connected",
    wsStatusConnecting: "Connecting",
    wsStatusDisconnected: "Disconnected",
    wsStatusError: "Error",
    wsHandshakeOptions: "Handshake Options (Subprotocols / Headers)",
    wsSubprotocols: "Subprotocols (comma-separated)",
    wsSubprotocolLabel: "Subprotocol",
    wsPayloadFormat: "Payload Format",
    wsFormatJson: "Format JSON",
    wsSend: "Send",
    wsMessageInputLabel: "WebSocket Outbound Message",
    wsMessagePlaceholder: "Enter message payload (Ctrl/Cmd + Enter to send)\u2026",
    wsTimelineFilterLabel: "Message direction filter",
    wsFilterAll: "All",
    wsFilterSent: "Sent",
    wsFilterReceived: "Received",
    wsFilterSystem: "System",
    wsCopyTranscript: "Copy Log",
    wsClearLog: "Clear",
    wsCopyFrame: "Copy frame",
    wsEmptyMessages: "Connect to a WebSocket endpoint to inspect live bidirectional frames.",
    wsEmptyFiltered: "No frames match the selected direction filter.",
    wsStatusReconnecting: "Reconnecting",
    wsCancelReconnect: "Cancel",
    wsOptionsTitle: "Connection Options (Protocols / Headers / Heartbeat / Reconnect)",
    wsHeartbeatEnable: "Enable Heartbeat",
    wsHeartbeatModeLabel: "Heartbeat Mode",
    wsHeartbeatModePing: "Ping Frame",
    wsHeartbeatModePayload: "Payload",
    wsHeartbeatIntervalMs: "Interval (ms)",
    wsHeartbeatPayloadPlaceholder: '{"type": "ping"}',
    wsReconnectEnable: "Auto-Reconnect (Exponential Backoff)",
    wsReconnectMaxAttempts: "Max Retries",
    wsReconnectInitialDelayMs: "Initial (ms)",
    wsReconnectMaxDelayMs: "Max (ms)",
    wsSavedSessionsLabel: "Saved WS Sessions",
    wsSavedSessionsNone: "Load saved session\u2026",
    wsSaveSessionBtn: "Save Session",
    wsSessionNamePlaceholder: "Session name (e.g. Realtime Events)",
    wsTargetCollectionLabel: "Target Collection",
    wsConfirmSaveSession: "Save",
    wsDeleteSession: "Delete selected session",
    wsSearchPlaceholder: "Filter frames by keyword\u2026",
    wsExportMd: "Export MD",
    wsExportJson: "Export JSON",
    sseBtn: "SSE",
    sseModalTitle: "SSE Live Stream Debugger (Server-Sent Events)",
    sseStreamCurrent: "Stream active endpoint as SSE",
    sseStatusIdle: "Idle",
    sseStatusConnecting: "Connecting",
    sseStatusStreaming: "Streaming",
    sseStatusCompleted: "Completed",
    sseStatusStopped: "Stopped",
    sseStatusError: "Error",
    sseMethodLabel: "SSE HTTP Method",
    sseUrlLabel: "SSE Endpoint URL",
    sseUrlPlaceholder: "http://127.0.0.1:8080/v1/chat/completions or any text/event-stream URL",
    sseConnect: "Stream",
    sseStop: "Stop",
    sseRequestConfig: "Headers & Request Body (supports {{var}})",
    sseAddHeader: "Add Header",
    sseBodyPlaceholder: '{"model": "gpt-4o-mini", "stream": true, "messages": [{"role": "user", "content": "Hello"}]}',
    sseMetricsLabel: "SSE Stream Metrics",
    sseElapsed: "Elapsed",
    sseEventsCount: "Events",
    sseSize: "Received",
    sseViewTabsLabel: "SSE View Tabs",
    sseTabEvents: "Event Stream",
    sseTabAiPreview: "AI Preview",
    sseTabHeaders: "Headers",
    ssePauseScroll: "Pause Scroll",
    sseResumeScroll: "Auto Scroll",
    sseFilterPlaceholder: "Filter by event type, id, or payload text\u2026",
    sseClearFilter: "Clear filter",
    sseCopyEvent: "Copy event data",
    sseEmptyEvents: "Click Stream to connect to an SSE endpoint and inspect live frames & TTFT.",
    sseEmptyFiltered: "No SSE events match the current filter.",
    sseAiPreviewEmpty: "Streaming deltas from OpenAI, Anthropic, or Gemini SSE payloads will aggregate here automatically.",
    sseReasoningBlock: "Reasoning / Thinking",
    sseAggregatedOutput: "Aggregated Output",
    sseEmptyHeaders: "Redacted response headers will appear here once connected.",
    sseInsertedToAi: "Inserted redacted SSE diagnostics into chat composer",
    gqlSchemaBtn: "Schema Explorer",
    gqlExplorerTitle: "GraphQL Schema Explorer",
    gqlFetchSchemaBtn: "Fetch Schema",
    gqlFetchingSchema: "Fetching\u2026",
    gqlFetchSchemaTooltip: "Run Introspection against the active endpoint without overwriting your current query",
    gqlLoadFromResponseBtn: "Load from Response",
    gqlPasteSchemaBtn: "Paste JSON",
    gqlPasteSchemaPlaceholder: "Paste a GraphQL Introspection JSON payload ({ data: { __schema } } or { __schema })\u2026",
    gqlParseSchemaBtn: "Parse Schema",
    gqlClearSchemaBtn: "Clear Schema",
    gqlExplorerEmpty: 'Click "Fetch Schema" to introspect the active GraphQL endpoint, or paste an Introspection JSON.',
    gqlExplorerSearchPlaceholder: "Search Queries, Mutations, Types, or Fields\u2026",
    gqlClearSearch: "Clear search",
    gqlExplorerTabQueries: "Queries",
    gqlExplorerTabMutations: "Mutations",
    gqlExplorerTabSubscriptions: "Subscriptions",
    gqlExplorerTabTypes: "Types",
    gqlExplorerNoMatches: "No matching operations, types, or fields found.",
    gqlExplorerNoItems: "No items in this category.",
    gqlExplorerSelectHint: "Select an operation or type on the left to inspect fields and generate queries.",
    gqlBackBtn: "Back",
    gqlGenerateOpBtn: "Generate Query & Vars",
    gqlInsertFieldBtn: "Insert Field",
    gqlDeprecated: "Deprecated",
    gqlArgumentsTitle: "Arguments",
    gqlImplementsTitle: "Implements",
    gqlPossibleTypesTitle: "Possible Types",
    gqlFieldsTitle: "Fields",
    gqlInputFieldsTitle: "Input Fields",
    gqlEnumValuesTitle: "Enum Values",
    quickSearchHint: "Quick Search\u2026",
    subViewDebug: "Debug",
    subViewDoc: "Doc Preview",
    subViewMock: "Mock",
    bottomModeDoc: "Doc Mode",
    bottomModeDebug: "Debug Mode",
    cookieManager: "Cookies",
    cookieManagerComingSoon: "Global Cookie Jar arrives in the next sprint; inspect response Set-Cookie headers in the Cookies tab.",
    endpointMockTitle: "Local Mock Preview",
    endpointMockNotRunning: "Local Mock Server is not running yet. Start it to hit the mock URL below with auto-generated schema responses.",
    endpointMockTestBtn: "Debug against Mock",
    endpointMockPreviewLabel: "Expected Mock Response Example",
    baseUrlChipTooltip: "Click to switch server Base URL or detach to edit full URL",
    baseUrlPopoverTitle: "Base URL Prefix",
    baseUrlEnvOption: "Active Env",
    baseUrlDetach: "Detach (edit full URL)",
    baseUrlBindEnv: "Bind active Env Base URL",
    baseUrlNoServers: "No environment Base URL or collection servers configured.",
    urlPathPlaceholder: "/v1/users/{id} or paste full URL",
    sendMenuAria: "More send actions",
    paramColName: "Name",
    paramColValue: "Value",
    paramColType: "Type",
    paramColDesc: "Description",
    paramGhostKeyPlaceholder: "Add param",
    paramGhostHeaderPlaceholder: "Add header",
    paramDescPlaceholder: "Description (optional)",
    wandTooltip: "Insert dynamic value or env variable",
    wandBuiltins: "Dynamic Values",
    wandEnvVars: "Active Env Variables",
    wandNoEnvVars: "No variables in active environment",
    sidebarFilterBtn: "Filter endpoints",
    sidebarFilterMethod: "HTTP Method",
    sidebarFilterAll: "All",
    sidebarFilterDeprecated: "Status",
    sidebarFilterDepAll: "All",
    sidebarFilterDepOnly: "Deprecated only",
    sidebarFilterDepHide: "Hide deprecated",
    sidebarFilterReset: "Reset filters",
    createMenuHttp: "New HTTP Request",
    createMenuGraphql: "New GraphQL Request",
    createMenuWs: "Open WebSocket Debugger",
    createMenuSse: "Open SSE Stream Debugger",
    createMenuFolder: "New Folder",
    createMenuCollection: "New Collection",
    newFolderPrompt: "Folder name, press Enter\u2026",
    newCollectionPrompt: "Collection name, press Enter\u2026",
    respHeaderTitle: "Response",
    respValidateToggle: "Validate",
    respExpectedStatusLabel: "Expected response schema",
    respStatusAuto: "Auto",
    respActualRequest: "Actual Request",
    actualReqUrl: "Final URL",
    actualReqHeaders: "Outbound Headers (Redacted)",
    actualReqCookies: "Outbound Cookies (Redacted)",
    actualReqBody: "Outbound Body (Redacted)",
    actualReqEmpty: "Send a request to inspect the resolved, redacted outbound request.",
    actualReqTruncated: "Outbound body truncated at 64 KB safety cap",
    cookiesTab: "Cookies",
    preRequestTab: "Pre-Request",
    settingsTab: "Settings",
    cookieManagerTitle: "Cookie Manager",
    cookieManagerHint: "Automatically persists Set-Cookie responses and attaches domain/path-matched cookies on subsequent requests (always redacted in history & Actual Request).",
    cookieJarMatching: "Auto-matched Cookie Jar entries for current URL",
    cookieJarEmpty: "No cookies saved in Cookie Jar yet",
    cookieJarNoMatch: "No Cookie Jar entries match the current request URL",
    cookiePerRequest: "Per-request Cookies (overrides matching Cookie Jar names)",
    cookieOpenManager: "Open Cookie Manager",
    cookieAdd: "Add Cookie",
    cookieDomain: "Domain",
    cookieName: "Name",
    cookieValue: "Value",
    cookieClearAll: "Clear All",
    cookieClearDomain: "Clear Domain",
    cookieSearchPlaceholder: "Filter cookies by domain or name\u2026",
    cookieRevealValue: "Show/hide cookie value",
    preReqTitle: "Pre-Request Pipeline (runs sequentially before sending, sandbox-safe)",
    preReqEmpty: "No pre-request steps yet. Add Set Variable, Wait Delay, or Run Prerequisite Endpoint (e.g., login to fetch a token).",
    preReqAddSetVar: "+ Set Variable",
    preReqAddWait: "+ Wait Delay",
    preReqAddRunEndpoint: "+ Run Endpoint",
    preReqSetVarLabel: "Set Variable",
    preReqWaitLabel: "Wait Delay (ms)",
    preReqRunEndpointLabel: "Run Prerequisite Endpoint",
    preReqVarNamePlaceholder: "Variable name, e.g. authToken",
    preReqVarValuePlaceholder: "Value, supports {{var}} or {{$uuid}}",
    preReqSecretFlag: "Secret Vault",
    preReqSelectEndpoint: "Select prerequisite endpoint\u2026",
    preReqResultsTitle: "Pre-Request Execution Log",
    settingsTitle: "Per-Request Settings",
    settingsTimeout: "Request Timeout (ms)",
    settingsTimeoutHint: "Range 500 \u2013 9000 ms; leave empty for default 8500 ms.",
    settingsFollowRedirects: "Follow 3xx Redirects",
    settingsFollowRedirectsHint: "Disable to inspect raw 301/302/307/308 responses and Location headers.",
    settingsMaxRedirects: "Max Redirect Hops",
    settingsEncodePath: "URL-Encode Path Parameters",
    settingsEncodePathHint: "Enabled by default (encodeURIComponent); disable if path segments contain literal slashes.",
    settingsUseCookieJar: "Use Global Cookie Jar",
    settingsUseCookieJarHint: "Auto-attach matching cookies on send and auto-save Set-Cookie headers from responses.",
    settingsSslNote: "TLS/SSL verification is enforced by the Node runtime; use 127.0.0.1 HTTP for local development.",
    extractToSpec: "Extract to Spec",
    extractToSpecTitle: "Infer OpenAPI JSON Schema and save example from this JSON response into endpoint docs",
    extractToSpecDone: "Extracted response schema & example into docs ({status})",
    jsonSearchPlaceholder: "Search keys or values\u2026",
    jsonExpandAll: "Expand All",
    jsonCollapseAll: "Collapse All",
    jsonNoMatches: "No matches",
    jsonRawToggle: "Raw",
    jsonPrettyToggle: "Pretty",
    tryItChipQuery: "+ Query",
    tryItChipHeader: "+ Header",
    tryItChipCookie: "+ Cookie",
    tryItChipBody: "+ Body",
    docFlatRequired: "Required",
    splitResetTooltip: "Drag to resize panes, double-click to reset 50/50",
    preReqToggleStep: "Toggle step",
    preReqMoveUp: "Move step up",
    preReqMoveDown: "Move step down",
    preReqDeleteStep: "Delete step",
    cookieToggleEnabled: "Toggle cookie",
    jsonTruncatedNotice: "Response truncated at 2,500 lines for performance; collapse nodes or switch to Raw view for full content."
  }
};
function createTranslator(locale) {
  const dict = MESSAGES[locale] ?? MESSAGES.en;
  return (key) => dict[key];
}

// examples/plugins/api-studio/src/client/store.ts
import { useEffect as useEffect14, useState as useState16 } from "react";
function scopeForProject(projectId) {
  return projectId ? `project:${projectId}` : "global";
}
function stripSecretsFromEnvs(envs) {
  return envs.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? "" : v.value
    }))
  }));
}
function isTemplateExpression(value) {
  return /\{\{[^{}]+\}\}/u.test(value);
}
function sanitizeCollectionsForStorage(collections) {
  const extractedSecrets = [];
  const safeCollections = collections.map((col) => ({
    ...col,
    ...Array.isArray(col.wsSessions) ? { wsSessions: col.wsSessions.map((wsItem) => sanitizeWsSessionForSave(wsItem)) } : {},
    endpoints: col.endpoints.map((ep) => {
      if (ep.auth.type === "bearer" && ep.auth.token && !isTemplateExpression(ep.auth.token)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.token });
        return { ...ep, auth: { type: "bearer", token: "", hasStoredSecret: true } };
      }
      if (ep.auth.type === "basic" && ep.auth.password && !isTemplateExpression(ep.auth.password)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.password });
        return {
          ...ep,
          auth: { type: "basic", username: ep.auth.username, password: "", hasStoredSecret: true }
        };
      }
      if (ep.auth.type === "apikey" && ep.auth.value && !isTemplateExpression(ep.auth.value)) {
        extractedSecrets.push({ endpointId: ep.id, value: ep.auth.value });
        return { ...ep, auth: { ...ep.auth, value: "", hasStoredSecret: true } };
      }
      return ep;
    })
  }));
  return { safeCollections, extractedSecrets };
}
function createDefaultEnvironment() {
  return {
    id: "env-local",
    name: "Local",
    baseUrl: "http://127.0.0.1:3000",
    variables: [
      {
        id: "var-base-url",
        key: "baseUrl",
        value: "http://127.0.0.1:3000",
        secret: false,
        enabled: true
      }
    ],
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function createScratchTab(name = "Scratch Request", subView = "debug") {
  const ep = createEmptyEndpoint({ name, method: "GET", url: "{{baseUrl}}/api/health" });
  return {
    tabId: `tab-${ep.id}`,
    collectionId: null,
    endpoint: ep,
    subView,
    dirty: false,
    sending: false,
    response: null
  };
}
function createApiStudioStore(sdk) {
  const initialTab = createScratchTab();
  let state = {
    projectId: sdk.context.getActiveProjectId(),
    loading: false,
    error: null,
    locale: detectDefaultLocale(),
    sidebarCollapsed: false,
    sidebarMode: "collections",
    viewMode: "debug",
    tryItDrawerOpen: true,
    splitDirection: "vertical",
    splitRatio: 0.5,
    activeModal: null,
    exportCollectionId: null,
    collections: [],
    environments: [createDefaultEnvironment()],
    activeEnvId: "env-local",
    history: [],
    cookies: [],
    apifox: {
      baseUrl: "https://api.apifox.com",
      projectId: "",
      locale: "zh-CN",
      hasToken: false
    },
    mock: {
      running: false,
      port: null,
      baseUrl: null,
      routeCount: 0,
      startedAt: null,
      lastRequestAt: null,
      requestCount: 0
    },
    ws: {
      status: "disconnected",
      url: "",
      redactedUrl: "",
      messages: []
    },
    sse: {
      status: "idle",
      method: "GET",
      url: "",
      redactedUrl: "",
      totalBytes: 0,
      eventCount: 0,
      droppedEvents: 0,
      aggregatedText: "",
      aggregatedReasoning: "",
      events: []
    },
    sseDraft: null,
    graphqlSchemas: {},
    graphqlIntrospectingTabId: null,
    graphqlSchemaErrors: {},
    cliTools: [],
    tabs: [initialTab],
    activeTabId: initialTab.tabId,
    batchRun: null
  };
  const listeners = /* @__PURE__ */ new Set();
  let loadedProjectKey = null;
  let hydrateSeq = 0;
  let unsubWorkerEvents = null;
  let activeStreamSub = null;
  let mockKeepaliveTimer = null;
  let disposed = false;
  function notify() {
    for (const fn of listeners) {
      fn();
    }
  }
  function setState(patch) {
    state = { ...state, ...patch };
    syncMockKeepalive();
    notify();
  }
  function syncMockKeepalive() {
    const needsKeepalive = state.mock.running || state.ws.status === "connected" || state.ws.status === "connecting" || state.ws.status === "reconnecting";
    if (needsKeepalive && !mockKeepaliveTimer && !disposed) {
      mockKeepaliveTimer = setInterval(() => {
        if (disposed) return;
        if (state.mock.running) {
          void sdk.worker.call("mock.keepalive", {}, { projectId: state.projectId }).then((mock) => {
            if (mock && typeof mock.running === "boolean") {
              setState({ mock });
            }
          }).catch(() => void 0);
        } else if (state.ws.status === "connected" || state.ws.status === "connecting" || state.ws.status === "reconnecting") {
          void sdk.worker.call("ws.keepalive", {}, { projectId: state.projectId }).catch(() => void 0);
        }
      }, 4 * 60 * 1e3);
    } else if (!needsKeepalive && mockKeepaliveTimer) {
      clearInterval(mockKeepaliveTimer);
      mockKeepaliveTimer = null;
    }
  }
  async function persistState(next, nextHistory) {
    const scope = scopeForProject(state.projectId);
    const { safeCollections, extractedSecrets } = sanitizeCollectionsForStorage(
      next?.collections ?? state.collections
    );
    for (const item of extractedSecrets) {
      await sdk.worker.call("secrets.setEndpointAuth", { endpointId: item.endpointId, value: item.value }, { projectId: state.projectId }).catch(() => void 0);
    }
    const payload = {
      collections: safeCollections,
      environments: stripSecretsFromEnvs(next?.environments ?? state.environments),
      activeEnvId: next?.activeEnvId !== void 0 ? next.activeEnvId : state.activeEnvId,
      apifox: next?.apifox ?? state.apifox,
      cookies: next?.cookies ?? state.cookies
    };
    try {
      await sdk.storage.put(STORAGE_STATE_KEY, payload, scope);
      if (nextHistory) {
        await sdk.storage.put(STORAGE_HISTORY_KEY, nextHistory.slice(0, MAX_HISTORY_ENTRIES), scope);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sdk.ui.toast({
        message: `API Studio storage save failed: ${msg}`,
        tone: "error"
      });
    }
  }
  function applySnapshot(snapshot) {
    const envs = snapshot.environments && snapshot.environments.length > 0 ? snapshot.environments : [createDefaultEnvironment()];
    setState({
      collections: snapshot.collections ?? [],
      environments: envs,
      activeEnvId: snapshot.activeEnvId ?? envs[0]?.id ?? null,
      history: snapshot.history ?? [],
      cookies: snapshot.cookies ?? state.cookies,
      apifox: snapshot.apifox ?? state.apifox,
      mock: snapshot.mock ?? state.mock,
      cliTools: snapshot.cliTools ?? state.cliTools
    });
  }
  async function hydrateForProject(projectId) {
    const key = projectId ?? "__global__";
    if (loadedProjectKey === key) return;
    loadedProjectKey = key;
    const seq2 = ++hydrateSeq;
    activeStreamSub?.cancel();
    activeStreamSub = null;
    unsubWorkerEvents?.();
    unsubWorkerEvents = null;
    const freshTab = createScratchTab();
    setState({
      projectId,
      loading: true,
      error: null,
      tabs: [freshTab],
      activeTabId: freshTab.tabId,
      batchRun: null,
      exportCollectionId: null,
      ws: {
        status: "disconnected",
        url: "",
        redactedUrl: "",
        messages: []
      },
      sse: {
        status: "idle",
        method: "GET",
        url: "",
        redactedUrl: "",
        totalBytes: 0,
        eventCount: 0,
        droppedEvents: 0,
        aggregatedText: "",
        aggregatedReasoning: "",
        events: []
      },
      sseDraft: null,
      graphqlSchemas: {},
      graphqlIntrospectingTabId: null,
      graphqlSchemaErrors: {}
    });
    const scope = scopeForProject(projectId);
    try {
      const [storedStateItem, storedHistoryItem] = await Promise.all([
        sdk.storage.get(STORAGE_STATE_KEY, scope).catch(() => null),
        sdk.storage.get(STORAGE_HISTORY_KEY, scope).catch(() => null)
      ]);
      const stored = storedStateItem?.value ?? null;
      const storedHistory = Array.isArray(storedHistoryItem?.value) ? storedHistoryItem.value.slice(0, MAX_HISTORY_ENTRIES) : [];
      const envs = Array.isArray(stored?.environments) && stored.environments.length > 0 ? stored.environments : [createDefaultEnvironment()];
      const snapshot = await sdk.worker.call(
        "state.sync",
        {
          collections: Array.isArray(stored?.collections) ? stored.collections : [],
          environments: stripSecretsFromEnvs(envs),
          activeEnvId: stored?.activeEnvId ?? envs[0]?.id ?? null,
          history: storedHistory,
          cookies: Array.isArray(stored?.cookies) ? stored.cookies : [],
          apifox: stored?.apifox ?? state.apifox
        },
        { projectId }
      );
      if (disposed || seq2 !== hydrateSeq) return;
      applySnapshot(snapshot);
      void sdk.worker.call("ws.getState", {}, { projectId }).then((ws) => {
        if (!disposed && seq2 === hydrateSeq && ws && typeof ws.status === "string") {
          setState({ ws });
        }
      }).catch(() => void 0);
      setState({ loading: false });
      unsubWorkerEvents = await sdk.worker.onEvent(
        (ev) => {
          if (disposed) return;
          if (ev.event === "mock.status" && ev.payload && typeof ev.payload === "object") {
            setState({ mock: ev.payload });
          } else if (ev.event === "ws.event" && ev.payload && typeof ev.payload === "object") {
            const wsEv = ev.payload;
            if (wsEv.type === "state" && wsEv.state) {
              setState({ ws: wsEv.state });
            } else if (wsEv.type === "frame" && wsEv.frame) {
              const exists = state.ws.messages.some((m) => m.id === wsEv.frame.id);
              if (!exists) {
                setState({
                  ws: {
                    ...state.ws,
                    messages: [...state.ws.messages, wsEv.frame].slice(-MAX_WS_MESSAGES)
                  }
                });
              }
            }
          } else if (ev.event === "sse.event" && ev.payload && typeof ev.payload === "object") {
            const sseEv = ev.payload;
            if (sseEv.type === "state" && sseEv.state) {
              setState({ sse: sseEv.state });
            } else if (sseEv.type === "event" && sseEv.event) {
              const exists = state.sse.events.some((m) => m.id === sseEv.event.id);
              if (!exists) {
                setState({
                  sse: {
                    ...state.sse,
                    ttftMs: sseEv.stats.ttftMs,
                    durationMs: sseEv.stats.durationMs,
                    totalBytes: sseEv.stats.totalBytes,
                    eventCount: sseEv.stats.eventCount,
                    droppedEvents: sseEv.stats.droppedEvents,
                    aggregatedText: sseEv.event.llmDelta ? (state.sse.aggregatedText + sseEv.event.llmDelta).slice(0, MAX_SSE_AGGREGATED_CHARS) : state.sse.aggregatedText,
                    aggregatedReasoning: sseEv.event.llmReasoningDelta ? (state.sse.aggregatedReasoning + sseEv.event.llmReasoningDelta).slice(0, MAX_SSE_AGGREGATED_CHARS) : state.sse.aggregatedReasoning,
                    ...sseEv.stats.aggregatedTruncated ? { aggregatedTruncated: true } : {},
                    events: [...state.sse.events, sseEv.event].slice(-MAX_SSE_EVENTS)
                  }
                });
              }
            }
          } else if (ev.event === "state.updated") {
            void sdk.worker.call("state.get", {}, { projectId }).then((fresh) => {
              if (!disposed) {
                applySnapshot(fresh);
                void persistState(fresh, fresh.history);
              }
            }).catch(() => void 0);
          }
        },
        { projectId }
      ).catch(() => null);
    } catch (err) {
      if (disposed || seq2 !== hydrateSeq) return;
      setState({
        loading: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }
  async function syncToWorker(nextCollections = state.collections, nextEnvs = state.environments, nextActiveEnvId = state.activeEnvId, nextHistory = state.history) {
    await persistState(
      { collections: nextCollections, environments: nextEnvs, activeEnvId: nextActiveEnvId },
      nextHistory
    );
    const snapshot = await sdk.worker.call(
      "state.sync",
      {
        collections: nextCollections,
        environments: stripSecretsFromEnvs(nextEnvs),
        activeEnvId: nextActiveEnvId,
        history: nextHistory
      },
      { projectId: state.projectId }
    );
    applySnapshot(snapshot);
  }
  const actions = {
    setLocale(locale) {
      setState({ locale });
    },
    toggleSidebar() {
      setState({ sidebarCollapsed: !state.sidebarCollapsed });
    },
    setSidebarMode(mode) {
      setState({ sidebarMode: mode });
    },
    setViewMode(mode) {
      const nextTabs = state.activeTabId ? state.tabs.map(
        (tab) => tab.tabId === state.activeTabId ? { ...tab, subView: mode } : tab
      ) : state.tabs;
      setState({ viewMode: mode, tabs: nextTabs });
    },
    setTabSubView(tabId, subView) {
      const nextTabs = state.tabs.map(
        (tab) => tab.tabId === tabId ? { ...tab, subView } : tab
      );
      const nextViewMode = tabId === state.activeTabId && (subView === "doc" || subView === "debug") ? subView : state.viewMode;
      setState({ tabs: nextTabs, viewMode: nextViewMode });
    },
    toggleTryItDrawer(open) {
      setState({
        tryItDrawerOpen: typeof open === "boolean" ? open : !state.tryItDrawerOpen
      });
    },
    toggleSplitDirection() {
      setState({
        splitDirection: state.splitDirection === "vertical" ? "horizontal" : "vertical"
      });
    },
    setSplitRatio(ratio) {
      const clamped = Math.max(0.2, Math.min(0.8, Number.isFinite(ratio) ? ratio : 0.5));
      setState({ splitRatio: clamped });
    },
    setActiveModal(modal) {
      setState({
        activeModal: modal,
        exportCollectionId: modal === "export-collection" ? state.exportCollectionId : null
      });
    },
    openExportCollectionModal(collectionId) {
      setState({ activeModal: "export-collection", exportCollectionId: collectionId });
    },
    async setActiveEnv(envId) {
      setState({ activeEnvId: envId });
      await syncToWorker(state.collections, state.environments, envId);
    },
    openEndpointTab(collectionId, endpoint) {
      const existing = state.tabs.find((t) => t.endpoint.id === endpoint.id);
      if (existing) {
        setState({ activeTabId: existing.tabId, batchRun: null });
        return;
      }
      const tab = {
        tabId: `tab-${endpoint.id}`,
        collectionId,
        endpoint: structuredClone(endpoint),
        subView: state.viewMode,
        dirty: false,
        sending: false,
        response: null
      };
      setState({
        tabs: [...state.tabs, tab],
        activeTabId: tab.tabId,
        batchRun: null
      });
    },
    openScratchTab(prefill) {
      const ep = createEmptyEndpoint({
        name: prefill?.name ?? "Scratch Request",
        method: prefill?.method ?? "GET",
        url: prefill?.url ?? "{{baseUrl}}/",
        ...prefill
      });
      const tab = {
        tabId: `tab-${ep.id}`,
        collectionId: null,
        endpoint: ep,
        subView: "debug",
        dirty: Boolean(prefill?.url),
        sending: false,
        response: null
      };
      setState({
        tabs: [...state.tabs, tab],
        activeTabId: tab.tabId,
        batchRun: null
      });
    },
    selectTab(tabId) {
      setState({ activeTabId: tabId, batchRun: null });
    },
    closeTab(tabId) {
      const idx = state.tabs.findIndex((t) => t.tabId === tabId);
      if (idx === -1) return;
      const nextSchemas = { ...state.graphqlSchemas };
      delete nextSchemas[tabId];
      const nextErrors = { ...state.graphqlSchemaErrors };
      delete nextErrors[tabId];
      const nextIntrospecting = state.graphqlIntrospectingTabId === tabId ? null : state.graphqlIntrospectingTabId;
      const nextTabs = state.tabs.filter((t) => t.tabId !== tabId);
      if (nextTabs.length === 0) {
        const scratch = createScratchTab();
        setState({
          tabs: [scratch],
          activeTabId: scratch.tabId,
          graphqlSchemas: nextSchemas,
          graphqlSchemaErrors: nextErrors,
          graphqlIntrospectingTabId: nextIntrospecting
        });
        return;
      }
      const nextActive = state.activeTabId === tabId ? nextTabs[Math.min(idx, nextTabs.length - 1)]?.tabId ?? nextTabs[0].tabId : state.activeTabId;
      setState({
        tabs: nextTabs,
        activeTabId: nextActive,
        graphqlSchemas: nextSchemas,
        graphqlSchemaErrors: nextErrors,
        graphqlIntrospectingTabId: nextIntrospecting
      });
    },
    updateActiveEndpoint(updater) {
      if (!state.activeTabId) return;
      const nextTabs = state.tabs.map(
        (tab) => tab.tabId === state.activeTabId ? { ...tab, endpoint: updater(tab.endpoint), dirty: true } : tab
      );
      setState({ tabs: nextTabs });
    },
    async saveActiveEndpoint() {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab) return;
      const updatedEp = {
        ...tab.endpoint,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      let nextCollections = [...state.collections];
      let targetColId = tab.collectionId;
      if (!targetColId) {
        if (nextCollections.length === 0) {
          const defaultCol = {
            id: `col-default`,
            name: "My APIs",
            folders: [],
            endpoints: [updatedEp],
            source: { kind: "manual" },
            updatedAt: updatedEp.updatedAt
          };
          nextCollections = [defaultCol];
          targetColId = defaultCol.id;
        } else {
          targetColId = nextCollections[0].id;
          nextCollections = nextCollections.map(
            (c) => c.id === targetColId ? { ...c, endpoints: [...c.endpoints, updatedEp], updatedAt: updatedEp.updatedAt } : c
          );
        }
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const exists = c.endpoints.some((e) => e.id === updatedEp.id);
          return {
            ...c,
            endpoints: exists ? c.endpoints.map((e) => e.id === updatedEp.id ? updatedEp : e) : [...c.endpoints, updatedEp],
            updatedAt: updatedEp.updatedAt
          };
        });
      }
      const nextTabs = state.tabs.map(
        (t) => t.tabId === tab.tabId ? { ...t, collectionId: targetColId, endpoint: updatedEp, dirty: false } : t
      );
      setState({ tabs: nextTabs, collections: nextCollections });
      await syncToWorker(nextCollections);
      sdk.ui.toast({ message: `Saved ${updatedEp.name}`, tone: "success", durationMs: 2e3 });
    },
    async upsertCookie(entry) {
      const snapshot = await sdk.worker.call(
        "cookies.upsert",
        entry,
        { projectId: state.projectId }
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async deleteCookie(id) {
      const snapshot = await sdk.worker.call(
        "cookies.delete",
        { id },
        { projectId: state.projectId }
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async clearCookies(domain) {
      const snapshot = await sdk.worker.call(
        "cookies.clear",
        domain ? { domain } : {},
        { projectId: state.projectId }
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async createNewCollection(name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const col = {
        id: `col-${Date.now().toString(36)}`,
        name: trimmed,
        folders: [],
        endpoints: [],
        source: { kind: "manual" },
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const next = [...state.collections, col];
      setState({ collections: next });
      await syncToWorker(next);
    },
    async createNewFolder(collectionId, name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const next = state.collections.map(
        (c) => c.id === collectionId ? {
          ...c,
          folders: [
            ...c.folders,
            { id: `fld-${Date.now().toString(36)}`, name: trimmed, parentId: null }
          ]
        } : c
      );
      setState({ collections: next });
      await syncToWorker(next);
    },
    async createNewEndpointInCollection(collectionId, folderId = null, preset) {
      const ep = createEmptyEndpoint({
        name: preset?.name ?? "New Request",
        folderId,
        method: preset?.method ?? "GET",
        url: preset?.url ?? "{{baseUrl}}/",
        ...preset
      });
      const next = state.collections.map(
        (c) => c.id === collectionId ? { ...c, endpoints: [...c.endpoints, ep], updatedAt: ep.updatedAt } : c
      );
      setState({ collections: next });
      actions.openEndpointTab(collectionId, ep);
      await syncToWorker(next);
    },
    async deleteEndpoint(collectionId, endpointId) {
      const next = state.collections.map(
        (c) => c.id === collectionId ? { ...c, endpoints: c.endpoints.filter((e) => e.id !== endpointId) } : c
      );
      setState({ collections: next });
      await syncToWorker(next);
    },
    async sendActiveRequest() {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab || tab.sending) return;
      const tabId = tab.tabId;
      setState({
        error: null,
        batchRun: null,
        tabs: state.tabs.map((t) => t.tabId === tabId ? { ...t, sending: true } : t)
      });
      try {
        const res = await sdk.worker.call(
          "http.send",
          {
            endpoint: tab.endpoint,
            envId: state.activeEnvId
          },
          { projectId: state.projectId }
        );
        applySnapshot(res.snapshot);
        setState({
          tabs: state.tabs.map(
            (t) => t.tabId === tabId ? { ...t, sending: false, response: res.response } : t
          )
        });
        await persistState(res.snapshot, res.snapshot.history);
        if (res.extractedNonSecrets.length > 0 || res.extractedSecrets.length > 0) {
          const names = [
            ...res.extractedNonSecrets.map((x) => x.key),
            ...res.extractedSecrets.map((k) => `${k} (secret)`)
          ];
          sdk.ui.toast({
            message: `Extracted: ${names.join(", ")}`,
            tone: "info",
            durationMs: 2500
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setState({
          tabs: state.tabs.map(
            (t) => t.tabId === tabId ? {
              ...t,
              sending: false,
              response: {
                status: null,
                statusText: "Error",
                ok: false,
                durationMs: 0,
                sizeBytes: 0,
                truncated: false,
                headers: {},
                body: "",
                contentType: "",
                error: msg,
                assertions: [],
                extractions: [],
                resolvedUrl: tab.endpoint.url,
                timestamp: (/* @__PURE__ */ new Date()).toISOString()
              }
            } : t
          )
        });
      }
    },
    async previewImportRawText(content, origin = "import") {
      return sdk.worker.call(
        "import.previewParse",
        { content, origin },
        { projectId: state.projectId }
      );
    },
    async previewImportFromUrl(url) {
      const trimmed = url.trim();
      if (!trimmed) {
        throw new Error("Please enter a valid http(s) OpenAPI, Swagger, or Postman URL.");
      }
      return sdk.worker.call(
        "import.previewUrl",
        { url: trimmed },
        { projectId: state.projectId }
      );
    },
    async importRawText(content, origin = "import", selectedKeys) {
      const res = await sdk.worker.call(
        "import.parse",
        {
          content,
          origin,
          ...selectedKeys ? { selectedKeys } : {}
        },
        { projectId: state.projectId }
      );
      if (res.kind === "curl") {
        actions.openScratchTab(res.endpoint);
        return { message: `Imported cURL: ${res.endpoint.method} ${res.endpoint.name}` };
      }
      applySnapshot(res.snapshot);
      await persistState(res.snapshot);
      const firstEp = res.snapshot.collections.find((c) => c.id === res.collectionId)?.endpoints[0];
      if (firstEp) {
        actions.openEndpointTab(res.collectionId, firstEp);
        if (res.kind === "openapi") {
          setState({ viewMode: "doc", tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: +${res.added} new, ${res.updated} updated`
      };
    },
    async importFromUrl(url) {
      const trimmed = url.trim();
      if (!trimmed) {
        throw new Error("Please enter a valid http(s) OpenAPI, Swagger, or Postman URL.");
      }
      const res = await sdk.worker.call("import.fetchUrl", { url: trimmed }, { projectId: state.projectId });
      applySnapshot(res.snapshot);
      await persistState(res.snapshot);
      const firstEp = res.snapshot.collections.find((c) => c.id === res.collectionId)?.endpoints[0];
      if (firstEp) {
        actions.openEndpointTab(res.collectionId, firstEp);
        if (res.kind === "openapi") {
          setState({ viewMode: "doc", tryItDrawerOpen: true });
        }
      }
      return {
        message: `Imported ${res.collectionName}: +${res.added} new, ${res.updated} updated`
      };
    },
    async scanWorkspace() {
      const res = await sdk.worker.call("workspace.scan", {}, { projectId: state.projectId });
      applySnapshot(res.snapshot);
      await persistState(res.snapshot);
      return {
        message: `Scanned ${res.discoveredFiles.length} specs (+${res.added} new, ${res.updated} updated, ${res.cliTools.length} CLI configs)`
      };
    },
    async saveEnvironments(envs, activeId) {
      setState({ environments: envs, activeEnvId: activeId });
      await syncToWorker(state.collections, envs, activeId);
    },
    async setEnvSecret(envId, key, value) {
      const snapshot = await sdk.worker.call(
        "env.setSecret",
        { envId, key, value },
        { projectId: state.projectId }
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async deleteEnvSecret(envId, key) {
      const snapshot = await sdk.worker.call(
        "env.deleteSecret",
        { envId, key },
        { projectId: state.projectId }
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async saveApifoxConfig(cfg) {
      const snapshot = await sdk.worker.call(
        "apifox.setConfig",
        cfg,
        { projectId: state.projectId }
      );
      applySnapshot(snapshot);
      await persistState(snapshot);
    },
    async syncApifox() {
      const res = await sdk.worker.call("apifox.sync", {}, { projectId: state.projectId });
      applySnapshot(res.snapshot);
      await persistState(res.snapshot);
      return {
        message: `Synced Apifox "${res.collectionName}": +${res.added} new, ${res.updated} updated`
      };
    },
    async runCollectionStream(collectionId, folderId = null, endpointIds) {
      activeStreamSub?.cancel();
      activeStreamSub = null;
      const col = state.collections.find((c) => c.id === collectionId);
      const folder = folderId ? col?.folders.find((f) => f.id === folderId) : null;
      setState({
        batchRun: {
          running: true,
          runId: "pending",
          collectionId,
          folderId: folderId ?? null,
          collectionName: col?.name ?? collectionId,
          folderName: folder?.name ?? null,
          total: 0,
          items: [],
          summary: null
        }
      });
      try {
        activeStreamSub = await sdk.worker.openStream(
          "stream.runCollection",
          {
            collectionId,
            folderId,
            ...endpointIds && endpointIds.length > 0 ? { endpointIds } : {},
            envId: state.activeEnvId
          },
          {
            onChunk(chunk) {
              if (disposed) return;
              const current = state.batchRun;
              if (!current) return;
              if (chunk.kind === "start") {
                setState({
                  batchRun: {
                    ...current,
                    runId: chunk.runId,
                    collectionName: chunk.collectionName,
                    folderName: chunk.folderName,
                    total: chunk.total
                  }
                });
              } else if (chunk.kind === "item") {
                setState({
                  batchRun: {
                    ...current,
                    items: [...current.items, chunk.item]
                  }
                });
              } else if (chunk.kind === "summary") {
                setState({
                  batchRun: {
                    ...current,
                    running: false,
                    summary: chunk.summary,
                    items: chunk.summary.items
                  }
                });
              }
            },
            onEnd(result) {
              activeStreamSub = null;
              if (disposed) return;
              const current = state.batchRun;
              if (current) {
                setState({
                  batchRun: {
                    ...current,
                    running: false,
                    summary: result ?? current.summary
                  }
                });
              }
            },
            onError(error) {
              activeStreamSub = null;
              if (disposed) return;
              const current = state.batchRun;
              if (current) {
                setState({
                  batchRun: {
                    ...current,
                    running: false,
                    error: error.message
                  }
                });
              }
            }
          },
          { projectId: state.projectId }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setState({
          batchRun: {
            running: false,
            runId: "error",
            collectionId,
            folderId: folderId ?? null,
            collectionName: col?.name ?? collectionId,
            folderName: folder?.name ?? null,
            total: 0,
            items: [],
            summary: null,
            error: msg
          }
        });
      }
    },
    cancelCollectionRun() {
      activeStreamSub?.cancel();
      activeStreamSub = null;
      if (state.batchRun) {
        setState({ batchRun: { ...state.batchRun, running: false } });
      }
    },
    clearBatchRun() {
      setState({ batchRun: null });
    },
    async startMockServer(port) {
      const mock = await sdk.worker.call(
        "mock.start",
        typeof port === "number" ? { port } : {},
        { projectId: state.projectId }
      );
      setState({ mock });
      sdk.ui.toast({
        message: `Mock server running at ${mock.baseUrl}`,
        tone: "success",
        durationMs: 3e3
      });
    },
    async stopMockServer() {
      const mock = await sdk.worker.call(
        "mock.stop",
        {},
        { projectId: state.projectId }
      );
      setState({ mock });
      sdk.ui.toast({ message: "Mock server stopped", tone: "info", durationMs: 2e3 });
    },
    async applyMockBaseUrlToActiveEnv() {
      if (!state.mock.baseUrl) return;
      const activeId = state.activeEnvId ?? state.environments[0]?.id;
      if (!activeId) return;
      const nextEnvs = state.environments.map((env) => {
        if (env.id !== activeId) return env;
        const hasBase = env.variables.some((v) => v.key === "baseUrl");
        const variables = hasBase ? env.variables.map(
          (v) => v.key === "baseUrl" ? { ...v, value: state.mock.baseUrl, enabled: true, secret: false } : v
        ) : [
          ...env.variables,
          {
            id: `var-mock-base`,
            key: "baseUrl",
            value: state.mock.baseUrl,
            secret: false,
            enabled: true
          }
        ];
        return { ...env, baseUrl: state.mock.baseUrl, variables, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
      });
      await actions.saveEnvironments(nextEnvs, activeId);
      sdk.ui.toast({
        message: `baseUrl set to ${state.mock.baseUrl}`,
        tone: "success",
        durationMs: 2500
      });
    },
    async wsConnect(opts) {
      const next = await sdk.worker.call(
        "ws.connect",
        {
          url: opts.url,
          headers: opts.headers ?? [],
          protocols: opts.protocols ?? [],
          ...opts.heartbeat ? { heartbeat: opts.heartbeat } : {},
          ...opts.reconnect ? { reconnect: opts.reconnect } : {},
          envId: state.activeEnvId
        },
        { projectId: state.projectId }
      );
      if (next && typeof next.status === "string") {
        setState({ ws: next });
      }
      return next;
    },
    async wsSend(payload) {
      return await sdk.worker.call(
        "ws.send",
        { payload },
        { projectId: state.projectId }
      );
    },
    async wsDisconnect() {
      const next = await sdk.worker.call(
        "ws.disconnect",
        {},
        { projectId: state.projectId }
      );
      if (next && typeof next.status === "string") {
        setState({ ws: next });
      }
      return next;
    },
    async wsClear() {
      const next = await sdk.worker.call(
        "ws.clear",
        {},
        { projectId: state.projectId }
      );
      if (next && typeof next.status === "string") {
        setState({ ws: next });
      }
      return next;
    },
    async saveWsSession(collectionId, rawSession) {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const safeSession = sanitizeWsSessionForSave({
        ...rawSession,
        id: rawSession.id || `wss-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        updatedAt: now
      });
      let nextCollections = [...state.collections];
      let targetColId = collectionId && nextCollections.some((c) => c.id === collectionId) ? collectionId : nextCollections[0]?.id ?? null;
      if (!targetColId) {
        const defaultCol = {
          id: "col-default",
          name: "My APIs",
          folders: [],
          endpoints: [],
          wsSessions: [safeSession],
          source: { kind: "manual" },
          updatedAt: now
        };
        nextCollections = [defaultCol];
        targetColId = defaultCol.id;
      } else {
        nextCollections = nextCollections.map((c) => {
          if (c.id !== targetColId) return c;
          const prevList = c.wsSessions ?? [];
          const exists = prevList.some((s) => s.id === safeSession.id);
          return {
            ...c,
            wsSessions: exists ? prevList.map((s) => s.id === safeSession.id ? safeSession : s) : [...prevList, safeSession],
            updatedAt: now
          };
        });
      }
      setState({ collections: nextCollections });
      await syncToWorker(nextCollections);
      sdk.ui.toast({
        message: `Saved WS session "${safeSession.name}"`,
        tone: "success",
        durationMs: 2200
      });
      return { collectionId: targetColId, session: safeSession };
    },
    async deleteWsSession(collectionId, sessionId) {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const nextCollections = state.collections.map((c) => {
        if (c.id !== collectionId) return c;
        return {
          ...c,
          wsSessions: (c.wsSessions ?? []).filter((s) => s.id !== sessionId),
          updatedAt: now
        };
      });
      setState({ collections: nextCollections });
      await syncToWorker(nextCollections);
      sdk.ui.toast({ message: "Deleted WS session", tone: "info", durationMs: 2e3 });
    },
    openSseFromEndpoint(ep) {
      setState({
        activeModal: "sse",
        sseDraft: {
          method: ep.method,
          url: ep.url,
          ...ep.pathParams ? { pathParams: ep.pathParams.map((p) => ({ ...p })) } : {},
          params: ep.params.map((p) => ({ ...p })),
          headers: ep.headers.map((h) => ({ ...h })),
          auth: ep.auth ? { ...ep.auth } : { type: "none" },
          body: ep.body ? { ...ep.body, ...ep.body.graphql ? { graphql: { ...ep.body.graphql } } : {} } : { mode: "none", content: "" },
          nonce: Date.now()
        }
      });
    },
    async sseConnect(opts) {
      const next = await sdk.worker.call(
        "sse.connect",
        {
          method: opts.method ?? "GET",
          url: opts.url,
          params: opts.params ?? [],
          headers: opts.headers ?? [],
          auth: opts.auth,
          body: opts.body,
          envId: state.activeEnvId
        },
        { projectId: state.projectId }
      );
      if (next && typeof next.status === "string") {
        setState({ sse: next });
      }
      return next;
    },
    async sseStop() {
      const next = await sdk.worker.call(
        "sse.stop",
        {},
        { projectId: state.projectId }
      );
      if (next && typeof next.status === "string") {
        setState({ sse: next });
      }
      return next;
    },
    async sseClear() {
      const next = await sdk.worker.call(
        "sse.clear",
        {},
        { projectId: state.projectId }
      );
      if (next && typeof next.status === "string") {
        setState({ sse: next });
      }
      return next;
    },
    async introspectActiveGraphql() {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab) return { ok: false, error: "No active request tab." };
      const targetTabId = tab.tabId;
      if (!tab.endpoint.url.trim()) {
        const error = "Please enter a GraphQL endpoint URL first.";
        setState({
          graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [targetTabId]: error }
        });
        return { ok: false, error };
      }
      const startHydrateSeq = hydrateSeq;
      const clearedErrors = { ...state.graphqlSchemaErrors };
      delete clearedErrors[targetTabId];
      setState({ graphqlIntrospectingTabId: targetTabId, graphqlSchemaErrors: clearedErrors });
      try {
        const res = await sdk.worker.call(
          "graphql.introspect",
          {
            endpoint: tab.endpoint,
            envId: state.activeEnvId
          },
          { projectId: state.projectId }
        );
        if (disposed || startHydrateSeq !== hydrateSeq || !state.tabs.some((t) => t.tabId === targetTabId)) {
          return { ok: false, error: "Tab closed or project switched during introspection." };
        }
        if (!res || !res.ok) {
          const errMsg = res?.error || "Failed to fetch GraphQL schema.";
          setState({
            graphqlIntrospectingTabId: state.graphqlIntrospectingTabId === targetTabId ? null : state.graphqlIntrospectingTabId,
            graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [targetTabId]: errMsg }
          });
          return { ok: false, error: errMsg };
        }
        const nextErrors = { ...state.graphqlSchemaErrors };
        delete nextErrors[targetTabId];
        setState({
          graphqlIntrospectingTabId: state.graphqlIntrospectingTabId === targetTabId ? null : state.graphqlIntrospectingTabId,
          graphqlSchemaErrors: nextErrors,
          graphqlSchemas: {
            ...state.graphqlSchemas,
            [targetTabId]: {
              schema: res.schema,
              fetchedAt: res.fetchedAt,
              sourceUrl: res.sourceUrl,
              durationMs: res.durationMs
            }
          }
        });
        return { ok: true };
      } catch (err) {
        if (disposed || startHydrateSeq !== hydrateSeq || !state.tabs.some((t) => t.tabId === targetTabId)) {
          return { ok: false, error: "Tab closed or project switched during introspection." };
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        setState({
          graphqlIntrospectingTabId: state.graphqlIntrospectingTabId === targetTabId ? null : state.graphqlIntrospectingTabId,
          graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [targetTabId]: errMsg }
        });
        return { ok: false, error: errMsg };
      }
    },
    loadGraphqlSchemaFromText(raw, sourceLabel = "manual") {
      const tab = state.tabs.find((t) => t.tabId === state.activeTabId);
      if (!tab) return { ok: false, error: "No active request tab." };
      const parsed = parseGraphqlIntrospection(raw);
      if (!parsed.ok) {
        setState({
          graphqlSchemaErrors: { ...state.graphqlSchemaErrors, [tab.tabId]: parsed.error }
        });
        return { ok: false, error: parsed.error };
      }
      const nextErrors = { ...state.graphqlSchemaErrors };
      delete nextErrors[tab.tabId];
      setState({
        graphqlSchemaErrors: nextErrors,
        graphqlSchemas: {
          ...state.graphqlSchemas,
          [tab.tabId]: {
            schema: parsed.schema,
            fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
            sourceUrl: sourceLabel
          }
        }
      });
      return { ok: true };
    },
    clearActiveGraphqlSchema() {
      const tabId = state.activeTabId;
      if (!tabId) return;
      const next = { ...state.graphqlSchemas };
      delete next[tabId];
      const nextErrors = { ...state.graphqlSchemaErrors };
      delete nextErrors[tabId];
      setState({ graphqlSchemas: next, graphqlSchemaErrors: nextErrors });
    },
    async clearHistory() {
      setState({ history: [] });
      await syncToWorker(state.collections, state.environments, state.activeEnvId, []);
    }
  };
  function useStore(projectId) {
    const [, setTick] = useState16(0);
    useEffect14(() => {
      const listener = () => setTick((t) => t + 1);
      listeners.add(listener);
      void hydrateForProject(projectId);
      return () => {
        listeners.delete(listener);
      };
    }, [projectId]);
    return state;
  }
  return {
    getState: () => state,
    useStore,
    dispose() {
      disposed = true;
      activeStreamSub?.cancel();
      activeStreamSub = null;
      unsubWorkerEvents?.();
      unsubWorkerEvents = null;
      if (mockKeepaliveTimer) {
        clearInterval(mockKeepaliveTimer);
        mockKeepaliveTimer = null;
      }
      listeners.clear();
    },
    actions
  };
}

// examples/plugins/api-studio/src/client/styles.css
var styles_default = `/**
 * @file API Studio V2 \u4E09\u680F\u539F\u751F\u4E3B\u9898\u6837\u5F0F\u8868\uFF08\u4E25\u683C\u4F5C\u7528\u57DF\u9694\u79BB\u4E8E community.api-studio\uFF09\u3002
 * @implementation \u590D\u7528\u5BBF\u4E3B\u660E\u6697 CSS \u53D8\u91CF\uFF08--ui-* / --radius-* / --font-*\uFF09\uFF0C\u9002\u914D 700px \u7A84\u5206\u5C4F\u4E0D\u6362\u884C\u9876\u680F\u3001\u53EF\u6298\u53E0\u4FA7\u680F\u3001\u591A Tab \u7F16\u6392\u3001{{var}} \u53D8\u91CF\u82AF\u7247\u9AD8\u4EAE\u4E0E\u7D27\u51D1\u7EA2\u8272 AI \u8BCA\u65AD\u6761\u3002
 * @updated 2026-12-19T06:50:00-08:00
 */

[data-plugin-id="community.api-studio"] .as-scope {
  color: var(--ui-foreground, #141518);
  font-family: var(--font-body, system-ui, -apple-system, sans-serif);
  font-size: 13.5px;
  line-height: 1.4;
  box-sizing: border-box;
}

[data-plugin-id="community.api-studio"] .as-scope * {
  box-sizing: border-box;
}

[data-plugin-id="community.api-studio"] .as-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 360px;
  min-width: 0;
  background: var(--ui-background, #f4f5f8);
  overflow: hidden;
}

/* \u2500\u2500 Top Bar (700px split-safe, single row, never wraps) \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 44px;
  padding: 0 12px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  flex-shrink: 0;
  white-space: nowrap;
  overflow: visible;
}

[data-plugin-id="community.api-studio"] .as-topbar-group {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-brand {
  font-weight: 600;
  font-size: 14px;
  letter-spacing: -0.01em;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-icon-btn:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id="community.api-studio"] .as-icon-btn[data-active="true"] {
  border-color: var(--ui-primary, #2563eb);
  color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-icon-btn[data-mock="running"] {
  border-color: #16a34a;
  color: #15803d;
  background: color-mix(in srgb, #16a34a 12%, transparent);
}

[data-plugin-id="community.api-studio"] .as-env-select {
  height: 28px;
  max-width: 160px;
  padding: 0 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-dropdown-wrap {
  position: relative;
}

[data-plugin-id="community.api-studio"] .as-dropdown-menu {
  position: absolute;
  top: 32px;
  right: 0;
  min-width: 224px;
  padding: 4px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.14);
  z-index: 60;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

[data-plugin-id="community.api-studio"] .as-dropdown-item {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: var(--radius-sm, 5px);
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-dropdown-item:hover {
  background: var(--ui-accent, #e9ebef);
}

/* \u2500\u2500 Main Split Workspace \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-body {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

/* \u2500\u2500 Left Sidebar (~25%, collapsible) \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-sidebar {
  width: 24%;
  min-width: 190px;
  max-width: 290px;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  min-height: 0;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 7px 8px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-sidebar-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

[data-plugin-id="community.api-studio"] .as-sidebar-footer {
  padding: 6px 8px;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  display: flex;
  justify-content: center;
}

[data-plugin-id="community.api-studio"] .as-segmented {
  display: inline-flex;
  width: 100%;
  padding: 2px;
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-muted, #eceef3);
  border: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-segmented-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 3px 6px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-segmented-btn[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
}

[data-plugin-id="community.api-studio"] .as-tree-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 5px;
  cursor: pointer;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-tree-row:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id="community.api-studio"] .as-tree-row[data-active="true"] {
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 12%, transparent);
}

[data-plugin-id="community.api-studio"] .as-tree-main {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

[data-plugin-id="community.api-studio"] .as-tree-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-hover-run {
  opacity: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-primary, #2563eb);
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tree-row:hover .as-hover-run {
  opacity: 1;
}

[data-plugin-id="community.api-studio"] .as-hover-run:hover {
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 15%, transparent);
}

/* \u2500\u2500 Method Badges \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-method {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 4px;
  flex-shrink: 0;
  text-align: center;
  min-width: 34px;
}

[data-plugin-id="community.api-studio"] .as-method[data-method="GET"] {
  color: #15803d;
  background: color-mix(in srgb, #16a34a 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-method[data-method="POST"] {
  color: #b45309;
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}

[data-plugin-id="community.api-studio"] .as-method[data-method="PUT"] {
  color: #1d4ed8;
  background: color-mix(in srgb, #2563eb 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-method[data-method="PATCH"] {
  color: #6d28d9;
  background: color-mix(in srgb, #7c3aed 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-method[data-method="DELETE"] {
  color: #b91c1c;
  background: color-mix(in srgb, #dc2626 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-method[data-method="HEAD"],
[data-plugin-id="community.api-studio"] .as-method[data-method="OPTIONS"] {
  color: var(--ui-muted-foreground, #595d66);
  background: var(--ui-muted, #eceef3);
}

/* \u2500\u2500 Right Pane: Tabs + Request / Response Split \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-tabbar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 8px 0;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #eceef3);
  overflow-x: auto;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-req-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 190px;
  padding: 5px 8px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 6px 6px 0 0;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-req-tab[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  border-color: var(--ui-border, #e4e5e9);
  font-weight: 500;
}

[data-plugin-id="community.api-studio"] .as-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ui-primary, #2563eb);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-workspace-split {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-workspace-split[data-dir="horizontal"] {
  flex-direction: row;
}

[data-plugin-id="community.api-studio"] .as-pane {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--ui-card, #ffffff);
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-workspace-split[data-dir="vertical"] .as-pane + .as-pane {
  border-top: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-workspace-split[data-dir="horizontal"] .as-pane + .as-pane {
  border-left: 1px solid var(--ui-border, #e4e5e9);
}

/* \u2500\u2500 Request Bar & Template Chips \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-url-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px 6px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-method-select {
  height: 30px;
  padding: 0 6px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  color: var(--ui-foreground, #141518);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  font-weight: 700;
}

[data-plugin-id="community.api-studio"] .as-var-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 0 10px 6px;
}

[data-plugin-id="community.api-studio"] .as-var-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 11%, transparent);
  color: var(--ui-primary, #2563eb);
  border: 1px solid color-mix(in srgb, var(--ui-primary, #2563eb) 28%, transparent);
}

[data-plugin-id="community.api-studio"] .as-var-chip[data-resolved="false"] {
  background: color-mix(in srgb, #dc2626 10%, transparent);
  color: #b91c1c;
  border-color: color-mix(in srgb, #dc2626 28%, transparent);
}

/* \u2500\u2500 Sub-tabs & Editors \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-subtabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 0 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-subtabs-left {
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
}

[data-plugin-id="community.api-studio"] .as-subtab-btn {
  padding: 6px 8px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-subtab-btn[data-active="true"] {
  color: var(--ui-foreground, #141518);
  border-bottom-color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-pane-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 10px;
}

[data-plugin-id="community.api-studio"] .as-textarea {
  width: 100%;
  min-height: 110px;
  height: 100%;
  padding: 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  color: var(--ui-foreground, #141518);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  resize: vertical;
}

[data-plugin-id="community.api-studio"] .as-rules-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 10px;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  flex-shrink: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* \u2500\u2500 Response & Diagnostic Bar \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-diag-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 11%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--ui-destructive, #dc2626) 30%, transparent);
  color: var(--ui-destructive, #b91c1c);
  font-size: 13px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-resp-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  flex-shrink: 0;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-kv-grid {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-kv-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

/* \u2500\u2500 Modals \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgb(0 0 0 / 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 80;
  padding: 16px;
}

[data-plugin-id="community.api-studio"] .as-modal {
  width: 100%;
  max-width: 580px;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-md, 10px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  box-shadow: 0 20px 50px rgb(0 0 0 / 0.25);
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  font-weight: 600;
  font-size: 14.5px;
}

[data-plugin-id="community.api-studio"] .as-modal-body {
  padding: 12px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* \u2500\u2500 Status Bar Slot (Minimal / Hidden when Mock Idle) \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-status-pill[data-running="true"] {
  color: #15803d;
  background: color-mix(in srgb, #16a34a 14%, transparent);
  border-color: color-mix(in srgb, #16a34a 35%, transparent);
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-mock-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #16a34a;
}

@keyframes as-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

[data-plugin-id="community.api-studio"] .as-spin {
  animation: as-spin 1s linear infinite;
}

/* \u2500\u2500 Doc / Debug Mode Switcher \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-mode-switch {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  margin-left: 4px;
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-muted, #eceef3);
  border: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-mode-btn:hover {
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-mode-btn[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
}

/* \u2500\u2500 Doc Mode Two-Pane Layout (Doc + Collapsible Try-It-Out Drawer) \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-doc-layout {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  background: var(--ui-background, #f4f5f8);
}

[data-plugin-id="community.api-studio"] .as-doc-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-doc-inner {
  max-width: 820px;
  padding: 18px 22px 32px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

[data-plugin-id="community.api-studio"] .as-doc-breadcrumb {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-doc-crumb-sep {
  opacity: 0.5;
}

[data-plugin-id="community.api-studio"] .as-doc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

[data-plugin-id="community.api-studio"] .as-doc-title {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: -0.015em;
  color: var(--ui-foreground, #141518);
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-doc-deprecated {
  font-size: 11.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  color: var(--ui-warning, #b45309);
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-doc-pathbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f6f7f9);
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-doc-url {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13.5px;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-doc-copy-btn:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-doc-desc {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ui-muted-foreground, #595d66);
  white-space: pre-wrap;
}

[data-plugin-id="community.api-studio"] .as-doc-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 4px;
}

[data-plugin-id="community.api-studio"] .as-doc-h2 {
  margin: 0;
  font-size: 15.5px;
  font-weight: 650;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-empty-hint {
  margin: 0;
  font-size: 13.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-doc-card {
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: var(--radius-md, 8px);
  background: var(--ui-card, #ffffff);
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-doc-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 8px 12px;
  border: none;
  background: var(--ui-muted, #f7f8fa);
  color: var(--ui-foreground, #141518);
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
}

[data-plugin-id="community.api-studio"] .as-doc-card-head:hover {
  background: var(--ui-accent, #eceef2);
}

[data-plugin-id="community.api-studio"] .as-doc-card-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--ui-muted, #f7f8fa);
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-card-head-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-doc-card-badges {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-doc-card-body {
  padding: 10px 12px;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-doc-chip-muted {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--ui-accent, #eceef3);
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-doc-sec-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-doc-sec-text {
  margin: 0;
  font-size: 13.5px;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-sec-example {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-doc-sec-example code {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--ui-muted, #f3f4f6);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-param-list {
  display: flex;
  flex-direction: column;
}

[data-plugin-id="community.api-studio"] .as-doc-param-row {
  padding: 9px 12px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-doc-param-row:last-child {
  border-bottom: none;
}

[data-plugin-id="community.api-studio"] .as-doc-param-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-doc-param-main {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-doc-param-name {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  color: var(--ui-info, #0284c7);
  background: color-mix(in srgb, var(--ui-info, #0284c7) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-doc-param-type {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-doc-param-req {
  font-size: 12.5px;
  font-weight: 500;
  flex-shrink: 0;
  color: var(--ui-muted-foreground, #6b7280);
}

[data-plugin-id="community.api-studio"] .as-doc-param-req[data-required="true"] {
  color: var(--ui-warning, #d97706);
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-doc-param-desc {
  margin: 0;
  font-size: 13px;
  color: var(--ui-muted-foreground, #595d66);
  line-height: 1.5;
}

[data-plugin-id="community.api-studio"] .as-doc-param-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}

[data-plugin-id="community.api-studio"] .as-doc-meta-chip {
  font-size: 12px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--ui-muted, #f3f4f6);
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-doc-meta-chip code {
  font-family: var(--font-mono, ui-monospace, monospace);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-body-desc {
  margin: 0;
  padding: 8px 12px 0;
  font-size: 13px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-doc-schema-wrap {
  padding: 8px;
}

[data-plugin-id="community.api-studio"] .as-doc-resp-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-doc-resp-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  max-width: 220px;
}

[data-plugin-id="community.api-studio"] .as-doc-resp-pill:hover {
  background: var(--ui-accent, #eceef3);
}

[data-plugin-id="community.api-studio"] .as-doc-resp-pill[data-active="true"] {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 8%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-doc-resp-pill-desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 400;
  opacity: 0.8;
}

[data-plugin-id="community.api-studio"] .as-doc-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--ui-muted-foreground, #6b7280);
}

[data-plugin-id="community.api-studio"] .as-doc-status-dot[data-tone="2xx"] {
  background: var(--ui-success, #16a34a);
}

[data-plugin-id="community.api-studio"] .as-doc-status-dot[data-tone="3xx"] {
  background: var(--ui-info, #0284c7);
}

[data-plugin-id="community.api-studio"] .as-doc-status-dot[data-tone="4xx"] {
  background: var(--ui-warning, #d97706);
}

[data-plugin-id="community.api-studio"] .as-doc-status-dot[data-tone="5xx"] {
  background: var(--ui-destructive, #dc2626);
}

/* \u2500\u2500 Collapsible Right-Hand Try-It-Out Drawer \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-tryit-drawer {
  width: 39%;
  min-width: 290px;
  max-width: 440px;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  min-height: 0;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-tryit-sendbar {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-inputs {
  flex: 1;
  min-height: 110px;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

[data-plugin-id="community.api-studio"] .as-tryit-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-tryit-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-tryit-mini-select {
  height: 22px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 12.5px;
}

[data-plugin-id="community.api-studio"] .as-tryit-auth-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-tryit-auth-row,
[data-plugin-id="community.api-studio"] .as-tryit-kv-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-tryit-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: none;
  background: transparent;
  color: var(--ui-primary, #2563eb);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: 4px;
}

[data-plugin-id="community.api-studio"] .as-tryit-link-btn:hover {
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-tryit-del-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #6b7280);
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-del-btn:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-tryit-textarea {
  width: 100%;
  padding: 7px 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f8f9fb);
  color: var(--ui-foreground, #141518);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  line-height: 1.45;
  resize: vertical;
}

[data-plugin-id="community.api-studio"] .as-tryit-resp {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  height: 46%;
  min-height: 170px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-resp-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f7f8fa);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-resp-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-tryit-tab {
  border: none;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 4px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-tryit-tab[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.06);
}

[data-plugin-id="community.api-studio"] .as-tryit-resp-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
}

[data-plugin-id="community.api-studio"] .as-tryit-resp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-tryit-resp-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 13px;
  color: var(--ui-muted-foreground, #6b7280);
  padding: 16px;
}

[data-plugin-id="community.api-studio"] .as-tryit-err-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 10%, transparent);
  color: var(--ui-destructive, #dc2626);
  font-size: 12.5px;
}

[data-plugin-id="community.api-studio"] .as-tryit-err-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-tryit-headers-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-tryit-header-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 3px 4px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  font-size: 12.5px;
}

[data-plugin-id="community.api-studio"] .as-tryit-header-k {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-weight: 600;
  color: var(--ui-foreground, #141518);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-tryit-header-v {
  font-family: var(--font-mono, ui-monospace, monospace);
  color: var(--ui-muted-foreground, #595d66);
  word-break: break-all;
}

/* \u2500\u2500 Step 3: Doc Top Actions, Cookie Table & Sidebar Shortcut Search \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-root:focus {
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-doc-toprow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-doc-top-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  gap: 5px;
  transition: border-color 120ms ease, background-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-wrap:focus-within {
  border-color: var(--ui-ring, var(--ui-primary, #2563eb));
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-icon {
  color: var(--ui-muted-foreground, #6b7280);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-input::placeholder {
  color: var(--ui-muted-foreground, #6b7280);
}

[data-plugin-id="community.api-studio"] .as-kbd-hint {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #d8dbe2);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #6b7280);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11px;
  line-height: 1;
  flex-shrink: 0;
  pointer-events: none;
}

[data-plugin-id="community.api-studio"] .as-cookie-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: var(--radius-sm, 6px);
}

[data-plugin-id="community.api-studio"] .as-cookie-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-cookie-table th,
[data-plugin-id="community.api-studio"] .as-cookie-table td {
  text-align: left;
  padding: 5px 8px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  vertical-align: top;
}

[data-plugin-id="community.api-studio"] .as-cookie-table th {
  background: var(--ui-muted, #f7f8fa);
  color: var(--ui-muted-foreground, #595d66);
  font-weight: 600;
  font-size: 12px;
}

[data-plugin-id="community.api-studio"] .as-cookie-table tbody tr:last-child td {
  border-bottom: none;
}

[data-plugin-id="community.api-studio"] .as-cookie-val {
  max-width: 240px;
  word-break: break-all;
  font-family: var(--font-mono, ui-monospace, monospace);
}

[data-plugin-id="community.api-studio"] .as-cookie-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

/* \u2500\u2500 Step 3.5: Collection Overview, Multi-Server, Code Samples, Pretty/Raw \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-doc-overview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 10px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f7);
}

[data-plugin-id="community.api-studio"] .as-doc-overview-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 220px;
}

[data-plugin-id="community.api-studio"] .as-doc-overview-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-doc-version-badge {
  font-size: 12px;
  font-weight: 600;
  font-family: var(--font-mono, ui-monospace, monospace);
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 12%, transparent);
  color: var(--ui-primary, #2563eb);
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-doc-overview-desc {
  font-size: 13px;
  color: var(--ui-muted-foreground, #595d66);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-doc-server-picker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-doc-server-select {
  height: 24px;
  max-width: 260px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 12.5px;
  font-family: var(--font-mono, ui-monospace, monospace);
}

[data-plugin-id="community.api-studio"] .as-doc-mini-seg {
  display: inline-flex;
  align-items: center;
  padding: 1px;
  border-radius: 5px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f7);
}

[data-plugin-id="community.api-studio"] .as-doc-mini-seg-btn {
  border: none;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: 4px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-doc-mini-seg-btn[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

[data-plugin-id="community.api-studio"] .as-doc-example-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-doc-auto-hint {
  display: flex;
  justify-content: flex-end;
}

[data-plugin-id="community.api-studio"] .as-doc-sec-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-doc-code-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-doc-code-tab {
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  font-weight: 500;
  padding: 3px 8px;
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-doc-code-tab:hover {
  background: var(--ui-accent, #eceef3);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-doc-code-tab[data-active="true"] {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-tryit-body-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-tryit-body-toolbar {
  display: flex;
  justify-content: flex-end;
}

/* \u2500\u2500 UX Polish: Missing Semantic Classes, Focus-Visible Rings, Tabular Numerals & Reduced Motion \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-muted {
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-sidebar-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 12px;
  text-align: center;
}

[data-plugin-id="community.api-studio"] .as-sidebar-empty-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-search-clear-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-search-clear-btn:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-status-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 6px;
  border-radius: 999px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
}

[data-plugin-id="community.api-studio"] .as-status-badge[data-tone="ok"] {
  color: var(--ui-success, #15803d);
  background: color-mix(in srgb, var(--ui-success, #16a34a) 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-status-badge[data-tone="warn"] {
  color: var(--ui-warning, #b45309);
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 16%, transparent);
}

[data-plugin-id="community.api-studio"] .as-status-badge[data-tone="err"] {
  color: var(--ui-destructive, #b91c1c);
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-tree-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex: 1;
  border: none;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-tree-item-btn {
  width: 100%;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}

[data-plugin-id="community.api-studio"] .as-modal:focus {
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-tryit-resp-meta,
[data-plugin-id="community.api-studio"] .as-resp-meta,
[data-plugin-id="community.api-studio"] .as-doc-resp-pill,
[data-plugin-id="community.api-studio"] .as-doc-chip-muted,
[data-plugin-id="community.api-studio"] .as-status-pill {
  font-variant-numeric: tabular-nums;
}

[data-plugin-id="community.api-studio"] .as-icon-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  pointer-events: none;
}

[data-plugin-id="community.api-studio"] .as-tree-row,
[data-plugin-id="community.api-studio"] .as-dropdown-item,
[data-plugin-id="community.api-studio"] .as-segmented-btn,
[data-plugin-id="community.api-studio"] .as-subtab-btn,
[data-plugin-id="community.api-studio"] .as-doc-card-head,
[data-plugin-id="community.api-studio"] .as-doc-copy-btn,
[data-plugin-id="community.api-studio"] .as-doc-resp-pill,
[data-plugin-id="community.api-studio"] .as-doc-code-tab,
[data-plugin-id="community.api-studio"] .as-doc-mini-seg-btn,
[data-plugin-id="community.api-studio"] .as-tryit-tab,
[data-plugin-id="community.api-studio"] .as-tryit-link-btn,
[data-plugin-id="community.api-studio"] .as-tryit-del-btn {
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-tree-row:focus-within .as-hover-run {
  opacity: 1;
}

[data-plugin-id="community.api-studio"] :is(
  .as-icon-btn,
  .as-mode-btn,
  .as-segmented-btn,
  .as-subtab-btn,
  .as-dropdown-item,
  .as-tree-row,
  .as-tree-toggle,
  .as-hover-run,
  .as-req-tab,
  .as-env-select,
  .as-method-select,
  .as-doc-server-select,
  .as-doc-copy-btn,
  .as-doc-card-head,
  .as-doc-resp-pill,
  .as-doc-code-tab,
  .as-doc-mini-seg-btn,
  .as-tryit-mini-select,
  .as-tryit-link-btn,
  .as-tryit-del-btn,
  .as-tryit-tab,
  .as-search-clear-btn,
  .as-hub-jump-btn,
  .as-hub-cat-btn,
  .as-import-url-input,
  .as-export-fmt-btn,
  .as-runner-row,
  .as-status-pill,
  .as-textarea,
  .as-tryit-textarea
):focus-visible {
  outline: 2px solid var(--ui-ring, var(--ui-primary, #2563eb));
  outline-offset: 1px;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id="community.api-studio"] .as-spin {
    animation: none;
  }
  [data-plugin-id="community.api-studio"] * {
    transition-duration: 0.01ms !important;
  }
}

/* \u2500\u2500 API Hub Public Template Library Modal \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-modal--wide {
  max-width: 720px;
}

[data-plugin-id="community.api-studio"] .as-hub-jump-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-hub-jump-btn:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id="community.api-studio"] .as-hub-toolbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-hub-search {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-hub-search:focus-within {
  outline: 2px solid var(--ui-ring, var(--ui-primary, #2563eb));
  outline-offset: 1px;
}

[data-plugin-id="community.api-studio"] .as-hub-search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 13.5px;
}

[data-plugin-id="community.api-studio"] .as-hub-cats {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-hub-cat-btn {
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-hub-cat-btn:hover {
  color: var(--ui-foreground, #141518);
  background: var(--ui-accent, #eceef3);
}

[data-plugin-id="community.api-studio"] .as-hub-cat-btn[data-active="true"] {
  background: var(--ui-foreground, #141518);
  color: var(--ui-card, #ffffff);
  border-color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-hub-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

@media (max-width: 600px) {
  [data-plugin-id="community.api-studio"] .as-hub-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

[data-plugin-id="community.api-studio"] .as-hub-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
  transition: border-color 120ms ease, box-shadow 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-hub-card:hover {
  border-color: color-mix(in srgb, var(--ui-foreground, #141518) 25%, var(--ui-border, #e4e5e9));
}

[data-plugin-id="community.api-studio"] .as-hub-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-hub-card-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-hub-provider {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-hub-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
  line-height: 1.3;
}

[data-plugin-id="community.api-studio"] .as-hub-badges {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-hub-version {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11.5px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  color: var(--ui-muted-foreground, #595d66);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-hub-imported {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  color: var(--ui-success, #15803d);
  background: color-mix(in srgb, var(--ui-success, #16a34a) 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-hub-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-hub-meta {
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-hub-baseurl {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  padding: 3px 6px;
  border-radius: 4px;
  background: var(--ui-card, #ffffff);
  border: 1px solid var(--ui-border, #e4e5e9);
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-hub-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 2px;
}

[data-plugin-id="community.api-studio"] .as-hub-stats {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-hub-stat-count {
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-hub-empty {
  padding: 28px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

/* \u2500\u2500 Remote URL Import & Whole-Collection Export Modals \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-import-url-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-import-url-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-import-url-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-import-url-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-import-url-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

[data-plugin-id="community.api-studio"] .as-import-divider {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-import-divider::before,
[data-plugin-id="community.api-studio"] .as-import-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-export-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-export-meta {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  font-size: 14px;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-export-meta span {
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-export-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
}

[data-plugin-id="community.api-studio"] .as-export-fmt-btn {
  height: 24px;
  padding: 0 10px;
  border-radius: 5px;
  border: none;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-export-fmt-btn:hover {
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-export-fmt-btn[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

[data-plugin-id="community.api-studio"] .as-export-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 10px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid color-mix(in srgb, var(--ui-success, #16a34a) 30%, var(--ui-border, #e4e5e9));
  background: color-mix(in srgb, var(--ui-success, #16a34a) 8%, var(--ui-background, #f7f8fa));
  color: var(--ui-foreground, #141518);
  font-size: 13px;
  line-height: 1.45;
}

[data-plugin-id="community.api-studio"] .as-export-note svg {
  flex-shrink: 0;
  margin-top: 1px;
  color: var(--ui-success, #15803d);
}

[data-plugin-id="community.api-studio"] .as-export-preview {
  margin: 0;
  max-height: 340px;
  overflow: auto;
  padding: 10px 12px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
  color: var(--ui-foreground, #141518);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  line-height: 1.5;
  white-space: pre;
}

/* \u2500\u2500 Environment Toolbar & Collection Runner Enhancements \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-tabular {
  font-variant-numeric: tabular-nums;
}

[data-plugin-id="community.api-studio"] .as-env-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
  padding: 6px 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-env-toolbar-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-env-import-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-runner-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-runner-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f4f5f8);
  color: var(--ui-foreground, #141518);
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-runner-row[data-passed="false"] {
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 7%, transparent);
  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 28%, var(--ui-border, #e4e5e9));
}

[data-plugin-id="community.api-studio"] .as-runner-row:hover {
  border-color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-runner-icon-pass {
  color: var(--ui-success, #16a34a);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-runner-icon-fail {
  color: var(--ui-destructive, #dc2626);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-runner-metrics {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

/* \u2500\u2500 Step 7: Pre-Merge Spec Diff Preview \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-diff-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 10px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f7);
}

[data-plugin-id="community.api-studio"] .as-diff-banner-target {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13.5px;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-diff-banner-label {
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-diff-banner-name {
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-diff-preserved {
  font-size: 12px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ui-card, #ffffff);
  border: 1px solid var(--ui-border, #e4e5e9);
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-diff-counters {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-diff-pill {
  padding: 1px 7px;
  border-radius: 999px;
}

[data-plugin-id="community.api-studio"] .as-diff-pill--added,
[data-plugin-id="community.api-studio"] .as-diff-status--added {
  color: var(--ui-success, #15803d);
  background: color-mix(in srgb, var(--ui-success, #16a34a) 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-diff-pill--updated,
[data-plugin-id="community.api-studio"] .as-diff-status--updated {
  color: var(--ui-warning, #b45309);
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 16%, transparent);
}

[data-plugin-id="community.api-studio"] .as-diff-pill--unchanged,
[data-plugin-id="community.api-studio"] .as-diff-status--unchanged {
  color: var(--ui-muted-foreground, #595d66);
  background: color-mix(in srgb, var(--ui-muted-foreground, #6b7280) 12%, transparent);
}

[data-plugin-id="community.api-studio"] .as-diff-notice {
  padding: 7px 10px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
  color: var(--ui-muted-foreground, #595d66);
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-diff-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-diff-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-diff-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-diff-tab:hover {
  background: var(--ui-accent, #eceef3);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-diff-tab[data-active="true"] {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-diff-tab:focus-visible {
  outline: 2px solid var(--ui-primary, #2563eb);
  outline-offset: 1px;
}

[data-plugin-id="community.api-studio"] .as-diff-tab-count {
  font-size: 11.5px;
  opacity: 0.85;
}

[data-plugin-id="community.api-studio"] .as-diff-select-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-diff-selected-count {
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
  font-family: var(--font-mono, ui-monospace, monospace);
}

[data-plugin-id="community.api-studio"] .as-diff-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 320px;
  overflow: auto;
  padding-right: 2px;
}

[data-plugin-id="community.api-studio"] .as-diff-empty {
  padding: 20px 12px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-diff-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-diff-row:hover {
  border-color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-diff-row[data-checked="false"] {
  opacity: 0.65;
}

[data-plugin-id="community.api-studio"] .as-diff-row input[type="checkbox"] {
  margin-top: 2px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-diff-row-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

[data-plugin-id="community.api-studio"] .as-diff-row-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-diff-row-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-diff-status {
  font-size: 11.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-diff-row-url {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-diff-changes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

[data-plugin-id="community.api-studio"] .as-diff-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
  color: var(--ui-foreground, #141518);
  font-size: 12px;
  font-family: var(--font-mono, ui-monospace, monospace);
}

[data-plugin-id="community.api-studio"] .as-diff-chip-val {
  color: var(--ui-muted-foreground, #595d66);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

[data-plugin-id="community.api-studio"] .as-diff-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id="community.api-studio"] .as-diff-tab,
  [data-plugin-id="community.api-studio"] .as-diff-row {
    transition: none;
  }
}

/* \u2500\u2500 Step 8: GraphQL Body Editor & WebSocket Live Workbench \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-icon-btn[data-ws="connected"] {
  border-color: color-mix(in srgb, var(--ui-success, #16a34a) 55%, var(--ui-border, #d8dce3));
  color: var(--ui-success, #15803d);
  background: color-mix(in srgb, var(--ui-success, #16a34a) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-icon-btn[data-ws="error"] {
  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 50%, var(--ui-border, #d8dce3));
  color: var(--ui-destructive, #b91c1c);
}

[data-plugin-id="community.api-studio"] .as-gql-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-height: 0;
}

[data-plugin-id="community.api-studio"] .as-gql-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-gql-split {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: 8px;
  flex: 1;
  min-height: 160px;
}

[data-plugin-id="community.api-studio"] .as-gql-pane {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
}

[data-plugin-id="community.api-studio"] .as-gql-pane-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-gql-textarea {
  flex: 1;
  min-height: 140px;
  resize: vertical;
}

[data-plugin-id="community.api-studio"] .as-ws-shell {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

[data-plugin-id="community.api-studio"] .as-ws-connect-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-ws-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  border: 1px solid var(--ui-border, #d8dce3);
  color: var(--ui-muted-foreground, #595d66);
  background: var(--ui-muted, #f3f4f6);
}

[data-plugin-id="community.api-studio"] .as-ws-status-pill[data-tone="ok"] {
  color: var(--ui-success, #15803d);
  border-color: color-mix(in srgb, var(--ui-success, #16a34a) 45%, transparent);
  background: color-mix(in srgb, var(--ui-success, #16a34a) 12%, transparent);
}

[data-plugin-id="community.api-studio"] .as-ws-status-pill[data-tone="warn"] {
  color: var(--ui-warning, #b45309);
  border-color: color-mix(in srgb, var(--ui-warning, #f59e0b) 45%, transparent);
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 14%, transparent);
}

[data-plugin-id="community.api-studio"] .as-ws-status-pill[data-tone="err"] {
  color: var(--ui-destructive, #b91c1c);
  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 45%, transparent);
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 12%, transparent);
}

[data-plugin-id="community.api-studio"] .as-ws-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
}

[data-plugin-id="community.api-studio"] .as-ws-options-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-ws-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  padding: 2px 4px;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-ws-toggle-btn:hover {
  color: var(--ui-foreground, #141518);
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id="community.api-studio"] .as-ws-count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-ws-proto-badge {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-ws-options-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--ui-border, #d8dce3);
  border-radius: 6px;
  background: var(--ui-muted, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-ws-proto-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-ws-field-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ui-muted-foreground, #595d66);
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-ws-error-banner {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--ui-destructive, #dc2626) 40%, transparent);
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 10%, transparent);
  color: var(--ui-destructive, #b91c1c);
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-ws-inline-error {
  font-size: 12.5px;
  color: var(--ui-destructive, #b91c1c);
  font-family: var(--font-mono, ui-monospace, monospace);
}

[data-plugin-id="community.api-studio"] .as-ws-composer {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-ws-composer-head,
[data-plugin-id="community.api-studio"] .as-ws-timeline-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-ws-mode-tabs,
[data-plugin-id="community.api-studio"] .as-ws-filter-tabs,
[data-plugin-id="community.api-studio"] .as-ws-composer-actions,
[data-plugin-id="community.api-studio"] .as-ws-timeline-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-ws-textarea {
  min-height: 82px;
  max-height: 180px;
  resize: vertical;
}

[data-plugin-id="community.api-studio"] .as-ws-timeline-wrap {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-ws-tab-count {
  margin-left: 3px;
  font-variant-numeric: tabular-nums;
  opacity: 0.78;
}

[data-plugin-id="community.api-studio"] .as-ws-timeline-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
  padding: 8px;
  border: 1px solid var(--ui-border, #d8dce3);
  border-radius: 6px;
  background: var(--ui-background, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-ws-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 12px;
  text-align: center;
  font-size: 13.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 5px;
  border: 1px solid var(--ui-border, #e2e5ec);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-row[data-direction="sent"] {
  border-left: 3px solid var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-row[data-direction="received"] {
  border-left: 3px solid var(--ui-success, #16a34a);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-row[data-direction="system"] {
  border-left: 3px solid var(--ui-muted-foreground, #6b7280);
  background: var(--ui-muted, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
}

[data-plugin-id="community.api-studio"] .as-ws-dir-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-ws-dir-badge[data-direction="sent"] {
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-ws-dir-badge[data-direction="received"] {
  color: var(--ui-success, #15803d);
}

[data-plugin-id="community.api-studio"] .as-ws-dir-badge[data-direction="system"] {
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-ws-meta-num {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-copy {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-ws-frame-copy:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-ws-frame-body {
  margin: 0;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--ui-foreground, #141518);
  max-height: 160px;
  overflow-y: auto;
}

[data-plugin-id="community.api-studio"] :is(
  .as-ws-toggle-btn,
  .as-ws-frame-copy
):focus-visible {
  outline: 2px solid var(--ui-ring, var(--ui-primary, #2563eb));
  outline-offset: 1px;
}

@media (max-width: 640px) {
  [data-plugin-id="community.api-studio"] .as-gql-split {
    grid-template-columns: 1fr;
  }
}

/* \u2500\u2500 Step 9: SSE Real-Time Stream Debugger \u2500\u2500 */
.as-icon-btn[data-sse='streaming'],
.as-icon-btn[data-sse='connecting'] {
  border-color: color-mix(in srgb, var(--ui-success, #16a34a) 55%, var(--ui-border, #e4e5e9));
  color: var(--ui-success, #15803d);
}

.as-icon-btn[data-sse='error'] {
  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 55%, var(--ui-border, #e4e5e9));
  color: var(--ui-destructive, #dc2626);
}

.as-sse-workbench {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 460px;
  max-height: 74vh;
}

.as-sse-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.as-sse-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f8);
  color: var(--ui-muted-foreground, #64748b);
}

.as-sse-status-pill[data-status='streaming'] {
  border-color: color-mix(in srgb, var(--ui-success, #16a34a) 45%, transparent);
  background: color-mix(in srgb, var(--ui-success, #16a34a) 12%, transparent);
  color: var(--ui-success, #15803d);
}

.as-sse-status-pill[data-status='connecting'] {
  border-color: color-mix(in srgb, var(--ui-warning, #d97706) 45%, transparent);
  background: color-mix(in srgb, var(--ui-warning, #d97706) 12%, transparent);
  color: var(--ui-warning, #b45309);
}

.as-sse-status-pill[data-status='completed'] {
  border-color: color-mix(in srgb, var(--ui-primary, #2563eb) 40%, transparent);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
  color: var(--ui-primary, #2563eb);
}

.as-sse-status-pill[data-status='error'] {
  border-color: color-mix(in srgb, var(--ui-destructive, #dc2626) 45%, transparent);
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 12%, transparent);
  color: var(--ui-destructive, #dc2626);
}

.as-sse-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: currentColor;
}

.as-sse-status-pill[data-status='streaming'] .as-sse-status-dot {
  animation: as-sse-pulse 1.4s ease-in-out infinite;
}

@keyframes as-sse-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

.as-sse-method-select {
  height: 32px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #111827);
  font-size: 13.5px;
  font-weight: 600;
  font-family: var(--font-mono, ui-monospace, monospace);
}

.as-sse-method-select:focus-visible,
.as-sse-options-toggle:focus-visible,
.as-sse-subtab:focus-visible,
.as-sse-filter-input:focus-visible {
  outline: 2px solid var(--ui-primary, #2563eb);
  outline-offset: 2px;
}

.as-sse-options {
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: 10px;
  background: var(--ui-background, #f8f9fb);
  overflow: hidden;
}

.as-sse-options-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border: none;
  background: transparent;
  color: var(--ui-foreground, #111827);
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
}

.as-sse-options-badge {
  margin-left: auto;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ui-muted, #e5e7eb);
  color: var(--ui-muted-foreground, #4b5563);
}

.as-sse-options-body {
  padding: 8px 10px 10px;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.as-sse-headers-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.as-sse-header-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.as-sse-body-textarea {
  min-height: 92px;
  max-height: 180px;
  width: 100%;
  resize: vertical;
}

.as-sse-metrics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f8f9fb);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.as-sse-metric-pill {
  padding: 1px 7px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 12.5px;
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 12%, transparent);
  color: var(--ui-destructive, #dc2626);
}

.as-sse-metric-pill[data-ok='true'] {
  background: color-mix(in srgb, var(--ui-success, #16a34a) 12%, transparent);
  color: var(--ui-success, #15803d);
}

.as-sse-metric-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--ui-foreground, #111827);
}

.as-sse-metric-label {
  color: var(--ui-muted-foreground, #64748b);
}

.as-sse-error {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--ui-destructive, #dc2626) 40%, transparent);
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 10%, transparent);
  color: var(--ui-destructive, #dc2626);
  font-size: 13.5px;
  word-break: break-word;
}

.as-sse-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.as-sse-subtabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  border-radius: 8px;
  background: var(--ui-muted, #f1f5f9);
}

.as-sse-subtab {
  border: none;
  background: transparent;
  color: var(--ui-muted-foreground, #475569);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.as-sse-subtab[data-active='true'] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #0f172a);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

.as-sse-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.as-sse-panel {
  flex: 1;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: 10px;
  padding: 8px;
  background: var(--ui-card, #ffffff);
  overflow: hidden;
}

.as-sse-filter-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 8px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f8f9fb);
}

.as-sse-filter-icon {
  color: var(--ui-muted-foreground, #64748b);
  flex-shrink: 0;
}

.as-sse-filter-input {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--ui-foreground, #111827);
  font-size: 13.5px;
  min-width: 0;
}

.as-sse-event-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-right: 2px;
}

.as-sse-event-card {
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: 8px;
  background: var(--ui-background, #f8f9fb);
  overflow: hidden;
}

.as-sse-event-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

.as-sse-event-seq {
  font-weight: 600;
  color: var(--ui-muted-foreground, #64748b);
}

.as-sse-event-type {
  padding: 1px 6px;
  border-radius: 4px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-weight: 600;
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 12%, transparent);
  color: var(--ui-primary, #2563eb);
}

.as-sse-event-meta {
  color: var(--ui-muted-foreground, #64748b);
}

.as-sse-event-copy {
  margin-left: auto;
}

.as-sse-event-data {
  margin: 0;
  padding: 6px 8px;
  font-size: 13px;
  line-height: 1.45;
  font-family: var(--font-mono, ui-monospace, monospace);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow-y: auto;
  color: var(--ui-foreground, #111827);
}

.as-sse-ai-panel {
  overflow-y: auto;
}

.as-sse-reasoning-box {
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: 8px;
  background: var(--ui-background, #f8f9fb);
}

.as-sse-reasoning-pre {
  margin: 0;
  padding: 8px 10px;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  font-size: 13.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--ui-muted-foreground, #475569);
  max-height: 180px;
  overflow-y: auto;
}

.as-sse-ai-output-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
}

.as-sse-ai-output-pre {
  margin: 0;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f8f9fb);
  font-size: 14px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--ui-foreground, #111827);
  flex: 1;
  overflow-y: auto;
}

.as-sse-headers-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.as-sse-headers-table th,
.as-sse-headers-table td {
  text-align: left;
  padding: 5px 8px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  word-break: break-all;
}

.as-sse-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px 16px;
  color: var(--ui-muted-foreground, #64748b);
  font-size: 13.5px;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .as-sse-status-pill[data-status='streaming'] .as-sse-status-dot {
    animation: none;
  }
}


/* \u2500\u2500 Step 10: GraphQL Schema Explorer \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-gql-schema-btn-active {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-gql-schema-count {
  font-size: 11.5px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 14%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-card, #ffffff);
  margin-bottom: 8px;
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f7);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-stats {
  font-size: 12px;
  font-weight: 500;
  color: var(--ui-muted-foreground, #595d66);
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-gql-paste-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-gql-paste-textarea {
  min-height: 76px;
  max-height: 150px;
  font-size: 12.5px;
}

[data-plugin-id="community.api-studio"] .as-gql-paste-actions {
  display: flex;
  justify-content: flex-end;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-empty {
  padding: 16px 12px;
  font-size: 13.5px;
  color: var(--ui-muted-foreground, #595d66);
  text-align: center;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-controls {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-search {
  display: flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-gql-search-icon {
  color: var(--ui-muted-foreground, #595d66);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #595d66);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-tab:hover {
  background: var(--ui-accent, #eceef3);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-tab.active {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-tab:focus-visible,
[data-plugin-id="community.api-studio"] .as-gql-list-item:focus-visible,
[data-plugin-id="community.api-studio"] .as-gql-type-link:focus-visible {
  outline: 2px solid var(--ui-primary, #2563eb);
  outline-offset: 1px;
}

[data-plugin-id="community.api-studio"] .as-gql-tab-count {
  font-size: 11.5px;
  opacity: 0.85;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-body {
  display: grid;
  grid-template-columns: minmax(190px, 38%) 1fr;
  min-height: 210px;
  max-height: 300px;
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
  overflow-y: auto;
  border-right: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-background, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-gql-list-empty,
[data-plugin-id="community.api-studio"] .as-gql-detail-empty {
  padding: 18px 10px;
  font-size: 13px;
  color: var(--ui-muted-foreground, #595d66);
  text-align: center;
}

[data-plugin-id="community.api-studio"] .as-gql-list-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 5px 7px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ui-foreground, #141518);
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-gql-list-item:hover {
  background: var(--ui-accent, #eceef3);
}

[data-plugin-id="community.api-studio"] .as-gql-list-item.active {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-gql-item-main {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
}

[data-plugin-id="community.api-studio"] .as-gql-item-name {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-gql-item-sig {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  color: var(--ui-muted-foreground, #595d66);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-gql-kind-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  letter-spacing: 0.02em;
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 12%, transparent);
  color: var(--ui-primary, #2563eb);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-gql-kind-badge.kind-mutation {
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 16%, transparent);
  color: var(--ui-warning, #b45309);
}

[data-plugin-id="community.api-studio"] .as-gql-kind-badge.kind-enum,
[data-plugin-id="community.api-studio"] .as-gql-kind-badge.kind-scalar {
  background: color-mix(in srgb, var(--ui-success, #16a34a) 14%, transparent);
  color: var(--ui-success, #15803d);
}

[data-plugin-id="community.api-studio"] .as-gql-deprecated-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 12%, transparent);
  color: var(--ui-destructive, #dc2626);
}

[data-plugin-id="community.api-studio"] .as-gql-explorer-detail {
  padding: 8px 10px;
  overflow-y: auto;
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-gql-detail-nav {
  margin-bottom: 6px;
}

[data-plugin-id="community.api-studio"] .as-gql-detail-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-gql-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-gql-detail-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13.5px;
  color: var(--ui-foreground, #141518);
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-gql-detail-colon {
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-gql-detail-btns {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-gql-primary-btn {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-gql-deprecation-note {
  padding: 5px 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid color-mix(in srgb, var(--ui-destructive, #dc2626) 28%, var(--ui-border, #e4e5e9));
  background: color-mix(in srgb, var(--ui-destructive, #dc2626) 7%, transparent);
  color: var(--ui-destructive, #dc2626);
  font-size: 12.5px;
}

[data-plugin-id="community.api-studio"] .as-gql-detail-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-gql-detail-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-gql-section-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-gql-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-gql-field-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-gql-field-row {
  padding: 4px 7px;
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-background, #f7f8fa);
  border: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-gql-field-sig {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 13px;
  color: var(--ui-foreground, #141518);
  word-break: break-word;
}

[data-plugin-id="community.api-studio"] .as-gql-arg-name,
[data-plugin-id="community.api-studio"] .as-gql-enum-val {
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-gql-arg-summary,
[data-plugin-id="community.api-studio"] .as-gql-default-val {
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-gql-field-desc {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-gql-type-token {
  font-family: var(--font-mono, ui-monospace, monospace);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-gql-type-link {
  border: none;
  padding: 0 2px;
  background: transparent;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: inherit;
  color: var(--ui-primary, #2563eb);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  border-radius: 3px;
}

[data-plugin-id="community.api-studio"] .as-gql-type-link:hover {
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-spin {
  animation: as-spin-keyframes 1s linear infinite;
}

@keyframes as-spin-keyframes {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id="community.api-studio"] .as-spin {
    animation: none;
  }
  [data-plugin-id="community.api-studio"] .as-gql-explorer-tab,
  [data-plugin-id="community.api-studio"] .as-gql-list-item {
    transition: none;
  }
}

/* \u2500\u2500 Step 11: Advanced WebSocket (Heartbeat, Auto-Reconnect, Saved Sessions, Search & Export) \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-icon-btn[data-ws="reconnecting"] {
  border-color: color-mix(in srgb, var(--ui-warning, #f59e0b) 55%, var(--ui-border, #d8dce3));
  color: var(--ui-warning, #b45309);
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 12%, transparent);
}

[data-plugin-id="community.api-studio"] .as-ws-saved-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-ws-select {
  height: 28px;
  min-width: 0;
  flex: 1;
  padding: 0 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #d8dce3);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-ws-select--compact {
  flex: 0 1 auto;
  height: 26px;
  max-width: 170px;
}

[data-plugin-id="community.api-studio"] .as-ws-select:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

[data-plugin-id="community.api-studio"] .as-ws-save-panel {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 7px 9px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #d8dce3);
  background: var(--ui-muted, #f7f8fa);
}

[data-plugin-id="community.api-studio"] .as-ws-telemetry {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-ws-metric-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--ui-border, #d8dce3);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #595d66);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

[data-plugin-id="community.api-studio"] .as-ws-rtt-badge {
  padding-left: 4px;
  border-left: 1px solid var(--ui-border, #d8dce3);
  color: var(--ui-success, #15803d);
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-ws-policy-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--ui-border, #e2e5ec);
}

[data-plugin-id="community.api-studio"] .as-ws-policy-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-ws-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ui-foreground, #141518);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-ws-policy-controls {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-ws-num-field {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #595d66);
}

[data-plugin-id="community.api-studio"] .as-ws-num-input {
  width: 74px;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #d8dce3);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}

[data-plugin-id="community.api-studio"] .as-ws-num-input--sm {
  width: 52px;
}

[data-plugin-id="community.api-studio"] .as-ws-num-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

[data-plugin-id="community.api-studio"] .as-ws-search-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #d8dce3);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-ws-search-row:focus-within {
  outline: 2px solid var(--ui-ring, var(--ui-primary, #2563eb));
  outline-offset: 1px;
}

[data-plugin-id="community.api-studio"] .as-ws-search-icon {
  color: var(--ui-muted-foreground, #595d66);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-ws-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 13px;
}

[data-plugin-id="community.api-studio"] .as-ws-search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #595d66);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-ws-search-clear:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] :is(
  .as-ws-select,
  .as-ws-num-input,
  .as-ws-search-clear
):focus-visible {
  outline: 2px solid var(--ui-ring, var(--ui-primary, #2563eb));
  outline-offset: 1px;
}

.as-param-section-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 2px;
}

.as-param-section-count {
  font-size: 11px;
  font-weight: 600;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--bg-tertiary);
  color: var(--text-muted);
}

.as-path-param-key {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 150px;
  max-width: 220px;
  height: 28px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--border-color);
  background: var(--bg-tertiary);
  color: var(--text-primary);
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.as-path-param-key-compact {
  min-width: 96px;
  max-width: 140px;
  padding: 0 8px;
  font-size: 12px;
}

.as-path-param-req {
  color: var(--danger-color, #ef4444);
  font-weight: 700;
}

/* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
   Sprint 1 Apifox Parity Styles (P1-01 ~ P1-05, P2-01)
   Strictly scoped under [data-plugin-id="community.api-studio"]
   \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */

/* \u2500\u2500 P1-01: Slim TopBar Quick Search & Env Capsule \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-topbar-search-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 8px;
  margin-left: 4px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f8);
  color: var(--ui-muted-foreground, #64748b);
  font-size: 12px;
  cursor: pointer;
  transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-topbar-search-pill:hover {
  border-color: var(--ui-primary, #2563eb);
  color: var(--ui-foreground, #141518);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-kbd-hint {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 17px;
  padding: 0 4px;
  border-radius: 3px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #64748b);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
}

[data-plugin-id="community.api-studio"] .as-env-capsule {
  display: inline-flex;
  align-items: center;
  height: 28px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-env-lock-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 100%;
  border: none;
  border-right: 1px solid var(--ui-border, #e4e5e9);
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-env-lock-btn:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-env-lock-btn[data-active="true"] {
  color: #16a34a;
}

[data-plugin-id="community.api-studio"] .as-env-select-inline {
  border: none;
  border-radius: 0;
  height: 100%;
  background: transparent;
}

/* \u2500\u2500 P1-01: Per-Tab Sub-Mode Switcher (\u8C03\u8BD5 | \u6587\u6863\u9884\u89C8 | Mock) & BottomBar \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-tab-close-btn {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  opacity: 0.65;
}

[data-plugin-id="community.api-studio"] .as-tab-close-btn:hover {
  opacity: 1;
}

[data-plugin-id="community.api-studio"] .as-submode-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 34px;
  padding: 0 12px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-submode-tabs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 100%;
}

[data-plugin-id="community.api-studio"] .as-submode-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 100%;
  padding: 0 10px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-submode-btn:hover {
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-submode-btn[data-active="true"] {
  color: var(--ui-primary, #2563eb);
  border-bottom-color: var(--ui-primary, #2563eb);
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-submode-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-bottombar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 28px;
  padding: 0 10px;
  border-top: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #64748b);
  font-size: 11.5px;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-bottombar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

[data-plugin-id="community.api-studio"] .as-bottom-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 6px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  font-size: 11.5px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-bottom-btn:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-bottom-btn[data-mock="running"] {
  color: #16a34a;
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-bottom-mode-switch {
  display: inline-flex;
  align-items: center;
  padding: 1px;
  border-radius: 5px;
  background: var(--ui-muted, #f4f5f8);
  border: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-bottom-mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 19px;
  padding: 0 7px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-bottom-mode-btn[data-active="true"] {
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}

[data-plugin-id="community.api-studio"] .as-endpoint-mock {
  flex: 1;
  overflow: auto;
  padding: 16px;
}

[data-plugin-id="community.api-studio"] .as-endpoint-mock-card {
  max-width: 820px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-endpoint-mock-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

[data-plugin-id="community.api-studio"] .as-endpoint-mock-hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--ui-muted-foreground, #64748b);
}

[data-plugin-id="community.api-studio"] .as-endpoint-mock-url-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f8);
}

[data-plugin-id="community.api-studio"] .as-endpoint-mock-url {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

/* \u2500\u2500 P1-02: Unified Capsule Address Bar \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-url-capsule {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  height: 34px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  transition: border-color 120ms ease, box-shadow 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-url-capsule:focus-within {
  border-color: var(--ui-primary, #2563eb);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ui-primary, #2563eb) 16%, transparent);
}

[data-plugin-id="community.api-studio"] .as-capsule-method {
  height: 100%;
  padding: 0 8px 0 10px;
  border: none;
  background: transparent;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  outline: none;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="GET"] { color: #16a34a; }
[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="POST"] { color: #d97706; }
[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="PUT"] { color: #2563eb; }
[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="PATCH"] { color: #7c3aed; }
[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="DELETE"] { color: #dc2626; }
[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="HEAD"],
[data-plugin-id="community.api-studio"] .as-capsule-method[data-method="OPTIONS"] { color: #64748b; }

[data-plugin-id="community.api-studio"] .as-capsule-sep {
  width: 1px;
  height: 18px;
  background: var(--ui-border, #e4e5e9);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-baseurl-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  height: 100%;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-baseurl-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  max-width: 230px;
  margin-left: 6px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f8);
  color: var(--ui-muted-foreground, #64748b);
  font-size: 11.5px;
  cursor: pointer;
  transition: border-color 120ms ease, color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-baseurl-chip:hover {
  border-color: var(--ui-primary, #2563eb);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-baseurl-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

[data-plugin-id="community.api-studio"] .as-baseurl-bind-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin-left: 4px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-baseurl-bind-btn:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-baseurl-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 40;
  min-width: 260px;
  max-width: 340px;
  padding: 6px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

[data-plugin-id="community.api-studio"] .as-baseurl-popover-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-muted-foreground, #64748b);
  padding: 2px 6px 4px;
}

[data-plugin-id="community.api-studio"] .as-baseurl-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-baseurl-option:hover,
[data-plugin-id="community.api-studio"] .as-baseurl-option[data-active="true"] {
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-baseurl-option-label {
  font-size: 11.5px;
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-baseurl-option-url {
  font-size: 11px;
  color: var(--ui-muted-foreground, #64748b);
  word-break: break-all;
}

[data-plugin-id="community.api-studio"] .as-baseurl-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  font-size: 12px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-baseurl-action:hover {
  background: var(--ui-accent, #e9ebef);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-capsule-input {
  flex: 1;
  min-width: 80px;
  height: 100%;
  padding: 0 10px;
  border: none;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 12.5px;
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-split-send {
  position: relative;
  display: inline-flex;
  align-items: stretch;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-split-send-main {
  border-top-right-radius: 0 !important;
  border-bottom-right-radius: 0 !important;
}

[data-plugin-id="community.api-studio"] .as-split-send-caret {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  border: 1px solid var(--ui-primary, #2563eb);
  border-left: 1px solid color-mix(in srgb, #ffffff 25%, transparent);
  border-radius: 0 var(--radius-sm, 6px) var(--radius-sm, 6px) 0;
  background: var(--ui-primary, #2563eb);
  color: var(--ui-primary-foreground, #ffffff);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-split-send-caret:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* \u2500\u2500 P1-03: Borderless 4-Column ParamGrid + Dynamic Value Wand \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-param-grid-wrap {
  width: 100%;
  overflow: visible;
  border: 1px solid var(--ui-border, #e4e5e9);
  border-radius: var(--radius-sm, 6px);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-param-grid {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 12px;
}

[data-plugin-id="community.api-studio"] .as-param-grid thead th {
  height: 28px;
  padding: 0 8px;
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-muted-foreground, #64748b);
  background: var(--ui-muted, #f4f5f8);
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-pg-col-check { width: 28px; text-align: center !important; }
[data-plugin-id="community.api-studio"] .as-pg-col-key { width: 26%; }
[data-plugin-id="community.api-studio"] .as-pg-col-val { width: 32%; }
[data-plugin-id="community.api-studio"] .as-pg-col-type { width: 92px; }
[data-plugin-id="community.api-studio"] .as-pg-col-desc { width: auto; }
[data-plugin-id="community.api-studio"] .as-pg-col-act { width: 30px; text-align: center !important; }

[data-plugin-id="community.api-studio"] .as-pg-row {
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-pg-row:last-child {
  border-bottom: none;
}

[data-plugin-id="community.api-studio"] .as-pg-row[data-disabled="true"] {
  opacity: 0.5;
}

[data-plugin-id="community.api-studio"] .as-pg-ghost-row {
  background: color-mix(in srgb, var(--ui-muted, #f4f5f8) 45%, transparent);
}

[data-plugin-id="community.api-studio"] .as-pg-cell {
  height: 30px;
  padding: 0 4px;
  border-right: 1px solid color-mix(in srgb, var(--ui-border, #e4e5e9) 60%, transparent);
  vertical-align: middle;
}

[data-plugin-id="community.api-studio"] .as-pg-cell:last-child {
  border-right: none;
}

[data-plugin-id="community.api-studio"] .as-pg-checkbox {
  margin: 0;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-pg-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-pg-ghost-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  border: 1px dashed var(--ui-muted-foreground, #64748b);
}

[data-plugin-id="community.api-studio"] .as-pg-path-key {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px;
  color: var(--ui-foreground, #141518);
  font-weight: 500;
}

[data-plugin-id="community.api-studio"] .as-pg-input {
  width: 100%;
  height: 26px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 12px;
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-pg-input:focus {
  border-color: var(--ui-primary, #2563eb);
  background: var(--ui-card, #ffffff);
}

[data-plugin-id="community.api-studio"] .as-pg-select {
  width: 100%;
  height: 24px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  cursor: pointer;
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-pg-select:focus {
  border-color: var(--ui-primary, #2563eb);
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-pg-ghost-type {
  padding: 0 6px;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  color: var(--ui-muted-foreground, #64748b);
  opacity: 0.6;
}

[data-plugin-id="community.api-studio"] .as-pg-val-wrap {
  position: relative;
  display: flex;
  align-items: center;
  gap: 2px;
}

[data-plugin-id="community.api-studio"] .as-pg-wand-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  cursor: pointer;
  flex-shrink: 0;
  opacity: 0.65;
}

[data-plugin-id="community.api-studio"] .as-pg-row:hover .as-pg-wand-btn,
[data-plugin-id="community.api-studio"] .as-pg-wand-btn[data-active="true"] {
  opacity: 1;
}

[data-plugin-id="community.api-studio"] .as-pg-wand-btn:hover,
[data-plugin-id="community.api-studio"] .as-pg-wand-btn[data-active="true"] {
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 12%, transparent);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-pg-del-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-muted-foreground, #64748b);
  cursor: pointer;
  opacity: 0.45;
}

[data-plugin-id="community.api-studio"] .as-pg-row:hover .as-pg-del-btn {
  opacity: 1;
}

[data-plugin-id="community.api-studio"] .as-pg-del-btn:hover {
  color: #dc2626;
  background: color-mix(in srgb, #dc2626 10%, transparent);
}

[data-plugin-id="community.api-studio"] .as-wand-popover {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 45;
  width: 240px;
  max-height: 260px;
  overflow-y: auto;
  padding: 6px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
}

[data-plugin-id="community.api-studio"] .as-wand-group-title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ui-muted-foreground, #64748b);
  padding: 4px 6px 2px;
}

[data-plugin-id="community.api-studio"] .as-wand-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

[data-plugin-id="community.api-studio"] .as-wand-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 5px 6px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 11.5px;
  cursor: pointer;
  text-align: left;
}

[data-plugin-id="community.api-studio"] .as-wand-item:hover {
  background: var(--ui-accent, #e9ebef);
}

[data-plugin-id="community.api-studio"] .as-wand-token {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-wand-hint {
  font-size: 10.5px;
  color: var(--ui-muted-foreground, #64748b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 90px;
}

[data-plugin-id="community.api-studio"] .as-wand-empty {
  padding: 6px;
  font-size: 11.5px;
  color: var(--ui-muted-foreground, #64748b);
}

/* \u2500\u2500 P1-04: Sidebar Plain-Text Short Methods, Filter Popover & Compact + Menu \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-method-text {
  display: inline-block;
  min-width: 30px;
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: -0.02em;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-method-text[data-method="GET"] { color: #16a34a; }
[data-plugin-id="community.api-studio"] .as-method-text[data-method="POST"] { color: #d97706; }
[data-plugin-id="community.api-studio"] .as-method-text[data-method="PUT"] { color: #2563eb; }
[data-plugin-id="community.api-studio"] .as-method-text[data-method="PATCH"] { color: #7c3aed; }
[data-plugin-id="community.api-studio"] .as-method-text[data-method="DELETE"] { color: #dc2626; }
[data-plugin-id="community.api-studio"] .as-method-text[data-method="HEAD"],
[data-plugin-id="community.api-studio"] .as-method-text[data-method="OPTIONS"] { color: #64748b; }

[data-plugin-id="community.api-studio"] .as-tree-row[data-deprecated="true"] .as-tree-label,
[data-plugin-id="community.api-studio"] .as-tree-row[data-deprecated="true"] .as-method-text {
  text-decoration: line-through;
  color: var(--ui-muted-foreground, #64748b);
  opacity: 0.7;
}

[data-plugin-id="community.api-studio"] .as-tree-count {
  font-size: 10.5px;
  color: var(--ui-muted-foreground, #64748b);
  margin-left: auto;
  padding-right: 4px;
  font-variant-numeric: tabular-nums;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-wrap:focus-within {
  border-color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-icon {
  color: var(--ui-muted-foreground, #64748b);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-sidebar-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 12px;
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-sidebar-tool-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-muted-foreground, #64748b);
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-sidebar-tool-btn:hover,
[data-plugin-id="community.api-studio"] .as-sidebar-tool-btn[data-active="true"] {
  border-color: var(--ui-primary, #2563eb);
  color: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-filter-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ui-primary, #2563eb);
}

[data-plugin-id="community.api-studio"] .as-sidebar-create-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm, 6px);
  border: none;
  background: var(--ui-primary, #2563eb);
  color: var(--ui-primary-foreground, #ffffff);
  cursor: pointer;
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-sidebar-create-btn:hover {
  opacity: 0.9;
}

[data-plugin-id="community.api-studio"] .as-filter-popover {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 40;
  width: 224px;
  padding: 8px;
  border-radius: var(--radius-md, 8px);
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

[data-plugin-id="community.api-studio"] .as-filter-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-filter-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-muted-foreground, #64748b);
}

[data-plugin-id="community.api-studio"] .as-filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

[data-plugin-id="community.api-studio"] .as-filter-pill {
  height: 22px;
  padding: 0 7px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: transparent;
  color: var(--ui-foreground, #141518);
  font-size: 11px;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-filter-pill[data-active="true"] {
  border-color: var(--ui-primary, #2563eb);
  background: color-mix(in srgb, var(--ui-primary, #2563eb) 12%, transparent);
  color: var(--ui-primary, #2563eb);
  font-weight: 600;
}

[data-plugin-id="community.api-studio"] .as-filter-reset-btn {
  align-self: flex-end;
  border: none;
  background: transparent;
  color: var(--ui-primary, #2563eb);
  font-size: 11.5px;
  cursor: pointer;
  padding: 2px 4px;
}

[data-plugin-id="community.api-studio"] .as-dropdown-sep {
  height: 1px;
  margin: 3px 0;
  background: var(--ui-border, #e4e5e9);
}

[data-plugin-id="community.api-studio"] .as-sidebar-inline-prompt {
  padding: 0 8px 6px;
}

[data-plugin-id="community.api-studio"] .as-sidebar-inline-prompt input {
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-sm, 6px);
  border: 1px solid var(--ui-primary, #2563eb);
  background: var(--ui-card, #ffffff);
}

/* \u2500\u2500 P1-05: Draggable Splitter & Response Header Validation Bar \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-split-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

[data-plugin-id="community.api-studio"] .as-split-handle {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: var(--ui-border, #e4e5e9);
  transition: background-color 120ms ease;
}

[data-plugin-id="community.api-studio"] .as-split-handle[data-dir="vertical"] {
  height: 5px;
  width: 100%;
  cursor: row-resize;
}

[data-plugin-id="community.api-studio"] .as-split-handle[data-dir="horizontal"] {
  width: 5px;
  height: 100%;
  cursor: col-resize;
}

[data-plugin-id="community.api-studio"] .as-split-handle:hover,
[data-plugin-id="community.api-studio"] .as-split-handle:focus-visible {
  background: var(--ui-primary, #2563eb);
  outline: none;
}

[data-plugin-id="community.api-studio"] .as-split-grip {
  border-radius: 999px;
  background: var(--ui-muted-foreground, #64748b);
  opacity: 0.45;
}

[data-plugin-id="community.api-studio"] .as-split-handle[data-dir="vertical"] .as-split-grip {
  width: 32px;
  height: 2px;
}

[data-plugin-id="community.api-studio"] .as-split-handle[data-dir="horizontal"] .as-split-grip {
  width: 2px;
  height: 32px;
}

[data-plugin-id="community.api-studio"] .as-resp-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 32px;
  padding: 0 12px;
  border-bottom: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f8);
  flex-shrink: 0;
}

[data-plugin-id="community.api-studio"] .as-resp-header-left,
[data-plugin-id="community.api-studio"] .as-resp-header-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

[data-plugin-id="community.api-studio"] .as-resp-header-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-foreground, #141518);
}

[data-plugin-id="community.api-studio"] .as-resp-validate-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ui-muted-foreground, #64748b);
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-resp-status-select {
  height: 22px;
  max-width: 170px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-card, #ffffff);
  color: var(--ui-foreground, #141518);
  font-size: 11.5px;
}

/* \u2500\u2500 P2-01: Actual Request Inspector Tab \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-actual-req {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

[data-plugin-id="community.api-studio"] .as-actual-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

[data-plugin-id="community.api-studio"] .as-actual-section-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ui-muted-foreground, #64748b);
}

[data-plugin-id="community.api-studio"] .as-actual-url-line {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid var(--ui-border, #e4e5e9);
  background: var(--ui-muted, #f4f5f8);
}

[data-plugin-id="community.api-studio"] .as-actual-url-code {
  font-size: 12px;
  word-break: break-all;
}

[data-plugin-id="community.api-studio"] .as-actual-truncated-badge {
  color: #d97706;
  font-weight: 500;
}

/* \u2500\u2500 Sprint 1 A11y Polish (:focus-visible, tab button split, reduced motion) \u2500\u2500 */

[data-plugin-id="community.api-studio"] .as-req-tab-select {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
}

[data-plugin-id="community.api-studio"] .as-req-tab-select:focus-visible,
[data-plugin-id="community.api-studio"] .as-tab-close-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-submode-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-bottom-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-bottom-mode-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-baseurl-chip:focus-visible,
[data-plugin-id="community.api-studio"] .as-baseurl-bind-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-pg-wand-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-pg-del-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-sidebar-tool-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-sidebar-create-btn:focus-visible,
[data-plugin-id="community.api-studio"] .as-split-send-caret:focus-visible,
[data-plugin-id="community.api-studio"] .as-filter-pill:focus-visible,
[data-plugin-id="community.api-studio"] .as-topbar-search-pill:focus-visible {
  outline: 2px solid var(--ui-primary, #2563eb);
  outline-offset: 1px;
}

@media (prefers-reduced-motion: reduce) {
  [data-plugin-id="community.api-studio"] .as-topbar-search-pill,
  [data-plugin-id="community.api-studio"] .as-submode-btn,
  [data-plugin-id="community.api-studio"] .as-url-capsule,
  [data-plugin-id="community.api-studio"] .as-baseurl-chip,
  [data-plugin-id="community.api-studio"] .as-split-handle {
    transition: none;
  }
}


/* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
   Sprint 2: Cookie Jar, Pre-Request, Settings, JsonTreeViewer & Doc/Try-It Polish
   \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */

/* \u2500\u2500 Code-Grade Response Viewer (JsonTreeViewer, P2-05) \u2500\u2500 */
.as-scope .as-jtv-root {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-card);
  overflow: hidden;
  min-height: 160px;
}

.as-scope .as-jtv-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-muted);
}

.as-scope .as-jtv-toolbar-left,
.as-scope .as-jtv-toolbar-right {
  display: flex;
  align-items: center;
  gap: 4px;
}

.as-scope .as-jtv-mode-group {
  display: inline-flex;
  border: 1px solid var(--ui-border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--ui-background);
}

.as-scope .as-jtv-btn {
  border: 0;
  background: transparent;
  color: var(--ui-muted-foreground);
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  cursor: pointer;
}

.as-scope .as-jtv-btn[data-active='true'] {
  background: var(--ui-primary);
  color: var(--ui-primary-foreground);
}

.as-scope .as-jtv-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  padding: 0 5px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--ui-muted-foreground);
  font-size: 11px;
  cursor: pointer;
}

.as-scope .as-jtv-icon-btn:hover:not(:disabled),
.as-scope .as-jtv-icon-btn[data-active='true'] {
  background: var(--ui-background);
  border-color: var(--ui-border);
  color: var(--ui-foreground);
}

.as-scope .as-jtv-icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.as-scope .as-jtv-extract-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--ui-border);
  border-radius: 5px;
  background: var(--ui-background);
  color: var(--ui-primary);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.as-scope .as-jtv-extract-btn:hover {
  border-color: var(--ui-primary);
  background: color-mix(in srgb, var(--ui-primary) 8%, var(--ui-background));
}

.as-scope .as-jtv-searchbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--ui-border);
  background: var(--ui-background);
}

.as-scope .as-jtv-search-icon {
  color: var(--ui-muted-foreground);
  flex-shrink: 0;
}

.as-scope .as-jtv-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ui-foreground);
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.as-scope .as-jtv-match-count {
  font-size: 11px;
  color: var(--ui-muted-foreground);
}

.as-scope .as-jtv-scroll {
  overflow: auto;
  max-height: 380px;
  padding: 6px 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
}

.as-scope .as-jtv-line {
  display: flex;
  align-items: baseline;
  padding: 0 10px 0 0;
  white-space: pre;
}

.as-scope .as-jtv-line:hover {
  background: color-mix(in srgb, var(--ui-muted) 55%, transparent);
}

.as-scope .as-jtv-line[data-active-match='true'] {
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 20%, transparent);
}

.as-scope .as-jtv-lineno {
  width: 38px;
  flex-shrink: 0;
  text-align: right;
  padding-right: 8px;
  color: var(--ui-muted-foreground);
  opacity: 0.65;
  user-select: none;
  font-size: 11px;
}

.as-scope .as-jtv-fold-col {
  width: 16px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.as-scope .as-jtv-fold-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ui-muted-foreground);
  cursor: pointer;
}

.as-scope .as-jtv-fold-btn:hover {
  background: var(--ui-muted);
  color: var(--ui-foreground);
}

.as-scope .as-jtv-code {
  flex: 1;
  min-width: 0;
}

.as-scope .as-jtv-key {
  color: var(--ui-primary, #2563eb);
}

.as-scope .as-jtv-val-string {
  color: var(--ui-success, #16a34a);
}

.as-scope .as-jtv-val-number {
  color: var(--ui-warning, #d97706);
}

.as-scope .as-jtv-val-boolean,
.as-scope .as-jtv-val-null {
  color: var(--ui-destructive, #dc2626);
  font-weight: 500;
}

.as-scope .as-jtv-punct {
  color: var(--ui-muted-foreground);
}

.as-scope .as-jtv-mark {
  background: color-mix(in srgb, var(--ui-warning, #f59e0b) 42%, transparent);
  color: inherit;
  border-radius: 2px;
  padding: 0 1px;
}

/* \u2500\u2500 Cookie Manager & Jar Preview (P2-02) \u2500\u2500 */
.as-scope .as-cookie-count-pill {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--ui-muted);
  color: var(--ui-muted-foreground);
}

.as-scope .as-cookie-add-form {
  display: grid;
  grid-template-columns: 1.2fr 0.7fr 1fr 1.2fr auto auto auto;
  gap: 6px;
  align-items: center;
}

.as-scope .as-cookie-flag-chk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--ui-muted-foreground);
  white-space: nowrap;
  cursor: pointer;
}

.as-scope .as-cookie-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 360px;
  overflow: auto;
}

.as-scope .as-cookie-domain-group {
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--ui-card);
}

.as-scope .as-cookie-domain-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: var(--ui-muted);
  border-bottom: 1px solid var(--ui-border);
  font-size: 12px;
  font-weight: 600;
}

.as-scope .as-cookie-list {
  display: flex;
  flex-direction: column;
}

.as-scope .as-cookie-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--ui-border) 60%, transparent);
}

.as-scope .as-cookie-row:last-child {
  border-bottom: 0;
}

.as-scope .as-cookie-row[data-enabled='false'] {
  opacity: 0.55;
}

.as-scope .as-cookie-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.as-scope .as-cookie-top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.as-scope .as-cookie-name {
  font-weight: 600;
  font-size: 12px;
  color: var(--ui-foreground);
}

.as-scope .as-cookie-path {
  font-size: 11px;
  color: var(--ui-muted-foreground);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.as-scope .as-cookie-badge {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--ui-muted);
  color: var(--ui-muted-foreground);
  border: 1px solid var(--ui-border);
}

.as-scope .as-cookie-val-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
}

.as-scope .as-cookie-exp {
  font-size: 11px;
  color: var(--ui-muted-foreground);
}

.as-scope .as-cookie-actions {
  display: flex;
  align-items: center;
  gap: 3px;
}

.as-scope .as-jar-preview-card {
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  padding: 10px 12px;
  background: color-mix(in srgb, var(--ui-muted) 35%, var(--ui-card));
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.as-scope .as-jar-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 500;
}

.as-scope .as-jar-preview-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.as-scope .as-jar-preview-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  padding: 3px 6px;
  border-radius: 5px;
  background: var(--ui-background);
}

/* \u2500\u2500 Pre-Request Pipeline (P2-03) \u2500\u2500 */
.as-scope .as-prereq-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.as-scope .as-prereq-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.as-scope .as-prereq-card {
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-card);
  overflow: hidden;
}

.as-scope .as-prereq-card[data-enabled='false'] {
  opacity: 0.55;
}

.as-scope .as-prereq-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: var(--ui-muted);
  border-bottom: 1px solid var(--ui-border);
  font-size: 12px;
}

.as-scope .as-prereq-index {
  font-size: 11px;
  color: var(--ui-muted-foreground);
  font-weight: 600;
}

.as-scope .as-prereq-type-label {
  font-weight: 600;
  color: var(--ui-foreground);
}

.as-scope .as-prereq-card-body {
  padding: 8px 10px;
}

.as-scope .as-prereq-setvar-grid {
  display: grid;
  grid-template-columns: 1fr 1.5fr auto;
  gap: 8px;
  align-items: center;
}

.as-scope .as-prereq-log-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.as-scope .as-prereq-log-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid var(--ui-border);
  background: var(--ui-card);
  font-size: 12px;
}

.as-scope .as-prereq-log-row[data-ok='true'] .as-prereq-log-status {
  color: var(--ui-success, #16a34a);
  font-weight: 700;
}

.as-scope .as-prereq-log-row[data-ok='false'] .as-prereq-log-status {
  color: var(--ui-destructive, #dc2626);
  font-weight: 700;
}

.as-scope .as-prereq-log-summary {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.as-scope .as-prereq-log-ms {
  font-size: 11px;
  color: var(--ui-muted-foreground);
}

/* \u2500\u2500 Per-Request Settings (P2-04) \u2500\u2500 */
.as-scope .as-settings-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 680px;
}

.as-scope .as-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  border: 1px solid var(--ui-border);
  border-radius: 8px;
  background: var(--ui-card);
}

.as-scope .as-settings-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.as-scope .as-settings-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ui-foreground);
}

.as-scope .as-settings-desc {
  font-size: 11.5px;
  color: var(--ui-muted-foreground);
}

.as-scope .as-settings-ssl-note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--ui-primary) 7%, var(--ui-card));
  border: 1px solid color-mix(in srgb, var(--ui-primary) 22%, var(--ui-border));
  font-size: 12px;
  color: var(--ui-muted-foreground);
}

/* \u2500\u2500 DocView Flat Response Rows & TryIt Compact Chips (P2-06) \u2500\u2500 */
.as-scope .as-doc-flat-fields {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--ui-border);
  margin-bottom: 8px;
}

.as-scope .as-doc-flat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--ui-border) 55%, transparent);
  font-size: 12.5px;
}

.as-scope .as-doc-flat-row:last-child {
  border-bottom: 0;
}

.as-scope .as-doc-flat-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.as-scope .as-doc-flat-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 600;
  color: var(--ui-foreground);
}

.as-scope .as-doc-flat-type {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  color: var(--ui-muted-foreground);
}

.as-scope .as-doc-flat-desc {
  font-size: 12px;
  color: var(--ui-muted-foreground);
}

.as-scope .as-doc-flat-req {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  color: var(--ui-warning, #d97706);
}

.as-scope .as-tryit-chip-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 6px 0 2px;
}

.as-scope .as-tryit-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border: 1px dashed var(--ui-border);
  border-radius: 999px;
  background: var(--ui-background);
  color: var(--ui-muted-foreground);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.as-scope .as-tryit-chip:hover {
  border-style: solid;
  border-color: var(--ui-primary);
  color: var(--ui-primary);
  background: color-mix(in srgb, var(--ui-primary) 7%, var(--ui-background));
}

.as-scope .as-jtv-btn:focus-visible,
.as-scope .as-jtv-icon-btn:focus-visible,
.as-scope .as-jtv-extract-btn:focus-visible,
.as-scope .as-jtv-fold-btn:focus-visible,
.as-scope .as-tryit-chip:focus-visible {
  outline: 2px solid var(--ui-primary, #2563eb);
  outline-offset: 1px;
}
`;

// examples/plugins/api-studio/src/client/index.tsx
import { jsx as jsx17, jsxs as jsxs17 } from "react/jsx-runtime";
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
    styleEl.textContent = styles_default;
    document.head.appendChild(styleEl);
  } else {
    styleEl.textContent = styles_default;
  }
  return () => {
    const existing = document.head.querySelector(selector);
    if (existing) existing.remove();
  };
}
function activate(sdk) {
  cleanupStyles = injectStyles();
  const storeController = createApiStudioStore(sdk);
  activeStore = storeController;
  const { actions, useStore } = storeController;
  const ui = {
    Button: sdk.ui.components.Button,
    Badge: sdk.ui.components.Badge,
    Input: sdk.ui.components.Input,
    Switch: sdk.ui.components.Switch,
    CodeViewer: sdk.ui.components.CodeViewer,
    SchemaViewer: sdk.ui.components.SchemaViewer
  };
  const openStudioSurface = () => {
    sdk.ui.openSurface({
      surfaceId: "api-studio",
      resourceKey: "api-studio",
      title: "API Studio"
    });
  };
  function MockStatusSlot({ projectId }) {
    const store = useStore(projectId);
    const t = createTranslator(store.locale);
    if (store.mock.running) {
      const runningTitle = t("mockStatusTooltip").replace("{url}", store.mock.baseUrl ?? "").replace("{count}", String(store.mock.routeCount));
      return /* @__PURE__ */ jsxs17(
        "button",
        {
          type: "button",
          className: "as-scope as-status-pill",
          "data-running": "true",
          onClick: openStudioSurface,
          title: runningTitle,
          children: [
            /* @__PURE__ */ jsx17("span", { className: "as-mock-dot", "aria-hidden": "true" }),
            /* @__PURE__ */ jsxs17("span", { children: [
              "API \xB7 Mock :",
              store.mock.port
            ] })
          ]
        }
      );
    }
    return /* @__PURE__ */ jsxs17(
      "button",
      {
        type: "button",
        className: "as-scope as-status-pill",
        "data-running": "false",
        onClick: openStudioSurface,
        title: t("openStudioTooltip"),
        children: [
          /* @__PURE__ */ jsx17(Webhook, { size: 11, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx17("span", { children: t("appTitle") })
        ]
      }
    );
  }
  function ApiStudioSurface({ projectId }) {
    const store = useStore(projectId);
    const t = createTranslator(store.locale);
    const [focusSearchSeq, setFocusSearchSeq] = useState17(0);
    const splitContainerRef = useRef14(null);
    const dragCleanupRef = useRef14(null);
    const tabBtnRefs = useRef14({});
    const subModeRefs = useRef14({});
    useEffect15(() => {
      return () => {
        dragCleanupRef.current?.();
      };
    }, []);
    const activeTab = store.tabs.find((tab) => tab.tabId === store.activeTabId) ?? store.tabs[0];
    const triggerFocusSearch = useCallback2(() => {
      if (store.sidebarCollapsed) {
        actions.toggleSidebar();
      }
      setFocusSearchSeq((seq2) => seq2 + 1);
    }, [store.sidebarCollapsed]);
    const handleRootKeyDown = useCallback2(
      (e) => {
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
          e.preventDefault();
          e.stopPropagation();
          triggerFocusSearch();
        }
      },
      [triggerFocusSearch]
    );
    const handleSplitterPointerDown = useCallback2(
      (e) => {
        const container = splitContainerRef.current;
        if (!container) return;
        e.preventDefault();
        const rect = container.getBoundingClientRect();
        const isHorizontal = store.splitDirection === "horizontal";
        const onMove = (ev) => {
          if (isHorizontal) {
            if (rect.width <= 0) return;
            actions.setSplitRatio((ev.clientX - rect.left) / rect.width);
          } else {
            if (rect.height <= 0) return;
            actions.setSplitRatio((ev.clientY - rect.top) / rect.height);
          }
        };
        const cleanup = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", cleanup);
          window.removeEventListener("pointercancel", cleanup);
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
          if (dragCleanupRef.current === cleanup) {
            dragCleanupRef.current = null;
          }
        };
        dragCleanupRef.current?.();
        dragCleanupRef.current = cleanup;
        document.body.style.cursor = isHorizontal ? "col-resize" : "row-resize";
        document.body.style.userSelect = "none";
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", cleanup);
        window.addEventListener("pointercancel", cleanup);
      },
      [store.splitDirection]
    );
    const handleSplitterKeyDown = useCallback2(
      (e) => {
        const isHorizontal = store.splitDirection === "horizontal";
        if (isHorizontal && e.key === "ArrowLeft" || !isHorizontal && e.key === "ArrowUp") {
          e.preventDefault();
          actions.setSplitRatio(store.splitRatio - 0.05);
        } else if (isHorizontal && e.key === "ArrowRight" || !isHorizontal && e.key === "ArrowDown") {
          e.preventDefault();
          actions.setSplitRatio(store.splitRatio + 0.05);
        } else if (e.key === "Home") {
          e.preventDefault();
          actions.setSplitRatio(0.5);
        }
      },
      [store.splitDirection, store.splitRatio]
    );
    if (!activeTab) {
      return /* @__PURE__ */ jsxs17("div", { className: "as-scope as-root", tabIndex: -1, onKeyDown: handleRootKeyDown, children: [
        /* @__PURE__ */ jsx17(
          TopBar,
          {
            store,
            actions,
            sdk,
            t,
            onFocusSearch: triggerFocusSearch
          }
        ),
        /* @__PURE__ */ jsx17("div", { className: "as-empty", style: { flex: 1 }, children: /* @__PURE__ */ jsxs17(ui.Button, { size: "sm", onClick: () => actions.openScratchTab(), children: [
          "+ ",
          t("newBtn")
        ] }) }),
        /* @__PURE__ */ jsx17(BottomBar, { store, activeTab: void 0, actions, sdk, t })
      ] });
    }
    const subViewTabs = [
      { id: "debug", label: t("subViewDebug"), icon: /* @__PURE__ */ jsx17(Play, { size: 12, "aria-hidden": "true" }) },
      { id: "doc", label: t("subViewDoc"), icon: /* @__PURE__ */ jsx17(BookOpen, { size: 12, "aria-hidden": "true" }) },
      { id: "mock", label: t("subViewMock"), icon: /* @__PURE__ */ jsx17(Radio, { size: 12, "aria-hidden": "true" }) }
    ];
    const firstPanePct = `${(store.splitRatio * 100).toFixed(2)}%`;
    const secondPanePct = `${((1 - store.splitRatio) * 100).toFixed(2)}%`;
    return /* @__PURE__ */ jsxs17("div", { className: "as-scope as-root", tabIndex: -1, onKeyDown: handleRootKeyDown, children: [
      /* @__PURE__ */ jsx17(
        TopBar,
        {
          store,
          actions,
          sdk,
          t,
          onFocusSearch: triggerFocusSearch
        }
      ),
      store.error && /* @__PURE__ */ jsx17("div", { className: "as-diag-banner", role: "alert", children: /* @__PURE__ */ jsx17("span", { children: store.error }) }),
      /* @__PURE__ */ jsxs17("div", { className: "as-body", children: [
        /* @__PURE__ */ jsx17(
          Sidebar,
          {
            store,
            actions,
            ui,
            t,
            focusSearchSeq
          }
        ),
        /* @__PURE__ */ jsxs17("main", { className: "as-main", children: [
          /* @__PURE__ */ jsxs17(
            "div",
            {
              className: "as-tabbar",
              role: "tablist",
              "aria-label": "Open Requests",
              onKeyDown: (e) => {
                const idx = store.tabs.findIndex((item) => item.tabId === store.activeTabId);
                if (idx < 0 || store.tabs.length <= 1) return;
                let nextIdx = -1;
                if (e.key === "ArrowRight") nextIdx = (idx + 1) % store.tabs.length;
                else if (e.key === "ArrowLeft")
                  nextIdx = (idx - 1 + store.tabs.length) % store.tabs.length;
                else if (e.key === "Home") nextIdx = 0;
                else if (e.key === "End") nextIdx = store.tabs.length - 1;
                if (nextIdx >= 0) {
                  e.preventDefault();
                  const nextTab = store.tabs[nextIdx];
                  if (nextTab) {
                    actions.selectTab(nextTab.tabId);
                    tabBtnRefs.current[nextTab.tabId]?.focus();
                  }
                }
              },
              children: [
                store.tabs.map((tab) => {
                  const isActive = tab.tabId === store.activeTabId;
                  return /* @__PURE__ */ jsxs17("div", { className: "as-req-tab", "data-active": isActive, children: [
                    /* @__PURE__ */ jsxs17(
                      "button",
                      {
                        ref: (el) => {
                          tabBtnRefs.current[tab.tabId] = el;
                        },
                        type: "button",
                        role: "tab",
                        "aria-selected": isActive,
                        tabIndex: isActive ? 0 : -1,
                        className: "as-req-tab-select",
                        onClick: () => actions.selectTab(tab.tabId),
                        children: [
                          /* @__PURE__ */ jsx17("span", { className: "as-method-text", "data-method": tab.endpoint.method, children: formatShortMethod(tab.endpoint.method) }),
                          /* @__PURE__ */ jsx17("span", { className: "as-tree-label", children: tab.endpoint.name || t("unsavedRequest") }),
                          tab.dirty && /* @__PURE__ */ jsx17("span", { className: "as-dirty-dot", title: "Unsaved changes" })
                        ]
                      }
                    ),
                    /* @__PURE__ */ jsx17(
                      "button",
                      {
                        type: "button",
                        className: "as-tab-close-btn",
                        "aria-label": `Close ${tab.endpoint.name}`,
                        onClick: () => actions.closeTab(tab.tabId),
                        children: /* @__PURE__ */ jsx17(X, { size: 11, "aria-hidden": "true" })
                      }
                    )
                  ] }, tab.tabId);
                }),
                /* @__PURE__ */ jsx17(
                  "button",
                  {
                    type: "button",
                    className: "as-icon-btn",
                    style: { height: 24, padding: "0 6px", marginBottom: 3 },
                    title: "New Scratch Request",
                    "aria-label": "New Scratch Request",
                    onClick: () => actions.openScratchTab({ name: t("unsavedRequest") }),
                    children: /* @__PURE__ */ jsx17(Plus, { size: 12 })
                  }
                )
              ]
            }
          ),
          !store.batchRun && /* @__PURE__ */ jsxs17("div", { className: "as-submode-bar", children: [
            /* @__PURE__ */ jsx17(
              "div",
              {
                className: "as-submode-tabs",
                role: "tablist",
                "aria-label": t("workspaceModeLabel"),
                onKeyDown: (e) => {
                  const order = ["debug", "doc", "mock"];
                  const idx = order.indexOf(activeTab.subView);
                  let next = null;
                  if (e.key === "ArrowRight") next = order[(idx + 1) % order.length] ?? null;
                  else if (e.key === "ArrowLeft")
                    next = order[(idx - 1 + order.length) % order.length] ?? null;
                  else if (e.key === "Home") next = order[0] ?? null;
                  else if (e.key === "End") next = order[order.length - 1] ?? null;
                  if (next) {
                    e.preventDefault();
                    actions.setTabSubView(activeTab.tabId, next);
                    subModeRefs.current[next]?.focus();
                  }
                },
                children: subViewTabs.map((item) => {
                  const selected = activeTab.subView === item.id;
                  return /* @__PURE__ */ jsxs17(
                    "button",
                    {
                      ref: (el) => {
                        subModeRefs.current[item.id] = el;
                      },
                      type: "button",
                      role: "tab",
                      "aria-selected": selected,
                      tabIndex: selected ? 0 : -1,
                      className: "as-submode-btn",
                      "data-active": selected,
                      onClick: () => actions.setTabSubView(activeTab.tabId, item.id),
                      children: [
                        item.icon,
                        /* @__PURE__ */ jsx17("span", { children: item.label })
                      ]
                    },
                    item.id
                  );
                })
              }
            ),
            /* @__PURE__ */ jsxs17("div", { className: "as-submode-actions", children: [
              activeTab.subView === "doc" && /* @__PURE__ */ jsxs17(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  style: { height: 24, fontSize: 12 },
                  "data-active": store.tryItDrawerOpen,
                  onClick: () => actions.toggleTryItDrawer(),
                  title: t("tryItOut"),
                  "aria-label": t("tryItOut"),
                  "aria-pressed": store.tryItDrawerOpen,
                  children: [
                    store.tryItDrawerOpen ? /* @__PURE__ */ jsx17(PanelRightClose, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx17(PanelRightOpen, { size: 12, "aria-hidden": "true" }),
                    /* @__PURE__ */ jsx17("span", { children: t("tryItOut") })
                  ]
                }
              ),
              activeTab.subView === "debug" && /* @__PURE__ */ jsx17(
                "button",
                {
                  type: "button",
                  className: "as-icon-btn",
                  style: { height: 24, padding: "0 6px" },
                  onClick: actions.toggleSplitDirection,
                  title: store.splitDirection === "vertical" ? t("splitHorizontal") : t("splitVertical"),
                  "aria-label": "Toggle Split Layout",
                  children: store.splitDirection === "vertical" ? /* @__PURE__ */ jsx17(Columns2, { size: 12, "aria-hidden": "true" }) : /* @__PURE__ */ jsx17(Rows2, { size: 12, "aria-hidden": "true" })
                }
              )
            ] })
          ] }),
          activeTab.subView === "doc" && !store.batchRun ? /* @__PURE__ */ jsxs17("div", { className: "as-doc-layout", children: [
            /* @__PURE__ */ jsx17(
              DocView,
              {
                store,
                activeTab,
                actions,
                sdk,
                ui,
                t
              }
            ),
            store.tryItDrawerOpen && /* @__PURE__ */ jsx17(
              TryItDrawer,
              {
                activeTab,
                actions,
                sdk,
                ui,
                t
              }
            )
          ] }) : activeTab.subView === "mock" && !store.batchRun ? /* @__PURE__ */ jsx17(
            EndpointMockView,
            {
              store,
              activeTab,
              actions,
              sdk,
              ui,
              t
            }
          ) : /* @__PURE__ */ jsxs17(
            "div",
            {
              ref: splitContainerRef,
              className: "as-workspace-split",
              "data-dir": store.splitDirection,
              children: [
                /* @__PURE__ */ jsx17(
                  "div",
                  {
                    className: "as-split-pane",
                    style: { flexBasis: firstPanePct, flexGrow: 0, flexShrink: 0 },
                    children: /* @__PURE__ */ jsx17(
                      RequestEditor,
                      {
                        store,
                        activeTab,
                        actions,
                        sdk,
                        ui,
                        t
                      }
                    )
                  }
                ),
                /* @__PURE__ */ jsx17(
                  "div",
                  {
                    role: "separator",
                    tabIndex: 0,
                    "aria-orientation": store.splitDirection === "horizontal" ? "vertical" : "horizontal",
                    "aria-valuenow": Math.round(store.splitRatio * 100),
                    "aria-valuemin": 20,
                    "aria-valuemax": 80,
                    "aria-label": "Resize request and response panes",
                    title: t("splitResetTooltip"),
                    className: "as-split-handle",
                    "data-dir": store.splitDirection,
                    onPointerDown: handleSplitterPointerDown,
                    onDoubleClick: () => actions.setSplitRatio(0.5),
                    onKeyDown: handleSplitterKeyDown,
                    children: /* @__PURE__ */ jsx17("span", { className: "as-split-grip", "aria-hidden": "true" })
                  }
                ),
                /* @__PURE__ */ jsx17(
                  "div",
                  {
                    className: "as-split-pane",
                    style: { flexBasis: secondPanePct, flexGrow: 1, flexShrink: 1 },
                    children: /* @__PURE__ */ jsx17(
                      ResponseViewer,
                      {
                        store,
                        activeTab,
                        actions,
                        sdk,
                        ui,
                        t
                      }
                    )
                  }
                )
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsx17(BottomBar, { store, activeTab, actions, sdk, t }),
      /* @__PURE__ */ jsx17(StudioModals, { store, actions, sdk, ui, t })
    ] });
  }
  sdk.ui.registerSlot({
    id: "api-studio-mock-status",
    slot: "status-bar",
    title: "API Studio Mock Status",
    order: 28,
    render: MockStatusSlot
  });
  sdk.ui.registerSurface({
    id: "api-studio",
    title: "API Studio",
    icon: "webhook",
    singleton: true,
    render: ApiStudioSurface
  });
  sdk.ui.registerCommand({
    id: "open-studio",
    title: "API Studio: Open API Workbench",
    run: () => openStudioSurface()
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
