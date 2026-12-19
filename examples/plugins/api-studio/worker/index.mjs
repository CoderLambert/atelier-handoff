// Built by scripts/build-plugins.mts from src/worker — do not edit worker/index.mjs directly.
import { createRequire as __atelierCreateRequire } from 'node:module';
const require = __atelierCreateRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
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
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap;
    exports.isNode = isNode;
    exports.isPair = isPair;
    exports.isScalar = isScalar;
    exports.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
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
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visit_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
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
        } else if (identity.isPair(node)) {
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
      if (identity.isDocument(node)) {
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
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visitAsync_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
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
        } else if (identity.isPair(node)) {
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
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path);
      return void 0;
    }
    function replaceNode(key, path, node) {
      const parent = path[path.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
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
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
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
    exports.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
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
    exports.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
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
    exports.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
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
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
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
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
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
        const { anchors: anchors2, doc, maxAliasCount } = ctx;
        const source = this.resolve(doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        let data = anchors2.get(source);
        if (!data) {
          toJS.toJS(source, null, ctx);
          data = anchors2.get(source);
        }
        if (data?.res === void 0) {
          const msg = "This should not happen: Alias anchor was not resolved?";
          throw new ReferenceError(msg);
        }
        if (maxAliasCount >= 0) {
          data.count += 1;
          if (data.aliasCount === 0)
            data.aliasCount = getAliasCount(doc, source, anchors2);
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
          anchors.anchorIsValid(this.source);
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
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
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
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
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
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path, value) {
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
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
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
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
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
          if (identity.isCollection(node))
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
        if (identity.isCollection(node))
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
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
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
        return identity.isCollection(node) ? node.hasIn(rest) : false;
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
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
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
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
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
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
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
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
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
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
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
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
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
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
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
    exports.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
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
      if (identity.isScalar(item)) {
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
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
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
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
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
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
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
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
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
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      value = ctx && identity.isAlias(value) ? value.resolve(ctx.doc) : value;
      if (identity.isSeq(value))
        for (const it of value.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(value))
        for (const it of value)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, value);
    }
    function mergeValue(ctx, map, value) {
      const source = ctx && identity.isAlias(value) ? value.resolve(ctx.doc) : value;
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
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
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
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
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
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
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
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
        let str = stringify.stringify(item, itemCtx, () => comment = null);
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
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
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
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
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
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap;
    exports.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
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
        return !keepScalar && identity.isScalar(it) ? it.value : it;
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
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^\d/.test(n)) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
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
        createNode: () => new Scalar.Scalar(null),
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
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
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
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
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
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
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
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (Collection.isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (Collection.isEmptyPath(path))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (Collection.isEmptyPath(path))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (Collection.isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return foldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return foldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function foldLines(source) {
      let first, line;
      try {
        first = new RegExp("(.*?)(?<![ 	])[ 	]*\r?\n", "sy");
        line = new RegExp("[ 	]*(.*?)(?:(?<![ 	])[ 	]*)?\r?\n", "sy");
      } catch {
        first = /(.*?)[ \t]*\r?\n/sy;
        line = /[ \t]*(.*?)[ \t]*\r?\n/sy;
      }
      let match = first.exec(source);
      if (!match)
        return source;
      let res = match[1];
      let sep = " ";
      let pos = first.lastIndex;
      line.lastIndex = pos;
      while (match = line.exec(source)) {
        if (match[1] === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + match[1];
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = { x: 2, u: 4, U: 8 }[next];
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      if (isNaN(code)) {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
      return String.fromCodePoint(code);
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          Array.prototype.push.apply(doc.errors, this.errors);
          Array.prototype.push.apply(doc.warnings, this.warnings);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path) => {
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
    visit.parentCollection = (cst, path) => {
      const parent = visit.itemAtPath(cst, path.slice(0, -1));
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
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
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
    exports.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return yield* this.parseBlockStart();
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        switch (this.charAt(0)) {
          case "!":
            return (yield* this.pushTag()) + (yield* this.pushSpaces(true)) + (yield* this.pushIndicators());
          case "&":
            return (yield* this.pushUntil(isNotAnchorChar)) + (yield* this.pushSpaces(true)) + (yield* this.pushIndicators());
          case "-":
          // this is an error
          case "?":
          // this is an error outside flow collections
          case ":": {
            const inFlow = this.flowLevel > 0;
            const ch1 = this.charAt(1);
            if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
              if (!inFlow)
                this.indentNext = this.indentValue + 1;
              else if (this.flowKey)
                this.flowKey = false;
              return (yield* this.pushCount(1)) + (yield* this.pushSpaces(true)) + (yield* this.pushIndicators());
            }
          }
        }
        return 0;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                Array.prototype.push.apply(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              Array.prototype.push.apply(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  Array.prototype.push.apply(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  Array.prototype.push.apply(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit.visit;
    exports.visitAsync = visit.visitAsync;
  }
});

// examples/plugins/api-studio/src/worker/index.ts
import { randomUUID as randomUUID2 } from "node:crypto";

// examples/plugins/api-studio/src/shared/types.ts
var PLUGIN_ID = "community.api-studio";
var MAX_HISTORY_ENTRIES = 50;
var MAX_RESPONSE_BYTES = 512 * 1024;
var DEFAULT_HTTP_TIMEOUT_MS = 8500;
var MAX_RPC_HTTP_TIMEOUT_MS = 9e3;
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
function createEmptyEndpoint(overrides) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: overrides?.id ?? `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: overrides?.name ?? "New Request",
    folderId: overrides?.folderId ?? null,
    method: overrides?.method ?? "GET",
    url: overrides?.url ?? "",
    description: overrides?.description,
    params: overrides?.params ?? [],
    headers: overrides?.headers ?? [],
    auth: overrides?.auth ?? { type: "none" },
    body: overrides?.body ?? { mode: "none", content: "" },
    extractions: overrides?.extractions ?? [],
    assertions: overrides?.assertions ?? [],
    requestSchema: overrides?.requestSchema,
    responseSchema: overrides?.responseSchema,
    docMeta: overrides?.docMeta,
    source: overrides?.source ?? { kind: "manual" },
    updatedAt: overrides?.updatedAt ?? now
  };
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
function redactKeyValueRows(rows, mode, secretValues = []) {
  return rows.map((row) => {
    const sensitive = mode === "header" ? isSensitiveHeaderName(row.key) : isSensitiveQueryKey(row.key);
    return {
      ...row,
      value: sensitive ? REDACTED_VALUE : redactSecretsInString(row.value, secretValues)
    };
  });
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
    } : void 0
  };
}
function redactEndpointForExternal(endpoint, secretValues = []) {
  const auth = endpoint.auth.type === "bearer" ? {
    type: "bearer",
    token: endpoint.auth.token || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : ""
  } : endpoint.auth.type === "basic" ? {
    type: "basic",
    username: endpoint.auth.username,
    password: endpoint.auth.password || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : ""
  } : endpoint.auth.type === "apikey" ? {
    ...endpoint.auth,
    value: endpoint.auth.value || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : ""
  } : { type: "none" };
  return {
    ...endpoint,
    url: redactUrl(endpoint.url, secretValues),
    params: redactKeyValueRows(endpoint.params, "query", secretValues),
    headers: redactKeyValueRows(endpoint.headers, "header", secretValues),
    auth,
    body: {
      ...endpoint.body,
      content: redactSecretsInString(endpoint.body.content, secretValues),
      formRows: endpoint.body.formRows ? redactKeyValueRows(endpoint.body.formRows, "query", secretValues) : void 0
    }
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
  if (endpoint.body.mode === "json" || endpoint.body.mode === "text" || endpoint.body.mode === "raw") {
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

// examples/plugins/api-studio/src/shared/importers.ts
var import_yaml = __toESM(require_dist(), 1);

// examples/plugins/api-studio/src/shared/schema-engine.ts
function asSchemaObject(val) {
  return val && typeof val === "object" && !Array.isArray(val) ? val : null;
}
function resolveSchemaRef(schema, rootDoc, visited = /* @__PURE__ */ new Set()) {
  const obj = asSchemaObject(schema);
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
  const schema = resolveSchemaRef(rawSchema, rootDoc);
  if (!schema) return {};
  if (schema.example !== void 0) return schema.example;
  if (schema.default !== void 0) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged = mergeAllOf(schema.allOf, rootDoc, depth + 1);
    return generateExampleFromSchema(merged, rootDoc, depth + 1, fieldHint);
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    return generateExampleFromSchema(schema.oneOf[0], rootDoc, depth + 1, fieldHint);
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    return generateExampleFromSchema(schema.anyOf[0], rootDoc, depth + 1, fieldHint);
  }
  const rawType = Array.isArray(schema.type) ? schema.type.find((t) => t !== "null") ?? schema.type[0] : schema.type;
  const inferredType = typeof rawType === "string" ? rawType : schema.properties ? "object" : schema.items ? "array" : "string";
  switch (inferredType) {
    case "object": {
      const result = {};
      const props = asSchemaObject(schema.properties);
      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          result[key] = generateExampleFromSchema(propSchema, rootDoc, depth + 1, key);
        }
      }
      return result;
    }
    case "array": {
      const itemExample = generateExampleFromSchema(schema.items, rootDoc, depth + 1, fieldHint);
      return [itemExample];
    }
    case "integer": {
      const min = typeof schema.minimum === "number" ? schema.minimum : 1;
      return Math.ceil(min);
    }
    case "number": {
      const min = typeof schema.minimum === "number" ? schema.minimum : 12.5;
      return min;
    }
    case "boolean":
      return true;
    case "null":
      return null;
    case "string":
    default:
      return sampleStringForFormat(
        typeof schema.format === "string" ? schema.format : void 0,
        fieldHint
      );
  }
}
function getRuntimeType(val) {
  if (val === null) return "null";
  if (Array.isArray(val)) return "array";
  return typeof val;
}
function matchesSchemaType(val, expectedType) {
  const actual = getRuntimeType(val);
  if (expectedType === "integer") {
    return typeof val === "number" && Number.isInteger(val);
  }
  if (expectedType === "number") {
    return typeof val === "number" && Number.isFinite(val);
  }
  return actual === expectedType;
}
function validateResponseAgainstSchema(data, rawSchema, rootDoc) {
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (!rawSchema) {
    return { checked: false, valid: true, violations: [], checkedAt };
  }
  const violations = [];
  const MAX_VIOLATIONS = 40;
  function walk(val, nodeSchema, path, depth) {
    if (violations.length >= MAX_VIOLATIONS || depth > 10) return;
    const schema = resolveSchemaRef(nodeSchema, rootDoc);
    if (!schema) return;
    if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
      const merged = mergeAllOf(schema.allOf, rootDoc, depth + 1);
      walk(val, merged, path, depth + 1);
      return;
    }
    if (val === null && schema.nullable === true) {
      return;
    }
    const expectedTypes = Array.isArray(schema.type) ? schema.type.filter((t) => typeof t === "string") : typeof schema.type === "string" ? [schema.type] : schema.properties ? ["object"] : schema.items ? ["array"] : [];
    if (expectedTypes.length > 0) {
      const matched = expectedTypes.some((t) => matchesSchemaType(val, t));
      if (!matched) {
        violations.push({
          path,
          kind: "type-mismatch",
          expected: expectedTypes.join(" | "),
          actual: getRuntimeType(val),
          message: `Expected ${expectedTypes.join(" | ")}, got ${getRuntimeType(val)}`
        });
        return;
      }
    }
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      const enumHit = schema.enum.some((candidate) => candidate === val);
      if (!enumHit) {
        violations.push({
          path,
          kind: "enum-mismatch",
          expected: schema.enum.map((v) => JSON.stringify(v)).join(", "),
          actual: JSON.stringify(val),
          message: `Value ${JSON.stringify(val)} is not in enum [${schema.enum.map((v) => JSON.stringify(v)).join(", ")}]`
        });
      }
    }
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      const objVal = val;
      const required = Array.isArray(schema.required) ? schema.required.filter((r) => typeof r === "string") : [];
      for (const reqKey of required) {
        if (!Object.prototype.hasOwnProperty.call(objVal, reqKey) || objVal[reqKey] === void 0) {
          violations.push({
            path: `${path}.${reqKey}`,
            kind: "missing-required",
            expected: "required field",
            actual: "missing",
            message: `Missing required field "${reqKey}"`
          });
        }
      }
      const props = asSchemaObject(schema.properties);
      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          if (Object.prototype.hasOwnProperty.call(objVal, key) && objVal[key] !== void 0) {
            walk(objVal[key], propSchema, `${path}.${key}`, depth + 1);
          }
        }
      }
    } else if (Array.isArray(val) && schema.items) {
      const sampleCount = Math.min(val.length, 20);
      for (let i = 0; i < sampleCount; i++) {
        walk(val[i], schema.items, `${path}[${i}]`, depth + 1);
      }
    }
  }
  walk(data, rawSchema, "$", 0);
  return {
    checked: true,
    valid: violations.length === 0,
    violations,
    checkedAt
  };
}

// examples/plugins/api-studio/src/shared/importers.ts
var METHOD_SET = new Set(HTTP_METHODS);
function normalizeMethod(raw, fallback = "GET") {
  const upper = String(raw ?? "").trim().toUpperCase();
  return METHOD_SET.has(upper) ? upper : fallback;
}
function makeId(prefix, seed) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}
function kvRow(key, value, enabled = true, description, required) {
  return {
    id: makeId("kv", `${key}:${value}:${Math.random()}`),
    key,
    value,
    enabled,
    ...description ? { description } : {},
    ...required ? { required: true } : {}
  };
}
function tokenizeShellArgs(command) {
  const normalized = command.replace(/\\\r?\n/gu, " ").replace(/\^\r?\n/gu, " ").trim();
  const tokens = [];
  let current = "";
  let quote = null;
  let hasToken = false;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === "\\" && i + 1 < normalized.length) {
        const next = normalized[i + 1];
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          current += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (ch === "\\" && i + 1 < normalized.length) {
      current += normalized[i + 1];
      hasToken = true;
      i += 1;
      continue;
    }
    if (/\s/u.test(ch)) {
      if (hasToken || current.length > 0) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken || current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}
function parseCurlCommand(rawCurl) {
  const tokens = tokenizeShellArgs(rawCurl);
  if (tokens.length === 0) {
    throw new Error("Empty cURL command.");
  }
  let idx = tokens[0]?.toLowerCase() === "curl" ? 1 : 0;
  let method = null;
  let url = "";
  let forceGet = false;
  const headers = [];
  const dataChunks = [];
  let auth = { type: "none" };
  while (idx < tokens.length) {
    const token = tokens[idx];
    if (token === "-X" || token === "--request") {
      method = normalizeMethod(tokens[idx + 1], "GET");
      idx += 2;
      continue;
    }
    if (token === "-H" || token === "--header") {
      const headerStr = tokens[idx + 1] ?? "";
      const sep = headerStr.indexOf(":");
      if (sep > 0) {
        const key = headerStr.slice(0, sep).trim();
        const val = headerStr.slice(sep + 1).trim();
        if (key.toLowerCase() === "authorization" && val.toLowerCase().startsWith("bearer ")) {
          auth = { type: "bearer", token: val.slice(7).trim() };
        } else {
          headers.push(kvRow(key, val));
        }
      }
      idx += 2;
      continue;
    }
    if (token === "-d" || token === "--data" || token === "--data-raw" || token === "--data-binary" || token === "--data-urlencode") {
      dataChunks.push(tokens[idx + 1] ?? "");
      idx += 2;
      continue;
    }
    if (token === "-u" || token === "--user") {
      const pair = tokens[idx + 1] ?? "";
      const colon = pair.indexOf(":");
      auth = colon >= 0 ? { type: "basic", username: pair.slice(0, colon), password: pair.slice(colon + 1) } : { type: "basic", username: pair, password: "" };
      idx += 2;
      continue;
    }
    if (token === "-G" || token === "--get") {
      forceGet = true;
      idx += 1;
      continue;
    }
    if (token === "--url") {
      url = tokens[idx + 1] ?? "";
      idx += 2;
      continue;
    }
    if (token === "--compressed" || token === "-k" || token === "--insecure" || token === "-L" || token === "--location" || token === "-s" || token === "--silent" || token === "-v" || token === "--verbose" || token === "-i" || token === "--include") {
      idx += 1;
      continue;
    }
    if (token.startsWith("-")) {
      const next = tokens[idx + 1];
      if (next && !next.startsWith("-") && !/^https?:\/\//iu.test(next)) {
        idx += 2;
      } else {
        idx += 1;
      }
      continue;
    }
    if (!url) {
      url = token;
    }
    idx += 1;
  }
  if (!url) {
    throw new Error("Could not find target URL in cURL command.");
  }
  const params = [];
  let cleanUrl = url;
  try {
    const parsed = new URL(url);
    for (const [k, v] of parsed.searchParams.entries()) {
      params.push(kvRow(k, v));
    }
    parsed.search = "";
    cleanUrl = parsed.toString();
  } catch {
  }
  let body = { mode: "none", content: "" };
  if (dataChunks.length > 0 && !forceGet) {
    const combined = dataChunks.join("&");
    const ctHeader = headers.find((h) => h.key.toLowerCase() === "content-type")?.value.toLowerCase() ?? "";
    if (ctHeader.includes("x-www-form-urlencoded")) {
      const formRows = [];
      for (const pair of combined.split("&")) {
        if (!pair) continue;
        const eq = pair.indexOf("=");
        const k = eq >= 0 ? decodeURIComponent(pair.slice(0, eq)) : decodeURIComponent(pair);
        const v = eq >= 0 ? decodeURIComponent(pair.slice(eq + 1)) : "";
        formRows.push(kvRow(k, v));
      }
      body = { mode: "form-urlencoded", content: "", formRows };
    } else {
      let isJson = ctHeader.includes("json");
      if (!isJson) {
        const trimmed = combined.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try {
            JSON.parse(trimmed);
            isJson = true;
          } catch {
            isJson = false;
          }
        }
      }
      body = {
        mode: isJson ? "json" : "text",
        content: combined
      };
    }
  } else if (dataChunks.length > 0 && forceGet) {
    for (const chunk of dataChunks) {
      for (const pair of chunk.split("&")) {
        if (!pair) continue;
        const eq = pair.indexOf("=");
        params.push(
          kvRow(
            eq >= 0 ? pair.slice(0, eq) : pair,
            eq >= 0 ? pair.slice(eq + 1) : ""
          )
        );
      }
    }
  }
  const finalMethod = forceGet ? "GET" : method ?? (dataChunks.length > 0 ? "POST" : "GET");
  let name = `${finalMethod} ${cleanUrl}`;
  try {
    const u = new URL(cleanUrl);
    name = `${finalMethod} ${u.pathname || "/"}`;
  } catch {
  }
  return createEmptyEndpoint({
    name,
    method: finalMethod,
    url: cleanUrl,
    params,
    headers,
    auth,
    body,
    source: { kind: "curl", origin: "curl" }
  });
}
function parseStructuredDocument(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("Empty import content.");
  }
  let parsed;
  try {
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      parsed = JSON.parse(trimmed);
    } else {
      parsed = (0, import_yaml.parse)(trimmed);
    }
  } catch {
    parsed = (0, import_yaml.parse)(trimmed);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Imported document must be a JSON or YAML object.");
  }
  return parsed;
}
function substituteServerVariables(rawUrl, rawVars) {
  if (!rawVars || typeof rawVars !== "object" || Array.isArray(rawVars)) return rawUrl;
  let resolved = rawUrl;
  for (const [varName, rawDef] of Object.entries(rawVars)) {
    if (!rawDef || typeof rawDef !== "object" || Array.isArray(rawDef)) continue;
    const defVal = rawDef.default;
    if (defVal !== void 0 && defVal !== null) {
      resolved = resolved.split(`{${varName}}`).join(String(defVal));
    }
  }
  return resolved;
}
function extractOpenApiServers(doc) {
  const seen = /* @__PURE__ */ new Set();
  const servers = [];
  const pushServer = (rawUrl, desc) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const normalized = trimmed === "/" ? "/" : trimmed.replace(/\/+$/u, "");
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    servers.push({
      url: normalized,
      ...desc && desc.trim() ? { description: desc.trim() } : {}
    });
  };
  if (Array.isArray(doc.servers) && doc.servers.length > 0) {
    for (const rawItem of doc.servers) {
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) continue;
      const item = rawItem;
      if (typeof item.url !== "string") continue;
      const resolvedUrl = substituteServerVariables(item.url, item.variables);
      const desc = typeof item.description === "string" ? item.description : void 0;
      pushServer(resolvedUrl, desc);
    }
    if (servers.length > 0) return servers;
  }
  if (typeof doc.host === "string" && doc.host.trim()) {
    const rawSchemes = Array.isArray(doc.schemes) ? doc.schemes.filter((s) => typeof s === "string" && s.trim().length > 0) : [];
    const schemes = rawSchemes.length > 0 ? rawSchemes : ["https"];
    const rawBasePath = typeof doc.basePath === "string" ? doc.basePath.trim() : "";
    const basePath = rawBasePath && !rawBasePath.startsWith("/") ? `/${rawBasePath}` : rawBasePath;
    for (const scheme of schemes) {
      pushServer(`${scheme.trim()}://${doc.host.trim()}${basePath}`);
    }
  }
  return servers;
}
function extractOpenApiBaseUrl(doc) {
  const servers = extractOpenApiServers(doc);
  const firstUsable = servers.find((s) => s.url !== "/");
  return firstUsable ? firstUsable.url : "{{baseUrl}}";
}
function dereferenceSchema(raw, doc, seenRefs = /* @__PURE__ */ new Set(), depth = 0) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  if (depth > 8) return raw;
  const obj = raw;
  if (typeof obj.$ref === "string") {
    if (seenRefs.has(obj.$ref)) {
      return { type: "object" };
    }
    const resolved = resolveSchemaRef(obj, doc);
    if (!resolved) return void 0;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(obj.$ref);
    const derefed = dereferenceSchema(resolved, doc, nextSeen, depth + 1);
    if (!derefed) return void 0;
    const siblings = {};
    let hasSiblings = false;
    for (const [k, v] of Object.entries(obj)) {
      if (k !== "$ref") {
        siblings[k] = v;
        hasSiblings = true;
      }
    }
    return hasSiblings ? { ...derefed, ...siblings } : derefed;
  }
  const out = { ...obj };
  if (obj.properties && typeof obj.properties === "object" && !Array.isArray(obj.properties)) {
    const nextProps = {};
    for (const [k, v] of Object.entries(obj.properties)) {
      nextProps[k] = dereferenceSchema(v, doc, seenRefs, depth + 1) ?? v;
    }
    out.properties = nextProps;
  }
  if (obj.items && typeof obj.items === "object") {
    out.items = dereferenceSchema(obj.items, doc, seenRefs, depth + 1) ?? obj.items;
  }
  if (obj.additionalProperties && typeof obj.additionalProperties === "object") {
    out.additionalProperties = dereferenceSchema(obj.additionalProperties, doc, seenRefs, depth + 1) ?? obj.additionalProperties;
  }
  for (const key of ["allOf", "oneOf", "anyOf"]) {
    if (Array.isArray(obj[key])) {
      out[key] = obj[key].map((item) => dereferenceSchema(item, doc, seenRefs, depth + 1) ?? item);
    }
  }
  return out;
}
function sortStatusCodes(codes) {
  const rank = (code) => {
    if (code === "200") return 0;
    if (code === "201") return 1;
    if (/^2\d\d$/u.test(code)) return 10 + Number(code);
    if (/^3\d\d$/u.test(code)) return 1e3 + Number(code);
    if (/^4\d\d$/u.test(code)) return 2e3 + Number(code);
    if (/^5\d\d$/u.test(code)) return 3e3 + Number(code);
    if (code === "default") return 9e3;
    return 9500;
  };
  return [...codes].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
function extractMediaExample(media) {
  if (media.example !== void 0) return media.example;
  if (media.examples && typeof media.examples === "object" && !Array.isArray(media.examples)) {
    for (const entry of Object.values(media.examples)) {
      if (entry && typeof entry === "object" && entry.value !== void 0) {
        return entry.value;
      }
    }
  }
  return void 0;
}
function extractResponsesMeta(operation, doc) {
  const responsesRaw = operation.responses;
  if (!responsesRaw || typeof responsesRaw !== "object") {
    return { responses: [] };
  }
  const respMap = responsesRaw;
  const sortedKeys = sortStatusCodes(Object.keys(respMap));
  const responses = [];
  for (const statusCode of sortedKeys) {
    const rawResp = resolveSchemaRef(respMap[statusCode], doc) ?? respMap[statusCode];
    if (!rawResp || typeof rawResp !== "object") continue;
    const description = typeof rawResp.description === "string" && rawResp.description.trim() ? rawResp.description.trim() : void 0;
    let contentType;
    let schema;
    let example;
    const content = rawResp.content;
    if (content && typeof content === "object" && !Array.isArray(content)) {
      const contentMap = content;
      const entries = Object.entries(contentMap);
      const picked = entries.find(([k]) => k.toLowerCase() === "application/json") ?? entries.find(([k]) => k.toLowerCase().includes("json")) ?? entries[0];
      if (picked && picked[1] && typeof picked[1] === "object") {
        contentType = picked[0];
        const media = picked[1];
        schema = dereferenceSchema(media.schema, doc);
        example = extractMediaExample(media);
      }
    } else if (rawResp.schema) {
      const produces = Array.isArray(operation.produces) ? operation.produces : Array.isArray(doc.produces) ? doc.produces : [];
      contentType = (produces.find((p) => typeof p === "string" && p.includes("json")) ?? (typeof produces[0] === "string" ? produces[0] : void 0)) || "application/json";
      schema = dereferenceSchema(rawResp.schema, doc);
      if (rawResp.examples && typeof rawResp.examples === "object") {
        const exMap = rawResp.examples;
        example = exMap[contentType] ?? Object.values(exMap)[0];
      }
    }
    responses.push({
      statusCode,
      ...description ? { description } : {},
      ...contentType ? { contentType } : {},
      ...schema ? { schema } : {},
      ...example !== void 0 ? { example } : {}
    });
  }
  const primary = responses.find((r) => r.statusCode === "200" && r.schema) ?? responses.find((r) => r.statusCode === "201" && r.schema) ?? responses.find((r) => /^2\d\d$/u.test(r.statusCode) && r.schema) ?? responses.find((r) => r.statusCode === "default" && r.schema);
  return { responses, primarySchema: primary?.schema };
}
function formatParamType(schema, param) {
  const rawType = typeof schema?.type === "string" ? schema.type : Array.isArray(schema?.type) ? schema.type.filter((t) => typeof t === "string").join(" | ") : typeof param.type === "string" ? param.type : "string";
  let type = rawType;
  if (rawType === "array") {
    const items = schema?.items && typeof schema.items === "object" ? schema.items : param.items && typeof param.items === "object" ? param.items : void 0;
    const itemType = typeof items?.type === "string" ? items.type : "any";
    type = `array<${itemType}>`;
  }
  const format = typeof schema?.format === "string" ? schema.format : typeof param.format === "string" ? param.format : void 0;
  const rawEnum = Array.isArray(schema?.enum) ? schema.enum : Array.isArray(param.enum) ? param.enum : void 0;
  const enumValues = rawEnum && rawEnum.length > 0 ? rawEnum.slice(0, 12).map((v) => String(v)) : void 0;
  const rawDefault = schema?.default !== void 0 ? schema.default : param.default;
  const defaultValue = rawDefault !== void 0 ? String(rawDefault) : void 0;
  return { type, format, enumValues, defaultValue };
}
function extractSecurityDocs(operation, doc) {
  const rawSecurity = Array.isArray(operation.security) ? operation.security : Array.isArray(doc.security) ? doc.security : [];
  if (rawSecurity.length === 0) {
    return { securityDocs: [], inferredAuth: { type: "none" } };
  }
  const components = doc.components && typeof doc.components === "object" ? doc.components : void 0;
  const schemesMap = components?.securitySchemes && typeof components.securitySchemes === "object" ? components.securitySchemes : doc.securityDefinitions && typeof doc.securityDefinitions === "object" ? doc.securityDefinitions : {};
  const seenNames = /* @__PURE__ */ new Set();
  const securityDocs = [];
  let inferredAuth = { type: "none" };
  for (const reqItem of rawSecurity) {
    if (!reqItem || typeof reqItem !== "object" || Array.isArray(reqItem)) continue;
    for (const [schemeName, rawScopes] of Object.entries(reqItem)) {
      if (seenNames.has(schemeName)) continue;
      seenNames.add(schemeName);
      const rawScheme = resolveSchemaRef(schemesMap[schemeName], doc) ?? schemesMap[schemeName];
      const scopes = Array.isArray(rawScopes) ? rawScopes.filter((s) => typeof s === "string" && s.length > 0) : void 0;
      if (!rawScheme || typeof rawScheme !== "object") {
        securityDocs.push({
          name: schemeName,
          type: "other",
          ...scopes && scopes.length > 0 ? { scopes } : {}
        });
        continue;
      }
      const rawType = String(rawScheme.type ?? "").trim();
      const desc = typeof rawScheme.description === "string" && rawScheme.description.trim() ? rawScheme.description.trim() : void 0;
      if (rawType === "http") {
        const scheme = typeof rawScheme.scheme === "string" ? rawScheme.scheme.toLowerCase() : "bearer";
        const bearerFormat = typeof rawScheme.bearerFormat === "string" ? rawScheme.bearerFormat : void 0;
        securityDocs.push({
          name: schemeName,
          type: "http",
          scheme,
          ...bearerFormat ? { bearerFormat } : {},
          in: "header",
          paramName: "Authorization",
          ...desc ? { description: desc } : {}
        });
        if (inferredAuth.type === "none") {
          if (scheme === "bearer") inferredAuth = { type: "bearer", token: "" };
          else if (scheme === "basic") inferredAuth = { type: "basic", username: "", password: "" };
        }
      } else if (rawType === "basic") {
        securityDocs.push({
          name: schemeName,
          type: "http",
          scheme: "basic",
          in: "header",
          paramName: "Authorization",
          ...desc ? { description: desc } : {}
        });
        if (inferredAuth.type === "none") {
          inferredAuth = { type: "basic", username: "", password: "" };
        }
      } else if (rawType === "apiKey") {
        const whereRaw = String(rawScheme.in ?? "header").toLowerCase();
        const where = whereRaw === "query" || whereRaw === "cookie" ? whereRaw : "header";
        const paramName = typeof rawScheme.name === "string" && rawScheme.name.trim() ? rawScheme.name.trim() : "X-API-Key";
        securityDocs.push({
          name: schemeName,
          type: "apiKey",
          in: where,
          paramName,
          ...desc ? { description: desc } : {}
        });
        if (inferredAuth.type === "none" && (where === "header" || where === "query")) {
          inferredAuth = { type: "apikey", key: paramName, value: "", in: where };
        }
      } else if (rawType === "oauth2" || rawType === "openIdConnect") {
        securityDocs.push({
          name: schemeName,
          type: rawType,
          scheme: "bearer",
          in: "header",
          paramName: "Authorization",
          ...desc ? { description: desc } : {},
          ...scopes && scopes.length > 0 ? { scopes } : {}
        });
        if (inferredAuth.type === "none") {
          inferredAuth = { type: "bearer", token: "" };
        }
      } else {
        securityDocs.push({
          name: schemeName,
          type: "other",
          ...desc ? { description: desc } : {},
          ...scopes && scopes.length > 0 ? { scopes } : {}
        });
      }
    }
  }
  return { securityDocs, inferredAuth };
}
function importOpenApiDocument(rawOrDoc, origin = "openapi", sourceKind = "openapi") {
  const doc = typeof rawOrDoc === "string" ? parseStructuredDocument(rawOrDoc) : rawOrDoc;
  const isOpenApi3 = typeof doc.openapi === "string";
  const isSwagger2 = typeof doc.swagger === "string";
  if (!isOpenApi3 && !isSwagger2) {
    throw new Error("Not a valid OpenAPI 3.x or Swagger 2.0 specification.");
  }
  const info = doc.info && typeof doc.info === "object" ? doc.info : {};
  const title = typeof info.title === "string" && info.title.trim() ? info.title.trim() : "OpenAPI Collection";
  const version = typeof info.version === "string" && info.version.trim() ? info.version.trim() : void 0;
  const description = typeof info.description === "string" && info.description.trim() ? info.description.trim() : void 0;
  const servers = extractOpenApiServers(doc);
  const baseUrl = extractOpenApiBaseUrl(doc);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const folderMap = /* @__PURE__ */ new Map();
  const endpoints = [];
  const paths = doc.paths && typeof doc.paths === "object" ? doc.paths : {};
  for (const [pathKey, rawPathItem] of Object.entries(paths)) {
    if (!rawPathItem || typeof rawPathItem !== "object") continue;
    const pathItem = rawPathItem;
    const pathLevelParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    for (const methodKey of Object.keys(pathItem)) {
      const upper = methodKey.toUpperCase();
      if (!METHOD_SET.has(upper)) continue;
      const op = pathItem[methodKey];
      if (!op || typeof op !== "object") continue;
      const operation = op;
      const tags = Array.isArray(operation.tags) ? operation.tags.filter((t) => typeof t === "string" && t.trim().length > 0) : [];
      let folderId = null;
      if (tags.length > 0) {
        const tagName = tags[0];
        if (!folderMap.has(tagName)) {
          folderMap.set(tagName, {
            id: makeId("fld", `${origin}:${tagName}`),
            name: tagName,
            parentId: null,
            source: { kind: sourceKind, origin, externalId: `tag:${tagName}`, syncedAt: now }
          });
        }
        folderId = folderMap.get(tagName).id;
      }
      const dedupedParamsMap = /* @__PURE__ */ new Map();
      const rawBodyParams = [];
      for (const rawParam of [
        ...pathLevelParams,
        ...Array.isArray(operation.parameters) ? operation.parameters : []
      ]) {
        const param = resolveSchemaRef(rawParam, doc) ?? rawParam;
        if (!param || typeof param !== "object") continue;
        const pIn = String(param.in ?? "").toLowerCase();
        const pName = typeof param.name === "string" ? param.name : "";
        if (pIn === "body") {
          rawBodyParams.push(param);
        } else if (pName) {
          dedupedParamsMap.set(`${pIn}:${pName}`, param);
        }
      }
      const queryParams = [];
      const headers = [];
      const parameterDocs = [];
      let requestSchema;
      let requestBodyContentType;
      let requestBodyDescription;
      let requestBodyRequired;
      let body = { mode: "none", content: "" };
      for (const param of dedupedParamsMap.values()) {
        const pIn = String(param.in ?? "").toLowerCase();
        const pName = typeof param.name === "string" ? param.name : "";
        const pDesc = typeof param.description === "string" && param.description.trim() ? param.description.trim() : void 0;
        const pRequired = pIn === "path" ? true : Boolean(param.required);
        const pSchema = dereferenceSchema(param.schema, doc);
        const { type, format, enumValues, defaultValue } = formatParamType(pSchema, param);
        const exampleVal = param.example !== void 0 ? String(param.example) : pSchema?.example !== void 0 ? String(pSchema.example) : defaultValue !== void 0 ? defaultValue : "";
        if (pIn === "path" || pIn === "query" || pIn === "header" || pIn === "cookie") {
          parameterDocs.push({
            name: pName,
            in: pIn,
            required: pRequired,
            type,
            ...format ? { format } : {},
            ...pDesc ? { description: pDesc } : {},
            ...exampleVal ? { example: exampleVal } : {},
            ...defaultValue !== void 0 ? { defaultValue } : {},
            ...enumValues ? { enum: enumValues } : {},
            ...param.deprecated === true ? { deprecated: true } : {}
          });
        }
        if (pIn === "query" && pName) {
          queryParams.push(kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired));
        } else if (pIn === "header" && pName) {
          headers.push(kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired));
        }
      }
      for (const param of rawBodyParams) {
        if (!param.schema) continue;
        const resolvedBodySchema = dereferenceSchema(param.schema, doc);
        if (resolvedBodySchema) {
          requestSchema = resolvedBodySchema;
          requestBodyContentType = "application/json";
          if (typeof param.description === "string" && param.description.trim()) {
            requestBodyDescription = param.description.trim();
          }
          if (param.required === true) requestBodyRequired = true;
          const example = generateExampleFromSchema(resolvedBodySchema, doc);
          body = { mode: "json", content: JSON.stringify(example, null, 2) };
        }
      }
      if (operation.requestBody) {
        const reqBody = resolveSchemaRef(operation.requestBody, doc) ?? operation.requestBody;
        if (typeof reqBody?.description === "string" && reqBody.description.trim()) {
          requestBodyDescription = reqBody.description.trim();
        }
        if (reqBody?.required === true) {
          requestBodyRequired = true;
        }
        const content = reqBody?.content;
        if (content && typeof content === "object" && !Array.isArray(content)) {
          const contentMap = content;
          const entries = Object.entries(contentMap);
          const jsonEntry = entries.find(([k]) => k.toLowerCase() === "application/json") ?? entries.find(([k]) => k.toLowerCase().includes("json"));
          const formEntry = entries.find(([k]) => k.toLowerCase() === "application/x-www-form-urlencoded");
          if (jsonEntry && jsonEntry[1] && typeof jsonEntry[1] === "object") {
            requestBodyContentType = jsonEntry[0];
            const media = jsonEntry[1];
            const resolvedSchema = dereferenceSchema(media.schema, doc);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            const mediaExample = extractMediaExample(media);
            const example = mediaExample !== void 0 ? mediaExample : resolvedSchema ? generateExampleFromSchema(resolvedSchema, doc) : {};
            body = { mode: "json", content: JSON.stringify(example, null, 2) };
          } else if (formEntry && formEntry[1] && typeof formEntry[1] === "object") {
            requestBodyContentType = formEntry[0];
            const media = formEntry[1];
            const resolvedSchema = dereferenceSchema(media.schema, doc);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
            const props = resolvedSchema?.properties && typeof resolvedSchema.properties === "object" ? resolvedSchema.properties : {};
            body = {
              mode: "form-urlencoded",
              content: "",
              formRows: Object.keys(props).map((k) => kvRow(k, ""))
            };
          } else if (entries[0] && entries[0][1] && typeof entries[0][1] === "object") {
            requestBodyContentType = entries[0][0];
            const media = entries[0][1];
            const resolvedSchema = dereferenceSchema(media.schema, doc);
            if (resolvedSchema) {
              requestSchema = resolvedSchema;
            }
          }
        }
      }
      const { responses: responseDocs, primarySchema: responseSchema } = extractResponsesMeta(operation, doc);
      const { securityDocs, inferredAuth } = extractSecurityDocs(operation, doc);
      const operationId = typeof operation.operationId === "string" ? operation.operationId : void 0;
      const summary = typeof operation.summary === "string" && operation.summary.trim() || operationId || `${upper} ${pathKey}`;
      const normalizedPath = pathKey.startsWith("/") ? pathKey : `/${pathKey}`;
      const externalId = operationId ? `op:${operationId}` : `${upper}:${normalizedPath}`;
      const docMeta = {
        ...operation.deprecated === true ? { deprecated: true } : {},
        ...tags.length > 0 ? { tags } : {},
        ...requestBodyContentType ? { requestBodyContentType } : {},
        ...requestBodyDescription ? { requestBodyDescription } : {},
        ...requestBodyRequired ? { requestBodyRequired } : {},
        ...parameterDocs.length > 0 ? { parameters: parameterDocs } : {},
        ...responseDocs.length > 0 ? { responses: responseDocs } : {},
        ...securityDocs.length > 0 ? { security: securityDocs } : {}
      };
      endpoints.push(
        createEmptyEndpoint({
          id: makeId("ep", `${origin}:${externalId}`),
          name: summary,
          folderId,
          method: upper,
          url: `${baseUrl}${normalizedPath}`,
          description: typeof operation.description === "string" ? operation.description.trim() : void 0,
          params: queryParams,
          headers,
          auth: inferredAuth,
          body,
          requestSchema,
          responseSchema,
          docMeta: Object.keys(docMeta).length > 0 ? docMeta : void 0,
          source: {
            kind: sourceKind,
            origin,
            externalId,
            operationId,
            syncedAt: now
          },
          updatedAt: now
        })
      );
    }
  }
  return {
    id: makeId("col", `${sourceKind}:${origin}:${title}`),
    name: title,
    ...version ? { version } : {},
    description,
    ...servers.length > 0 ? { servers } : {},
    folders: [...folderMap.values()],
    endpoints,
    source: {
      kind: sourceKind,
      origin,
      externalId: `${sourceKind}:${origin}`,
      syncedAt: now
    },
    updatedAt: now
  };
}
function extractPostmanAuth(rawAuth) {
  if (!rawAuth || typeof rawAuth !== "object") return { type: "none" };
  const auth = rawAuth;
  const type = String(auth.type ?? "").toLowerCase();
  const list = Array.isArray(auth[type]) ? auth[type] : [];
  const getVal = (k) => {
    const found = list.find((item) => item?.key === k);
    return found && typeof found.value === "string" ? found.value : "";
  };
  if (type === "bearer") return { type: "bearer", token: getVal("token") };
  if (type === "basic") return { type: "basic", username: getVal("username"), password: getVal("password") };
  if (type === "apikey") {
    const where = getVal("in") === "query" ? "query" : "header";
    return { type: "apikey", key: getVal("key") || "X-API-Key", value: getVal("value"), in: where };
  }
  return { type: "none" };
}
function importPostmanCollection(rawOrDoc, origin = "postman") {
  const doc = typeof rawOrDoc === "string" ? parseStructuredDocument(rawOrDoc) : rawOrDoc;
  const info = doc.info && typeof doc.info === "object" ? doc.info : {};
  if (!Array.isArray(doc.item)) {
    throw new Error('Not a valid Postman Collection v2.1 document (missing "item" array).');
  }
  const name = typeof info.name === "string" && info.name.trim() ? info.name.trim() : "Postman Collection";
  const description = typeof info.description === "string" ? info.description : void 0;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const folders = [];
  const endpoints = [];
  function walkItems(items, parentFolderId, pathPrefix) {
    for (let i = 0; i < items.length; i++) {
      const raw = items[i];
      if (!raw || typeof raw !== "object") continue;
      const item = raw;
      const itemName = typeof item.name === "string" && item.name.trim() ? item.name.trim() : `Item ${i + 1}`;
      const itemPath = `${pathPrefix}/${itemName}`;
      if (Array.isArray(item.item)) {
        const folderId = makeId("fld", `${origin}:${itemPath}`);
        folders.push({
          id: folderId,
          name: itemName,
          parentId: parentFolderId,
          source: { kind: "postman", origin, externalId: `folder:${itemPath}`, syncedAt: now }
        });
        walkItems(item.item, folderId, itemPath);
        continue;
      }
      if (!item.request || typeof item.request !== "object") continue;
      const req = item.request;
      const method = normalizeMethod(typeof req.method === "string" ? req.method : "GET");
      let url = "";
      const params = [];
      if (typeof req.url === "string") {
        url = req.url;
      } else if (req.url && typeof req.url === "object") {
        const urlObj = req.url;
        url = typeof urlObj.raw === "string" ? urlObj.raw : "";
        if (Array.isArray(urlObj.query)) {
          for (const q of urlObj.query) {
            if (!q || typeof q !== "object") continue;
            const qObj = q;
            if (typeof qObj.key === "string") {
              params.push(kvRow(qObj.key, String(qObj.value ?? ""), qObj.disabled !== true));
            }
          }
          const qIdx = url.indexOf("?");
          if (qIdx >= 0) url = url.slice(0, qIdx);
        }
      }
      const headers = [];
      if (Array.isArray(req.header)) {
        for (const h of req.header) {
          if (!h || typeof h !== "object") continue;
          const hObj = h;
          if (typeof hObj.key === "string") {
            headers.push(kvRow(hObj.key, String(hObj.value ?? ""), hObj.disabled !== true));
          }
        }
      }
      let body = { mode: "none", content: "" };
      if (req.body && typeof req.body === "object") {
        const b = req.body;
        if (b.mode === "raw" && typeof b.raw === "string") {
          const lang = b.options?.raw?.language;
          body = { mode: lang === "json" || b.raw.trim().startsWith("{") ? "json" : "text", content: b.raw };
        } else if (b.mode === "urlencoded" && Array.isArray(b.urlencoded)) {
          const rows = [];
          for (const entry of b.urlencoded) {
            if (!entry || typeof entry !== "object") continue;
            const e = entry;
            if (typeof e.key === "string") {
              rows.push(kvRow(e.key, String(e.value ?? ""), e.disabled !== true));
            }
          }
          body = { mode: "form-urlencoded", content: "", formRows: rows };
        }
      }
      endpoints.push(
        createEmptyEndpoint({
          id: makeId("ep", `${origin}:${itemPath}:${method}:${url}`),
          name: itemName,
          folderId: parentFolderId,
          method,
          url,
          description: typeof req.description === "string" ? req.description : void 0,
          params,
          headers,
          auth: extractPostmanAuth(req.auth),
          body,
          source: {
            kind: "postman",
            origin,
            externalId: `${itemPath}:${method}`,
            syncedAt: now
          },
          updatedAt: now
        })
      );
    }
  }
  walkItems(doc.item, null, name);
  return {
    id: makeId("col", `postman:${origin}:${name}`),
    name,
    description,
    folders,
    endpoints,
    source: { kind: "postman", origin, externalId: `postman:${origin}`, syncedAt: now },
    updatedAt: now
  };
}
function autoImportSpec(rawText, origin = "import") {
  const trimmed = rawText.trim();
  if (/^curl\s+/iu.test(trimmed)) {
    return { kind: "curl", endpoint: parseCurlCommand(trimmed) };
  }
  const doc = parseStructuredDocument(trimmed);
  if (typeof doc.openapi === "string" || typeof doc.swagger === "string") {
    return { kind: "openapi", collection: importOpenApiDocument(doc, origin, "openapi") };
  }
  if (Array.isArray(doc.item) && doc.info && typeof doc.info === "object") {
    return { kind: "postman", collection: importPostmanCollection(doc, origin) };
  }
  throw new Error("Unsupported format. Expected cURL, OpenAPI 3.0, Swagger 2.0, or Postman v2.1 (JSON/YAML).");
}
function getEndpointMergeKey(ep) {
  return ep.source?.externalId ?? `${ep.method}:${redactUrl(ep.url)}`;
}
function assignUniqueEndpointMergeKeys(endpoints) {
  const counts = /* @__PURE__ */ new Map();
  return endpoints.map((endpoint) => {
    const base = getEndpointMergeKey(endpoint);
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return {
      endpoint,
      key: seen === 1 ? base : `${base}#${seen}`
    };
  });
}
function mergeImportedCollection(existingCollections, incoming, options) {
  const matchIdx = existingCollections.findIndex(
    (c) => c.id === incoming.id || incoming.source?.externalId && c.source?.externalId && c.source.externalId === incoming.source.externalId && c.source.kind === incoming.source.kind
  );
  if (matchIdx === -1) {
    return {
      collections: [...existingCollections, incoming],
      added: incoming.endpoints.length,
      updated: 0,
      collectionId: incoming.id
    };
  }
  const current = existingCollections[matchIdx];
  const existingByExternal = /* @__PURE__ */ new Map();
  for (const ep of current.endpoints) {
    existingByExternal.set(getEndpointMergeKey(ep), ep);
  }
  let added = 0;
  let updated = 0;
  const mergedEndpoints = [];
  const seenKeys = /* @__PURE__ */ new Set();
  for (const incEp of incoming.endpoints) {
    const key = getEndpointMergeKey(incEp);
    seenKeys.add(key);
    const prev = existingByExternal.get(key);
    if (!prev) {
      added += 1;
      mergedEndpoints.push(incEp);
    } else {
      updated += 1;
      mergedEndpoints.push({
        ...incEp,
        id: prev.id,
        assertions: prev.assertions.length > 0 ? prev.assertions : incEp.assertions,
        extractions: prev.extractions.length > 0 ? prev.extractions : incEp.extractions,
        auth: prev.auth.type !== "none" ? prev.auth : incEp.auth,
        docMeta: incEp.docMeta ?? prev.docMeta
      });
    }
  }
  const preserveUnmatched = Boolean(options?.preserveUnmatched);
  for (const prev of current.endpoints) {
    const key = getEndpointMergeKey(prev);
    if (!seenKeys.has(key) && (preserveUnmatched || prev.source?.kind === "manual")) {
      mergedEndpoints.push(prev);
    }
  }
  const folderMap = /* @__PURE__ */ new Map();
  for (const f of current.folders) {
    folderMap.set(f.source?.externalId ?? f.id, f);
  }
  for (const f of incoming.folders) {
    folderMap.set(f.source?.externalId ?? f.id, f);
  }
  const mergedCollection = {
    ...current,
    name: incoming.name,
    version: incoming.version ?? current.version,
    description: incoming.description ?? current.description,
    servers: incoming.servers && incoming.servers.length > 0 ? incoming.servers : current.servers,
    folders: [...folderMap.values()],
    endpoints: mergedEndpoints,
    source: incoming.source ?? current.source,
    updatedAt: incoming.updatedAt
  };
  const next = [...existingCollections];
  next[matchIdx] = mergedCollection;
  return {
    collections: next,
    added,
    updated,
    collectionId: mergedCollection.id
  };
}
function summarizeKeyNames(rows) {
  const keys = rows.filter((r) => r.enabled && r.key.trim().length > 0).map((r) => r.key.trim().toLowerCase()).sort();
  return keys.join(", ");
}
function summarizeDocMeta(ep) {
  const dm = ep.docMeta;
  return JSON.stringify({
    description: ep.description ?? "",
    deprecated: Boolean(dm?.deprecated),
    tags: dm?.tags ?? [],
    params: dm?.parameters?.length ?? 0,
    responses: dm?.responses?.length ?? 0
  });
}
function computeEndpointFieldDiffs(prev, incoming) {
  const changes = [];
  if (prev.name !== incoming.name) {
    changes.push({ field: "name", before: prev.name, after: incoming.name });
  }
  if (prev.method !== incoming.method) {
    changes.push({ field: "method", before: prev.method, after: incoming.method });
  }
  const prevUrl = redactUrl(prev.url);
  const nextUrl = redactUrl(incoming.url);
  if (prevUrl !== nextUrl) {
    changes.push({ field: "url", before: prevUrl, after: nextUrl });
  }
  const prevHeaders = summarizeKeyNames(prev.headers);
  const nextHeaders = summarizeKeyNames(incoming.headers);
  if (prevHeaders !== nextHeaders) {
    changes.push({
      field: "headers",
      before: prevHeaders || "(none)",
      after: nextHeaders || "(none)"
    });
  }
  const prevParams = summarizeKeyNames(prev.params);
  const nextParams = summarizeKeyNames(incoming.params);
  if (prevParams !== nextParams) {
    changes.push({
      field: "params",
      before: prevParams || "(none)",
      after: nextParams || "(none)"
    });
  }
  const bodyChanged = prev.body.mode !== incoming.body.mode || (prev.body.content ?? "") !== (incoming.body.content ?? "") || summarizeKeyNames(prev.body.formRows ?? []) !== summarizeKeyNames(incoming.body.formRows ?? []);
  if (bodyChanged) {
    changes.push({
      field: "body",
      before: prev.body.mode,
      after: incoming.body.mode
    });
  }
  const effectiveNextAuth = prev.auth.type !== "none" ? prev.auth.type : incoming.auth.type;
  if (prev.auth.type !== effectiveNextAuth) {
    changes.push({
      field: "auth",
      before: prev.auth.type,
      after: effectiveNextAuth
    });
  }
  if (summarizeDocMeta(prev) !== summarizeDocMeta(incoming)) {
    changes.push({ field: "docMeta" });
  }
  return changes;
}
function computeCollectionMergeDiff(existingCollections, incoming) {
  const match = existingCollections.find(
    (c) => c.id === incoming.id || incoming.source?.externalId && c.source?.externalId && c.source.externalId === incoming.source.externalId && c.source.kind === incoming.source.kind
  );
  const incomingKeyed = assignUniqueEndpointMergeKeys(incoming.endpoints);
  if (!match) {
    const items2 = incomingKeyed.map(({ endpoint: ep, key }) => ({
      key,
      incomingId: ep.id,
      status: "added",
      method: ep.method,
      name: ep.name,
      url: redactUrl(ep.url),
      changes: []
    }));
    return {
      collectionName: incoming.name,
      existingCollectionId: null,
      existingCollectionName: null,
      added: items2.length,
      updated: 0,
      unchanged: 0,
      preservedManual: 0,
      items: items2
    };
  }
  const existingKeyed = assignUniqueEndpointMergeKeys(match.endpoints);
  const existingByKey = /* @__PURE__ */ new Map();
  for (const { endpoint: ep, key } of existingKeyed) {
    existingByKey.set(key, ep);
  }
  const seenKeys = /* @__PURE__ */ new Set();
  const items = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  for (const { endpoint: ep, key } of incomingKeyed) {
    seenKeys.add(key);
    const prev = existingByKey.get(key);
    if (!prev) {
      added += 1;
      items.push({
        key,
        incomingId: ep.id,
        status: "added",
        method: ep.method,
        name: ep.name,
        url: redactUrl(ep.url),
        changes: []
      });
    } else {
      const changes = computeEndpointFieldDiffs(prev, ep);
      if (changes.length > 0) {
        updated += 1;
        items.push({
          key,
          incomingId: ep.id,
          status: "updated",
          method: ep.method,
          name: ep.name,
          url: redactUrl(ep.url),
          changes
        });
      } else {
        unchanged += 1;
        items.push({
          key,
          incomingId: ep.id,
          status: "unchanged",
          method: ep.method,
          name: ep.name,
          url: redactUrl(ep.url),
          changes: []
        });
      }
    }
  }
  let preservedManual = 0;
  for (const { endpoint: prev, key } of existingKeyed) {
    if (!seenKeys.has(key) && prev.source?.kind === "manual") {
      preservedManual += 1;
    }
  }
  return {
    collectionName: incoming.name,
    existingCollectionId: match.id,
    existingCollectionName: match.name,
    added,
    updated,
    unchanged,
    preservedManual,
    items
  };
}
function filterIncomingCollectionByKeys(incoming, selectedKeys) {
  const keySet = selectedKeys instanceof Set ? selectedKeys : new Set(selectedKeys);
  const keptEndpoints = assignUniqueEndpointMergeKeys(incoming.endpoints).filter(({ key }) => keySet.has(key)).map(({ endpoint }) => endpoint);
  const folderById = new Map(incoming.folders.map((f) => [f.id, f]));
  const keptFolderIds = /* @__PURE__ */ new Set();
  for (const ep of keptEndpoints) {
    let cur = ep.folderId ?? null;
    const guard = /* @__PURE__ */ new Set();
    while (cur && !guard.has(cur)) {
      guard.add(cur);
      keptFolderIds.add(cur);
      cur = folderById.get(cur)?.parentId ?? null;
    }
  }
  const keptFolders = incoming.folders.filter((f) => keptFolderIds.has(f.id));
  return {
    ...incoming,
    folders: keptFolders,
    endpoints: keptEndpoints
  };
}

// examples/plugins/api-studio/src/worker/apifox-sync.ts
async function syncApifoxProject(options) {
  const { config, token, existingCollections, fetchImpl = fetch } = options;
  const projectId = config.projectId.trim();
  if (!projectId) {
    throw new Error("Apifox Project ID is required.");
  }
  if (!token.trim()) {
    throw new Error("Apifox Access Token is not configured in credentials vault.");
  }
  const baseUrl = (config.baseUrl || "https://api.apifox.com").trim().replace(/\/+$/u, "");
  const locale = config.locale || "zh-CN";
  const endpointUrl = `${baseUrl}/v1/projects/${encodeURIComponent(projectId)}/export-openapi?locale=${encodeURIComponent(locale)}`;
  const scope = config.folderId?.trim() ? {
    type: "SELECTED_FOLDERS",
    selectedFolderIds: [Number(config.folderId) || config.folderId.trim()]
  } : { type: "ALL" };
  const requestBody = {
    scope,
    options: {
      includeApifoxExtensionProperties: false,
      addFoldersToTags: true
    },
    oasVersion: "3.1",
    exportFormat: "JSON"
  };
  if (config.branchId?.trim()) {
    requestBody.branchId = Number(config.branchId) || config.branchId.trim();
  }
  const res = await fetchImpl(endpointUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      "X-Apifox-Api-Version": "2024-03-28",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS)
  });
  if (!res.ok) {
    const snippet = await res.text().catch(() => "");
    throw new Error(
      `Apifox export failed (HTTP ${res.status}): ${snippet.slice(0, 200) || res.statusText}`
    );
  }
  const rawText = await res.text();
  const origin = `apifox:${projectId}${config.branchId ? `:${config.branchId}` : ""}${config.folderId ? `:folder-${config.folderId}` : ""}`;
  const incoming = importOpenApiDocument(rawText, origin, "apifox");
  const merged = mergeImportedCollection(existingCollections, incoming);
  const syncedAt = (/* @__PURE__ */ new Date()).toISOString();
  return {
    collections: merged.collections,
    collectionId: merged.collectionId,
    collectionName: incoming.name,
    added: merged.added,
    updated: merged.updated,
    totalEndpoints: incoming.endpoints.length,
    syncedAt
  };
}

// examples/plugins/api-studio/src/worker/host-bridge.ts
function createHostBridge() {
  const pending = /* @__PURE__ */ new Map();
  let seq = 0;
  return {
    hostCall(service, method, params = {}) {
      const id = `api-studio-hc-${++seq}`;
      return new Promise((resolve, reject) => {
        pending.set(id, {
          resolve: (v) => resolve(v),
          reject
        });
        process.send?.({ kind: "host-call", id, service, method, params });
      });
    },
    emitEvent(event, payload) {
      process.send?.({ kind: "worker.event", event, payload });
    },
    handleHostResult(msg) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error?.message || "Host service error"));
      }
    }
  };
}
function sanitizeSegment(raw) {
  return raw.replace(/[^a-zA-Z0-9._-]/gu, "_").slice(0, 64) || "default";
}
function envSecretCredentialKey(projectId, envId, varKey) {
  return `env:${sanitizeSegment(projectId)}:${sanitizeSegment(envId)}:${sanitizeSegment(varKey)}`;
}
function apifoxTokenCredentialKey(projectId) {
  return `apifox:${sanitizeSegment(projectId)}:token`;
}

