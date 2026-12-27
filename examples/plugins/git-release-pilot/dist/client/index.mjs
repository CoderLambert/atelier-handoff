// Built by scripts/build-plugins.mts from src/client — do not edit dist/ directly.

// examples/plugins/git-release-pilot/src/client/diff-request-store.ts
var GLOBAL_PROJECT_KEY = "__global__";
function toProjectKey(projectId) {
  return typeof projectId === "string" && projectId.trim().length > 0 ? projectId.trim() : GLOBAL_PROJECT_KEY;
}
function parseOpenDiffArgs(args) {
  if (typeof args === "string") {
    return { path: args.trim(), projectId: null };
  }
  if (args && typeof args === "object") {
    const obj = args;
    const path = typeof obj.path === "string" ? obj.path.trim() : "";
    const projectId = typeof obj.projectId === "string" && obj.projectId.trim().length > 0 ? obj.projectId.trim() : null;
    return { path, projectId };
  }
  return { path: "", projectId: null };
}
function createPendingDiffStore() {
  let seq = 0;
  const latestByProject = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  return {
    publish(path, projectId) {
      seq += 1;
      const normalizedProject = typeof projectId === "string" && projectId.trim().length > 0 ? projectId.trim() : null;
      const req = { path: path.trim(), projectId: normalizedProject, seq };
      latestByProject.set(toProjectKey(normalizedProject), req);
      for (const listener of listeners) {
        listener(req);
      }
      return req;
    },
    getLatest(projectId) {
      const scoped = latestByProject.get(toProjectKey(projectId));
      if (scoped) return scoped;
      if (projectId) {
        return latestByProject.get(GLOBAL_PROJECT_KEY) ?? null;
      }
      return null;
    },
    consume(projectId) {
      const key = toProjectKey(projectId);
      const scoped = latestByProject.get(key);
      if (scoped) {
        latestByProject.delete(key);
        return scoped;
      }
      if (projectId) {
        const globalReq = latestByProject.get(GLOBAL_PROJECT_KEY);
        if (globalReq) {
          latestByProject.delete(GLOBAL_PROJECT_KEY);
          return globalReq;
        }
      }
      return null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      latestByProject.clear();
      listeners.clear();
    }
  };
}

// examples/plugins/git-release-pilot/src/client/format.ts
var PLUGIN_ID = "community.git-release-pilot";
var STYLE_SELECTOR = `style[data-atelier-plugin="${PLUGIN_ID}"]`;
var COMMIT_TYPES = [
  { key: "feat", label: "feat", desc: "New feature" },
  { key: "fix", label: "fix", desc: "Bug fix" },
  { key: "refactor", label: "refactor", desc: "Code refactoring" },
  { key: "docs", label: "docs", desc: "Documentation" },
  { key: "chore", label: "chore", desc: "Maintenance / chores" }
];
var COMMIT_LIMIT_OPTIONS = [10, 20, 30];
function getErrorMessage(err) {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String(err.message ?? err);
  }
  return String(err);
}
function gitStatusBadge(file) {
  const idx = String(file.indexStatus ?? "").trim();
  const wt = String(file.workingTreeStatus ?? "").trim();
  if (idx === "?" || wt === "?") {
    return { code: "U", label: "Untracked", toneClass: "grp-pill-success" };
  }
  if (idx === "D" || wt === "D") {
    return { code: "D", label: "Deleted", toneClass: "grp-pill-destructive" };
  }
  if (idx === "A" || wt === "A") {
    return { code: "A", label: "Added", toneClass: "grp-pill-success" };
  }
  if (idx === "R" || wt === "R") {
    return { code: "R", label: "Renamed", toneClass: "grp-pill-info" };
  }
  return { code: "M", label: "Modified", toneClass: "grp-pill-warning" };
}
function copyText(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error("Clipboard unavailable"));
}

// examples/plugins/git-release-pilot/src/client/GitSidebarSlot.tsx
import { useCallback, useEffect, useMemo as useMemo2, useRef, useState } from "react";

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