// examples/plugins/api-studio/src/worker/http-executor.ts
import { randomUUID } from "node:crypto";
import { lookup as dnsLookupDefault } from "node:dns/promises";

// examples/plugins/api-studio/src/shared/jsonpath.ts
function parseJsonPath(expression) {
  const trimmed = expression.trim();
  if (!trimmed) return [];
  let cursor = 0;
  if (trimmed.startsWith("$")) {
    cursor = 1;
  }
  const steps = [];
  while (cursor < trimmed.length) {
    const ch = trimmed[cursor];
    if (ch === ".") {
      cursor += 1;
      if (trimmed[cursor] === "*") {
        steps.push({ kind: "wildcard" });
        cursor += 1;
        continue;
      }
      const start2 = cursor;
      while (cursor < trimmed.length && trimmed[cursor] !== "." && trimmed[cursor] !== "[") {
        cursor += 1;
      }
      const key2 = trimmed.slice(start2, cursor).trim();
      if (key2) steps.push({ kind: "prop", key: key2 });
      continue;
    }
    if (ch === "[") {
      const closeIdx = trimmed.indexOf("]", cursor + 1);
      if (closeIdx === -1) break;
      const inner = trimmed.slice(cursor + 1, closeIdx).trim();
      cursor = closeIdx + 1;
      if (inner === "*") {
        steps.push({ kind: "wildcard" });
      } else if (inner.startsWith("'") && inner.endsWith("'") || inner.startsWith('"') && inner.endsWith('"')) {
        steps.push({ kind: "prop", key: inner.slice(1, -1) });
      } else if (/^-?\d+$/u.test(inner)) {
        steps.push({ kind: "index", index: Number(inner) });
      } else if (inner) {
        steps.push({ kind: "prop", key: inner });
      }
      continue;
    }
    const start = cursor;
    while (cursor < trimmed.length && trimmed[cursor] !== "." && trimmed[cursor] !== "[") {
      cursor += 1;
    }
    const key = trimmed.slice(start, cursor).trim();
    if (key) steps.push({ kind: "prop", key });
  }
  return steps;
}
function evaluateJsonPath(root, expression) {
  const steps = parseJsonPath(expression);
  if (steps.length === 0) {
    return { found: root !== void 0, value: root, matches: root !== void 0 ? [root] : [] };
  }
  let current = [root];
  let hasWildcard = false;
  for (const step of steps) {
    const next = [];
    for (const node of current) {
      if (node === null || node === void 0) continue;
      if (step.kind === "wildcard") {
        hasWildcard = true;
        if (Array.isArray(node)) {
          for (const item of node) next.push(item);
        } else if (typeof node === "object") {
          for (const val of Object.values(node)) {
            next.push(val);
          }
        }
        continue;
      }
      if (step.kind === "index") {
        if (Array.isArray(node)) {
          const idx = step.index < 0 ? node.length + step.index : step.index;
          if (idx >= 0 && idx < node.length) {
            next.push(node[idx]);
          }
        }
        continue;
      }
      if (step.kind === "prop") {
        if (step.key === "length" && (Array.isArray(node) || typeof node === "string")) {
          next.push(node.length);
          continue;
        }
        if (typeof node === "object" && !Array.isArray(node)) {
          const record = node;
          if (Object.prototype.hasOwnProperty.call(record, step.key)) {
            next.push(record[step.key]);
          }
        }
      }
    }
    current = next;
    if (current.length === 0) break;
  }
  if (current.length === 0) {
    return { found: false, value: void 0, matches: [] };
  }
  return {
    found: true,
    value: hasWildcard ? current : current[0],
    matches: current
  };
}
function stringifyExtractedValue(value) {
  if (value === null || value === void 0) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
function runExtractions(rules, response) {
  const outputs = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const targetVar = rule.targetVar.trim();
    if (!targetVar) continue;
    const isSecret = Boolean(rule.secret);
    if (rule.source === "status") {
      if (response.status === null) {
        outputs.push({
          result: {
            ruleId: rule.id,
            targetVar,
            secret: isSecret,
            valuePreview: "",
            ok: false,
            error: "No HTTP status code available."
          }
        });
        continue;
      }
      const val = String(response.status);
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: isSecret ? REDACTED_VALUE : val,
          ok: true
        },
        rawValue: val
      });
      continue;
    }
    if (rule.source === "header") {
      const targetHeader = rule.expression.trim().toLowerCase();
      const matchedEntry = Object.entries(response.headers).find(
        ([k]) => k.toLowerCase() === targetHeader
      );
      if (!matchedEntry) {
        outputs.push({
          result: {
            ruleId: rule.id,
            targetVar,
            secret: isSecret,
            valuePreview: "",
            ok: false,
            error: `Header "${rule.expression}" not found.`
          }
        });
        continue;
      }
      const val = matchedEntry[1];
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: isSecret ? REDACTED_VALUE : val.slice(0, 80),
          ok: true
        },
        rawValue: val
      });
      continue;
    }
    if (!response.hasJson) {
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: "",
          ok: false,
          error: "Response body is not valid JSON."
        }
      });
      continue;
    }
    const evalResult = evaluateJsonPath(response.parsedJson, rule.expression);
    if (!evalResult.found) {
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: "",
          ok: false,
          error: `JSONPath "${rule.expression}" matched nothing.`
        }
      });
      continue;
    }
    const rawValue = stringifyExtractedValue(evalResult.value);
    outputs.push({
      result: {
        ruleId: rule.id,
        targetVar,
        secret: isSecret,
        valuePreview: isSecret ? REDACTED_VALUE : rawValue.slice(0, 80),
        ok: true
      },
      rawValue
    });
  }
  return outputs;
}
function runAssertions(rules, response) {
  const results = [];
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.type === "status") {
      const expected = rule.expected.trim();
      const actual = response.status !== null ? String(response.status) : "none";
      const passed = expected.endsWith("xx") && response.status !== null ? String(response.status).startsWith(expected.slice(0, 1)) : actual === expected;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expected,
        actual,
        passed,
        message: passed ? `Status ${actual} matches ${expected}` : `Expected status ${expected}, got ${actual}`
      });
      continue;
    }
    if (rule.type === "latency-lt") {
      const threshold = Number(rule.expected.trim());
      const validNum = Number.isFinite(threshold) && threshold > 0;
      const passed = validNum && response.durationMs < threshold;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expected: `< ${rule.expected}ms`,
        actual: `${response.durationMs}ms`,
        passed,
        message: !validNum ? `Invalid latency threshold "${rule.expected}"` : passed ? `Latency ${response.durationMs}ms < ${threshold}ms` : `Latency ${response.durationMs}ms exceeded ${threshold}ms`
      });
      continue;
    }
    const expr = (rule.expression ?? "").trim();
    if (!response.hasJson) {
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: rule.expected,
        actual: "(non-JSON body)",
        passed: false,
        message: `${expr}: response body is not valid JSON`
      });
      continue;
    }
    const evalResult = evaluateJsonPath(response.parsedJson, expr);
    if (rule.type === "jsonpath-exists") {
      const passed = evalResult.found && evalResult.value !== void 0 && evalResult.value !== null;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: "exists",
        actual: evalResult.found ? stringifyExtractedValue(evalResult.value).slice(0, 120) : "missing",
        passed,
        message: passed ? `${expr} exists` : `${expr} is missing or null`
      });
      continue;
    }
    const actualStr = evalResult.found ? stringifyExtractedValue(evalResult.value) : "(missing)";
    if (rule.type === "jsonpath-equals") {
      const passed = evalResult.found && actualStr === rule.expected;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: rule.expected,
        actual: actualStr.slice(0, 160),
        passed,
        message: passed ? `${expr} == "${rule.expected}"` : `${expr}: expected "${rule.expected}", got "${actualStr.slice(0, 80)}"`
      });
      continue;
    }
    if (rule.type === "jsonpath-contains") {
      const passed = evalResult.found && actualStr.includes(rule.expected);
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: rule.expected,
        actual: actualStr.slice(0, 160),
        passed,
        message: passed ? `${expr} contains "${rule.expected}"` : `${expr}: "${actualStr.slice(0, 80)}" does not contain "${rule.expected}"`
      });
    }
  }
  return results;
}

// examples/plugins/api-studio/src/shared/ssrf.ts
var BLOCKED_HOSTNAMES = /* @__PURE__ */ new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "instance-data",
  "instance-data.ec2.internal",
  "169.254.169.254",
  "169.254.170.2",
  "100.100.100.200",
  "fd00:ec2::254",
  "[fd00:ec2::254]"
]);
function normalizeHost(rawHost) {
  const lower = rawHost.trim().toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower.replace(/\.+$/u, "");
}
function parseIpv4(host) {
  const parts = host.split(".");
  if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/u.test(p))) {
    const nums = parts.map((p) => Number(p));
    if (nums.every((n) => n >= 0 && n <= 255)) {
      return [nums[0], nums[1], nums[2], nums[3]];
    }
  }
  if (/^(?:0x[0-9a-f]+|\d+)$/iu.test(host)) {
    const n = Number(host);
    if (Number.isInteger(n) && n >= 0 && n <= 4294967295) {
      return [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
    }
  }
  return null;
}
function parseIpv4MappedHex(mapped) {
  const match = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/iu.exec(mapped);
  if (!match) return null;
  const hi = Number.parseInt(match[1], 16);
  const lo = Number.parseInt(match[2], 16);
  if (Number.isNaN(hi) || Number.isNaN(lo)) return null;
  return [hi >>> 8 & 255, hi & 255, lo >>> 8 & 255, lo & 255];
}
function isBlockedIpv4(octets) {
  const [a, b, c, d] = octets;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  return false;
}
function isCloudMetadataOrLinkLocalIpv6(host) {
  const clean = host.toLowerCase().split("%")[0] ?? "";
  if (clean === "fd00:ec2::254") return true;
  if (/^fe[89ab][0-9a-f]:/u.test(clean)) {
    return true;
  }
  const ffffIdx = clean.lastIndexOf(":ffff:");
  if (clean.startsWith("::ffff:") || ffffIdx !== -1) {
    const mapped = clean.startsWith("::ffff:") ? clean.slice("::ffff:".length) : clean.slice(ffffIdx + ":ffff:".length);
    const v4 = parseIpv4(mapped) ?? parseIpv4MappedHex(mapped);
    if (v4 && isBlockedIpv4(v4)) return true;
  }
  return false;
}
function isBlockedIpAddress(ip) {
  const host = normalizeHost(ip);
  const ipv4 = parseIpv4(host);
  if (ipv4) return isBlockedIpv4(ipv4);
  if (host.includes(":")) return isCloudMetadataOrLinkLocalIpv6(host);
  return false;
}
function isIpLiteralHost(hostname) {
  const host = normalizeHost(hostname);
  return parseIpv4(host) !== null || host.includes(":");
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
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      allowed: false,
      reason: `Unsupported URL protocol "${parsed.protocol}". Only http:// and https:// are allowed.`
    };
  }
  if (options?.blockCloudMetadata !== false) {
    const host = normalizeHost(parsed.hostname);
    if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".metadata.google.internal")) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (cloud metadata endpoint is restricted).`
      };
    }
    const ipv4 = parseIpv4(host);
    if (ipv4 && isBlockedIpv4(ipv4)) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (link-local / cloud metadata IP is restricted).`
      };
    }
    if (host.includes(":") && isCloudMetadataOrLinkLocalIpv6(host)) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (link-local / cloud metadata IPv6 is restricted).`
      };
    }
  }
  return { allowed: true, parsed };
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

// examples/plugins/api-studio/src/worker/http-executor.ts
var MAX_SSRF_REDIRECTS = 5;
var REDIRECT_STATUSES = /* @__PURE__ */ new Set([301, 302, 303, 307, 308]);
async function checkResolvedDnsSafety(parsed, dnsLookup, failClosedOnDnsError = false) {
  if (!dnsLookup) return { allowed: true };
  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname || hostname === "localhost" || isIpLiteralHost(hostname)) {
    return { allowed: true };
  }
  try {
    const records = await dnsLookup(hostname, { all: true });
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          allowed: false,
          reason: `Blocked SSRF target "${parsed.hostname}" (resolved to restricted IP ${rec.address}).`
        };
      }
    }
  } catch {
    if (failClosedOnDnsError) {
      return {
        allowed: false,
        reason: `Blocked SSRF check: DNS resolution failed for "${parsed.hostname}".`
      };
    }
  }
  return { allowed: true };
}
async function readBodyCapped(response, maxBytes) {
  if (!response.body) {
    const text2 = await response.text();
    const buf = Buffer.from(text2, "utf8");
    if (buf.length <= maxBytes) {
      return { text: text2, sizeBytes: buf.length, truncated: false };
    }
    return {
      text: buf.subarray(0, maxBytes).toString("utf8").replace(/\uFFFD+$/u, ""),
      sizeBytes: buf.length,
      truncated: true
    };
  }
  const reader = response.body.getReader();
  const chunks = [];
  let keptBytes = 0;
  let totalBytes = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (keptBytes < maxBytes) {
        const remaining = maxBytes - keptBytes;
        if (value.byteLength <= remaining) {
          chunks.push(value);
          keptBytes += value.byteLength;
        } else {
          chunks.push(value.subarray(0, remaining));
          keptBytes += remaining;
          truncated = true;
          await reader.cancel().catch(() => void 0);
          break;
        }
      } else {
        truncated = true;
        await reader.cancel().catch(() => void 0);
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = Buffer.concat(chunks);
  const text = merged.toString("utf8").replace(/\uFFFD+$/u, "");
  return { text, sizeBytes: totalBytes, truncated };
}
function stripSensitiveHeadersForCrossOrigin(headers) {
  const next = {};
  for (const [key, val] of Object.entries(headers)) {
    if (!isSensitiveHeaderName(key)) {
      next[key] = val;
    }
  }
  return next;
}
async function executeHttpRequest(options) {
  const {
    endpoint,
    environment,
    secrets,
    blockCloudMetadata = false,
    allowLongTimeout = false,
    fetchImpl = fetch,
    onNonSecretExtracted
  } = options;
  const dnsLookup = options.dnsLookup ?? (fetchImpl === fetch ? dnsLookupDefault : void 0);
  const maxAllowedTimeout = allowLongTimeout ? 3e4 : MAX_RPC_HTTP_TIMEOUT_MS;
  const timeoutMs = Math.max(
    500,
    Math.min(maxAllowedTimeout, Number(options.timeoutMs) || DEFAULT_HTTP_TIMEOUT_MS)
  );
  const variables = {};
  const secretKeys = /* @__PURE__ */ new Set();
  const secretValues = [];
  if (environment) {
    const hasExplicitBaseUrlRow = environment.variables.some((v) => v.key.trim() === "baseUrl");
    if (environment.baseUrl && !hasExplicitBaseUrlRow) {
      variables.baseUrl = environment.baseUrl;
    }
    for (const v of environment.variables) {
      if (!v.enabled || !v.key.trim()) continue;
      const key = v.key.trim();
      if (v.secret) {
        secretKeys.add(key);
        const val = await secrets.getEnvSecret(environment.id, key);
        if (typeof val === "string" && val.length > 0) {
          variables[key] = val;
          secretValues.push(val);
        }
      } else {
        variables[key] = v.value;
      }
    }
  }
  const tplCtx = { variables, secretKeys };
  const resolveStr = (s) => resolveTemplateString(s, tplCtx);
  const makeBlockedResult = (reason, rawUrl) => {
    const timestamp2 = (/* @__PURE__ */ new Date()).toISOString();
    const safeUrl = redactUrl(rawUrl || endpoint.url, secretValues);
    const response = {
      status: null,
      statusText: "Blocked",
      ok: false,
      durationMs: 0,
      sizeBytes: 0,
      truncated: false,
      headers: {},
      body: "",
      contentType: "",
      error: redactSecretsInString(reason, secretValues),
      assertions: [],
      extractions: [],
      resolvedUrl: safeUrl,
      redactedCurl: buildRedactedCurl(endpoint, safeUrl, secretValues),
      timestamp: timestamp2
    };
    const historyEntry = buildHistoryEntry(endpoint, response, secretValues);
    return {
      response,
      historyEntry,
      extractedNonSecrets: [],
      extractedSecrets: [],
      secretValues
    };
  };
  let resolvedUrl = resolveStr(endpoint.url.trim());
  const urlCheck = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!urlCheck.allowed || !urlCheck.parsed) {
    return makeBlockedResult(urlCheck.reason || "Invalid or blocked request URL.", resolvedUrl);
  }
  if (blockCloudMetadata) {
    const dnsCheck = await checkResolvedDnsSafety(urlCheck.parsed, dnsLookup);
    if (!dnsCheck.allowed) {
      return makeBlockedResult(dnsCheck.reason || "Blocked SSRF DNS target.", resolvedUrl);
    }
  }
  const targetUrl = urlCheck.parsed;
  for (const row of endpoint.params) {
    if (!row.enabled || !row.key.trim()) continue;
    targetUrl.searchParams.append(resolveStr(row.key.trim()), resolveStr(row.value));
  }
  const headers = {};
  for (const row of endpoint.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    headers[row.key.trim()] = resolveStr(row.value);
  }
  let storedEndpointSecret = null;
  if (endpoint.auth.type !== "none" && endpoint.auth.hasStoredSecret && secrets.getEndpointAuthSecret) {
    storedEndpointSecret = await secrets.getEndpointAuthSecret(endpoint.id);
  }
  if (endpoint.auth.type === "bearer") {
    const rawToken = endpoint.auth.token.trim() || storedEndpointSecret || "";
    const resolvedToken = rawToken ? resolveStr(rawToken) : "";
    if (resolvedToken) {
      secretValues.push(resolvedToken);
      headers.Authorization = resolvedToken.startsWith("Bearer ") ? resolvedToken : `Bearer ${resolvedToken}`;
    }
  } else if (endpoint.auth.type === "basic") {
    const u = resolveStr(endpoint.auth.username);
    const rawPass = endpoint.auth.password || storedEndpointSecret || "";
    const p = resolveStr(rawPass);
    if (p) secretValues.push(p);
    const encoded = Buffer.from(`${u}:${p}`, "utf8").toString("base64");
    secretValues.push(encoded);
    headers.Authorization = `Basic ${encoded}`;
  } else if (endpoint.auth.type === "apikey" && endpoint.auth.key.trim()) {
    const k = resolveStr(endpoint.auth.key.trim());
    const rawVal = endpoint.auth.value || storedEndpointSecret || "";
    const v = resolveStr(rawVal);
    if (v) secretValues.push(v);
    if (endpoint.auth.in === "query") {
      targetUrl.searchParams.set(k, v);
    } else {
      headers[k] = v;
    }
  }
  let bodyPayload;
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
  if (endpoint.method !== "GET" && endpoint.method !== "HEAD") {
    if (endpoint.body.mode === "json") {
      if (!hasContentType) headers["Content-Type"] = "application/json";
      bodyPayload = resolveStr(endpoint.body.content);
    } else if (endpoint.body.mode === "text" || endpoint.body.mode === "raw") {
      if (!hasContentType && endpoint.body.contentType) {
        headers["Content-Type"] = endpoint.body.contentType;
      }
      bodyPayload = resolveStr(endpoint.body.content);
    } else if (endpoint.body.mode === "form-urlencoded") {
      if (!hasContentType) headers["Content-Type"] = "application/x-www-form-urlencoded";
      const usp = new URLSearchParams();
      for (const row of endpoint.body.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        usp.append(resolveStr(row.key.trim()), resolveStr(row.value));
      }
      bodyPayload = usp.toString();
    }
  }
  resolvedUrl = targetUrl.toString();
  const safeResolvedUrl = redactUrl(resolvedUrl, secretValues);
  const redactedCurl = buildRedactedCurl(endpoint, resolvedUrl, secretValues);
  const timestamp = (/* @__PURE__ */ new Date()).toISOString();
  const start = Date.now();
  const deadlineSignal = AbortSignal.timeout(timeoutMs);
  try {
    let currentUrl = resolvedUrl;
    let currentOrigin = targetUrl.origin;
    let currentMethod = endpoint.method;
    let currentHeaders = headers;
    let currentBody = bodyPayload;
    let res;
    if (blockCloudMetadata) {
      let hops = 0;
      while (true) {
        res = await fetchImpl(currentUrl, {
          method: currentMethod,
          headers: currentHeaders,
          body: currentBody,
          redirect: "manual",
          signal: deadlineSignal
        });
        if (!REDIRECT_STATUSES.has(res.status)) break;
        const location = res.headers.get("location");
        if (!location) break;
        hops += 1;
        if (hops > MAX_SSRF_REDIRECTS) {
          throw new Error(`Too many redirects (exceeded ${MAX_SSRF_REDIRECTS} hops).`);
        }
        const nextUrlObj = new URL(location, currentUrl);
        const hopCheck = validateRequestUrlSafety(nextUrlObj.toString(), { blockCloudMetadata: true });
        if (!hopCheck.allowed || !hopCheck.parsed) {
          return makeBlockedResult(
            hopCheck.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`,
            nextUrlObj.toString()
          );
        }
        const hopDnsCheck = await checkResolvedDnsSafety(hopCheck.parsed, dnsLookup);
        if (!hopDnsCheck.allowed) {
          return makeBlockedResult(
            hopDnsCheck.reason || `Blocked SSRF redirect DNS target "${nextUrlObj.hostname}".`,
            nextUrlObj.toString()
          );
        }
        if (nextUrlObj.origin !== currentOrigin) {
          currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders);
          currentOrigin = nextUrlObj.origin;
        }
        if (res.status === 303 || (res.status === 301 || res.status === 302) && currentMethod === "POST") {
          currentMethod = "GET";
          currentBody = void 0;
        }
        currentUrl = nextUrlObj.toString();
      }
    } else {
      res = await fetchImpl(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody,
        signal: deadlineSignal
      });
    }
    const durationMs = Math.max(0, Date.now() - start);
    const { text: rawBody, sizeBytes, truncated } = await readBodyCapped(res, MAX_RESPONSE_BYTES);
    const responseHeaders = {};
    res.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    const contentType = responseHeaders["content-type"] ?? "";
    let parsedJson = void 0;
    let hasJson = false;
    if (rawBody.trim().startsWith("{") || rawBody.trim().startsWith("[") || contentType.includes("json")) {
      try {
        parsedJson = JSON.parse(rawBody);
        hasJson = true;
      } catch {
        hasJson = false;
      }
    }
    const evaluatedExtractions = runExtractions(endpoint.extractions, {
      status: res.status,
      headers: responseHeaders,
      parsedJson,
      hasJson
    });
    const extractedNonSecrets = [];
    const extractedSecrets = [];
    if (environment) {
      for (const item of evaluatedExtractions) {
        if (!item.result.ok || item.rawValue === void 0) continue;
        if (item.result.secret) {
          await secrets.setEnvSecret(environment.id, item.result.targetVar, item.rawValue);
          extractedSecrets.push(item.result.targetVar);
          secretValues.push(item.rawValue);
        } else {
          onNonSecretExtracted?.(environment.id, item.result.targetVar, item.rawValue);
          extractedNonSecrets.push({ key: item.result.targetVar, value: item.rawValue });
        }
      }
    }
    const assertions = runAssertions(endpoint.assertions, {
      status: res.status,
      durationMs,
      parsedJson,
      hasJson
    });
    const schemaValidation = endpoint.responseSchema ? hasJson ? validateResponseAgainstSchema(parsedJson, endpoint.responseSchema) : {
      checked: true,
      valid: false,
      violations: [
        {
          path: "$",
          kind: "type-mismatch",
          expected: "JSON",
          actual: contentType || "text",
          message: "Response body is not valid JSON matching the OpenAPI response schema."
        }
      ],
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    } : void 0;
    const responseRecord = {
      status: res.status,
      statusText: res.statusText || "",
      ok: res.ok,
      durationMs,
      sizeBytes,
      truncated,
      headers: responseHeaders,
      body: rawBody,
      contentType,
      assertions,
      extractions: evaluatedExtractions.map((e) => e.result),
      schemaValidation,
      resolvedUrl: safeResolvedUrl,
      redactedCurl,
      timestamp
    };
    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets,
      extractedSecrets,
      secretValues
    };
  } catch (err) {
    const durationMs = Math.max(0, Date.now() - start);
    const e = err;
    const isTimeout = e?.name === "TimeoutError" || e?.name === "AbortError";
    const rawMsg = isTimeout ? `Request timed out after ${timeoutMs}ms` : String(e?.message || err || "Network request failed");
    const safeError = redactSecretsInString(rawMsg, secretValues);
    const responseRecord = {
      status: null,
      statusText: isTimeout ? "Timeout" : "Network Error",
      ok: false,
      durationMs,
      sizeBytes: 0,
      truncated: false,
      headers: {},
      body: "",
      contentType: "",
      error: safeError,
      assertions: runAssertions(endpoint.assertions, {
        status: null,
        durationMs,
        parsedJson: void 0,
        hasJson: false
      }),
      extractions: [],
      resolvedUrl: safeResolvedUrl,
      redactedCurl,
      timestamp
    };
    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets: [],
      extractedSecrets: [],
      secretValues
    };
  }
}
function buildHistoryEntry(endpoint, response, secretValues) {
  const assertionsPassed = response.assertions.filter((a) => a.passed).length;
  return {
    id: `hist-${randomUUID().slice(0, 12)}`,
    timestamp: response.timestamp,
    method: endpoint.method,
    url: redactUrl(response.resolvedUrl || endpoint.url, secretValues),
    endpointId: endpoint.id,
    endpointName: endpoint.name,
    status: response.status,
    durationMs: response.durationMs,
    sizeBytes: response.sizeBytes,
    ok: response.ok,
    error: response.error ? redactSecretsInString(response.error, secretValues) : void 0,
    requestSnapshot: {
      method: endpoint.method,
      url: redactUrl(endpoint.url, secretValues),
      headers: redactKeyValueRows(endpoint.headers, "header", secretValues),
      params: redactKeyValueRows(endpoint.params, "query", secretValues),
      body: {
        ...endpoint.body,
        content: redactSecretsInString(endpoint.body.content, secretValues).slice(0, 2048),
        formRows: endpoint.body.formRows ? redactKeyValueRows(endpoint.body.formRows, "query", secretValues) : void 0
      }
    },
    responseSummary: {
      status: response.status,
      statusText: response.statusText,
      headers: redactHeadersRecord(response.headers, secretValues),
      bodyPreview: redactSecretsInString(response.body, secretValues).slice(0, 1536),
      assertionsPassed,
      assertionsTotal: response.assertions.length,
      schemaValid: response.schemaValidation?.checked ? response.schemaValidation.valid : void 0
    }
  };
}
function buildRedactedResponseForMcp(response, secretValues) {
  return redactExecutionResponse(response, secretValues);
}
var MAX_REMOTE_SPEC_BYTES = 2 * 1024 * 1024;
var DEFAULT_SPEC_FETCH_TIMEOUT_MS = MAX_RPC_HTTP_TIMEOUT_MS;
async function fetchRemoteSpecSafely(options) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const dnsLookup = options.dnsLookup ?? dnsLookupDefault;
  const blockCloudMetadata = options.blockCloudMetadata !== false;
  const maxBytes = Math.max(1024, Math.min(options.maxBytes ?? MAX_REMOTE_SPEC_BYTES, 5 * 1024 * 1024));
  const timeoutMs = Math.max(1e3, Math.min(options.timeoutMs ?? DEFAULT_SPEC_FETCH_TIMEOUT_MS, MAX_RPC_HTTP_TIMEOUT_MS));
  let currentUrl = options.url.trim();
  const initialSafety = validateRequestUrlSafety(currentUrl, { blockCloudMetadata });
  if (!initialSafety.allowed || !initialSafety.parsed) {
    const safeReason = initialSafety.reason ? initialSafety.reason.startsWith("Invalid URL format:") ? `Invalid URL format: ${redactUrl(currentUrl)}` : initialSafety.reason : "Invalid remote spec URL.";
    throw new Error(safeReason);
  }
  if (blockCloudMetadata) {
    const dnsCheck = await checkResolvedDnsSafety(initialSafety.parsed, dnsLookup, true);
    if (!dnsCheck.allowed) {
      throw new Error(dnsCheck.reason ?? "Blocked SSRF DNS target.");
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = null;
    for (let hop = 0; hop <= MAX_SSRF_REDIRECTS; hop += 1) {
      response = await fetchImpl(currentUrl, {
        method: "GET",
        headers: {
          Accept: "application/json, application/yaml, text/yaml, text/plain, */*"
        },
        redirect: "manual",
        signal: controller.signal
      });
      if (!REDIRECT_STATUSES.has(response.status)) {
        break;
      }
      const location = response.headers.get("location");
      if (!location) {
        break;
      }
      if (hop >= MAX_SSRF_REDIRECTS) {
        throw new Error(`Too many redirects (>${MAX_SSRF_REDIRECTS}) while fetching remote spec.`);
      }
      await response.body?.cancel().catch(() => void 0);
      const nextUrl = new URL(location, currentUrl).toString();
      const hopSafety = validateRequestUrlSafety(nextUrl, { blockCloudMetadata });
      if (!hopSafety.allowed || !hopSafety.parsed) {
        const safeHopReason = hopSafety.reason ? hopSafety.reason.startsWith("Invalid URL format:") ? `Invalid redirect URL format: ${redactUrl(nextUrl)}` : hopSafety.reason : "Blocked SSRF redirect target.";
        throw new Error(safeHopReason);
      }
      if (blockCloudMetadata) {
        const hopDns = await checkResolvedDnsSafety(hopSafety.parsed, dnsLookup, true);
        if (!hopDns.allowed) {
          throw new Error(hopDns.reason ?? "Blocked SSRF redirect DNS target.");
        }
      }
      currentUrl = nextUrl;
    }
    if (!response) {
      throw new Error("Failed to fetch remote spec: no response received.");
    }
    if (!response.ok) {
      throw new Error(`Remote spec returned HTTP ${response.status} (${redactUrl(currentUrl)}).`);
    }
    const body = await readBodyCapped(response, maxBytes);
    if (body.truncated) {
      const limitLabel = maxBytes >= 1024 * 1024 ? `${Math.round(maxBytes / (1024 * 1024))} MB` : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `Remote spec exceeds the ${limitLabel} size safety limit (${redactUrl(currentUrl)}).`
      );
    }
    if (!body.text.trim()) {
      throw new Error(`Remote spec URL returned an empty body (${redactUrl(currentUrl)}).`);
    }
    return {
      text: body.text,
      finalUrl: redactUrl(currentUrl),
      contentType: response.headers.get("content-type") ?? "",
      sizeBytes: body.sizeBytes
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Timed out after ${timeoutMs}ms fetching remote spec.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// examples/plugins/api-studio/src/worker/mock-server.ts
import http from "node:http";
function extractRoutePath(rawUrl) {
  const cleaned = rawUrl.replace(/\{\{[^}]+\}\}/gu, "").trim();
  if (!cleaned) return "/";
  try {
    if (/^https?:\/\//iu.test(cleaned)) {
      return new URL(cleaned).pathname || "/";
    }
  } catch {
  }
  const qIdx = cleaned.indexOf("?");
  const pathOnly = qIdx >= 0 ? cleaned.slice(0, qIdx) : cleaned;
  return pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
}
function compileMockRoutes(collections2) {
  const routes = [];
  for (const col of collections2) {
    for (const ep of col.endpoints) {
      const pathPattern = extractRoutePath(ep.url);
      const paramNames = [];
      const regexSrc = pathPattern.split("/").map((segment) => {
        if (!segment) return "";
        if (segment.startsWith("{") && segment.endsWith("}")) {
          paramNames.push(segment.slice(1, -1));
          return "([^/]+)";
        }
        if (segment.startsWith(":")) {
          paramNames.push(segment.slice(1));
          return "([^/]+)";
        }
        return segment.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
      }).join("/");
      routes.push({
        method: ep.method.toUpperCase(),
        pattern: pathPattern,
        regex: new RegExp(`^${regexSrc || "/"}/?$`, "u"),
        paramNames,
        endpoint: ep
      });
    }
  }
  return routes;
}
async function readIncomingBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total <= 256 * 1024) {
        chunks.push(chunk);
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD",
    "Access-Control-Allow-Headers": "*",
    "X-API-Studio-Mock": "true"
  });
  res.end(body);
}
function createLocalMockServer(onStatusChange) {
  let server = null;
  let routes = [];
  let state = {
    running: false,
    port: null,
    baseUrl: null,
    routeCount: 0,
    startedAt: null,
    lastRequestAt: null,
    requestCount: 0
  };
  function emit() {
    onStatusChange?.({ ...state });
  }
  async function handleRequest(req, res) {
    const method = (req.method || "GET").toUpperCase();
    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD",
        "Access-Control-Allow-Headers": "*"
      });
      res.end();
      return;
    }
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${state.port ?? 80}`);
    const pathname = reqUrl.pathname;
    state = {
      ...state,
      lastRequestAt: (/* @__PURE__ */ new Date()).toISOString(),
      requestCount: state.requestCount + 1
    };
    const matched = routes.find((r) => r.method === method && r.regex.test(pathname));
    if (!matched) {
      sendJson(res, 404, {
        error: "MOCK_ROUTE_NOT_FOUND",
        message: `No mock route matched ${method} ${pathname}`,
        availableRoutes: routes.slice(0, 20).map((r) => `${r.method} ${r.pattern}`)
      });
      return;
    }
    const ep = matched.endpoint;
    const requiredQueryParams = ep.params.filter((p) => p.enabled && p.required && p.key.trim());
    if (requiredQueryParams.length > 0) {
      const missingParams = requiredQueryParams.map((p) => p.key.trim()).filter((k) => {
        const val = reqUrl.searchParams.get(k);
        return val === null || val.trim() === "";
      });
      if (missingParams.length > 0) {
        sendJson(res, 400, {
          error: "MOCK_MISSING_REQUIRED_PARAMS",
          message: `Missing required query parameters: ${missingParams.join(", ")}`,
          missing: missingParams
        });
        return;
      }
    }
    if (ep.requestSchema && method !== "GET" && method !== "HEAD") {
      const rawBody = await readIncomingBody(req);
      let parsedBody = void 0;
      if (rawBody.trim()) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          sendJson(res, 400, {
            error: "MOCK_INVALID_JSON",
            message: "Request body must be valid JSON."
          });
          return;
        }
      }
      const requiredFields = Array.isArray(ep.requestSchema.required) ? ep.requestSchema.required.filter((f) => typeof f === "string") : [];
      if (requiredFields.length > 0) {
        const bodyObj = parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody) ? parsedBody : {};
        const missing = requiredFields.filter(
          (field) => !Object.prototype.hasOwnProperty.call(bodyObj, field) || bodyObj[field] === void 0
        );
        if (missing.length > 0) {
          sendJson(res, 400, {
            error: "MOCK_MISSING_REQUIRED_FIELDS",
            message: `Missing required request body fields: ${missing.join(", ")}`,
            missing
          });
          return;
        }
      }
    }
    const mockPayload = ep.responseSchema ? generateExampleFromSchema(ep.responseSchema) : {
      mock: true,
      endpoint: ep.name,
      method: ep.method,
      path: pathname,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    sendJson(res, method === "POST" ? 201 : 200, mockPayload);
  }
  return {
    async start(collections2, port = 0) {
      if (server) {
        routes = compileMockRoutes(collections2);
        state = { ...state, routeCount: routes.length };
        emit();
        return { ...state };
      }
      routes = compileMockRoutes(collections2);
      const nextServer = http.createServer((req, res) => {
        void handleRequest(req, res).catch((err) => {
          sendJson(res, 500, {
            error: "MOCK_INTERNAL_ERROR",
            message: err instanceof Error ? err.message : String(err)
          });
        });
      });
      const listenPort = Number.isInteger(port) && port >= 0 && port <= 65535 ? port : 0;
      await new Promise((resolve, reject) => {
        nextServer.once("error", reject);
        nextServer.listen(listenPort, "127.0.0.1", () => {
          nextServer.off("error", reject);
          resolve();
        });
      });
      const addr = nextServer.address();
      const boundPort = addr?.port ?? listenPort;
      server = nextServer;
      state = {
        running: true,
        port: boundPort,
        baseUrl: `http://127.0.0.1:${boundPort}`,
        routeCount: routes.length,
        startedAt: (/* @__PURE__ */ new Date()).toISOString(),
        lastRequestAt: null,
        requestCount: 0
      };
      emit();
      return { ...state };
    },
    updateRoutes(collections2) {
      routes = compileMockRoutes(collections2);
      state = { ...state, routeCount: routes.length };
      if (state.running) emit();
      return { ...state };
    },
    async stop() {
      const current = server;
      server = null;
      if (current) {
        await new Promise((resolve) => {
          current.close(() => resolve());
        });
      }
      state = {
        running: false,
        port: null,
        baseUrl: null,
        routeCount: 0,
        startedAt: null,
        lastRequestAt: null,
        requestCount: 0
      };
      emit();
      return { ...state };
    },
    getState() {
      return { ...state };
    }
  };
}