// node_modules/lucide-react/dist/esm/icons/copy.mjs
var __iconData3 = {
  name: "copy",
  size: 24,
  node: [
    ["rect", { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2", key: "17jyea" }],
    ["path", { d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2", key: "zix9uf" }]
  ]
};
__iconData3.node;
var Copy = createLucideIcon(__iconData3);

// node_modules/lucide-react/dist/esm/icons/external-link.mjs
var __iconData4 = {
  name: "external-link",
  size: 24,
  node: [
    ["path", { d: "M15 3h6v6", key: "1q9fwt" }],
    ["path", { d: "M10 14 21 3", key: "gplh6r" }],
    ["path", { d: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", key: "a6xqqp" }]
  ]
};
__iconData4.node;
var ExternalLink = createLucideIcon(__iconData4);

// node_modules/lucide-react/dist/esm/icons/file-diff.mjs
var __iconData5 = {
  name: "file-diff",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
        key: "1oefj6"
      }
    ],
    ["path", { d: "M9 10h6", key: "9gxzsh" }],
    ["path", { d: "M12 13V7", key: "h0r20n" }],
    ["path", { d: "M9 17h6", key: "r8uit2" }]
  ]
};
__iconData5.node;
var FileDiff = createLucideIcon(__iconData5);

// node_modules/lucide-react/dist/esm/icons/file-text.mjs
var __iconData6 = {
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
__iconData6.node;
var FileText = createLucideIcon(__iconData6);

// node_modules/lucide-react/dist/esm/icons/git-branch.mjs
var __iconData7 = {
  name: "git-branch",
  size: 24,
  node: [
    ["path", { d: "M15 6a9 9 0 0 0-9 9V3", key: "1cii5b" }],
    ["circle", { cx: "18", cy: "6", r: "3", key: "1h7g24" }],
    ["circle", { cx: "6", cy: "18", r: "3", key: "fqmcym" }]
  ]
};
__iconData7.node;
var GitBranch = createLucideIcon(__iconData7);

// node_modules/lucide-react/dist/esm/icons/git-commit-horizontal.mjs
var __iconData8 = {
  name: "git-commit-horizontal",
  size: 24,
  node: [
    ["circle", { cx: "12", cy: "12", r: "3", key: "1v7zrd" }],
    ["line", { x1: "3", x2: "9", y1: "12", y2: "12", key: "1dyftd" }],
    ["line", { x1: "15", x2: "21", y1: "12", y2: "12", key: "oup4p8" }]
  ],
  aliases: ["git-commit"]
};
__iconData8.node;
var GitCommitHorizontal = createLucideIcon(__iconData8);

// node_modules/lucide-react/dist/esm/icons/refresh-cw.mjs
var __iconData9 = {
  name: "refresh-cw",
  size: 24,
  node: [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", key: "v9h5vc" }],
    ["path", { d: "M21 3v5h-5", key: "1q7to0" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", key: "3uifl3" }],
    ["path", { d: "M8 16H3v5", key: "1cv678" }]
  ]
};
__iconData9.node;
var RefreshCw = createLucideIcon(__iconData9);

// node_modules/lucide-react/dist/esm/icons/rocket.mjs
var __iconData10 = {
  name: "rocket",
  size: 24,
  node: [
    ["path", { d: "M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5", key: "qeys4" }],
    [
      "path",
      {
        d: "M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09",
        key: "u4xsad"
      }
    ],
    [
      "path",
      {
        d: "M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z",
        key: "676m9"
      }
    ],
    ["path", { d: "M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05", key: "92ym6u" }]
  ]
};
__iconData10.node;
var Rocket = createLucideIcon(__iconData10);

// node_modules/lucide-react/dist/esm/icons/save.mjs
var __iconData11 = {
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
__iconData11.node;
var Save = createLucideIcon(__iconData11);

// node_modules/lucide-react/dist/esm/icons/tag.mjs
var __iconData12 = {
  name: "tag",
  size: 24,
  node: [
    [
      "path",
      {
        d: "M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z",
        key: "vktsd0"
      }
    ],
    ["circle", { cx: "7.5", cy: "7.5", r: ".5", fill: "currentColor", key: "kqv944" }]
  ]
};
__iconData12.node;
var Tag = createLucideIcon(__iconData12);

// node_modules/lucide-react/dist/esm/icons/triangle-exclamation-point.mjs
var __iconData13 = {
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
__iconData13.node;
var TriangleExclamationPoint = createLucideIcon(__iconData13);

// examples/plugins/git-release-pilot/src/client/GitSidebarSlot.tsx
import { jsx, jsxs } from "react/jsx-runtime";
function splitDisplayPath(filePath) {
  const idx = filePath.lastIndexOf("/");
  if (idx < 0) return { name: filePath, dir: "" };
  return { name: filePath.slice(idx + 1), dir: filePath.slice(0, idx) };
}
function GitSidebarSlot({
  pluginId,
  projectId,
  sdk,
  Button,
  Input,
  commitTypes,
  getStatusBadge,
  getErrorMessage: getErrorMessage2,
  onOpenDiff,
  onOpenStudio
}) {
  const [branch, setBranch] = useState("HEAD");
  const [files, setFiles] = useState([]);
  const [selectedPaths, setSelectedPaths] = useState(() => /* @__PURE__ */ new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [commitType, setCommitType] = useState("feat");
  const [commitSubject, setCommitSubject] = useState("");
  const [committing, setCommitting] = useState(false);
  const overviewGenRef = useRef(0);
  const projectGenRef = useRef(0);
  const initializedSelectionRef = useRef(false);
  const loadOverview = useCallback(async () => {
    const gen = ++overviewGenRef.current;
    setLoading(true);
    setError("");
    try {
      const res = await sdk.worker.call("git.overview", { limit: 15 });
      if (overviewGenRef.current !== gen) return;
      const nextFiles = Array.isArray(res?.files) ? res.files : [];
      setBranch(res?.branch || "HEAD");
      setFiles(nextFiles);
      setSelectedPaths((prev) => {
        const valid = new Set(nextFiles.map((f) => f.path));
        if (!initializedSelectionRef.current) {
          initializedSelectionRef.current = true;
          return valid;
        }
        const next = /* @__PURE__ */ new Set();
        for (const p of prev) {
          if (valid.has(p)) next.add(p);
        }
        return next;
      });
    } catch (err) {
      if (overviewGenRef.current !== gen) return;
      setError(getErrorMessage2(err));
    } finally {
      if (overviewGenRef.current === gen) {
        setLoading(false);
      }
    }
  }, [sdk, getErrorMessage2]);
  useEffect(() => {
    projectGenRef.current += 1;
    overviewGenRef.current += 1;
    initializedSelectionRef.current = false;
    setBranch("HEAD");
    setFiles([]);
    setSelectedPaths(/* @__PURE__ */ new Set());
    setError("");
    setCommitSubject("");
    setCommitting(false);
    void loadOverview();
    let alive = true;
    let unsubEvent = null;
    void sdk.worker.onEvent((evt) => {
      if (!alive) return;
      if (evt?.event === "git.committed" || evt?.event === "changelog.written") {
        void loadOverview();
      }
    }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      projectGenRef.current += 1;
      overviewGenRef.current += 1;
      unsubEvent?.();
    };
  }, [projectId, sdk, loadOverview]);
  const togglePath = (filePath) => {
    initializedSelectionRef.current = true;
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };
  const formattedMessage = useMemo2(() => {
    const subject = commitSubject.trim();
    return subject ? `${commitType}: ${subject}` : "";
  }, [commitType, commitSubject]);
  const handleQuickCommit = async (e) => {
    e.preventDefault();
    if (!formattedMessage) {
      sdk.ui.toast({
        message: "Enter a commit subject before committing.",
        tone: "warning",
        durationMs: 2200
      });
      return;
    }
    const projectGen = projectGenRef.current;
    setCommitting(true);
    setError("");
    try {
      const paths = [...selectedPaths];
      const res = await sdk.worker.call("git.stageAndCommit", {
        paths,
        message: formattedMessage
      });
      if (projectGenRef.current !== projectGen) return;
      const shortOid = String(res?.oid || "").slice(0, 7);
      sdk.ui.toast({
        message: shortOid ? `Committed ${shortOid}: ${formattedMessage}` : `Committed: ${formattedMessage}`,
        tone: "success",
        durationMs: 2600
      });
      setCommitSubject("");
      initializedSelectionRef.current = false;
      void loadOverview();
    } catch (err) {
      if (projectGenRef.current !== projectGen) return;
      const msg = getErrorMessage2(err);
      setError(msg);
      sdk.ui.toast({
        message: "Commit failed",
        detail: msg,
        tone: "error",
        durationMs: 3200
      });
    } finally {
      if (projectGenRef.current === projectGen) {
        setCommitting(false);
      }
    }
  };
  return /* @__PURE__ */ jsxs("div", { "data-plugin-id": pluginId, className: "grp-sidebar-root", children: [
    /* @__PURE__ */ jsxs("div", { className: "grp-sidebar-header", children: [
      /* @__PURE__ */ jsxs("div", { className: "grp-sidebar-branch", title: `Branch: ${branch}`, children: [
        /* @__PURE__ */ jsx(GitBranch, { size: 12, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx("span", { className: "grp-sidebar-branch-name", children: branch }),
        /* @__PURE__ */ jsx("span", { className: "grp-pill grp-pill-warning", children: files.length })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "grp-sidebar-actions", children: [
        /* @__PURE__ */ jsx(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "icon-xs",
            onClick: () => void loadOverview(),
            title: "Refresh Git status",
            "aria-label": "Refresh Git status",
            children: /* @__PURE__ */ jsx(RefreshCw, { size: 12, className: loading ? "grp-spin" : void 0, "aria-hidden": "true" })
          }
        ),
        /* @__PURE__ */ jsx(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "icon-xs",
            onClick: onOpenStudio,
            title: "Open Git Release Pilot Studio",
            "aria-label": "Open Git Release Pilot Studio",
            children: /* @__PURE__ */ jsx(Rocket, { size: 12, "aria-hidden": "true" })
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "grp-sidebar-subbar", children: [
      /* @__PURE__ */ jsxs("span", { className: "grp-sidebar-count", children: [
        selectedPaths.size,
        "/",
        files.length,
        " selected"
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "grp-files-actions", children: [
        /* @__PURE__ */ jsx(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "xs",
            onClick: () => {
              initializedSelectionRef.current = true;
              setSelectedPaths(new Set(files.map((f) => f.path)));
            },
            disabled: files.length === 0,
            children: "All"
          }
        ),
        /* @__PURE__ */ jsx(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "xs",
            onClick: () => {
              initializedSelectionRef.current = true;
              setSelectedPaths(/* @__PURE__ */ new Set());
            },
            disabled: selectedPaths.size === 0,
            children: "None"
          }
        )
      ] })
    ] }),
    error && /* @__PURE__ */ jsxs("div", { className: "grp-error grp-sidebar-error", role: "alert", children: [
      /* @__PURE__ */ jsx(TriangleExclamationPoint, { size: 12, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx("span", { children: error })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "grp-sidebar-list", children: files.length === 0 ? /* @__PURE__ */ jsxs("div", { className: "grp-empty-tree", children: [
      !loading && /* @__PURE__ */ jsx(CircleCheck, { size: 13, className: "grp-empty-icon", "aria-hidden": "true" }),
      /* @__PURE__ */ jsx("span", { children: loading ? "Loading Git status..." : "Working tree clean." })
    ] }) : files.map((file) => {
      const badge = getStatusBadge(file);
      const checked = selectedPaths.has(file.path);
      const { name, dir } = splitDisplayPath(file.path);
      return /* @__PURE__ */ jsxs("div", { className: "grp-row grp-sidebar-row", children: [
        /* @__PURE__ */ jsx(
          "input",
          {
            type: "checkbox",
            className: "grp-checkbox",
            checked,
            onChange: () => togglePath(file.path),
            "aria-label": `Select ${file.path} for commit`
          }
        ),
        /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: "grp-sidebar-file-btn",
            onClick: () => onOpenDiff(file.path, projectId),
            title: `${file.path} (${badge.label}) \u2014 click to view diff`,
            children: [
              /* @__PURE__ */ jsx("span", { className: `grp-pill ${badge.toneClass}`, children: badge.code }),
              /* @__PURE__ */ jsxs("span", { className: "grp-sidebar-file-meta", children: [
                /* @__PURE__ */ jsx("span", { className: "grp-row-path", children: name }),
                dir && /* @__PURE__ */ jsx("span", { className: "grp-sidebar-file-dir", children: dir })
              ] })
            ]
          }
        )
      ] }, file.path);
    }) }),
    /* @__PURE__ */ jsxs("form", { onSubmit: (e) => void handleQuickCommit(e), className: "grp-sidebar-composer", children: [
      /* @__PURE__ */ jsx("div", { className: "grp-type-group", children: commitTypes.map((t) => /* @__PURE__ */ jsx(
        "button",
        {
          type: "button",
          className: "grp-chip-btn grp-chip-btn--compact",
          "data-active": commitType === t.key,
          onClick: () => setCommitType(t.key),
          title: t.desc,
          children: t.label
        },
        t.key
      )) }),
      /* @__PURE__ */ jsx(
        Input,
        {
          type: "text",
          className: "grp-sidebar-subject",
          value: commitSubject,
          onChange: (e) => setCommitSubject(e.target.value),
          placeholder: "Commit message...",
          "aria-label": "Quick commit subject"
        }
      ),
      /* @__PURE__ */ jsxs(
        Button,
        {
          type: "submit",
          variant: "default",
          size: "xs",
          className: "grp-sidebar-submit",
          disabled: committing || !commitSubject.trim(),
          children: [
            /* @__PURE__ */ jsx(Rocket, { size: 12, "aria-hidden": "true" }),
            /* @__PURE__ */ jsx("span", { children: committing ? "Committing..." : selectedPaths.size > 0 ? `Commit (${selectedPaths.size})` : "Commit" })
          ]
        }
      )
    ] })
  ] });
}

// examples/plugins/git-release-pilot/src/client/ReleaseStatusSlot.tsx
import { useEffect as useEffect2, useState as useState2 } from "react";
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function ReleaseStatusSlot({ projectId, sdk, onOpenPilot }) {
  const openPilotSurface = onOpenPilot;
  const [branch, setBranch] = useState2("HEAD");
  const [dirtyCount, setDirtyCount] = useState2(0);
  const [offline, setOffline] = useState2(false);
  useEffect2(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const overview = await sdk.worker.call("git.overview", { limit: 1 });
        if (!alive) return;
        setBranch(overview?.branch || "HEAD");
        setDirtyCount(
          typeof overview?.dirtyCount === "number" ? overview.dirtyCount : Array.isArray(overview?.files) ? overview.files.length : 0
        );
        setOffline(false);
      } catch {
        if (alive) setOffline(true);
      }
    };
    void refresh();
    let unsubEvent = null;
    void sdk.worker.onEvent((evt) => {
      if (!alive) return;
      if (evt?.event === "git.committed" || evt?.event === "changelog.written") {
        void refresh();
      }
    }).then((fn) => {
      if (alive) unsubEvent = fn;
      else fn?.();
    }).catch(() => void 0);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId]);
  return /* @__PURE__ */ jsxs2(
    "button",
    {
      type: "button",
      className: "grp-status-btn",
      onClick: openPilotSurface,
      title: "Open Git Release Pilot (Commit Composer & Release Notes)",
      children: [
        /* @__PURE__ */ jsx2(GitBranch, { size: 12, "aria-hidden": "true" }),
        /* @__PURE__ */ jsx2("span", { className: "grp-status-label", children: offline ? "Release \xB7 offline" : `Release \xB7 ${branch} \xB7 ${dirtyCount}` }),
        !offline && /* @__PURE__ */ jsx2(
          "span",
          {
            className: "grp-status-dot",
            "data-state": dirtyCount > 0 ? "dirty" : "clean",
            "aria-hidden": "true"
          }
        )
      ]
    }
  );
}

// examples/plugins/git-release-pilot/src/client/styles.css
var styles_default = "/**\n * @file examples/plugins/git-release-pilot/src/client/styles.css\n * @implementation Git Release Pilot \u6839\u53D8\u91CF\u3001\u72B6\u6001\u680F\u89E6\u53D1\u5668\u4E0E\u5DE5\u4F5C\u53F0\u4FA7\u8FB9\u680F\u63D2\u69FD\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n[data-plugin-id='community.git-release-pilot'] {\n  --grp-radius: var(--radius-sm, 6px);\n  --grp-bg: var(--ui-background, #f4f5f8);\n  --grp-fg: var(--ui-foreground, #141518);\n  --grp-card: var(--ui-card, #ffffff);\n  --grp-sidebar: var(--ui-sidebar, #f8f9fb);\n  --grp-muted-bg: var(--ui-muted, #eceef3);\n  --grp-muted-fg: var(--ui-muted-foreground, #595d66);\n  --grp-accent: var(--ui-accent, #e9ebef);\n  --grp-selected: var(--ui-selected, #e2e4ea);\n  --grp-primary: var(--ui-primary, #18181b);\n  --grp-primary-fg: var(--ui-primary-foreground, #ffffff);\n  --grp-border: var(--ui-border, #e4e5e9);\n  --grp-success: var(--ui-success, #16a34a);\n  --grp-warning: var(--ui-warning, #d97706);\n  --grp-destructive: var(--ui-destructive, #dc2626);\n  --grp-info: var(--ui-info, #2563eb);\n  --grp-font-body: var(--font-body, system-ui, -apple-system, sans-serif);\n  --grp-font-mono: var(\n    --font-mono,\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Monaco,\n    Consolas,\n    monospace\n  );\n\n  color: var(--grp-fg);\n  font-family: var(--grp-font-body);\n}\n\n/* Status Bar Trigger */\n[data-plugin-id='community.git-release-pilot'] .grp-status-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 2px 6px;\n  border: 1px solid transparent;\n  border-radius: var(--grp-radius);\n  background: transparent;\n  color: inherit;\n  font-size: 11px;\n  line-height: 1.4;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-status-btn:hover {\n  background: var(--grp-accent);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-status-label {\n  font-family: var(--grp-font-mono);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-status-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 999px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-status-dot[data-state='dirty'] {\n  background: var(--grp-warning);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-status-dot[data-state='clean'] {\n  background: var(--grp-success);\n}\n\n/* \u2500\u2500 Workbench ide-sidebar Slot (Compact Source Control) \u2500\u2500 */\n[data-plugin-id='community.git-release-pilot'].grp-sidebar-root,\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-root {\n  display: flex;\n  flex-direction: column;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  overflow: hidden;\n  box-sizing: border-box;\n  background: transparent;\n  color: var(--grp-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  padding: 6px 8px;\n  border-bottom: 1px solid var(--grp-border);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-branch {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  min-width: 0;\n  flex: 1;\n  font-size: 11.5px;\n  font-family: var(--grp-font-mono);\n  color: var(--grp-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-branch-name {\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  font-weight: 500;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-subbar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 4px;\n  padding: 4px 8px;\n  border-bottom: 1px solid var(--grp-border);\n  background: color-mix(in srgb, var(--grp-muted-bg) 55%, transparent);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-count,\n[data-plugin-id='community.git-release-pilot'] .grp-files-count,\n[data-plugin-id='community.git-release-pilot'] .grp-pill {\n  font-variant-numeric: tabular-nums;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-count {\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--grp-muted-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-error {\n  margin: 6px 8px 0;\n  padding: 5px 8px;\n  font-size: 11px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-list {\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n  padding: 4px 6px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-row {\n  padding: 2px 5px;\n  cursor: default;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-btn {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex: 1;\n  min-width: 0;\n  padding: 2px 0;\n  border: none;\n  border-radius: calc(var(--grp-radius) - 2px);\n  background: transparent;\n  color: inherit;\n  font: inherit;\n  text-align: left;\n  cursor: pointer;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-btn:focus-visible {\n  outline: 2px solid var(--grp-primary);\n  outline-offset: 1px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-meta {\n  display: flex;\n  align-items: baseline;\n  gap: 5px;\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-meta .grp-row-path {\n  flex: 1 1 auto;\n  min-width: 0;\n  font-weight: 500;\n}\n\n[data-plugin-id='community.git-release-pilot']\n  .grp-sidebar-file-meta:has(.grp-sidebar-file-dir)\n  .grp-row-path {\n  flex: 0 1 auto;\n  max-width: 68%;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-file-dir {\n  flex: 1 1 0;\n  min-width: 0;\n  font-size: 10.5px;\n  color: var(--grp-muted-fg);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-composer {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 8px;\n  border-top: 1px solid var(--grp-border);\n  background: color-mix(in srgb, var(--grp-muted-bg) 45%, transparent);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-chip-btn--compact {\n  padding: 1px 6px;\n  font-size: 10.5px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-subject {\n  width: 100%;\n  min-width: 0;\n  height: 26px;\n  font-size: 11.5px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-sidebar-submit {\n  width: 100%;\n  justify-content: center;\n}\n";

// examples/plugins/git-release-pilot/src/client/styles/composer.css
var composer_default = "/**\n * @file examples/plugins/git-release-pilot/src/client/styles/composer.css\n * @implementation Git Release Pilot Diff \u89C6\u56FE\u3001\u63D0\u4EA4\u8868\u5355\u4E0E\u53D1\u5E03\u8BF4\u660E\u63A7\u5236\u680F\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* Right Diff Pane */\n[data-plugin-id='community.git-release-pilot'] .grp-diff-pane {\n  flex: 1;\n  min-width: 0;\n}\n\n/* Commit Composer Form */\n[data-plugin-id='community.git-release-pilot'] .grp-composer-form {\n  padding: 10px 12px;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-composer-top {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-type-group {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-chip-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  padding: 2px 8px;\n  border-radius: var(--grp-radius);\n  border: 1px solid var(--grp-border);\n  background: var(--grp-bg);\n  color: var(--grp-muted-fg);\n  font-size: 11px;\n  font-family: var(--grp-font-mono);\n  line-height: 1.4;\n  cursor: pointer;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-chip-btn:hover {\n  background: var(--grp-accent);\n  color: var(--grp-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-chip-btn[data-active='true'] {\n  background: var(--grp-selected);\n  border-color: color-mix(in srgb, var(--grp-primary) 35%, transparent);\n  color: var(--ui-selected-foreground, var(--grp-fg));\n  font-weight: 600;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-preview-msg {\n  font-size: 11px;\n  font-family: var(--grp-font-mono);\n  color: var(--grp-muted-fg);\n  max-width: 360px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-composer-inputs {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-scope-input {\n  width: 140px;\n  height: 28px;\n  font-size: 12px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-subject-input {\n  flex: 1;\n  min-width: 180px;\n  height: 28px;\n  font-size: 12px;\n}\n\n/* Release Notes Controls */\n[data-plugin-id='community.git-release-pilot'] .grp-release-controls {\n  padding: 10px 12px;\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-release-left {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-release-right {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-version-label {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  font-size: 11.5px;\n  color: var(--grp-muted-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-version-input {\n  width: 148px;\n  height: 28px;\n  font-size: 12px;\n  font-family: var(--grp-font-mono);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-limit-group {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-limit-label {\n  font-size: 11.5px;\n  color: var(--grp-muted-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-breakdown {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n  font-size: 11.5px;\n  color: var(--grp-muted-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-pre {\n  margin: 0;\n  padding: 12px 14px;\n  font-family: var(--grp-font-mono);\n  font-size: 12px;\n  line-height: 1.55;\n  white-space: pre-wrap;\n  word-break: break-word;\n  overflow-y: auto;\n  max-height: 36vh;\n  background: var(--grp-muted-bg);\n  color: var(--grp-fg);\n  border-radius: calc(var(--grp-radius) + 1px);\n  border: 1px solid var(--grp-border);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-spin {\n  animation: grp-spin 0.8s linear infinite;\n}\n\n@keyframes grp-spin {\n  from {\n    transform: rotate(0deg);\n  }\n  to {\n    transform: rotate(360deg);\n  }\n}\n";

// examples/plugins/git-release-pilot/src/client/styles/reduced-motion.css
var reduced_motion_default = "/**\n * @file Git Release Pilot \u51CF\u5F31\u52A8\u6001\u6548\u679C\u8986\u76D6\u6837\u5F0F\uFF08\u5FC5\u987B\u4F4D\u4E8E\u6240\u6709\u7EC4\u4EF6\u6837\u5F0F\u4E4B\u540E\u4EE5\u4FDD\u8BC1\u5C42\u53E0\u4F18\u5148\u7EA7\uFF09\u3002\n * @implementation \u5728 prefers-reduced-motion: reduce \u4E0B\u7981\u7528\u65CB\u8F6C\u52A8\u753B\u4E0E\u8FC7\u6E21\u3002\n * @updated 2026-12-26\n */\n\n@media (prefers-reduced-motion: reduce) {\n  [data-plugin-id='community.git-release-pilot'] .grp-spin {\n    animation: none;\n  }\n\n  [data-plugin-id='community.git-release-pilot'] .grp-status-btn,\n  [data-plugin-id='community.git-release-pilot'] .grp-tab,\n  [data-plugin-id='community.git-release-pilot'] .grp-row,\n  [data-plugin-id='community.git-release-pilot'] .grp-chip-btn {\n    transition: none;\n  }\n}\n";

// examples/plugins/git-release-pilot/src/client/styles/surface.css
var surface_default = "/**\n * @file examples/plugins/git-release-pilot/src/client/styles/surface.css\n * @implementation Git Release Pilot \u4E3B\u9762\u677F\u5E03\u5C40\u3001\u9519\u8BEF\u6A2A\u5E45\u3001\u5361\u7247\u3001\u6587\u4EF6\u5217\u8868\u4E0E\u72B6\u6001\u5FBD\u7AE0\u6837\u5F0F\u3002\n * @updated 2026-12-26\n */\n\n/* Main Surface Layout */\n[data-plugin-id='community.git-release-pilot'].grp-surface,\n[data-plugin-id='community.git-release-pilot'] .grp-surface {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  padding: 10px 12px;\n  box-sizing: border-box;\n  overflow: auto;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-header {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-header-left {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-header-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-tabs {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  padding: 2px;\n  border-radius: calc(var(--grp-radius) + 1px);\n  background: var(--grp-muted-bg);\n  border: 1px solid var(--grp-border);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-tab {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  border: 1px solid transparent;\n  background: transparent;\n  color: var(--grp-muted-fg);\n  border-radius: var(--grp-radius);\n  padding: 3px 9px;\n  font-size: 11.5px;\n  line-height: 1.4;\n  cursor: pointer;\n  white-space: nowrap;\n  transition:\n    background-color 120ms ease,\n    border-color 120ms ease,\n    color 120ms ease;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-tab:hover {\n  color: var(--grp-fg);\n  background: var(--grp-accent);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-tab[data-active='true'] {\n  background: var(--grp-card);\n  border-color: var(--grp-border);\n  color: var(--grp-fg);\n  font-weight: 500;\n  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.06));\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-branch-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  font-size: 11px;\n  color: var(--grp-muted-fg);\n  font-family: var(--grp-font-mono);\n}\n\n/* Error Banner */\n[data-plugin-id='community.git-release-pilot'] .grp-error {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  font-size: 12px;\n  color: var(--grp-destructive);\n  padding: 6px 10px;\n  border-radius: var(--grp-radius);\n  border: 1px solid color-mix(in srgb, var(--grp-destructive) 35%, transparent);\n  background: color-mix(in srgb, var(--grp-destructive) 9%, transparent);\n}\n\n/* Panels & Cards */\n[data-plugin-id='community.git-release-pilot'] .grp-section {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  min-height: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-split {\n  display: flex;\n  gap: 10px;\n  min-height: 0;\n  align-items: stretch;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-card {\n  border: 1px solid var(--grp-border);\n  border-radius: calc(var(--grp-radius) + 2px);\n  background: var(--grp-card);\n  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.04));\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-card-muted {\n  border: 1px solid var(--grp-border);\n  border-radius: calc(var(--grp-radius) + 2px);\n  background: var(--grp-card);\n  box-shadow: 0 1px 2px var(--ui-shadow, rgb(0 0 0 / 0.04));\n}\n\n/* Left Changed Files Pane */\n[data-plugin-id='community.git-release-pilot'] .grp-files-pane {\n  width: 248px;\n  flex-shrink: 0;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-files-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 4px;\n  padding: 5px 8px;\n  border-bottom: 1px solid var(--grp-border);\n  background: color-mix(in srgb, var(--grp-muted-bg) 65%, var(--grp-card));\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-files-count {\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--grp-muted-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-files-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-files-list {\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n  padding: 4px;\n  max-height: 28vh;\n  overflow-y: auto;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  width: 100%;\n  min-width: 0;\n  padding: 4px 6px;\n  border: none;\n  border-radius: calc(var(--grp-radius) - 1px);\n  background: transparent;\n  color: inherit;\n  font-size: 11.5px;\n  line-height: 1.35;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color 100ms ease;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-row:hover {\n  background: var(--grp-accent);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-row[data-active='true'] {\n  background: var(--grp-selected);\n  font-weight: 500;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-row-path {\n  flex: 1;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-empty-tree {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  font-size: 11.5px;\n  color: var(--grp-muted-fg);\n  padding: 10px 6px;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-empty-icon {\n  color: var(--grp-success);\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-checkbox {\n  width: 13px;\n  height: 13px;\n  margin: 0;\n  accent-color: var(--grp-primary);\n  cursor: pointer;\n  flex-shrink: 0;\n}\n\n/* Status & Count Pills */\n[data-plugin-id='community.git-release-pilot'] .grp-pill {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  border-radius: 999px;\n  padding: 0 6px;\n  min-width: 18px;\n  height: 16px;\n  font-size: 10px;\n  font-family: var(--grp-font-mono);\n  font-weight: 600;\n  flex-shrink: 0;\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-pill-neutral {\n  background: var(--grp-accent);\n  color: var(--grp-muted-fg);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-pill-warning {\n  color: var(--grp-warning);\n  background: color-mix(in srgb, var(--grp-warning) 15%, transparent);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-pill-success {\n  color: var(--grp-success);\n  background: color-mix(in srgb, var(--grp-success) 15%, transparent);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-pill-destructive {\n  color: var(--grp-destructive);\n  background: color-mix(in srgb, var(--grp-destructive) 15%, transparent);\n}\n\n[data-plugin-id='community.git-release-pilot'] .grp-pill-info {\n  color: var(--grp-info);\n  background: color-mix(in srgb, var(--grp-info) 15%, transparent);\n}\n";

// examples/plugins/git-release-pilot/src/client/surface/ReleasePilotSurface.tsx
import { useCallback as useCallback2, useEffect as useEffect3, useMemo as useMemo3, useRef as useRef2, useState as useState3 } from "react";

// examples/plugins/git-release-pilot/src/client/surface/CommitComposerTab.tsx
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function CommitComposerTab({
  Button,
  Input,
  DiffBlock,
  files,
  selectedPaths,
  activeFilePath,
  loadingOverview,
  diffText,
  loadingDiff,
  commitType,
  commitScope,
  commitSubject,
  committing,
  formattedCommitMessage,
  setActiveFilePath,
  toggleFileSelection,
  selectAllFiles,
  selectNoFiles,
  setCommitType,
  setCommitScope,
  setCommitSubject,
  handleStageAndCommit
}) {
  return /* @__PURE__ */ jsxs3("div", { className: "grp-section", children: [
    /* @__PURE__ */ jsxs3("div", { className: "grp-split", children: [
      /* @__PURE__ */ jsxs3("div", { className: "grp-card grp-files-pane", children: [
        /* @__PURE__ */ jsxs3("div", { className: "grp-files-header", children: [
          /* @__PURE__ */ jsxs3("span", { className: "grp-files-count", children: [
            selectedPaths.size,
            "/",
            files.length,
            " selected"
          ] }),
          /* @__PURE__ */ jsxs3("div", { className: "grp-files-actions", children: [
            /* @__PURE__ */ jsx3(
              Button,
              {
                type: "button",
                variant: "ghost",
                size: "xs",
                onClick: selectAllFiles,
                disabled: files.length === 0,
                children: "All"
              }
            ),
            /* @__PURE__ */ jsx3(
              Button,
              {
                type: "button",
                variant: "ghost",
                size: "xs",
                onClick: selectNoFiles,
                disabled: selectedPaths.size === 0,
                children: "None"
              }
            )
          ] })
        ] }),
        /* @__PURE__ */ jsxs3("div", { className: "grp-files-list", children: [
          /* @__PURE__ */ jsxs3(
            "button",
            {
              type: "button",
              className: "grp-row",
              "data-active": activeFilePath === "",
              onClick: () => setActiveFilePath(""),
              children: [
                /* @__PURE__ */ jsx3(FileDiff, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx3("span", { className: "grp-row-path", children: "All Changes" }),
                /* @__PURE__ */ jsx3("span", { className: "grp-pill grp-pill-neutral", children: files.length })
              ]
            }
          ),
          files.length === 0 ? /* @__PURE__ */ jsxs3("div", { className: "grp-empty-tree", children: [
            !loadingOverview && /* @__PURE__ */ jsx3(CircleCheck, { size: 13, className: "grp-empty-icon", "aria-hidden": "true" }),
            /* @__PURE__ */ jsx3("span", { children: loadingOverview ? "Loading Git status..." : "Working tree clean." })
          ] }) : files.map((file) => {
            const badge = gitStatusBadge(file);
            const checked = selectedPaths.has(file.path);
            return /* @__PURE__ */ jsxs3(
              "div",
              {
                className: "grp-row grp-sidebar-row",
                "data-active": activeFilePath === file.path,
                children: [
                  /* @__PURE__ */ jsx3(
                    "input",
                    {
                      type: "checkbox",
                      className: "grp-checkbox",
                      checked,
                      onChange: () => toggleFileSelection(file.path),
                      "aria-label": `Select ${file.path} for commit`
                    }
                  ),
                  /* @__PURE__ */ jsxs3(
                    "button",
                    {
                      type: "button",
                      className: "grp-sidebar-file-btn",
                      onClick: () => setActiveFilePath(file.path),
                      title: `${file.path} (${badge.label})`,
                      children: [
                        /* @__PURE__ */ jsx3("span", { className: `grp-pill ${badge.toneClass}`, children: badge.code }),
                        /* @__PURE__ */ jsx3("span", { className: "grp-row-path", children: file.path })
                      ]
                    }
                  )
                ]
              },
              file.path
            );
          })
        ] })
      ] }),
      /* @__PURE__ */ jsx3("div", { className: "grp-diff-pane", children: /* @__PURE__ */ jsx3(
        DiffBlock,
        {
          diff: diffText || "",
          filePath: activeFilePath || "All Working Tree Changes",
          defaultMode: "unified",
          labels: {
            empty: loadingDiff ? "Loading diff..." : "No diff output for this selection."
          }
        }
      ) })
    ] }),
    /* @__PURE__ */ jsxs3("form", { onSubmit: handleStageAndCommit, className: "grp-card-muted grp-composer-form", children: [
      /* @__PURE__ */ jsxs3("div", { className: "grp-composer-top", children: [
        /* @__PURE__ */ jsx3("div", { className: "grp-type-group", children: COMMIT_TYPES.map((t) => /* @__PURE__ */ jsx3(
          "button",
          {
            type: "button",
            className: "grp-chip-btn",
            "data-active": commitType === t.key,
            onClick: () => setCommitType(t.key),
            title: t.desc,
            children: t.label
          },
          t.key
        )) }),
        formattedCommitMessage && /* @__PURE__ */ jsx3("span", { className: "grp-preview-msg", title: formattedCommitMessage, children: formattedCommitMessage })
      ] }),
      /* @__PURE__ */ jsxs3("div", { className: "grp-composer-inputs", children: [
        /* @__PURE__ */ jsx3(
          Input,
          {
            type: "text",
            className: "grp-scope-input",
            value: commitScope,
            onChange: (e) => setCommitScope(e.target.value),
            placeholder: "scope (optional)",
            "aria-label": "Commit scope"
          }
        ),
        /* @__PURE__ */ jsx3(
          Input,
          {
            type: "text",
            className: "grp-subject-input",
            value: commitSubject,
            onChange: (e) => setCommitSubject(e.target.value),
            placeholder: "Commit subject (imperative summary)...",
            "aria-label": "Commit subject"
          }
        ),
        /* @__PURE__ */ jsxs3(
          Button,
          {
            type: "submit",
            variant: "default",
            size: "sm",
            disabled: committing || !commitSubject.trim(),
            children: [
              /* @__PURE__ */ jsx3(Rocket, { size: 13, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx3("span", { children: committing ? "Committing..." : selectedPaths.size > 0 ? `Stage (${selectedPaths.size}) & Commit` : "Stage & Commit" })
            ]
          }
        )
      ] })
    ] })
  ] });
}

// examples/plugins/git-release-pilot/src/client/surface/ReleaseNotesTab.tsx
import { jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
function ReleaseNotesTab({
  Badge,
  Button,
  Input,
  releaseVersion,
  commitLimit,
  changelogMarkdown,
  changelogTotal,
  groupBadges,
  loadingChangelog,
  copiedMarkdown,
  writingChangelog,
  setReleaseVersion,
  setCommitLimit,
  handleCopyChangelog,
  handleWriteChangelog
}) {
  return /* @__PURE__ */ jsxs4("div", { className: "grp-section", children: [
    /* @__PURE__ */ jsxs4("div", { className: "grp-card-muted grp-release-controls", children: [
      /* @__PURE__ */ jsxs4("div", { className: "grp-release-left", children: [
        /* @__PURE__ */ jsxs4("label", { className: "grp-version-label", children: [
          /* @__PURE__ */ jsx4("span", { children: "Version" }),
          /* @__PURE__ */ jsx4(
            Input,
            {
              type: "text",
              className: "grp-version-input",
              value: releaseVersion,
              onChange: (e) => setReleaseVersion(e.target.value),
              placeholder: "Unreleased or v1.2.0",
              "aria-label": "Release version"
            }
          )
        ] }),
        /* @__PURE__ */ jsxs4("div", { className: "grp-limit-group", children: [
          /* @__PURE__ */ jsx4("span", { className: "grp-limit-label", children: "Commits:" }),
          COMMIT_LIMIT_OPTIONS.map((n) => /* @__PURE__ */ jsx4(
            "button",
            {
              type: "button",
              className: "grp-chip-btn",
              "data-active": commitLimit === n,
              onClick: () => setCommitLimit(n),
              children: n
            },
            n
          ))
        ] })
      ] }),
      /* @__PURE__ */ jsxs4("div", { className: "grp-release-right", children: [
        /* @__PURE__ */ jsxs4(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "sm",
            onClick: handleCopyChangelog,
            disabled: !changelogMarkdown || loadingChangelog,
            children: [
              copiedMarkdown ? /* @__PURE__ */ jsx4(Check, { size: 13, "aria-hidden": "true" }) : /* @__PURE__ */ jsx4(Copy, { size: 13, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx4("span", { children: copiedMarkdown ? "Copied" : "Copy Markdown" })
            ]
          }
        ),
        /* @__PURE__ */ jsxs4(
          Button,
          {
            type: "button",
            variant: "default",
            size: "sm",
            onClick: handleWriteChangelog,
            disabled: writingChangelog || loadingChangelog || !changelogMarkdown,
            children: [
              /* @__PURE__ */ jsx4(Save, { size: 13, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx4("span", { children: writingChangelog ? "Writing..." : "Write CHANGELOG.md" })
            ]
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs4("div", { className: "grp-breakdown", children: [
      /* @__PURE__ */ jsx4(FileText, { size: 13, "aria-hidden": "true" }),
      /* @__PURE__ */ jsxs4("span", { children: [
        changelogTotal,
        " commit(s) analyzed"
      ] }),
      groupBadges.map(([groupKey, count]) => /* @__PURE__ */ jsxs4(Badge, { variant: "secondary", children: [
        groupKey,
        ": ",
        count
      ] }, groupKey))
    ] }),
    /* @__PURE__ */ jsx4("pre", { className: "grp-pre", children: loadingChangelog ? "Generating Conventional Changelog preview..." : changelogMarkdown || "No commits found." })
  ] });
}

// examples/plugins/git-release-pilot/src/client/surface/ReleasePilotSurface.tsx
import { jsx as jsx5, jsxs as jsxs5 } from "react/jsx-runtime";
function ReleasePilotSurface({
  refreshSeq,
  projectId,
  params,
  sdk,
  pendingDiffStore,
  DiffBlock,
  Button,
  Badge,
  Input
}) {
  const initialDiffPath = useMemo3(() => {
    const fromParams = parseOpenDiffArgs(params).path;
    if (fromParams) return fromParams;
    return pendingDiffStore.getLatest(projectId)?.path ?? "";
  }, [params, projectId]);
  const [activeTab, setActiveTab] = useState3("composer");
  const [branch, setBranch] = useState3("HEAD");
  const [files, setFiles] = useState3([]);
  const [selectedPaths, setSelectedPaths] = useState3(() => /* @__PURE__ */ new Set());
  const [activeFilePath, setActiveFilePath] = useState3(initialDiffPath);
  const [diffText, setDiffText] = useState3("");
  const [loadingOverview, setLoadingOverview] = useState3(false);
  const [loadingDiff, setLoadingDiff] = useState3(false);
  const [error, setError] = useState3("");
  const [localRefresh, setLocalRefresh] = useState3(0);
  const projectGenRef = useRef2(0);
  const overviewGenRef = useRef2(0);
  const changelogGenRef = useRef2(0);
  const explicitDiffPathRef = useRef2(initialDiffPath);
  const prevProjectIdRef = useRef2(projectId);
  const initializedSelectionRef = useRef2(false);
  const copyTimerRef = useRef2(null);
  const [commitType, setCommitType] = useState3("feat");
  const [commitScope, setCommitScope] = useState3("");
  const [commitSubject, setCommitSubject] = useState3("");
  const [committing, setCommitting] = useState3(false);
  const [releaseVersion, setReleaseVersion] = useState3("Unreleased");
  const [commitLimit, setCommitLimit] = useState3(20);
  const [changelogMarkdown, setChangelogMarkdown] = useState3("");
  const [changelogCounts, setChangelogCounts] = useState3({});
  const [changelogTotal, setChangelogTotal] = useState3(0);
  const [loadingChangelog, setLoadingChangelog] = useState3(false);
  const [writingChangelog, setWritingChangelog] = useState3(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState3(false);
  useEffect3(() => {
    return () => {
      projectGenRef.current += 1;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);
  useEffect3(() => {
    return pendingDiffStore.subscribe((req) => {
      if (req.projectId !== null && req.projectId !== projectId) return;
      pendingDiffStore.consume(projectId);
      explicitDiffPathRef.current = req.path;
      setActiveTab("composer");
      setActiveFilePath(req.path);
      setLocalRefresh((n) => n + 1);
    });
  }, [projectId]);
  useEffect3(() => {
    const paramPath = parseOpenDiffArgs(params).path;
    if (paramPath) {
      pendingDiffStore.consume(projectId);
      explicitDiffPathRef.current = paramPath;
      setActiveTab("composer");
      setActiveFilePath(paramPath);
      return;
    }
    const pending = pendingDiffStore.consume(projectId);
    if (pending) {
      explicitDiffPathRef.current = pending.path;
      setActiveTab("composer");
      setActiveFilePath(pending.path);
    }
  }, [params, projectId]);
  const loadOverview = useCallback2(async () => {
    const gen = ++overviewGenRef.current;
    setLoadingOverview(true);
    setError("");
    try {
      const res = await sdk.worker.call("git.overview", { limit: 30 });
      if (overviewGenRef.current !== gen) return;
      const nextFiles = Array.isArray(res?.files) ? res.files : [];
      setBranch(res?.branch || "HEAD");
      setFiles(nextFiles);
      setSelectedPaths((prev) => {
        const validPaths = new Set(nextFiles.map((f) => f.path));
        if (!initializedSelectionRef.current) {
          initializedSelectionRef.current = true;
          return validPaths;
        }
        const next = /* @__PURE__ */ new Set();
        for (const p of prev) {
          if (validPaths.has(p)) next.add(p);
        }
        return next;
      });
      setActiveFilePath((prev) => {
        if (prev && (nextFiles.some((f) => f.path === prev) || explicitDiffPathRef.current === prev)) {
          return prev;
        }
        return nextFiles[0]?.path || "";
      });
    } catch (err) {
      if (overviewGenRef.current !== gen) return;
      setError(getErrorMessage(err));
    } finally {
      if (overviewGenRef.current === gen) {
        setLoadingOverview(false);
      }
    }
  }, []);
  useEffect3(() => {
    overviewGenRef.current += 1;
    changelogGenRef.current += 1;
    if (prevProjectIdRef.current !== projectId) {
      prevProjectIdRef.current = projectId;
      projectGenRef.current += 1;
      explicitDiffPathRef.current = "";
      initializedSelectionRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      setBranch("HEAD");
      setFiles([]);
      setSelectedPaths(/* @__PURE__ */ new Set());
      setActiveFilePath("");
      setDiffText("");
      setError("");
      setCommitSubject("");
      setCommitScope("");
      setCommitting(false);
      setWritingChangelog(false);
      setCopiedMarkdown(false);
      setChangelogMarkdown("");
      setChangelogCounts({});
      setChangelogTotal(0);
    }
    void loadOverview();
    return () => {
      overviewGenRef.current += 1;
      changelogGenRef.current += 1;
    };
  }, [loadOverview, refreshSeq, localRefresh, projectId]);
  useEffect3(() => {
    if (activeTab !== "composer") return;
    let alive = true;
    setLoadingDiff(true);
    void sdk.worker.call("git.fileDiff", activeFilePath ? { path: activeFilePath } : {}).then((res) => {
      if (alive) setDiffText(String(res?.diff ?? ""));
    }).catch((err) => {
      if (alive) setError(getErrorMessage(err));
    }).finally(() => {
      if (alive) setLoadingDiff(false);
    });
    return () => {
      alive = false;
    };
  }, [activeTab, activeFilePath, refreshSeq, localRefresh, projectId]);
  const loadChangelogPreview = useCallback2(async () => {
    const gen = ++changelogGenRef.current;
    setLoadingChangelog(true);
    setError("");
    try {
      const res = await sdk.worker.call("release.previewChangelog", {
        version: releaseVersion,
        limit: commitLimit
      });
      if (changelogGenRef.current !== gen) return;
      setChangelogMarkdown(String(res?.markdown ?? ""));
      setChangelogCounts(
        res?.groupCounts && typeof res.groupCounts === "object" ? res.groupCounts : {}
      );
      setChangelogTotal(Number(res?.totalCommits || 0));
    } catch (err) {
      if (changelogGenRef.current !== gen) return;
      setError(getErrorMessage(err));
    } finally {
      if (changelogGenRef.current === gen) {
        setLoadingChangelog(false);
      }
    }
  }, [releaseVersion, commitLimit]);
  useEffect3(() => {
    if (activeTab !== "release") return;
    void loadChangelogPreview();
  }, [activeTab, loadChangelogPreview, refreshSeq, localRefresh, projectId]);
  const toggleFileSelection = (filePath) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };
  const selectAllFiles = () => {
    setSelectedPaths(new Set(files.map((f) => f.path)));
  };
  const selectNoFiles = () => {
    setSelectedPaths(/* @__PURE__ */ new Set());
  };
  const formattedCommitMessage = useMemo3(() => {
    const subject = commitSubject.trim();
    if (!subject) return "";
    const scope = commitScope.trim();
    return scope ? `${commitType}(${scope}): ${subject}` : `${commitType}: ${subject}`;
  }, [commitType, commitScope, commitSubject]);
  const handleStageAndCommit = async (e) => {
    e.preventDefault();
    if (!formattedCommitMessage) {
      sdk.ui.toast({
        message: "Enter a commit subject before committing.",
        tone: "warning",
        durationMs: 2200
      });
      return;
    }
    const gen = projectGenRef.current;
    setCommitting(true);
    setError("");
    try {
      const paths = [...selectedPaths];
      const res = await sdk.worker.call("git.stageAndCommit", {
        paths,
        message: formattedCommitMessage
      });
      if (projectGenRef.current !== gen) return;
      const shortOid = String(res?.oid || "").slice(0, 7);
      sdk.ui.toast({
        message: shortOid ? `Committed ${shortOid}: ${formattedCommitMessage}` : `Committed: ${formattedCommitMessage}`,
        tone: "success",
        durationMs: 2800
      });
      setCommitSubject("");
      setCommitScope("");
      initializedSelectionRef.current = false;
      setLocalRefresh((n) => n + 1);
    } catch (err) {
      if (projectGenRef.current !== gen) return;
      const msg = getErrorMessage(err);
      setError(msg);
      sdk.ui.toast({
        message: "Commit failed",
        detail: msg,
        tone: "error",
        durationMs: 3600
      });
    } finally {
      if (projectGenRef.current === gen) {
        setCommitting(false);
      }
    }
  };
  const handleCopyChangelog = () => {
    if (!changelogMarkdown) return;
    void copyText(changelogMarkdown).then(() => {
      setCopiedMarkdown(true);
      sdk.ui.toast({
        message: "Copied release notes Markdown to clipboard.",
        tone: "success",
        durationMs: 1800
      });
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedMarkdown(false);
        copyTimerRef.current = null;
      }, 1600);
    }).catch(() => {
      sdk.ui.toast({
        message: "Clipboard unavailable in this environment.",
        tone: "warning",
        durationMs: 2200
      });
    });
  };
  const handleWriteChangelog = async () => {
    const gen = projectGenRef.current;
    setWritingChangelog(true);
    setError("");
    try {
      const res = await sdk.worker.call("release.writeChangelog", {
        version: releaseVersion,
        limit: commitLimit,
        markdown: changelogMarkdown
      });
      if (projectGenRef.current !== gen) return;
      sdk.ui.toast({
        message: res?.created ? `Created CHANGELOG.md (${res.version || releaseVersion})` : `Updated CHANGELOG.md (${res?.version || releaseVersion})`,
        tone: "success",
        durationMs: 2600
      });
      setLocalRefresh((n) => n + 1);
    } catch (err) {
      if (projectGenRef.current !== gen) return;
      const msg = getErrorMessage(err);
      setError(msg);
      sdk.ui.toast({
        message: "Failed to write CHANGELOG.md",
        detail: msg,
        tone: "error",
        durationMs: 3600
      });
    } finally {
      if (projectGenRef.current === gen) {
        setWritingChangelog(false);
      }
    }
  };
  const groupBadges = useMemo3(() => {
    return Object.entries(changelogCounts).filter(([, count]) => Number(count) > 0);
  }, [changelogCounts]);
  const isRefreshing = loadingOverview || loadingDiff || loadingChangelog;
  return /* @__PURE__ */ jsxs5("div", { "data-plugin-id": PLUGIN_ID, className: "grp-surface", children: [
    /* @__PURE__ */ jsxs5("div", { className: "grp-header", children: [
      /* @__PURE__ */ jsxs5("div", { className: "grp-header-left", children: [
        /* @__PURE__ */ jsxs5("div", { className: "grp-tabs", role: "tablist", "aria-label": "Git Release Pilot views", children: [
          /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": activeTab === "composer",
              className: "grp-tab",
              "data-active": activeTab === "composer",
              onClick: () => setActiveTab("composer"),
              children: [
                /* @__PURE__ */ jsx5(GitCommitHorizontal, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx5("span", { children: "Commit Composer" }),
                files.length > 0 && /* @__PURE__ */ jsx5("span", { className: "grp-pill grp-pill-warning", children: files.length })
              ]
            }
          ),
          /* @__PURE__ */ jsxs5(
            "button",
            {
              type: "button",
              role: "tab",
              "aria-selected": activeTab === "release",
              className: "grp-tab",
              "data-active": activeTab === "release",
              onClick: () => setActiveTab("release"),
              children: [
                /* @__PURE__ */ jsx5(Tag, { size: 13, "aria-hidden": "true" }),
                /* @__PURE__ */ jsx5("span", { children: "Release Notes" })
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsxs5("span", { className: "grp-branch-pill", children: [
          /* @__PURE__ */ jsx5(GitBranch, { size: 12, "aria-hidden": "true" }),
          /* @__PURE__ */ jsx5("span", { children: branch })
        ] })
      ] }),
      /* @__PURE__ */ jsxs5("div", { className: "grp-header-actions", children: [
        sdk.workbench?.git?.isAvailable?.() && /* @__PURE__ */ jsxs5(
          Button,
          {
            type: "button",
            variant: "outline",
            size: "xs",
            onClick: () => {
              const req = activeTab === "release" ? sdk.workbench.git.openPanel?.({ tab: "history" }) : activeFilePath ? sdk.workbench.git.openDiff?.({ path: activeFilePath }) : sdk.workbench.git.openPanel?.({ tab: "files" });
              void req?.then((res) => {
                if (!res.ok) {
                  sdk.ui.toast({
                    message: res.message || "Unable to open host Git panel.",
                    tone: "warning",
                    durationMs: 2200
                  });
                }
              }).catch((err) => {
                sdk.ui.toast({
                  message: err instanceof Error ? err.message : "Unable to open host Git panel.",
                  tone: "warning",
                  durationMs: 2200
                });
              });
            },
            title: "Open in Workbench Git Panel",
            children: [
              /* @__PURE__ */ jsx5(ExternalLink, { size: 12, "aria-hidden": "true" }),
              /* @__PURE__ */ jsx5("span", { children: "Host Git" })
            ]
          }
        ),
        /* @__PURE__ */ jsx5(
          Button,
          {
            type: "button",
            variant: "ghost",
            size: "icon-xs",
            onClick: () => setLocalRefresh((n) => n + 1),
            title: "Refresh Git state",
            "aria-label": "Refresh Git state",
            children: /* @__PURE__ */ jsx5(
              RefreshCw,
              {
                size: 13,
                className: isRefreshing ? "grp-spin" : void 0,
                "aria-hidden": "true"
              }
            )
          }
        )
      ] })
    ] }),
    error && /* @__PURE__ */ jsxs5("div", { className: "grp-error", role: "alert", children: [
      /* @__PURE__ */ jsx5(TriangleExclamationPoint, { size: 14, "aria-hidden": "true" }),
      /* @__PURE__ */ jsx5("span", { children: error })
    ] }),
    activeTab === "composer" ? /* @__PURE__ */ jsx5(
      CommitComposerTab,
      {
        Button,
        Input,
        DiffBlock,
        files,
        selectedPaths,
        activeFilePath,
        loadingOverview,
        diffText,
        loadingDiff,
        commitType,
        commitScope,
        commitSubject,
        committing,
        formattedCommitMessage,
        setActiveFilePath,
        toggleFileSelection,
        selectAllFiles,
        selectNoFiles,
        setCommitType,
        setCommitScope,
        setCommitSubject,
        handleStageAndCommit
      }
    ) : /* @__PURE__ */ jsx5(
      ReleaseNotesTab,
      {
        Badge,
        Button,
        Input,
        releaseVersion,
        commitLimit,
        changelogMarkdown,
        changelogTotal,
        groupBadges,
        loadingChangelog,
        copiedMarkdown,
        writingChangelog,
        setReleaseVersion,
        setCommitLimit,
        handleCopyChangelog,
        handleWriteChangelog
      }
    )
  ] });
}

// examples/plugins/git-release-pilot/src/client/index.tsx
import { jsx as jsx6 } from "react/jsx-runtime";
var stylesText = [
  styles_default,
  surface_default,
  composer_default,
  reduced_motion_default
].join("\n\n");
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
var activeCleanup = null;
function activate(sdk) {
  activeCleanup?.();
  const disposeStyles = injectStyles();
  const pendingDiffStore = createPendingDiffStore();
  const disposeAll = () => {
    pendingDiffStore.clear();
    disposeStyles();
    if (activeCleanup === disposeAll) {
      activeCleanup = null;
    }
  };
  activeCleanup = disposeAll;
  const DiffBlock = sdk.ui.components.DiffBlock;
  const Button = sdk.ui.components.Button;
  const Badge = sdk.ui.components.Badge;
  const Input = sdk.ui.components.Input;
  const openPilotSurface = () => {
    sdk.ui.openSurface({
      surfaceId: "release-pilot",
      resourceKey: "release-pilot",
      title: "Git Release Pilot"
    });
  };
  const openDiffSurface = (filePath, targetProjectId) => {
    const cleanPath = typeof filePath === "string" ? filePath.trim() : "";
    pendingDiffStore.publish(cleanPath, targetProjectId ?? null);
    sdk.ui.openSurface({
      surfaceId: "release-pilot",
      resourceKey: "release-pilot",
      title: "Git Release Pilot",
      params: cleanPath ? { path: cleanPath, tab: "composer" } : { tab: "composer" }
    });
    return { opened: true, path: cleanPath || null };
  };
  sdk.ui.registerSlot({
    id: "git-changes",
    slot: "ide-sidebar",
    title: "Source Control",
    label: "Git",
    icon: "git-branch",
    order: 30,
    keepAlive: true,
    projectScoped: true,
    render: ({ projectId }) => /* @__PURE__ */ jsx6(
      GitSidebarSlot,
      {
        pluginId: PLUGIN_ID,
        projectId,
        sdk,
        Button,
        Input,
        commitTypes: COMMIT_TYPES,
        getStatusBadge: gitStatusBadge,
        getErrorMessage,
        onOpenDiff: (path, targetProjectId) => {
          openDiffSurface(path, targetProjectId);
        },
        onOpenStudio: openPilotSurface
      }
    )
  });
  sdk.ui.registerSlot({
    id: "release-status",
    slot: "status-bar",
    title: "Git Release Pilot",
    order: 35,
    render: (props) => /* @__PURE__ */ jsx6(ReleaseStatusSlot, { ...props, sdk, onOpenPilot: openPilotSurface })
  });
  sdk.ui.registerSurface({
    id: "release-pilot",
    title: "Git Release Pilot",
    singleton: true,
    hostGroup: "ide-main",
    render: (props) => /* @__PURE__ */ jsx6(
      ReleasePilotSurface,
      {
        ...props,
        sdk,
        pendingDiffStore,
        DiffBlock,
        Button,
        Badge,
        Input
      }
    )
  });
  sdk.ui.registerCommand({
    id: "open-pilot",
    title: "Git Release Pilot: Open Commit & Release Studio",
    run: () => openPilotSurface()
  });
  sdk.ui.registerCommand({
    id: "open-diff",
    title: "Git Release Pilot: Open File Diff",
    run: (args) => {
      const { path, projectId: targetProjectId } = parseOpenDiffArgs(args);
      return openDiffSurface(path, targetProjectId);
    }
  });
  return disposeAll;
}
function deactivate() {
  activeCleanup?.();
  activeCleanup = null;
}
export {
  activate,
  deactivate
};