// examples/plugins/api-studio/src/worker/workspace-scanner.ts
var IGNORED_DIRS = /* @__PURE__ */ new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "coverage",
  "target",
  "vendor",
  ".venv",
  "__pycache__"
]);
var SPEC_FILENAME_REGEX = /(?:openapi|swagger|api-?spec|postman_collection).*\.(?:json|ya?ml)$/iu;
var APIFOX_CONFIG_REGEX = /^apifox(?:-cli)?\.(?:json|ya?ml)$/iu;
function isDirEntry(entry) {
  if (typeof entry.isDirectory === "boolean") return entry.isDirectory;
  return entry.type === "directory" || entry.type === "dir";
}
async function scanWorkspaceSpecs(fs) {
  const collections2 = [];
  const discoveredFiles = [];
  const cliTools2 = [];
  const errors = [];
  const brunoDirs = /* @__PURE__ */ new Set();
  async function walk(relDir, depth) {
    if (depth > 3) return;
    let entries;
    try {
      const raw = await fs.readdir(relDir || void 0);
      entries = Array.isArray(raw) ? raw : [];
    } catch {
      return;
    }
    for (const entry of entries) {
      const name = typeof entry === "string" ? entry : entry?.name;
      if (!name || name.startsWith(".") && name !== ".apifox") continue;
      const relPath = relDir ? `${relDir}/${name}` : name;
      if (typeof entry !== "string" && isDirEntry(entry)) {
        if (IGNORED_DIRS.has(name)) continue;
        await walk(relPath, depth + 1);
        continue;
      }
      if (name === "bruno.json" || name.endsWith(".bru")) {
        const dirKey = relDir || ".";
        if (!brunoDirs.has(dirKey)) {
          brunoDirs.add(dirKey);
          cliTools2.push({
            kind: "bruno",
            label: dirKey === "." ? "Bruno Collection (root)" : `Bruno: ${dirKey}`,
            configPath: relPath,
            cwdRelative: dirKey === "." ? void 0 : dirKey,
            command: "npx --yes @usebruno/cli run --recursive"
          });
        }
        continue;
      }
      if (APIFOX_CONFIG_REGEX.test(name)) {
        cliTools2.push({
          kind: "apifox",
          label: `Apifox CLI: ${relPath}`,
          configPath: relPath,
          command: `npx --yes apifox-cli run ${shellQuote(relPath)}`
        });
        continue;
      }
      if (SPEC_FILENAME_REGEX.test(name)) {
        discoveredFiles.push(relPath);
        try {
          const content = await fs.readFile(relPath);
          const doc = parseStructuredDocument(content);
          if (typeof doc.openapi === "string" || typeof doc.swagger === "string") {
            collections2.push(importOpenApiDocument(doc, relPath, "workspace-scan"));
          } else if (Array.isArray(doc.item) && doc.info && typeof doc.info === "object") {
            collections2.push(importPostmanCollection(doc, relPath));
          }
        } catch (err) {
          errors.push({
            file: relPath,
            message: err instanceof Error ? err.message : String(err)
          });
        }
      }
    }
  }
  await walk("", 0);
  return {
    collections: collections2,
    discoveredFiles,
    cliTools: cliTools2,
    errors
  };
}

// examples/plugins/api-studio/src/worker/index.ts
var PROJECT_ID = process.env.ATELIER_PROJECT_ID || "global";
var STREAM_WINDOW_BYTES = 262144;
var METHOD_SET2 = new Set(HTTP_METHODS);
var bridge = createHostBridge();
var collections = [];
var environments = [];
var activeEnvId = null;
var history = [];
var cliTools = [];
var apifoxConfig = {
  baseUrl: "https://api.apifox.com",
  projectId: "",
  locale: "zh-CN",
  hasToken: false
};
var mockServer = createLocalMockServer((mockState) => {
  bridge.emitEvent("mock.status", mockState);
});
async function listCredentialKeys() {
  try {
    const keys = await bridge.hostCall("credentials", "listKeys", {});
    return new Set(Array.isArray(keys) ? keys.filter((k) => typeof k === "string") : []);
  } catch {
    return /* @__PURE__ */ new Set();
  }
}
function endpointAuthCredentialKey(projectId, endpointId) {
  return `epauth:${projectId}:${endpointId}`;
}
var secretResolver = {
  async getEnvSecret(envId, varKey) {
    try {
      const val = await bridge.hostCall("credentials", "get", {
        key: envSecretCredentialKey(PROJECT_ID, envId, varKey)
      });
      return typeof val === "string" ? val : null;
    } catch {
      return null;
    }
  },
  async setEnvSecret(envId, varKey, value) {
    await bridge.hostCall("credentials", "set", {
      key: envSecretCredentialKey(PROJECT_ID, envId, varKey),
      value
    });
    const env = environments.find((e) => e.id === envId);
    if (env) {
      const existing = env.variables.find((v) => v.key === varKey);
      if (existing) {
        existing.secret = true;
        existing.value = "";
        existing.hasSecret = true;
      } else {
        env.variables.push({
          id: `var-${randomUUID2().slice(0, 8)}`,
          key: varKey,
          value: "",
          secret: true,
          enabled: true,
          hasSecret: true
        });
      }
      env.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    }
  },
  async getEndpointAuthSecret(endpointId) {
    try {
      const val = await bridge.hostCall("credentials", "get", {
        key: endpointAuthCredentialKey(PROJECT_ID, endpointId)
      });
      return typeof val === "string" ? val : null;
    } catch {
      return null;
    }
  }
};
function upsertNonSecretEnvVar(envId, varKey, value) {
  const env = environments.find((e) => e.id === envId);
  if (!env) return;
  const existing = env.variables.find((v) => v.key === varKey);
  if (existing) {
    existing.value = value;
    existing.secret = false;
  } else {
    env.variables.push({
      id: `var-${randomUUID2().slice(0, 8)}`,
      key: varKey,
      value,
      secret: false,
      enabled: true
    });
  }
  env.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
}
function pushHistory(entry) {
  history.unshift(entry);
  if (history.length > MAX_HISTORY_ENTRIES) {
    history = history.slice(0, MAX_HISTORY_ENTRIES);
  }
}
async function buildSafeSnapshot() {
  const keySet = await listCredentialKeys();
  const safeEnvs = environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? "" : v.value,
      hasSecret: v.secret ? keySet.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key)) : void 0
    }))
  }));
  const hasApifoxToken = keySet.has(apifoxTokenCredentialKey(PROJECT_ID));
  apifoxConfig = { ...apifoxConfig, hasToken: hasApifoxToken };
  return {
    collections,
    environments: safeEnvs,
    activeEnvId,
    history,
    apifox: apifoxConfig,
    mock: mockServer.getState(),
    cliTools
  };
}
function findEndpointById(endpointId) {
  for (const col of collections) {
    const ep = col.endpoints.find((e) => e.id === endpointId);
    if (ep) return { collection: col, endpoint: ep };
  }
  return null;
}
function resolveActiveEnvironment(envId) {
  const targetId = envId ?? activeEnvId;
  if (!targetId) return environments[0] ?? null;
  return environments.find((e) => e.id === targetId) ?? null;
}
async function runWorkspaceScan() {
  const result = await scanWorkspaceSpecs({
    readdir: async (path) => {
      const raw = await bridge.hostCall(
        "fs",
        "readdir",
        path ? { path } : {}
      );
      return Array.isArray(raw) ? raw : [];
    },
    readFile: async (path) => {
      const raw = await bridge.hostCall("fs", "readFile", { path });
      return typeof raw === "string" ? raw : String(raw ?? "");
    }
  });
  let added = 0;
  let updated = 0;
  for (const col of result.collections) {
    const merged = mergeImportedCollection(collections, col);
    collections = merged.collections;
    added += merged.added;
    updated += merged.updated;
  }
  cliTools = result.cliTools;
  if (mockServer.getState().running) {
    mockServer.updateRoutes(collections);
  }
  return {
    added,
    updated,
    discoveredFiles: result.discoveredFiles,
    cliTools,
    errors: result.errors
  };
}
async function executeCollectionRun(params) {
  if (collections.length === 0) {
    await runWorkspaceScan();
  }
  const col = params.collectionId ? collections.find(
    (c) => c.id === params.collectionId || c.name.toLowerCase() === params.collectionId.toLowerCase()
  ) : collections[0];
  if (!col) {
    throw new Error(
      params.collectionId ? `Collection "${params.collectionId}" not found.` : "No collections available. Import an OpenAPI/Postman spec or run /api-scan first."
    );
  }
  const folder = params.folderId ? col.folders.find(
    (f) => f.id === params.folderId || f.name.toLowerCase() === params.folderId.toLowerCase()
  ) : null;
  const baseEndpoints = params.folderId ? col.endpoints.filter((ep) => ep.folderId === (folder?.id ?? params.folderId)) : col.endpoints;
  const endpointFilter = params.endpointIds && params.endpointIds.length > 0 ? new Set(params.endpointIds) : null;
  const targetEndpoints = endpointFilter ? baseEndpoints.filter((ep) => endpointFilter.has(ep.id)) : baseEndpoints;
  const runId = `run-${randomUUID2().slice(0, 10)}`;
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const startMs = Date.now();
  const env = resolveActiveEnvironment(params.envId);
  params.onChunk?.({
    kind: "start",
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    total: targetEndpoints.length
  });
  const items = [];
  let passedCount = 0;
  let failedCount = 0;
  for (let i = 0; i < targetEndpoints.length; i++) {
    if (params.isCancelled?.()) break;
    let remainingTimeoutMs;
    if (typeof params.maxDurationMs === "number") {
      const elapsed = Date.now() - startMs;
      const remaining = params.maxDurationMs - elapsed;
      if (remaining < 500) break;
      remainingTimeoutMs = remaining;
    }
    const ep = targetEndpoints[i];
    const execRes = await executeHttpRequest({
      endpoint: ep,
      environment: env,
      secrets: secretResolver,
      timeoutMs: remainingTimeoutMs,
      allowLongTimeout: params.allowLongTimeout,
      blockCloudMetadata: params.blockCloudMetadata ?? false,
      onNonSecretExtracted: upsertNonSecretEnvVar
    });
    pushHistory(execRes.historyEntry);
    const safeAssertions = redactAssertions(execRes.response.assertions, execRes.secretValues);
    const failedAssertions = safeAssertions.filter((a) => !a.passed);
    const schemaValid = execRes.response.schemaValidation?.checked ? execRes.response.schemaValidation.valid : void 0;
    const safeViolations = execRes.response.schemaValidation?.violations ? redactSchemaViolations(execRes.response.schemaValidation.violations, execRes.secretValues) : void 0;
    const itemPassed = !execRes.response.error && execRes.response.ok && failedAssertions.length === 0 && schemaValid !== false;
    if (itemPassed) passedCount += 1;
    else failedCount += 1;
    const item = {
      index: i + 1,
      total: targetEndpoints.length,
      endpointId: ep.id,
      endpointName: ep.name,
      method: ep.method,
      url: redactUrl(execRes.response.resolvedUrl || ep.url, execRes.secretValues),
      status: execRes.response.status,
      ok: execRes.response.ok,
      passed: itemPassed,
      durationMs: execRes.response.durationMs,
      sizeBytes: execRes.response.sizeBytes,
      error: execRes.response.error ? redactSecretsInString(execRes.response.error, execRes.secretValues) : void 0,
      assertionsPassed: safeAssertions.length - failedAssertions.length,
      assertionsTotal: safeAssertions.length,
      failedAssertions,
      schemaValid,
      schemaViolations: safeViolations
    };
    items.push(item);
    params.onChunk?.({ kind: "item", runId, item });
    if (!itemPassed && params.stopOnError) {
      break;
    }
  }
  const summary = {
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: Math.max(0, Date.now() - startMs),
    total: targetEndpoints.length,
    passed: passedCount,
    failed: failedCount,
    items
  };
  params.onChunk?.({ kind: "summary", runId, summary });
  return summary;
}
var activeStreams = /* @__PURE__ */ new Map();
function drainStream(state) {
  if (state.cancelled) return;
  while (state.queue.length > 0 && state.sentBytes - state.ackedBytes < STREAM_WINDOW_BYTES) {
    const chunk = state.queue.shift();
    const bytes = Math.max(1, Buffer.byteLength(JSON.stringify(chunk), "utf8"));
    state.sentBytes += bytes;
    process.send?.({ kind: "stream.chunk", streamId: state.streamId, data: chunk });
  }
  if (state.queue.length === 0 && state.pendingEnd.hasEnd) {
    activeStreams.delete(state.streamId);
    process.send?.({
      kind: "stream.end",
      streamId: state.streamId,
      result: state.pendingEnd.result ?? null
    });
  }
}
function enqueueStreamChunk(state, chunk) {
  if (state.cancelled) return;
  state.queue.push(chunk);
  drainStream(state);
}
async function handleStreamOpen(streamId, method, rawParams) {
  if (method !== "stream.runCollection") {
    process.send?.({
      kind: "stream.error",
      streamId,
      error: { code: "UNKNOWN_STREAM", message: `Unknown stream method: ${method}` }
    });
    return;
  }
  const input = rawParams && typeof rawParams === "object" ? rawParams : {};
  const state = {
    streamId,
    cancelled: false,
    sentBytes: 0,
    ackedBytes: 0,
    queue: [],
    pendingEnd: { hasEnd: false }
  };
  activeStreams.set(streamId, state);
  process.send?.({ kind: "stream.opened", streamId });
  try {
    const endpointIds = Array.isArray(input.endpointIds) ? input.endpointIds.filter((x) => typeof x === "string" && x.trim().length > 0) : void 0;
    const summary = await executeCollectionRun({
      collectionId: typeof input.collectionId === "string" ? input.collectionId : void 0,
      folderId: typeof input.folderId === "string" ? input.folderId : void 0,
      endpointIds: endpointIds && endpointIds.length > 0 ? endpointIds : void 0,
      envId: typeof input.envId === "string" ? input.envId : void 0,
      stopOnError: Boolean(input.stopOnError),
      blockCloudMetadata: false,
      onChunk: (chunk) => enqueueStreamChunk(state, chunk),
      isCancelled: () => state.cancelled
    });
    if (state.cancelled) return;
    state.pendingEnd = { hasEnd: true, result: summary };
    drainStream(state);
    bridge.emitEvent("state.updated", { reason: "collection.run", runId: summary.runId });
  } catch (err) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: "stream.error",
      streamId,
      error: {
        code: "COLLECTION_RUN_FAILED",
        message: err instanceof Error ? err.message : String(err)
      }
    });
  }
}
async function handleRpc(method, rawParams) {
  const input = rawParams && typeof rawParams === "object" ? rawParams : {};
  switch (method) {
    case "ping":
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        collectionCount: collections.length,
        environmentCount: environments.length,
        mock: mockServer.getState()
      };
    case "state.get":
      return await buildSafeSnapshot();
    case "state.sync": {
      if (Array.isArray(input.collections)) {
        collections = input.collections;
      }
      if (Array.isArray(input.environments)) {
        environments = input.environments.map((env) => ({
          ...env,
          variables: (env.variables ?? []).map((v) => ({
            ...v,
            value: v.secret ? "" : v.value
          }))
        }));
      }
      if (typeof input.activeEnvId === "string" || input.activeEnvId === null) {
        activeEnvId = input.activeEnvId;
      }
      if (Array.isArray(input.history)) {
        history = input.history.slice(0, MAX_HISTORY_ENTRIES);
      }
      if (input.apifox && typeof input.apifox === "object") {
        const cfg = input.apifox;
        apifoxConfig = {
          baseUrl: cfg.baseUrl || apifoxConfig.baseUrl || "https://api.apifox.com",
          projectId: cfg.projectId ?? apifoxConfig.projectId,
          branchId: cfg.branchId,
          folderId: cfg.folderId,
          locale: cfg.locale || "zh-CN",
          hasToken: apifoxConfig.hasToken,
          lastSyncedAt: cfg.lastSyncedAt ?? apifoxConfig.lastSyncedAt
        };
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      return await buildSafeSnapshot();
    }
    case "env.setSecret": {
      const envId = String(input.envId ?? "").trim();
      const key = String(input.key ?? "").trim();
      const value = String(input.value ?? "");
      if (!envId || !key) {
        throw new Error("envId and key are required.");
      }
      if (value.trim()) {
        await secretResolver.setEnvSecret(envId, key, value);
      } else {
        await bridge.hostCall("credentials", "delete", {
          key: envSecretCredentialKey(PROJECT_ID, envId, key)
        });
      }
      return await buildSafeSnapshot();
    }
    case "env.deleteSecret": {
      const envId = String(input.envId ?? "").trim();
      const key = String(input.key ?? "").trim();
      if (!envId || !key) throw new Error("envId and key are required.");
      await bridge.hostCall("credentials", "delete", {
        key: envSecretCredentialKey(PROJECT_ID, envId, key)
      });
      return await buildSafeSnapshot();
    }
    case "apifox.setConfig": {
      const projectId = String(input.projectId ?? "").trim();
      const baseUrl = String(input.baseUrl ?? "https://api.apifox.com").trim() || "https://api.apifox.com";
      const branchId = typeof input.branchId === "string" && input.branchId.trim() ? input.branchId.trim() : void 0;
      const folderId = typeof input.folderId === "string" && input.folderId.trim() ? input.folderId.trim() : void 0;
      const locale = typeof input.locale === "string" && input.locale.trim() ? input.locale.trim() : "zh-CN";
      apifoxConfig = { ...apifoxConfig, baseUrl, projectId, branchId, folderId, locale };
      if (typeof input.token === "string") {
        const trimmed = input.token.trim();
        if (trimmed) {
          await bridge.hostCall("credentials", "set", {
            key: apifoxTokenCredentialKey(PROJECT_ID),
            value: trimmed
          });
        } else {
          await bridge.hostCall("credentials", "delete", {
            key: apifoxTokenCredentialKey(PROJECT_ID)
          });
        }
      }
      return await buildSafeSnapshot();
    }
    case "apifox.sync": {
      const token = await bridge.hostCall("credentials", "get", {
        key: apifoxTokenCredentialKey(PROJECT_ID)
      });
      if (typeof token !== "string" || !token.trim()) {
        throw new Error("Please configure your Apifox Access Token in Settings first.");
      }
      const syncResult = await syncApifoxProject({
        config: apifoxConfig,
        token,
        existingCollections: collections
      });
      collections = syncResult.collections;
      apifoxConfig = { ...apifoxConfig, lastSyncedAt: syncResult.syncedAt, hasToken: true };
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent("state.updated", { reason: "apifox.sync", collectionId: syncResult.collectionId });
      return {
        ...syncResult,
        snapshot
      };
    }
    case "import.previewParse": {
      const content = String(input.content ?? "");
      const origin = typeof input.origin === "string" && input.origin.trim() ? input.origin.trim() : "import";
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === "curl") {
        throw new Error("Diff preview is only available for OpenAPI, Swagger, or Postman collections.");
      }
      const diff = computeCollectionMergeDiff(collections, parsed.collection);
      return {
        kind: parsed.kind,
        content,
        origin,
        diff
      };
    }
    case "import.previewUrl": {
      const rawUrl = String(input.url ?? "").trim();
      if (!rawUrl) {
        throw new Error("Remote spec URL is required.");
      }
      const fetched = await fetchRemoteSpecSafely({
        url: rawUrl,
        blockCloudMetadata: true
      });
      const safeFinalUrl = redactUrl(fetched.finalUrl);
      const origin = `url:${safeFinalUrl}`;
      const parsed = autoImportSpec(fetched.text, origin);
      if (parsed.kind === "curl") {
        throw new Error("Remote URL did not return an OpenAPI, Swagger, or Postman specification.");
      }
      const diff = computeCollectionMergeDiff(collections, parsed.collection);
      return {
        kind: parsed.kind,
        finalUrl: safeFinalUrl,
        content: fetched.text,
        origin,
        diff
      };
    }
    case "import.parse": {
      const content = String(input.content ?? "");
      const origin = typeof input.origin === "string" && input.origin.trim() ? input.origin.trim() : "import";
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === "curl") {
        return parsed;
      }
      const selectedKeys = Array.isArray(input.selectedKeys) ? input.selectedKeys.filter((k) => typeof k === "string" && k.length > 0) : null;
      const collectionToMerge = selectedKeys ? filterIncomingCollectionByKeys(parsed.collection, new Set(selectedKeys)) : parsed.collection;
      if (selectedKeys && collectionToMerge.endpoints.length === 0) {
        throw new Error("No endpoints selected to import.");
      }
      const merged = mergeImportedCollection(
        collections,
        collectionToMerge,
        selectedKeys ? { preserveUnmatched: true } : void 0
      );
      collections = merged.collections;
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        snapshot
      };
    }
    case "import.fetchUrl": {
      const rawUrl = String(input.url ?? "").trim();
      if (!rawUrl) {
        throw new Error("Remote spec URL is required.");
      }
      const fetched = await fetchRemoteSpecSafely({
        url: rawUrl,
        blockCloudMetadata: true
      });
      const safeFinalUrl = redactUrl(fetched.finalUrl);
      const parsed = autoImportSpec(fetched.text, `url:${safeFinalUrl}`);
      if (parsed.kind === "curl") {
        throw new Error("Remote URL did not return an OpenAPI, Swagger, or Postman specification.");
      }
      const merged = mergeImportedCollection(collections, parsed.collection);
      collections = merged.collections;
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent("state.updated", { reason: "import.fetchUrl", collectionId: merged.collectionId });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        finalUrl: safeFinalUrl,
        snapshot
      };
    }
    case "workspace.scan": {
      const scanResult = await runWorkspaceScan();
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent("state.updated", { reason: "workspace.scan" });
      return {
        ...scanResult,
        snapshot
      };
    }
    case "http.send": {
      const endpoint = input.endpoint;
      if (!endpoint || typeof endpoint !== "object") {
        throw new Error("endpoint object is required.");
      }
      const envId = typeof input.envId === "string" ? input.envId : activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const result = await executeHttpRequest({
        endpoint,
        environment: env,
        secrets: secretResolver,
        timeoutMs: typeof input.timeoutMs === "number" ? input.timeoutMs : void 0,
        blockCloudMetadata: Boolean(input.blockCloudMetadata),
        onNonSecretExtracted: upsertNonSecretEnvVar
      });
      pushHistory(result.historyEntry);
      const snapshot = await buildSafeSnapshot();
      return {
        response: buildRedactedResponseForMcp(result.response, result.secretValues),
        historyEntry: result.historyEntry,
        extractedNonSecrets: result.extractedNonSecrets,
        extractedSecrets: result.extractedSecrets,
        snapshot
      };
    }
    case "mock.start": {
      const port = typeof input.port === "number" ? input.port : 0;
      return await mockServer.start(collections, port);
    }
    case "mock.stop": {
      return await mockServer.stop();
    }
    case "mock.status":
    case "mock.keepalive": {
      return mockServer.getState();
    }
    /* ── Slash Commands ── */
    case "commands.apiScan": {
      const res = await runWorkspaceScan();
      const totalEndpoints = collections.reduce((sum, c) => sum + c.endpoints.length, 0);
      const lines = [
        `Discovered spec files: ${res.discoveredFiles.length ? res.discoveredFiles.join(", ") : "(none)"}`,
        `Imported: +${res.added} new, ${res.updated} updated (${totalEndpoints} total endpoints across ${collections.length} collections)`
      ];
      if (res.cliTools.length > 0) {
        lines.push(`External CLI configs: ${res.cliTools.map((t) => `${t.kind} (${t.configPath})`).join(", ")}`);
      }
      if (res.errors.length > 0) {
        lines.push(`Parse errors: ${res.errors.map((e) => `${e.file}: ${e.message}`).join("; ")}`);
      }
      return {
        message: `API Studio scan \xB7 ${res.discoveredFiles.length} specs \xB7 ${totalEndpoints} endpoints`,
        detail: lines.join("\n")
      };
    }
    case "commands.apiRun": {
      const rawArgs = typeof input.args === "string" ? input.args.trim() : "";
      const summary = await executeCollectionRun({
        collectionId: rawArgs || void 0,
        blockCloudMetadata: true
      });
      const detailLines = summary.items.map((item) => {
        const statusStr = item.status !== null ? `HTTP ${item.status}` : "ERR";
        const assertStr = item.assertionsTotal > 0 ? ` \xB7 assertions ${item.assertionsPassed}/${item.assertionsTotal}` : "";
        const schemaStr = item.schemaValid === false ? ` \xB7 schema ${item.schemaViolations?.length ?? 0} issues` : item.schemaValid === true ? " \xB7 schema OK" : "";
        return `[${item.passed ? "PASS" : "FAIL"}] ${item.method} ${item.url} \xB7 ${statusStr} \xB7 ${item.durationMs}ms${assertStr}${schemaStr}${item.error ? ` \u2014 ${item.error}` : ""}`;
      });
      return {
        message: `API Run (${summary.collectionName}) \xB7 ${summary.passed}/${summary.total} passed \xB7 ${summary.durationMs}ms`,
        detail: detailLines.join("\n") || "(no endpoints executed)"
      };
    }
    /* ── MCP Worker Tools ── */
    case "tools.listEndpoints": {
      if (collections.length === 0) {
        await runWorkspaceScan();
      }
      const query = typeof input.query === "string" ? input.query.trim().toLowerCase() : "";
      const collectionId = typeof input.collectionId === "string" ? input.collectionId.trim() : "";
      const methodFilter = typeof input.method === "string" ? input.method.trim().toUpperCase() : "";
      const list = [];
      for (const col of collections) {
        if (collectionId && col.id !== collectionId && col.name !== collectionId) continue;
        for (const ep of col.endpoints) {
          if (methodFilter && ep.method !== methodFilter) continue;
          if (query && !ep.name.toLowerCase().includes(query) && !ep.url.toLowerCase().includes(query) && !(ep.description ?? "").toLowerCase().includes(query)) {
            continue;
          }
          list.push({
            collectionId: col.id,
            collectionName: col.name,
            endpointId: ep.id,
            name: ep.name,
            method: ep.method,
            url: redactUrl(ep.url),
            description: ep.description,
            hasResponseSchema: Boolean(ep.responseSchema)
          });
        }
      }
      return {
        total: list.length,
        collections: collections.map((c) => ({
          id: c.id,
          name: c.name,
          endpointCount: c.endpoints.length
        })),
        endpoints: list.slice(0, 100)
      };
    }
    case "tools.getEndpoint": {
      const endpointId = String(input.endpointId ?? "").trim();
      if (!endpointId) throw new Error("endpointId is required.");
      if (collections.length === 0) await runWorkspaceScan();
      const found = findEndpointById(endpointId);
      if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
      return {
        collectionId: found.collection.id,
        collectionName: found.collection.name,
        endpoint: redactEndpointForExternal(found.endpoint)
      };
    }
    case "tools.sendRequest": {
      const endpointId = typeof input.endpointId === "string" ? input.endpointId.trim() : "";
      let endpoint;
      if (endpointId) {
        if (collections.length === 0) await runWorkspaceScan();
        const found = findEndpointById(endpointId);
        if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
        endpoint = { ...found.endpoint };
      } else {
        const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
        if (!rawUrl) throw new Error("Either endpointId or url is required.");
        const rawMethod = typeof input.method === "string" ? input.method.toUpperCase() : "GET";
        endpoint = createEmptyEndpoint({
          name: `MCP ${rawMethod} ${rawUrl}`,
          method: METHOD_SET2.has(rawMethod) ? rawMethod : "GET",
          url: rawUrl
        });
      }
      if (typeof input.method === "string" && METHOD_SET2.has(input.method.toUpperCase())) {
        endpoint = { ...endpoint, method: input.method.toUpperCase() };
      }
      if (typeof input.url === "string" && input.url.trim()) {
        endpoint = { ...endpoint, url: input.url.trim() };
      }
      if (input.headers && typeof input.headers === "object" && !Array.isArray(input.headers)) {
        const extraHeaders = Object.entries(input.headers).map(([k, v]) => ({
          id: `mcp-h-${k}`,
          key: k,
          value: String(v ?? ""),
          enabled: true
        }));
        endpoint = { ...endpoint, headers: [...endpoint.headers, ...extraHeaders] };
      }
      if (input.query && typeof input.query === "object" && !Array.isArray(input.query)) {
        const extraParams = Object.entries(input.query).map(([k, v]) => ({
          id: `mcp-q-${k}`,
          key: k,
          value: String(v ?? ""),
          enabled: true
        }));
        endpoint = { ...endpoint, params: [...endpoint.params, ...extraParams] };
      }
      if (typeof input.body === "string") {
        endpoint = {
          ...endpoint,
          body: {
            mode: input.body.trim().startsWith("{") || input.body.trim().startsWith("[") ? "json" : "text",
            content: input.body
          }
        };
      }
      const env = resolveActiveEnvironment(typeof input.envId === "string" ? input.envId : void 0);
      const result = await executeHttpRequest({
        endpoint,
        environment: env,
        secrets: secretResolver,
        timeoutMs: typeof input.timeoutMs === "number" ? input.timeoutMs : void 0,
        blockCloudMetadata: true,
        onNonSecretExtracted: upsertNonSecretEnvVar
      });
      pushHistory(result.historyEntry);
      return buildRedactedResponseForMcp(result.response, result.secretValues);
    }
    case "tools.runCollection": {
      const summary = await executeCollectionRun({
        collectionId: typeof input.collectionId === "string" ? input.collectionId : void 0,
        folderId: typeof input.folderId === "string" ? input.folderId : void 0,
        envId: typeof input.envId === "string" ? input.envId : void 0,
        stopOnError: Boolean(input.stopOnError),
        blockCloudMetadata: true,
        maxDurationMs: 8500
      });
      return summary;
    }
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
process.on("message", async (msg) => {
  if (!msg || typeof msg !== "object") return;
  const record = msg;
  if (record.kind === "host-result" && typeof record.id === "string") {
    bridge.handleHostResult({
      id: record.id,
      ok: Boolean(record.ok),
      result: record.result,
      error: record.error
    });
    return;
  }
  if (record.kind === "stream.open" && typeof record.streamId === "string" && typeof record.method === "string") {
    void handleStreamOpen(record.streamId, record.method, record.params);
    return;
  }
  if (record.kind === "stream.ack" && typeof record.streamId === "string") {
    const state = activeStreams.get(record.streamId);
    if (state) {
      state.ackedBytes += Number(record.bytes) || 0;
      drainStream(state);
    }
    return;
  }
  if (record.kind === "stream.cancel" && typeof record.streamId === "string") {
    const state = activeStreams.get(record.streamId);
    if (state) {
      state.cancelled = true;
      state.queue = [];
      activeStreams.delete(record.streamId);
    }
    return;
  }
  if (typeof record.id === "string" && typeof record.method === "string") {
    try {
      const result = await handleRpc(record.method, record.params);
      process.send?.({ id: record.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: record.id,
        ok: false,
        error: {
          code: "WORKER_ERROR",
          message: error instanceof Error ? error.message : String(error)
        }
      });
    }
  }
});
process.on("beforeExit", () => {
  void mockServer.stop();
});
