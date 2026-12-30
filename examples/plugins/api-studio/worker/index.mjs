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

// node_modules/ws/lib/constants.js
var require_constants = __commonJS({
  "node_modules/ws/lib/constants.js"(exports, module) {
    "use strict";
    var BINARY_TYPES = ["nodebuffer", "arraybuffer", "fragments"];
    var hasBlob = typeof Blob !== "undefined";
    if (hasBlob) BINARY_TYPES.push("blob");
    module.exports = {
      BINARY_TYPES,
      CLOSE_TIMEOUT: 3e4,
      EMPTY_BUFFER: Buffer.alloc(0),
      GUID: "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      hasBlob,
      kForOnEventAttribute: /* @__PURE__ */ Symbol("kIsForOnEventAttribute"),
      kListener: /* @__PURE__ */ Symbol("kListener"),
      kStatusCode: /* @__PURE__ */ Symbol("status-code"),
      kWebSocket: /* @__PURE__ */ Symbol("websocket"),
      NOOP: () => {
      }
    };
  }
});

// node_modules/ws/lib/buffer-util.js
var require_buffer_util = __commonJS({
  "node_modules/ws/lib/buffer-util.js"(exports, module) {
    "use strict";
    var { websocketMask, websocketUnmask } = __require("http");
    var { EMPTY_BUFFER } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    function concat(list, totalLength) {
      if (list.length === 0) return EMPTY_BUFFER;
      if (list.length === 1) return list[0];
      const target = Buffer.allocUnsafe(totalLength);
      let offset = 0;
      for (let i = 0; i < list.length; i++) {
        const buf = list[i];
        target.set(buf, offset);
        offset += buf.length;
      }
      if (offset < totalLength) {
        return new FastBuffer(target.buffer, target.byteOffset, offset);
      }
      return target;
    }
    function _mask(source, mask, output, offset, length) {
      for (let i = 0; i < length; i++) {
        output[offset + i] = source[i] ^ mask[i & 3];
      }
    }
    function _unmask(buffer, mask) {
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] ^= mask[i & 3];
      }
    }
    function toArrayBuffer(buf) {
      if (buf.length === buf.buffer.byteLength) {
        return buf.buffer;
      }
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
    }
    function toBuffer(data) {
      toBuffer.readOnly = true;
      if (Buffer.isBuffer(data)) return data;
      let buf;
      if (data instanceof ArrayBuffer) {
        buf = new FastBuffer(data);
      } else if (ArrayBuffer.isView(data)) {
        buf = new FastBuffer(data.buffer, data.byteOffset, data.byteLength);
      } else {
        buf = Buffer.from(data);
        toBuffer.readOnly = false;
      }
      return buf;
    }
    module.exports = {
      concat,
      mask: _mask,
      toArrayBuffer,
      toBuffer,
      unmask: _unmask
    };
    if (websocketMask) {
      module.exports.mask = function(source, mask, output, offset, length) {
        if (length < 24) _mask(source, mask, output, offset, length);
        else websocketMask(source, mask, output, offset, length);
      };
      module.exports.unmask = function(buffer, mask) {
        if (buffer.length < 24) _unmask(buffer, mask);
        else websocketUnmask(buffer, mask);
      };
    } else if (!process.env.WS_NO_BUFFER_UTIL) {
      try {
        const bufferUtil = __require("bufferutil");
        module.exports.mask = function(source, mask, output, offset, length) {
          if (length < 48) _mask(source, mask, output, offset, length);
          else bufferUtil.mask(source, mask, output, offset, length);
        };
        module.exports.unmask = function(buffer, mask) {
          if (buffer.length < 32) _unmask(buffer, mask);
          else bufferUtil.unmask(buffer, mask);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/limiter.js
var require_limiter = __commonJS({
  "node_modules/ws/lib/limiter.js"(exports, module) {
    "use strict";
    var kDone = /* @__PURE__ */ Symbol("kDone");
    var kRun = /* @__PURE__ */ Symbol("kRun");
    var Limiter = class {
      /**
       * Creates a new `Limiter`.
       *
       * @param {Number} [concurrency=Infinity] The maximum number of jobs allowed
       *     to run concurrently
       */
      constructor(concurrency) {
        this[kDone] = () => {
          this.pending--;
          this[kRun]();
        };
        this.concurrency = concurrency || Infinity;
        this.jobs = [];
        this.pending = 0;
      }
      /**
       * Adds a job to the queue.
       *
       * @param {Function} job The job to run
       * @public
       */
      add(job) {
        this.jobs.push(job);
        this[kRun]();
      }
      /**
       * Removes a job from the queue and runs it if possible.
       *
       * @private
       */
      [kRun]() {
        if (this.pending === this.concurrency) return;
        if (this.jobs.length) {
          const job = this.jobs.shift();
          this.pending++;
          job(this[kDone]);
        }
      }
    };
    module.exports = Limiter;
  }
});

// node_modules/ws/lib/permessage-deflate.js
var require_permessage_deflate = __commonJS({
  "node_modules/ws/lib/permessage-deflate.js"(exports, module) {
    "use strict";
    var zlib = __require("zlib");
    var bufferUtil = require_buffer_util();
    var Limiter = require_limiter();
    var { kStatusCode } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    var TRAILER = Buffer.from([0, 0, 255, 255]);
    var kPerMessageDeflate = /* @__PURE__ */ Symbol("permessage-deflate");
    var kTotalLength = /* @__PURE__ */ Symbol("total-length");
    var kCallback = /* @__PURE__ */ Symbol("callback");
    var kBuffers = /* @__PURE__ */ Symbol("buffers");
    var kError = /* @__PURE__ */ Symbol("error");
    var zlibLimiter;
    var PerMessageDeflate2 = class {
      /**
       * Creates a PerMessageDeflate instance.
       *
       * @param {Object} [options] Configuration options
       * @param {(Boolean|Number)} [options.clientMaxWindowBits] Advertise support
       *     for, or request, a custom client window size
       * @param {Boolean} [options.clientNoContextTakeover=false] Advertise/
       *     acknowledge disabling of client context takeover
       * @param {Number} [options.concurrencyLimit=10] The number of concurrent
       *     calls to zlib
       * @param {Boolean} [options.isServer=false] Create the instance in either
       *     server or client mode
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {(Boolean|Number)} [options.serverMaxWindowBits] Request/confirm the
       *     use of a custom server window size
       * @param {Boolean} [options.serverNoContextTakeover=false] Request/accept
       *     disabling of server context takeover
       * @param {Number} [options.threshold=1024] Size (in bytes) below which
       *     messages should not be compressed if context takeover is disabled
       * @param {Object} [options.zlibDeflateOptions] Options to pass to zlib on
       *     deflate
       * @param {Object} [options.zlibInflateOptions] Options to pass to zlib on
       *     inflate
       */
      constructor(options) {
        this._options = options || {};
        this._threshold = this._options.threshold !== void 0 ? this._options.threshold : 1024;
        this._maxPayload = this._options.maxPayload | 0;
        this._isServer = !!this._options.isServer;
        this._deflate = null;
        this._inflate = null;
        this.params = null;
        if (!zlibLimiter) {
          const concurrency = this._options.concurrencyLimit !== void 0 ? this._options.concurrencyLimit : 10;
          zlibLimiter = new Limiter(concurrency);
        }
      }
      /**
       * @type {String}
       */
      static get extensionName() {
        return "permessage-deflate";
      }
      /**
       * Create an extension negotiation offer.
       *
       * @return {Object} Extension parameters
       * @public
       */
      offer() {
        const params = {};
        if (this._options.serverNoContextTakeover) {
          params.server_no_context_takeover = true;
        }
        if (this._options.clientNoContextTakeover) {
          params.client_no_context_takeover = true;
        }
        if (this._options.serverMaxWindowBits) {
          params.server_max_window_bits = this._options.serverMaxWindowBits;
        }
        if (this._options.clientMaxWindowBits) {
          params.client_max_window_bits = this._options.clientMaxWindowBits;
        } else if (this._options.clientMaxWindowBits == null) {
          params.client_max_window_bits = true;
        }
        return params;
      }
      /**
       * Accept an extension negotiation offer/response.
       *
       * @param {Array} configurations The extension negotiation offers/reponse
       * @return {Object} Accepted configuration
       * @public
       */
      accept(configurations) {
        configurations = this.normalizeParams(configurations);
        this.params = this._isServer ? this.acceptAsServer(configurations) : this.acceptAsClient(configurations);
        return this.params;
      }
      /**
       * Releases all resources used by the extension.
       *
       * @public
       */
      cleanup() {
        if (this._inflate) {
          this._inflate.close();
          this._inflate = null;
        }
        if (this._deflate) {
          const callback = this._deflate[kCallback];
          this._deflate.close();
          this._deflate = null;
          if (callback) {
            callback(
              new Error(
                "The deflate stream was closed while data was being processed"
              )
            );
          }
        }
      }
      /**
       *  Accept an extension negotiation offer.
       *
       * @param {Array} offers The extension negotiation offers
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsServer(offers) {
        const opts = this._options;
        const accepted = offers.find((params) => {
          if (opts.serverNoContextTakeover === false && params.server_no_context_takeover || params.server_max_window_bits && (opts.serverMaxWindowBits === false || typeof opts.serverMaxWindowBits === "number" && opts.serverMaxWindowBits > params.server_max_window_bits) || typeof opts.clientMaxWindowBits === "number" && (typeof params.client_max_window_bits === "number" ? opts.clientMaxWindowBits > params.client_max_window_bits : !params.client_max_window_bits)) {
            return false;
          }
          return true;
        });
        if (!accepted) {
          throw new Error("None of the extension offers can be accepted");
        }
        if (opts.serverNoContextTakeover) {
          accepted.server_no_context_takeover = true;
        }
        if (opts.clientNoContextTakeover) {
          accepted.client_no_context_takeover = true;
        }
        if (typeof opts.serverMaxWindowBits === "number") {
          accepted.server_max_window_bits = opts.serverMaxWindowBits;
        }
        if (typeof opts.clientMaxWindowBits === "number") {
          accepted.client_max_window_bits = opts.clientMaxWindowBits;
        } else if (accepted.client_max_window_bits === true || opts.clientMaxWindowBits === false) {
          delete accepted.client_max_window_bits;
        }
        return accepted;
      }
      /**
       * Accept the extension negotiation response.
       *
       * @param {Array} response The extension negotiation response
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsClient(response) {
        const params = response[0];
        if (this._options.clientNoContextTakeover === false && params.client_no_context_takeover) {
          throw new Error('Unexpected parameter "client_no_context_takeover"');
        }
        if (!params.client_max_window_bits) {
          if (typeof this._options.clientMaxWindowBits === "number") {
            params.client_max_window_bits = this._options.clientMaxWindowBits;
          }
        } else if (this._options.clientMaxWindowBits === false || typeof this._options.clientMaxWindowBits === "number" && params.client_max_window_bits > this._options.clientMaxWindowBits) {
          throw new Error(
            'Unexpected or invalid parameter "client_max_window_bits"'
          );
        }
        return params;
      }
      /**
       * Normalize parameters.
       *
       * @param {Array} configurations The extension negotiation offers/reponse
       * @return {Array} The offers/response with normalized parameters
       * @private
       */
      normalizeParams(configurations) {
        configurations.forEach((params) => {
          Object.keys(params).forEach((key) => {
            let value = params[key];
            if (value.length > 1) {
              throw new Error(`Parameter "${key}" must have only a single value`);
            }
            value = value[0];
            if (key === "client_max_window_bits") {
              if (value !== true) {
                const num = +value;
                if (!Number.isInteger(num) || num < 8 || num > 15) {
                  throw new TypeError(
                    `Invalid value for parameter "${key}": ${value}`
                  );
                }
                value = num;
              } else if (!this._isServer) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else if (key === "server_max_window_bits") {
              const num = +value;
              if (!Number.isInteger(num) || num < 8 || num > 15) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
              value = num;
            } else if (key === "client_no_context_takeover" || key === "server_no_context_takeover") {
              if (value !== true) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else {
              throw new Error(`Unknown parameter "${key}"`);
            }
            params[key] = value;
          });
        });
        return configurations;
      }
      /**
       * Decompress data. Concurrency limited.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      decompress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._decompress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Compress data. Concurrency limited.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      compress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._compress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Decompress data.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _decompress(data, fin, callback) {
        const endpoint = this._isServer ? "client" : "server";
        if (!this._inflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._inflate = zlib.createInflateRaw({
            ...this._options.zlibInflateOptions,
            windowBits
          });
          this._inflate[kPerMessageDeflate] = this;
          this._inflate[kTotalLength] = 0;
          this._inflate[kBuffers] = [];
          this._inflate.on("error", inflateOnError);
          this._inflate.on("data", inflateOnData);
        }
        this._inflate[kCallback] = callback;
        this._inflate.write(data);
        if (fin) this._inflate.write(TRAILER);
        this._inflate.flush(() => {
          const err = this._inflate[kError];
          if (err) {
            this._inflate.close();
            this._inflate = null;
            callback(err);
            return;
          }
          const data2 = bufferUtil.concat(
            this._inflate[kBuffers],
            this._inflate[kTotalLength]
          );
          if (this._inflate._readableState.endEmitted) {
            this._inflate.close();
            this._inflate = null;
          } else {
            this._inflate[kTotalLength] = 0;
            this._inflate[kBuffers] = [];
            if (fin && this.params[`${endpoint}_no_context_takeover`]) {
              this._inflate.reset();
            }
          }
          callback(null, data2);
        });
      }
      /**
       * Compress data.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _compress(data, fin, callback) {
        const endpoint = this._isServer ? "server" : "client";
        if (!this._deflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._deflate = zlib.createDeflateRaw({
            ...this._options.zlibDeflateOptions,
            windowBits
          });
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          this._deflate.on("data", deflateOnData);
        }
        this._deflate[kCallback] = callback;
        this._deflate.write(data);
        this._deflate.flush(zlib.Z_SYNC_FLUSH, () => {
          if (!this._deflate) {
            return;
          }
          let data2 = bufferUtil.concat(
            this._deflate[kBuffers],
            this._deflate[kTotalLength]
          );
          if (fin) {
            data2 = new FastBuffer(data2.buffer, data2.byteOffset, data2.length - 4);
          }
          this._deflate[kCallback] = null;
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          if (fin && this.params[`${endpoint}_no_context_takeover`]) {
            this._deflate.reset();
          }
          callback(null, data2);
        });
      }
    };
    module.exports = PerMessageDeflate2;
    function deflateOnData(chunk) {
      this[kBuffers].push(chunk);
      this[kTotalLength] += chunk.length;
    }
    function inflateOnData(chunk) {
      this[kTotalLength] += chunk.length;
      if (this[kPerMessageDeflate]._maxPayload < 1 || this[kTotalLength] <= this[kPerMessageDeflate]._maxPayload) {
        this[kBuffers].push(chunk);
        return;
      }
      this[kError] = new RangeError("Max payload size exceeded");
      this[kError].code = "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
      this[kError][kStatusCode] = 1009;
      this.removeListener("data", inflateOnData);
      this.reset();
    }
    function inflateOnError(err) {
      this[kPerMessageDeflate]._inflate = null;
      if (this[kError]) {
        this[kCallback](this[kError]);
        return;
      }
      err[kStatusCode] = 1007;
      this[kCallback](err);
    }
  }
});

// node_modules/ws/lib/validation.js
var require_validation = __commonJS({
  "node_modules/ws/lib/validation.js"(exports, module) {
    "use strict";
    var { isUtf8 } = __require("buffer");
    var { hasBlob } = require_constants();
    var tokenChars = [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 0 - 15
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 16 - 31
      0,
      1,
      0,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      0,
      // 32 - 47
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      // 48 - 63
      0,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 64 - 79
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      1,
      1,
      // 80 - 95
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 96 - 111
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      1,
      0,
      1,
      0
      // 112 - 127
    ];
    function isValidStatusCode(code) {
      return code >= 1e3 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999;
    }
    function _isValidUTF8(buf) {
      const len = buf.length;
      let i = 0;
      while (i < len) {
        if ((buf[i] & 128) === 0) {
          i++;
        } else if ((buf[i] & 224) === 192) {
          if (i + 1 === len || (buf[i + 1] & 192) !== 128 || (buf[i] & 254) === 192) {
            return false;
          }
          i += 2;
        } else if ((buf[i] & 240) === 224) {
          if (i + 2 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || buf[i] === 224 && (buf[i + 1] & 224) === 128 || // Overlong
          buf[i] === 237 && (buf[i + 1] & 224) === 160) {
            return false;
          }
          i += 3;
        } else if ((buf[i] & 248) === 240) {
          if (i + 3 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || (buf[i + 3] & 192) !== 128 || buf[i] === 240 && (buf[i + 1] & 240) === 128 || // Overlong
          buf[i] === 244 && buf[i + 1] > 143 || buf[i] > 244) {
            return false;
          }
          i += 4;
        } else {
          return false;
        }
      }
      return true;
    }
    function isBlob(value) {
      return hasBlob && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.type === "string" && typeof value.stream === "function" && (value[Symbol.toStringTag] === "Blob" || value[Symbol.toStringTag] === "File");
    }
    module.exports = {
      isBlob,
      isValidStatusCode,
      isValidUTF8: _isValidUTF8,
      tokenChars
    };
    if (isUtf8) {
      module.exports.isValidUTF8 = function(buf) {
        return buf.length < 24 ? _isValidUTF8(buf) : isUtf8(buf);
      };
    } else if (!process.env.WS_NO_UTF_8_VALIDATE) {
      try {
        const isValidUTF8 = __require("utf-8-validate");
        module.exports.isValidUTF8 = function(buf) {
          return buf.length < 32 ? _isValidUTF8(buf) : isValidUTF8(buf);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/receiver.js
var require_receiver = __commonJS({
  "node_modules/ws/lib/receiver.js"(exports, module) {
    "use strict";
    var { Writable } = __require("stream");
    var PerMessageDeflate2 = require_permessage_deflate();
    var {
      BINARY_TYPES,
      EMPTY_BUFFER,
      kStatusCode,
      kWebSocket
    } = require_constants();
    var { concat, toArrayBuffer, unmask } = require_buffer_util();
    var { isValidStatusCode, isValidUTF8 } = require_validation();
    var FastBuffer = Buffer[Symbol.species];
    var GET_INFO = 0;
    var GET_PAYLOAD_LENGTH_16 = 1;
    var GET_PAYLOAD_LENGTH_64 = 2;
    var GET_MASK = 3;
    var GET_DATA = 4;
    var INFLATING = 5;
    var DEFER_EVENT = 6;
    var Receiver2 = class extends Writable {
      /**
       * Creates a Receiver instance.
       *
       * @param {Object} [options] Options object
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {String} [options.binaryType=nodebuffer] The type for binary data
       * @param {Object} [options.extensions] An object containing the negotiated
       *     extensions
       * @param {Boolean} [options.isServer=false] Specifies whether to operate in
       *     client or server mode
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       */
      constructor(options = {}) {
        super();
        this._allowSynchronousEvents = options.allowSynchronousEvents !== void 0 ? options.allowSynchronousEvents : true;
        this._binaryType = options.binaryType || BINARY_TYPES[0];
        this._extensions = options.extensions || {};
        this._isServer = !!options.isServer;
        this._maxBufferedChunks = options.maxBufferedChunks | 0;
        this._maxFragments = options.maxFragments | 0;
        this._maxPayload = options.maxPayload | 0;
        this._skipUTF8Validation = !!options.skipUTF8Validation;
        this[kWebSocket] = void 0;
        this._bufferedBytes = 0;
        this._buffers = [];
        this._compressed = false;
        this._payloadLength = 0;
        this._mask = void 0;
        this._fragmented = 0;
        this._masked = false;
        this._fin = false;
        this._opcode = 0;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._numFragments = 0;
        this._fragments = [];
        this._errored = false;
        this._loop = false;
        this._state = GET_INFO;
      }
      /**
       * Implements `Writable.prototype._write()`.
       *
       * @param {Buffer} chunk The chunk of data to write
       * @param {String} encoding The character encoding of `chunk`
       * @param {Function} cb Callback
       * @private
       */
      _write(chunk, encoding, cb) {
        if (this._opcode === 8 && this._state == GET_INFO) return cb();
        if (this._maxBufferedChunks > 0 && this._buffers.length >= this._maxBufferedChunks) {
          cb(
            this.createError(
              RangeError,
              "Too many buffered chunks",
              false,
              1008,
              "WS_ERR_TOO_MANY_BUFFERED_PARTS"
            )
          );
          return;
        }
        this._bufferedBytes += chunk.length;
        this._buffers.push(chunk);
        this.startLoop(cb);
      }
      /**
       * Consumes `n` bytes from the buffered data.
       *
       * @param {Number} n The number of bytes to consume
       * @return {Buffer} The consumed bytes
       * @private
       */
      consume(n) {
        this._bufferedBytes -= n;
        if (n === this._buffers[0].length) return this._buffers.shift();
        if (n < this._buffers[0].length) {
          const buf = this._buffers[0];
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + n,
            buf.length - n
          );
          return new FastBuffer(buf.buffer, buf.byteOffset, n);
        }
        const dst = Buffer.allocUnsafe(n);
        do {
          const buf = this._buffers[0];
          const offset = dst.length - n;
          if (n >= buf.length) {
            dst.set(this._buffers.shift(), offset);
          } else {
            dst.set(new Uint8Array(buf.buffer, buf.byteOffset, n), offset);
            this._buffers[0] = new FastBuffer(
              buf.buffer,
              buf.byteOffset + n,
              buf.length - n
            );
          }
          n -= buf.length;
        } while (n > 0);
        return dst;
      }
      /**
       * Starts the parsing loop.
       *
       * @param {Function} cb Callback
       * @private
       */
      startLoop(cb) {
        this._loop = true;
        do {
          switch (this._state) {
            case GET_INFO:
              this.getInfo(cb);
              break;
            case GET_PAYLOAD_LENGTH_16:
              this.getPayloadLength16(cb);
              break;
            case GET_PAYLOAD_LENGTH_64:
              this.getPayloadLength64(cb);
              break;
            case GET_MASK:
              this.getMask();
              break;
            case GET_DATA:
              this.getData(cb);
              break;
            case INFLATING:
            case DEFER_EVENT:
              this._loop = false;
              return;
          }
        } while (this._loop);
        if (!this._errored) cb();
      }
      /**
       * Reads the first two bytes of a frame.
       *
       * @param {Function} cb Callback
       * @private
       */
      getInfo(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        const buf = this.consume(2);
        if ((buf[0] & 48) !== 0) {
          const error = this.createError(
            RangeError,
            "RSV2 and RSV3 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_2_3"
          );
          cb(error);
          return;
        }
        const compressed = (buf[0] & 64) === 64;
        if (compressed && !this._extensions[PerMessageDeflate2.extensionName]) {
          const error = this.createError(
            RangeError,
            "RSV1 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_1"
          );
          cb(error);
          return;
        }
        this._fin = (buf[0] & 128) === 128;
        this._opcode = buf[0] & 15;
        this._payloadLength = buf[1] & 127;
        if (this._opcode === 0) {
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (!this._fragmented) {
            const error = this.createError(
              RangeError,
              "invalid opcode 0",
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._opcode = this._fragmented;
        } else if (this._opcode === 1 || this._opcode === 2) {
          if (this._fragmented) {
            const error = this.createError(
              RangeError,
              `invalid opcode ${this._opcode}`,
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._compressed = compressed;
        } else if (this._opcode > 7 && this._opcode < 11) {
          if (!this._fin) {
            const error = this.createError(
              RangeError,
              "FIN must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_FIN"
            );
            cb(error);
            return;
          }
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (this._payloadLength > 125 || this._opcode === 8 && this._payloadLength === 1) {
            const error = this.createError(
              RangeError,
              `invalid payload length ${this._payloadLength}`,
              true,
              1002,
              "WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH"
            );
            cb(error);
            return;
          }
        } else {
          const error = this.createError(
            RangeError,
            `invalid opcode ${this._opcode}`,
            true,
            1002,
            "WS_ERR_INVALID_OPCODE"
          );
          cb(error);
          return;
        }
        if (!this._fin && !this._fragmented) this._fragmented = this._opcode;
        this._masked = (buf[1] & 128) === 128;
        if (this._isServer) {
          if (!this._masked) {
            const error = this.createError(
              RangeError,
              "MASK must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_MASK"
            );
            cb(error);
            return;
          }
        } else if (this._masked) {
          const error = this.createError(
            RangeError,
            "MASK must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_MASK"
          );
          cb(error);
          return;
        }
        if (this._payloadLength === 126) this._state = GET_PAYLOAD_LENGTH_16;
        else if (this._payloadLength === 127) this._state = GET_PAYLOAD_LENGTH_64;
        else this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+16).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength16(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        this._payloadLength = this.consume(2).readUInt16BE(0);
        this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+64).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength64(cb) {
        if (this._bufferedBytes < 8) {
          this._loop = false;
          return;
        }
        const buf = this.consume(8);
        const num = buf.readUInt32BE(0);
        if (num > Math.pow(2, 53 - 32) - 1) {
          const error = this.createError(
            RangeError,
            "Unsupported WebSocket frame: payload length > 2^53 - 1",
            false,
            1009,
            "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH"
          );
          cb(error);
          return;
        }
        this._payloadLength = num * Math.pow(2, 32) + buf.readUInt32BE(4);
        this.haveLength(cb);
      }
      /**
       * Payload length has been read.
       *
       * @param {Function} cb Callback
       * @private
       */
      haveLength(cb) {
        if (this._payloadLength && this._opcode < 8) {
          this._totalPayloadLength += this._payloadLength;
          if (this._totalPayloadLength > this._maxPayload && this._maxPayload > 0) {
            const error = this.createError(
              RangeError,
              "Max payload size exceeded",
              false,
              1009,
              "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
            );
            cb(error);
            return;
          }
        }
        if (this._masked) this._state = GET_MASK;
        else this._state = GET_DATA;
      }
      /**
       * Reads mask bytes.
       *
       * @private
       */
      getMask() {
        if (this._bufferedBytes < 4) {
          this._loop = false;
          return;
        }
        this._mask = this.consume(4);
        this._state = GET_DATA;
      }
      /**
       * Reads data bytes.
       *
       * @param {Function} cb Callback
       * @private
       */
      getData(cb) {
        let data = EMPTY_BUFFER;
        if (this._payloadLength) {
          if (this._bufferedBytes < this._payloadLength) {
            this._loop = false;
            return;
          }
          data = this.consume(this._payloadLength);
          if (this._masked && (this._mask[0] | this._mask[1] | this._mask[2] | this._mask[3]) !== 0) {
            unmask(data, this._mask);
          }
        }
        this._mask = void 0;
        if (this._opcode > 7) {
          this.controlMessage(data, cb);
          return;
        }
        if (this._maxFragments > 0 && ++this._numFragments > this._maxFragments) {
          const error = this.createError(
            RangeError,
            "Too many message fragments",
            false,
            1008,
            "WS_ERR_TOO_MANY_BUFFERED_PARTS"
          );
          cb(error);
          return;
        }
        if (this._compressed) {
          this._state = INFLATING;
          this.decompress(data, cb);
          return;
        }
        if (data.length) {
          this._messageLength = this._totalPayloadLength;
          this._fragments.push(data);
        }
        this.dataMessage(cb);
      }
      /**
       * Decompresses data.
       *
       * @param {Buffer} data Compressed data
       * @param {Function} cb Callback
       * @private
       */
      decompress(data, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        perMessageDeflate.decompress(data, this._fin, (err, buf) => {
          if (err) return cb(err);
          if (buf.length) {
            this._messageLength += buf.length;
            if (this._messageLength > this._maxPayload && this._maxPayload > 0) {
              const error = this.createError(
                RangeError,
                "Max payload size exceeded",
                false,
                1009,
                "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
              );
              cb(error);
              return;
            }
            this._fragments.push(buf);
          }
          this.dataMessage(cb);
          if (this._state === GET_INFO) this.startLoop(cb);
        });
      }
      /**
       * Handles a data message.
       *
       * @param {Function} cb Callback
       * @private
       */
      dataMessage(cb) {
        if (!this._fin) {
          this._state = GET_INFO;
          return;
        }
        const messageLength = this._messageLength;
        const fragments = this._fragments;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._fragmented = 0;
        this._numFragments = 0;
        this._fragments = [];
        if (this._opcode === 2) {
          let data;
          if (this._binaryType === "nodebuffer") {
            data = concat(fragments, messageLength);
          } else if (this._binaryType === "arraybuffer") {
            data = toArrayBuffer(concat(fragments, messageLength));
          } else if (this._binaryType === "blob") {
            data = new Blob(fragments);
          } else {
            data = fragments;
          }
          if (this._allowSynchronousEvents) {
            this.emit("message", data, true);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", data, true);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        } else {
          const buf = concat(fragments, messageLength);
          if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
            const error = this.createError(
              Error,
              "invalid UTF-8 sequence",
              true,
              1007,
              "WS_ERR_INVALID_UTF8"
            );
            cb(error);
            return;
          }
          if (this._state === INFLATING || this._allowSynchronousEvents) {
            this.emit("message", buf, false);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", buf, false);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        }
      }
      /**
       * Handles a control message.
       *
       * @param {Buffer} data Data to handle
       * @return {(Error|RangeError|undefined)} A possible error
       * @private
       */
      controlMessage(data, cb) {
        if (this._opcode === 8) {
          if (data.length === 0) {
            this._loop = false;
            this.emit("conclude", 1005, EMPTY_BUFFER);
            this.end();
          } else {
            const code = data.readUInt16BE(0);
            if (!isValidStatusCode(code)) {
              const error = this.createError(
                RangeError,
                `invalid status code ${code}`,
                true,
                1002,
                "WS_ERR_INVALID_CLOSE_CODE"
              );
              cb(error);
              return;
            }
            const buf = new FastBuffer(
              data.buffer,
              data.byteOffset + 2,
              data.length - 2
            );
            if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
              const error = this.createError(
                Error,
                "invalid UTF-8 sequence",
                true,
                1007,
                "WS_ERR_INVALID_UTF8"
              );
              cb(error);
              return;
            }
            this._loop = false;
            this.emit("conclude", code, buf);
            this.end();
          }
          this._state = GET_INFO;
          return;
        }
        if (this._allowSynchronousEvents) {
          this.emit(this._opcode === 9 ? "ping" : "pong", data);
          this._state = GET_INFO;
        } else {
          this._state = DEFER_EVENT;
          setImmediate(() => {
            this.emit(this._opcode === 9 ? "ping" : "pong", data);
            this._state = GET_INFO;
            this.startLoop(cb);
          });
        }
      }
      /**
       * Builds an error object.
       *
       * @param {function(new:Error|RangeError)} ErrorCtor The error constructor
       * @param {String} message The error message
       * @param {Boolean} prefix Specifies whether or not to add a default prefix to
       *     `message`
       * @param {Number} statusCode The status code
       * @param {String} errorCode The exposed error code
       * @return {(Error|RangeError)} The error
       * @private
       */
      createError(ErrorCtor, message, prefix, statusCode, errorCode) {
        this._loop = false;
        this._errored = true;
        const err = new ErrorCtor(
          prefix ? `Invalid WebSocket frame: ${message}` : message
        );
        Error.captureStackTrace(err, this.createError);
        err.code = errorCode;
        err[kStatusCode] = statusCode;
        return err;
      }
    };
    module.exports = Receiver2;
  }
});

// node_modules/ws/lib/sender.js
var require_sender = __commonJS({
  "node_modules/ws/lib/sender.js"(exports, module) {
    "use strict";
    var { Duplex } = __require("stream");
    var { randomFillSync } = __require("crypto");
    var {
      types: { isUint8Array }
    } = __require("util");
    var PerMessageDeflate2 = require_permessage_deflate();
    var { EMPTY_BUFFER, kWebSocket, NOOP } = require_constants();
    var { isBlob, isValidStatusCode } = require_validation();
    var { mask: applyMask, toBuffer } = require_buffer_util();
    var kByteLength = /* @__PURE__ */ Symbol("kByteLength");
    var maskBuffer = Buffer.alloc(4);
    var RANDOM_POOL_SIZE = 8 * 1024;
    var randomPool;
    var randomPoolPointer = RANDOM_POOL_SIZE;
    var DEFAULT = 0;
    var DEFLATING = 1;
    var GET_BLOB_DATA = 2;
    var Sender2 = class _Sender {
      /**
       * Creates a Sender instance.
       *
       * @param {Duplex} socket The connection socket
       * @param {Object} [extensions] An object containing the negotiated extensions
       * @param {Function} [generateMask] The function used to generate the masking
       *     key
       */
      constructor(socket, extensions, generateMask) {
        this._extensions = extensions || {};
        if (generateMask) {
          this._generateMask = generateMask;
          this._maskBuffer = Buffer.alloc(4);
        }
        this._socket = socket;
        this._firstFragment = true;
        this._compress = false;
        this._bufferedBytes = 0;
        this._queue = [];
        this._state = DEFAULT;
        this.onerror = NOOP;
        this[kWebSocket] = void 0;
      }
      /**
       * Frames a piece of data according to the HyBi WebSocket protocol.
       *
       * @param {(Buffer|String)} data The data to frame
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @return {(Buffer|String)[]} The framed data
       * @public
       */
      static frame(data, options) {
        let mask;
        let merge = false;
        let offset = 2;
        let skipMasking = false;
        if (options.mask) {
          mask = options.maskBuffer || maskBuffer;
          if (options.generateMask) {
            options.generateMask(mask);
          } else {
            if (randomPoolPointer === RANDOM_POOL_SIZE) {
              if (randomPool === void 0) {
                randomPool = Buffer.alloc(RANDOM_POOL_SIZE);
              }
              randomFillSync(randomPool, 0, RANDOM_POOL_SIZE);
              randomPoolPointer = 0;
            }
            mask[0] = randomPool[randomPoolPointer++];
            mask[1] = randomPool[randomPoolPointer++];
            mask[2] = randomPool[randomPoolPointer++];
            mask[3] = randomPool[randomPoolPointer++];
          }
          skipMasking = (mask[0] | mask[1] | mask[2] | mask[3]) === 0;
          offset = 6;
        }
        let dataLength;
        if (typeof data === "string") {
          if ((!options.mask || skipMasking) && options[kByteLength] !== void 0) {
            dataLength = options[kByteLength];
          } else {
            data = Buffer.from(data);
            dataLength = data.length;
          }
        } else {
          dataLength = data.length;
          merge = options.mask && options.readOnly && !skipMasking;
        }
        let payloadLength = dataLength;
        if (dataLength >= 65536) {
          offset += 8;
          payloadLength = 127;
        } else if (dataLength > 125) {
          offset += 2;
          payloadLength = 126;
        }
        const target = Buffer.allocUnsafe(merge ? dataLength + offset : offset);
        target[0] = options.fin ? options.opcode | 128 : options.opcode;
        if (options.rsv1) target[0] |= 64;
        target[1] = payloadLength;
        if (payloadLength === 126) {
          target.writeUInt16BE(dataLength, 2);
        } else if (payloadLength === 127) {
          target[2] = target[3] = 0;
          target.writeUIntBE(dataLength, 4, 6);
        }
        if (!options.mask) {
          return dataLength ? [target, data] : [target];
        }
        target[1] |= 128;
        target[offset - 4] = mask[0];
        target[offset - 3] = mask[1];
        target[offset - 2] = mask[2];
        target[offset - 1] = mask[3];
        if (!dataLength) return [target];
        if (skipMasking) return [target, data];
        if (merge) {
          applyMask(data, mask, target, offset, dataLength);
          return [target];
        }
        applyMask(data, mask, data, 0, dataLength);
        return [target, data];
      }
      /**
       * Sends a close message to the other peer.
       *
       * @param {Number} [code] The status code component of the body
       * @param {(String|Buffer)} [data] The message component of the body
       * @param {Boolean} [mask=false] Specifies whether or not to mask the message
       * @param {Function} [cb] Callback
       * @public
       */
      close(code, data, mask, cb) {
        let buf;
        if (code === void 0) {
          buf = EMPTY_BUFFER;
        } else if (typeof code !== "number" || !isValidStatusCode(code)) {
          throw new TypeError("First argument must be a valid error code number");
        } else if (data === void 0 || !data.length) {
          buf = Buffer.allocUnsafe(2);
          buf.writeUInt16BE(code, 0);
        } else {
          const length = Buffer.byteLength(data);
          if (length > 123) {
            throw new RangeError("The message must not be greater than 123 bytes");
          }
          buf = Buffer.allocUnsafe(2 + length);
          buf.writeUInt16BE(code, 0);
          if (typeof data === "string") {
            buf.write(data, 2);
          } else if (isUint8Array(data)) {
            buf.set(data, 2);
          } else {
            throw new TypeError("Second argument must be a string or a Uint8Array");
          }
        }
        const options = {
          [kByteLength]: buf.length,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 8,
          readOnly: false,
          rsv1: false
        };
        if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, buf, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(buf, options), cb);
        }
      }
      /**
       * Sends a ping message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      ping(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 9,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a pong message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      pong(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 10,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a data message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Object} options Options object
       * @param {Boolean} [options.binary=false] Specifies whether `data` is binary
       *     or text
       * @param {Boolean} [options.compress=false] Specifies whether or not to
       *     compress `data`
       * @param {Boolean} [options.fin=false] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Function} [cb] Callback
       * @public
       */
      send(data, options, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        let opcode = options.binary ? 2 : 1;
        let rsv1 = options.compress;
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (this._firstFragment) {
          this._firstFragment = false;
          if (rsv1 && perMessageDeflate && perMessageDeflate.params[perMessageDeflate._isServer ? "server_no_context_takeover" : "client_no_context_takeover"]) {
            rsv1 = byteLength >= perMessageDeflate._threshold;
          }
          this._compress = rsv1;
        } else {
          rsv1 = false;
          opcode = 0;
        }
        if (options.fin) this._firstFragment = true;
        const opts = {
          [kByteLength]: byteLength,
          fin: options.fin,
          generateMask: this._generateMask,
          mask: options.mask,
          maskBuffer: this._maskBuffer,
          opcode,
          readOnly,
          rsv1
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, this._compress, opts, cb]);
          } else {
            this.getBlobData(data, this._compress, opts, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, this._compress, opts, cb]);
        } else {
          this.dispatch(data, this._compress, opts, cb);
        }
      }
      /**
       * Gets the contents of a blob as binary data.
       *
       * @param {Blob} blob The blob
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     the data
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      getBlobData(blob, compress, options, cb) {
        this._bufferedBytes += options[kByteLength];
        this._state = GET_BLOB_DATA;
        blob.arrayBuffer().then((arrayBuffer) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while the blob was being read"
            );
            process.nextTick(callCallbacks, this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          const data = toBuffer(arrayBuffer);
          if (!compress) {
            this._state = DEFAULT;
            this.sendFrame(_Sender.frame(data, options), cb);
            this.dequeue();
          } else {
            this.dispatch(data, compress, options, cb);
          }
        }).catch((err) => {
          process.nextTick(onError, this, err, cb);
        });
      }
      /**
       * Dispatches a message.
       *
       * @param {(Buffer|String)} data The message to send
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     `data`
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      dispatch(data, compress, options, cb) {
        if (!compress) {
          this.sendFrame(_Sender.frame(data, options), cb);
          return;
        }
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        this._bufferedBytes += options[kByteLength];
        this._state = DEFLATING;
        perMessageDeflate.compress(data, options.fin, (_, buf) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while data was being compressed"
            );
            callCallbacks(this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          this._state = DEFAULT;
          options.readOnly = false;
          this.sendFrame(_Sender.frame(buf, options), cb);
          this.dequeue();
        });
      }
      /**
       * Executes queued send operations.
       *
       * @private
       */
      dequeue() {
        while (this._state === DEFAULT && this._queue.length) {
          const params = this._queue.shift();
          this._bufferedBytes -= params[3][kByteLength];
          Reflect.apply(params[0], this, params.slice(1));
        }
      }
      /**
       * Enqueues a send operation.
       *
       * @param {Array} params Send operation parameters.
       * @private
       */
      enqueue(params) {
        this._bufferedBytes += params[3][kByteLength];
        this._queue.push(params);
      }
      /**
       * Sends a frame.
       *
       * @param {(Buffer | String)[]} list The frame to send
       * @param {Function} [cb] Callback
       * @private
       */
      sendFrame(list, cb) {
        if (list.length === 2) {
          this._socket.cork();
          this._socket.write(list[0]);
          this._socket.write(list[1], cb);
          this._socket.uncork();
        } else {
          this._socket.write(list[0], cb);
        }
      }
    };
    module.exports = Sender2;
    function callCallbacks(sender, err, cb) {
      if (typeof cb === "function") cb(err);
      for (let i = 0; i < sender._queue.length; i++) {
        const params = sender._queue[i];
        const callback = params[params.length - 1];
        if (typeof callback === "function") callback(err);
      }
    }
    function onError(sender, err, cb) {
      callCallbacks(sender, err, cb);
      sender.onerror(err);
    }
  }
});

// node_modules/ws/lib/event-target.js
var require_event_target = __commonJS({
  "node_modules/ws/lib/event-target.js"(exports, module) {
    "use strict";
    var { kForOnEventAttribute, kListener } = require_constants();
    var kCode = /* @__PURE__ */ Symbol("kCode");
    var kData = /* @__PURE__ */ Symbol("kData");
    var kError = /* @__PURE__ */ Symbol("kError");
    var kMessage = /* @__PURE__ */ Symbol("kMessage");
    var kReason = /* @__PURE__ */ Symbol("kReason");
    var kTarget = /* @__PURE__ */ Symbol("kTarget");
    var kType = /* @__PURE__ */ Symbol("kType");
    var kWasClean = /* @__PURE__ */ Symbol("kWasClean");
    var Event = class {
      /**
       * Create a new `Event`.
       *
       * @param {String} type The name of the event
       * @throws {TypeError} If the `type` argument is not specified
       */
      constructor(type) {
        this[kTarget] = null;
        this[kType] = type;
      }
      /**
       * @type {*}
       */
      get target() {
        return this[kTarget];
      }
      /**
       * @type {String}
       */
      get type() {
        return this[kType];
      }
    };
    Object.defineProperty(Event.prototype, "target", { enumerable: true });
    Object.defineProperty(Event.prototype, "type", { enumerable: true });
    var CloseEvent = class extends Event {
      /**
       * Create a new `CloseEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {Number} [options.code=0] The status code explaining why the
       *     connection was closed
       * @param {String} [options.reason=''] A human-readable string explaining why
       *     the connection was closed
       * @param {Boolean} [options.wasClean=false] Indicates whether or not the
       *     connection was cleanly closed
       */
      constructor(type, options = {}) {
        super(type);
        this[kCode] = options.code === void 0 ? 0 : options.code;
        this[kReason] = options.reason === void 0 ? "" : options.reason;
        this[kWasClean] = options.wasClean === void 0 ? false : options.wasClean;
      }
      /**
       * @type {Number}
       */
      get code() {
        return this[kCode];
      }
      /**
       * @type {String}
       */
      get reason() {
        return this[kReason];
      }
      /**
       * @type {Boolean}
       */
      get wasClean() {
        return this[kWasClean];
      }
    };
    Object.defineProperty(CloseEvent.prototype, "code", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "reason", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "wasClean", { enumerable: true });
    var ErrorEvent = class extends Event {
      /**
       * Create a new `ErrorEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.error=null] The error that generated this event
       * @param {String} [options.message=''] The error message
       */
      constructor(type, options = {}) {
        super(type);
        this[kError] = options.error === void 0 ? null : options.error;
        this[kMessage] = options.message === void 0 ? "" : options.message;
      }
      /**
       * @type {*}
       */
      get error() {
        return this[kError];
      }
      /**
       * @type {String}
       */
      get message() {
        return this[kMessage];
      }
    };
    Object.defineProperty(ErrorEvent.prototype, "error", { enumerable: true });
    Object.defineProperty(ErrorEvent.prototype, "message", { enumerable: true });
    var MessageEvent = class extends Event {
      /**
       * Create a new `MessageEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.data=null] The message content
       */
      constructor(type, options = {}) {
        super(type);
        this[kData] = options.data === void 0 ? null : options.data;
      }
      /**
       * @type {*}
       */
      get data() {
        return this[kData];
      }
    };
    Object.defineProperty(MessageEvent.prototype, "data", { enumerable: true });
    var EventTarget = {
      /**
       * Register an event listener.
       *
       * @param {String} type A string representing the event type to listen for
       * @param {(Function|Object)} handler The listener to add
       * @param {Object} [options] An options object specifies characteristics about
       *     the event listener
       * @param {Boolean} [options.once=false] A `Boolean` indicating that the
       *     listener should be invoked at most once after being added. If `true`,
       *     the listener would be automatically removed when invoked.
       * @public
       */
      addEventListener(type, handler, options = {}) {
        for (const listener of this.listeners(type)) {
          if (!options[kForOnEventAttribute] && listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            return;
          }
        }
        let wrapper;
        if (type === "message") {
          wrapper = function onMessage(data, isBinary) {
            const event = new MessageEvent("message", {
              data: isBinary ? data : data.toString()
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "close") {
          wrapper = function onClose(code, message) {
            const event = new CloseEvent("close", {
              code,
              reason: message.toString(),
              wasClean: this._closeFrameReceived && this._closeFrameSent
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "error") {
          wrapper = function onError(error) {
            const event = new ErrorEvent("error", {
              error,
              message: error.message
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "open") {
          wrapper = function onOpen() {
            const event = new Event("open");
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else {
          return;
        }
        wrapper[kForOnEventAttribute] = !!options[kForOnEventAttribute];
        wrapper[kListener] = handler;
        if (options.once) {
          this.once(type, wrapper);
        } else {
          this.on(type, wrapper);
        }
      },
      /**
       * Remove an event listener.
       *
       * @param {String} type A string representing the event type to remove
       * @param {(Function|Object)} handler The listener to remove
       * @public
       */
      removeEventListener(type, handler) {
        for (const listener of this.listeners(type)) {
          if (listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            this.removeListener(type, listener);
            break;
          }
        }
      }
    };
    module.exports = {
      CloseEvent,
      ErrorEvent,
      Event,
      EventTarget,
      MessageEvent
    };
    function callListener(listener, thisArg, event) {
      if (typeof listener === "object" && listener.handleEvent) {
        listener.handleEvent.call(listener, event);
      } else {
        listener.call(thisArg, event);
      }
    }
  }
});

// node_modules/ws/lib/extension.js
var require_extension = __commonJS({
  "node_modules/ws/lib/extension.js"(exports, module) {
    "use strict";
    var { tokenChars } = require_validation();
    function push(dest, name, elem) {
      if (dest[name] === void 0) dest[name] = [elem];
      else dest[name].push(elem);
    }
    function parse(header) {
      const offers = /* @__PURE__ */ Object.create(null);
      let params = /* @__PURE__ */ Object.create(null);
      let mustUnescape = false;
      let isEscaping = false;
      let inQuotes = false;
      let extensionName;
      let paramName;
      let start = -1;
      let code = -1;
      let end = -1;
      let i = 0;
      for (; i < header.length; i++) {
        code = header.charCodeAt(i);
        if (extensionName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (i !== 0 && (code === 32 || code === 9)) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            const name = header.slice(start, end);
            if (code === 44) {
              push(offers, name, params);
              params = /* @__PURE__ */ Object.create(null);
            } else {
              extensionName = name;
            }
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else if (paramName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (code === 32 || code === 9) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            push(params, header.slice(start, end), true);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            start = end = -1;
          } else if (code === 61 && start !== -1 && end === -1) {
            paramName = header.slice(start, i);
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else {
          if (isEscaping) {
            if (tokenChars[code] !== 1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (start === -1) start = i;
            else if (!mustUnescape) mustUnescape = true;
            isEscaping = false;
          } else if (inQuotes) {
            if (tokenChars[code] === 1) {
              if (start === -1) start = i;
            } else if (code === 34 && start !== -1) {
              inQuotes = false;
              end = i;
            } else if (code === 92) {
              isEscaping = true;
            } else {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
          } else if (code === 34 && header.charCodeAt(i - 1) === 61) {
            inQuotes = true;
          } else if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (start !== -1 && (code === 32 || code === 9)) {
            if (end === -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            let value = header.slice(start, end);
            if (mustUnescape) {
              value = value.replace(/\\/g, "");
              mustUnescape = false;
            }
            push(params, paramName, value);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            paramName = void 0;
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        }
      }
      if (start === -1 || inQuotes || code === 32 || code === 9) {
        throw new SyntaxError("Unexpected end of input");
      }
      if (end === -1) end = i;
      const token = header.slice(start, end);
      if (extensionName === void 0) {
        push(offers, token, params);
      } else {
        if (paramName === void 0) {
          push(params, token, true);
        } else if (mustUnescape) {
          push(params, paramName, token.replace(/\\/g, ""));
        } else {
          push(params, paramName, token);
        }
        push(offers, extensionName, params);
      }
      return offers;
    }
    function format(extensions) {
      return Object.keys(extensions).map((extension2) => {
        let configurations = extensions[extension2];
        if (!Array.isArray(configurations)) configurations = [configurations];
        return configurations.map((params) => {
          return [extension2].concat(
            Object.keys(params).map((k) => {
              let values = params[k];
              if (!Array.isArray(values)) values = [values];
              return values.map((v) => v === true ? k : `${k}=${v}`).join("; ");
            })
          ).join("; ");
        }).join(", ");
      }).join(", ");
    }
    module.exports = { format, parse };
  }
});

// node_modules/ws/lib/websocket.js
var require_websocket = __commonJS({
  "node_modules/ws/lib/websocket.js"(exports, module) {
    "use strict";
    var EventEmitter = __require("events");
    var https3 = __require("https");
    var http5 = __require("http");
    var net = __require("net");
    var querystring = __require("querystring");
    var tls = __require("tls");
    var { randomBytes: randomBytes2, createHash: createHash2 } = __require("crypto");
    var { Duplex, Readable: Readable2 } = __require("stream");
    var { URL: URL2 } = __require("url");
    var PerMessageDeflate2 = require_permessage_deflate();
    var Receiver2 = require_receiver();
    var Sender2 = require_sender();
    var { isBlob } = require_validation();
    var {
      BINARY_TYPES,
      CLOSE_TIMEOUT,
      EMPTY_BUFFER,
      GUID,
      kForOnEventAttribute,
      kListener,
      kStatusCode,
      kWebSocket,
      NOOP
    } = require_constants();
    var {
      EventTarget: { addEventListener, removeEventListener }
    } = require_event_target();
    var { format, parse } = require_extension();
    var { toBuffer } = require_buffer_util();
    var kAborted = /* @__PURE__ */ Symbol("kAborted");
    var protocolVersions = [8, 13];
    var readyStates = ["CONNECTING", "OPEN", "CLOSING", "CLOSED"];
    var subprotocolRegex = /^[!#$%&'*+\-.0-9A-Z^_`|a-z~]+$/;
    var WebSocket2 = class _WebSocket extends EventEmitter {
      /**
       * Create a new `WebSocket`.
       *
       * @param {(String|URL)} address The URL to which to connect
       * @param {(String|String[])} [protocols] The subprotocols
       * @param {Object} [options] Connection options
       */
      constructor(address, protocols, options) {
        super();
        this._binaryType = BINARY_TYPES[0];
        this._closeCode = 1006;
        this._closeFrameReceived = false;
        this._closeFrameSent = false;
        this._closeMessage = EMPTY_BUFFER;
        this._closeTimer = null;
        this._errorEmitted = false;
        this._extensions = {};
        this._paused = false;
        this._protocol = "";
        this._readyState = _WebSocket.CONNECTING;
        this._receiver = null;
        this._sender = null;
        this._socket = null;
        if (address !== null) {
          this._bufferedAmount = 0;
          this._isServer = false;
          this._redirects = 0;
          if (protocols === void 0) {
            if (!options || options.protocols === void 0) {
              protocols = [];
            } else if (Array.isArray(options.protocols)) {
              protocols = options.protocols;
            } else {
              protocols = [options.protocols];
            }
          } else if (!Array.isArray(protocols)) {
            if (typeof protocols === "object" && protocols !== null) {
              options = protocols;
              if (options.protocols === void 0) {
                protocols = [];
              } else if (Array.isArray(options.protocols)) {
                protocols = options.protocols;
              } else {
                protocols = [options.protocols];
              }
            } else {
              protocols = [protocols];
            }
          }
          options = initAsClient(this, address, protocols, options);
        } else {
          this._isServer = true;
        }
        if (options.autoPong) {
          this._autoPong = true;
          this._autoPongComplete = () => autoPongComplete(this);
          this._pendingAutoPongs = 0;
          this._maxPendingAutoPongs = options.maxPendingAutoPongs | 0;
        }
        this._closeTimeout = options.closeTimeout;
      }
      /**
       * For historical reasons, the custom "nodebuffer" type is used by the default
       * instead of "blob".
       *
       * @type {String}
       */
      get binaryType() {
        return this._binaryType;
      }
      set binaryType(type) {
        if (!BINARY_TYPES.includes(type)) return;
        this._binaryType = type;
        if (this._receiver) this._receiver._binaryType = type;
      }
      /**
       * @type {Number}
       */
      get bufferedAmount() {
        if (!this._socket) return this._bufferedAmount;
        return this._socket._writableState.length + this._sender._bufferedBytes;
      }
      /**
       * @type {String}
       */
      get extensions() {
        return Object.keys(this._extensions).join();
      }
      /**
       * @type {Boolean}
       */
      get isPaused() {
        return this._paused;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onclose() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onerror() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onopen() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onmessage() {
        return null;
      }
      /**
       * @type {String}
       */
      get protocol() {
        return this._protocol;
      }
      /**
       * @type {Number}
       */
      get readyState() {
        return this._readyState;
      }
      /**
       * @type {String}
       */
      get url() {
        return this._url;
      }
      /**
       * Set up the socket and the internal resources.
       *
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Object} options Options object
       * @param {Boolean} [options.allowSynchronousEvents=false] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message size
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @private
       */
      setSocket(socket, head, options) {
        const receiver = new Receiver2({
          allowSynchronousEvents: options.allowSynchronousEvents,
          binaryType: this.binaryType,
          extensions: this._extensions,
          isServer: this._isServer,
          maxBufferedChunks: options.maxBufferedChunks,
          maxFragments: options.maxFragments,
          maxPayload: options.maxPayload,
          skipUTF8Validation: options.skipUTF8Validation
        });
        const sender = new Sender2(socket, this._extensions, options.generateMask);
        this._receiver = receiver;
        this._sender = sender;
        this._socket = socket;
        receiver[kWebSocket] = this;
        sender[kWebSocket] = this;
        socket[kWebSocket] = this;
        receiver.on("conclude", receiverOnConclude);
        receiver.on("drain", receiverOnDrain);
        receiver.on("error", receiverOnError);
        receiver.on("message", receiverOnMessage);
        receiver.on("ping", receiverOnPing);
        receiver.on("pong", receiverOnPong);
        sender.onerror = senderOnError;
        if (socket.setTimeout) socket.setTimeout(0);
        if (socket.setNoDelay) socket.setNoDelay();
        if (head.length > 0) socket.unshift(head);
        socket.on("close", socketOnClose);
        socket.on("data", socketOnData);
        socket.on("end", socketOnEnd);
        socket.on("error", socketOnError);
        this._readyState = _WebSocket.OPEN;
        this.emit("open");
      }
      /**
       * Emit the `'close'` event.
       *
       * @private
       */
      emitClose() {
        if (!this._socket) {
          this._readyState = _WebSocket.CLOSED;
          this.emit("close", this._closeCode, this._closeMessage);
          return;
        }
        if (this._extensions[PerMessageDeflate2.extensionName]) {
          this._extensions[PerMessageDeflate2.extensionName].cleanup();
        }
        this._receiver.removeAllListeners();
        this._readyState = _WebSocket.CLOSED;
        this.emit("close", this._closeCode, this._closeMessage);
      }
      /**
       * Start a closing handshake.
       *
       *          +----------+   +-----------+   +----------+
       *     - - -|ws.close()|-->|close frame|-->|ws.close()|- - -
       *    |     +----------+   +-----------+   +----------+     |
       *          +----------+   +-----------+         |
       * CLOSING  |ws.close()|<--|close frame|<--+-----+       CLOSING
       *          +----------+   +-----------+   |
       *    |           |                        |   +---+        |
       *                +------------------------+-->|fin| - - - -
       *    |         +---+                      |   +---+
       *     - - - - -|fin|<---------------------+
       *              +---+
       *
       * @param {Number} [code] Status code explaining why the connection is closing
       * @param {(String|Buffer)} [data] The reason why the connection is
       *     closing
       * @public
       */
      close(code, data) {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this.readyState === _WebSocket.CLOSING) {
          if (this._closeFrameSent && (this._closeFrameReceived || this._receiver._writableState.errorEmitted)) {
            this._socket.end();
          }
          return;
        }
        this._sender.close(code, data, !this._isServer, (err) => {
          if (err) return;
          this._closeFrameSent = true;
          if (this._closeFrameReceived || this._receiver._writableState.errorEmitted) {
            this._socket.end();
          }
        });
        this._readyState = _WebSocket.CLOSING;
        setCloseTimer(this);
      }
      /**
       * Pause the socket.
       *
       * @public
       */
      pause() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = true;
        this._socket.pause();
      }
      /**
       * Send a ping.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the ping is sent
       * @public
       */
      ping(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.ping(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Send a pong.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the pong is sent
       * @public
       */
      pong(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.pong(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Resume the socket.
       *
       * @public
       */
      resume() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = false;
        if (!this._receiver._writableState.needDrain) this._socket.resume();
      }
      /**
       * Send a data message.
       *
       * @param {*} data The message to send
       * @param {Object} [options] Options object
       * @param {Boolean} [options.binary] Specifies whether `data` is binary or
       *     text
       * @param {Boolean} [options.compress] Specifies whether or not to compress
       *     `data`
       * @param {Boolean} [options.fin=true] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when data is written out
       * @public
       */
      send(data, options, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof options === "function") {
          cb = options;
          options = {};
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        const opts = {
          binary: typeof data !== "string",
          mask: !this._isServer,
          compress: true,
          fin: true,
          ...options
        };
        if (!this._extensions[PerMessageDeflate2.extensionName]) {
          opts.compress = false;
        }
        this._sender.send(data || EMPTY_BUFFER, opts, cb);
      }
      /**
       * Forcibly close the connection.
       *
       * @public
       */
      terminate() {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this._socket) {
          this._readyState = _WebSocket.CLOSING;
          this._socket.destroy();
        }
      }
    };
    Object.defineProperty(WebSocket2, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2.prototype, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2.prototype, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    [
      "binaryType",
      "bufferedAmount",
      "extensions",
      "isPaused",
      "protocol",
      "readyState",
      "url"
    ].forEach((property) => {
      Object.defineProperty(WebSocket2.prototype, property, { enumerable: true });
    });
    ["open", "error", "close", "message"].forEach((method) => {
      Object.defineProperty(WebSocket2.prototype, `on${method}`, {
        enumerable: true,
        get() {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) return listener[kListener];
          }
          return null;
        },
        set(handler) {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) {
              this.removeListener(method, listener);
              break;
            }
          }
          if (typeof handler !== "function") return;
          this.addEventListener(method, handler, {
            [kForOnEventAttribute]: true
          });
        }
      });
    });
    WebSocket2.prototype.addEventListener = addEventListener;
    WebSocket2.prototype.removeEventListener = removeEventListener;
    module.exports = WebSocket2;
    function initAsClient(websocket, address, protocols, options) {
      const opts = {
        allowSynchronousEvents: true,
        autoPong: true,
        closeTimeout: CLOSE_TIMEOUT,
        protocolVersion: protocolVersions[1],
        maxBufferedChunks: 256 * 1024,
        maxFragments: 16 * 1024,
        maxPayload: 100 * 1024 * 1024,
        maxPendingAutoPongs: 60,
        skipUTF8Validation: false,
        perMessageDeflate: true,
        followRedirects: false,
        maxRedirects: 10,
        ...options,
        socketPath: void 0,
        hostname: void 0,
        protocol: void 0,
        protocols: void 0,
        timeout: void 0,
        method: "GET",
        host: void 0,
        path: void 0,
        port: void 0
      };
      if (!protocolVersions.includes(opts.protocolVersion)) {
        throw new RangeError(
          `Unsupported protocol version: ${opts.protocolVersion} (supported versions: ${protocolVersions.join(", ")})`
        );
      }
      let parsedUrl;
      if (address instanceof URL2) {
        parsedUrl = address;
      } else {
        try {
          parsedUrl = new URL2(address);
        } catch {
          throw new SyntaxError(`Invalid URL: ${address}`);
        }
      }
      if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
        parsedUrl = new URL2(parsedUrl);
        parsedUrl.protocol = parsedUrl.protocol === "http:" ? "ws:" : "wss:";
      }
      websocket._url = parsedUrl.href;
      const isSecure = parsedUrl.protocol === "wss:";
      const isIpcUrl = parsedUrl.protocol === "ws+unix:";
      let invalidUrlMessage;
      if (parsedUrl.protocol !== "ws:" && !isSecure && !isIpcUrl) {
        invalidUrlMessage = `The URL's protocol must be one of "ws:", "wss:", "http:", "https:", or "ws+unix:"`;
      } else if (isIpcUrl && !parsedUrl.pathname) {
        invalidUrlMessage = "The URL's pathname is empty";
      } else if (parsedUrl.hash) {
        invalidUrlMessage = "The URL contains a fragment identifier";
      }
      if (invalidUrlMessage) {
        const err = new SyntaxError(invalidUrlMessage);
        if (websocket._redirects === 0) {
          throw err;
        } else {
          emitErrorAndClose(websocket, err);
          return;
        }
      }
      const defaultPort = isSecure ? 443 : 80;
      const key = randomBytes2(16).toString("base64");
      const request = isSecure ? https3.request : http5.request;
      const protocolSet = /* @__PURE__ */ new Set();
      let perMessageDeflate;
      opts.createConnection = opts.createConnection || (isSecure ? tlsConnect : netConnect);
      opts.defaultPort = opts.defaultPort || defaultPort;
      opts.port = parsedUrl.port || defaultPort;
      opts.host = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
      opts.headers = {
        ...opts.headers,
        "Sec-WebSocket-Version": opts.protocolVersion,
        "Sec-WebSocket-Key": key,
        Connection: "Upgrade",
        Upgrade: "websocket"
      };
      opts.path = parsedUrl.pathname + parsedUrl.search;
      opts.timeout = opts.handshakeTimeout;
      if (opts.perMessageDeflate) {
        perMessageDeflate = new PerMessageDeflate2({
          ...opts.perMessageDeflate,
          isServer: false,
          maxPayload: opts.maxPayload
        });
        opts.headers["Sec-WebSocket-Extensions"] = format({
          [PerMessageDeflate2.extensionName]: perMessageDeflate.offer()
        });
      }
      if (protocols.length) {
        for (const protocol of protocols) {
          if (typeof protocol !== "string" || !subprotocolRegex.test(protocol) || protocolSet.has(protocol)) {
            throw new SyntaxError(
              "An invalid or duplicated subprotocol was specified"
            );
          }
          protocolSet.add(protocol);
        }
        opts.headers["Sec-WebSocket-Protocol"] = protocols.join(",");
      }
      if (opts.origin) {
        if (opts.protocolVersion < 13) {
          opts.headers["Sec-WebSocket-Origin"] = opts.origin;
        } else {
          opts.headers.Origin = opts.origin;
        }
      }
      if (parsedUrl.username || parsedUrl.password) {
        const username = querystring.unescape(parsedUrl.username);
        const password = querystring.unescape(parsedUrl.password);
        opts.auth = `${username}:${password}`;
      }
      if (isIpcUrl) {
        const i = opts.path.indexOf(":");
        if (i === -1) {
          opts.socketPath = opts.path;
          opts.path = "";
        } else {
          opts.socketPath = opts.path.slice(0, i);
          opts.path = opts.path.slice(i + 1);
        }
      }
      let req;
      if (opts.followRedirects) {
        if (websocket._redirects === 0) {
          websocket._originalIpc = isIpcUrl;
          websocket._originalSecure = isSecure;
          websocket._originalHostOrSocketPath = isIpcUrl ? opts.socketPath : parsedUrl.host;
          const headers = options && options.headers;
          options = { ...options, headers: {} };
          if (headers) {
            for (const [key2, value] of Object.entries(headers)) {
              options.headers[key2.toLowerCase()] = value;
            }
          }
        } else if (websocket.listenerCount("redirect") === 0) {
          const isSameHost = isIpcUrl ? websocket._originalIpc ? opts.socketPath === websocket._originalHostOrSocketPath : false : websocket._originalIpc ? false : parsedUrl.host === websocket._originalHostOrSocketPath;
          if (!isSameHost || websocket._originalSecure && !isSecure) {
            delete opts.headers.authorization;
            delete opts.headers.cookie;
            if (!isSameHost) delete opts.headers.host;
            opts.auth = void 0;
          }
        }
        if (opts.auth && !options.headers.authorization) {
          options.headers.authorization = "Basic " + Buffer.from(opts.auth).toString("base64");
        }
        req = websocket._req = request(opts);
        if (websocket._redirects) {
          websocket.emit("redirect", websocket.url, req);
        }
      } else {
        req = websocket._req = request(opts);
      }
      if (opts.timeout) {
        req.on("timeout", () => {
          abortHandshake(websocket, req, "Opening handshake has timed out");
        });
      }
      req.on("error", (err) => {
        if (req === null || req[kAborted]) return;
        req = websocket._req = null;
        emitErrorAndClose(websocket, err);
      });
      req.on("response", (res) => {
        const location = res.headers.location;
        const statusCode = res.statusCode;
        if (location && opts.followRedirects && statusCode >= 300 && statusCode < 400) {
          if (++websocket._redirects > opts.maxRedirects) {
            abortHandshake(websocket, req, "Maximum redirects exceeded");
            return;
          }
          req.abort();
          let addr;
          try {
            addr = new URL2(location, address);
          } catch (e) {
            const err = new SyntaxError(`Invalid URL: ${location}`);
            emitErrorAndClose(websocket, err);
            return;
          }
          initAsClient(websocket, addr, protocols, options);
        } else if (!websocket.emit("unexpected-response", req, res)) {
          abortHandshake(
            websocket,
            req,
            `Unexpected server response: ${res.statusCode}`
          );
        }
      });
      req.on("upgrade", (res, socket, head) => {
        websocket.emit("upgrade", res);
        if (websocket.readyState !== WebSocket2.CONNECTING) return;
        req = websocket._req = null;
        const upgrade = res.headers.upgrade;
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          abortHandshake(websocket, socket, "Invalid Upgrade header");
          return;
        }
        const digest = createHash2("sha1").update(key + GUID).digest("base64");
        if (res.headers["sec-websocket-accept"] !== digest) {
          abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Accept header");
          return;
        }
        const serverProt = res.headers["sec-websocket-protocol"];
        let protError;
        if (serverProt !== void 0) {
          if (!protocolSet.size) {
            protError = "Server sent a subprotocol but none was requested";
          } else if (!protocolSet.has(serverProt)) {
            protError = "Server sent an invalid subprotocol";
          }
        } else if (protocolSet.size) {
          protError = "Server sent no subprotocol";
        }
        if (protError) {
          abortHandshake(websocket, socket, protError);
          return;
        }
        if (serverProt) websocket._protocol = serverProt;
        const secWebSocketExtensions = res.headers["sec-websocket-extensions"];
        if (secWebSocketExtensions !== void 0) {
          if (!perMessageDeflate) {
            const message = "Server sent a Sec-WebSocket-Extensions header but no extension was requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          let extensions;
          try {
            extensions = parse(secWebSocketExtensions);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          const extensionNames = Object.keys(extensions);
          if (extensionNames.length !== 1 || extensionNames[0] !== PerMessageDeflate2.extensionName) {
            const message = "Server indicated an extension that was not requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          try {
            perMessageDeflate.accept(extensions[PerMessageDeflate2.extensionName]);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          websocket._extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
        }
        websocket.setSocket(socket, head, {
          allowSynchronousEvents: opts.allowSynchronousEvents,
          generateMask: opts.generateMask,
          maxBufferedChunks: opts.maxBufferedChunks,
          maxFragments: opts.maxFragments,
          maxPayload: opts.maxPayload,
          skipUTF8Validation: opts.skipUTF8Validation
        });
      });
      if (opts.finishRequest) {
        opts.finishRequest(req, websocket);
      } else {
        req.end();
      }
      return opts;
    }
    function emitErrorAndClose(websocket, err) {
      websocket._readyState = WebSocket2.CLOSING;
      websocket._errorEmitted = true;
      websocket.emit("error", err);
      websocket.emitClose();
    }
    function netConnect(options) {
      options.path = options.socketPath;
      return net.connect(options);
    }
    function tlsConnect(options) {
      options.path = void 0;
      if (!options.servername && options.servername !== "") {
        options.servername = net.isIP(options.host) ? "" : options.host;
      }
      return tls.connect(options);
    }
    function abortHandshake(websocket, stream, message) {
      websocket._readyState = WebSocket2.CLOSING;
      const err = new Error(message);
      Error.captureStackTrace(err, abortHandshake);
      if (stream.setHeader) {
        stream[kAborted] = true;
        stream.abort();
        if (stream.socket && !stream.socket.destroyed) {
          stream.socket.destroy();
        }
        process.nextTick(emitErrorAndClose, websocket, err);
      } else {
        stream.destroy(err);
        stream.once("error", websocket.emit.bind(websocket, "error"));
        stream.once("close", websocket.emitClose.bind(websocket));
      }
    }
    function sendAfterClose(websocket, data, cb) {
      if (data) {
        const length = isBlob(data) ? data.size : toBuffer(data).length;
        if (websocket._socket) websocket._sender._bufferedBytes += length;
        else websocket._bufferedAmount += length;
      }
      if (cb) {
        const err = new Error(
          `WebSocket is not open: readyState ${websocket.readyState} (${readyStates[websocket.readyState]})`
        );
        process.nextTick(cb, err);
      }
    }
    function receiverOnConclude(code, reason) {
      const websocket = this[kWebSocket];
      websocket._closeFrameReceived = true;
      websocket._closeCode = code;
      if (reason.length === 0) {
        websocket._closeMessage = EMPTY_BUFFER;
      } else {
        websocket._closeMessage = Buffer.allocUnsafeSlow(reason.length);
        websocket._closeMessage.set(reason);
      }
      if (websocket._socket[kWebSocket] === void 0) return;
      websocket._socket.removeListener("data", socketOnData);
      process.nextTick(resume, websocket._socket);
      if (code === 1005) websocket.close();
      else websocket.close(code, reason);
    }
    function receiverOnDrain() {
      const websocket = this[kWebSocket];
      if (!websocket.isPaused) websocket._socket.resume();
    }
    function receiverOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket._socket[kWebSocket] !== void 0) {
        websocket._socket.removeListener("data", socketOnData);
        process.nextTick(resume, websocket._socket);
        websocket.close(err[kStatusCode]);
      }
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function receiverOnFinish() {
      this[kWebSocket].emitClose();
    }
    function receiverOnMessage(data, isBinary) {
      this[kWebSocket].emit("message", data, isBinary);
    }
    function receiverOnPing(data) {
      const websocket = this[kWebSocket];
      if (websocket._autoPong && websocket.readyState === WebSocket2.OPEN) {
        if (websocket._maxPendingAutoPongs > 0 && websocket._pendingAutoPongs >= websocket._maxPendingAutoPongs) {
          websocket.terminate();
        } else {
          websocket._pendingAutoPongs++;
          websocket.pong(data, !this._isServer, websocket._autoPongComplete);
        }
      }
      websocket.emit("ping", data);
    }
    function autoPongComplete(websocket) {
      websocket._pendingAutoPongs--;
    }
    function receiverOnPong(data) {
      this[kWebSocket].emit("pong", data);
    }
    function resume(stream) {
      stream.resume();
    }
    function senderOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket.readyState === WebSocket2.CLOSED) return;
      if (websocket.readyState === WebSocket2.OPEN) {
        websocket._readyState = WebSocket2.CLOSING;
        setCloseTimer(websocket);
      }
      this._socket.end();
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function setCloseTimer(websocket) {
      websocket._closeTimer = setTimeout(
        websocket._socket.destroy.bind(websocket._socket),
        websocket._closeTimeout
      );
    }
    function socketOnClose() {
      const websocket = this[kWebSocket];
      this.removeListener("close", socketOnClose);
      this.removeListener("data", socketOnData);
      this.removeListener("end", socketOnEnd);
      websocket._readyState = WebSocket2.CLOSING;
      if (!this._readableState.endEmitted && !websocket._closeFrameReceived && !websocket._receiver._writableState.errorEmitted && this._readableState.length !== 0) {
        const chunk = this.read(this._readableState.length);
        websocket._receiver.write(chunk);
      }
      websocket._receiver.end();
      this[kWebSocket] = void 0;
      clearTimeout(websocket._closeTimer);
      if (websocket._receiver._writableState.finished || websocket._receiver._writableState.errorEmitted) {
        websocket.emitClose();
      } else {
        websocket._receiver.on("error", receiverOnFinish);
        websocket._receiver.on("finish", receiverOnFinish);
      }
    }
    function socketOnData(chunk) {
      if (!this[kWebSocket]._receiver.write(chunk)) {
        this.pause();
      }
    }
    function socketOnEnd() {
      const websocket = this[kWebSocket];
      websocket._readyState = WebSocket2.CLOSING;
      websocket._receiver.end();
      this.end();
    }
    function socketOnError() {
      const websocket = this[kWebSocket];
      this.removeListener("error", socketOnError);
      this.on("error", NOOP);
      if (websocket) {
        websocket._readyState = WebSocket2.CLOSING;
        this.destroy();
      }
    }
  }
});

// node_modules/ws/lib/stream.js
var require_stream = __commonJS({
  "node_modules/ws/lib/stream.js"(exports, module) {
    "use strict";
    var WebSocket2 = require_websocket();
    var { Duplex } = __require("stream");
    function emitClose(stream) {
      stream.emit("close");
    }
    function duplexOnEnd() {
      if (!this.destroyed && this._writableState.finished) {
        this.destroy();
      }
    }
    function duplexOnError(err) {
      this.removeListener("error", duplexOnError);
      this.destroy();
      if (this.listenerCount("error") === 0) {
        this.emit("error", err);
      }
    }
    function createWebSocketStream2(ws, options) {
      let terminateOnDestroy = true;
      const duplex = new Duplex({
        ...options,
        autoDestroy: false,
        emitClose: false,
        objectMode: false,
        writableObjectMode: false
      });
      ws.on("message", function message(msg, isBinary) {
        const data = !isBinary && duplex._readableState.objectMode ? msg.toString() : msg;
        if (!duplex.push(data)) ws.pause();
      });
      ws.once("error", function error(err) {
        if (duplex.destroyed) return;
        terminateOnDestroy = false;
        duplex.destroy(err);
      });
      ws.once("close", function close() {
        if (duplex.destroyed) return;
        duplex.push(null);
      });
      duplex._destroy = function(err, callback) {
        if (ws.readyState === ws.CLOSED) {
          callback(err);
          process.nextTick(emitClose, duplex);
          return;
        }
        let called = false;
        ws.once("error", function error(err2) {
          called = true;
          callback(err2);
        });
        ws.once("close", function close() {
          if (!called) callback(err);
          process.nextTick(emitClose, duplex);
        });
        if (terminateOnDestroy) ws.terminate();
      };
      duplex._final = function(callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._final(callback);
          });
          return;
        }
        if (ws._socket === null) return;
        if (ws._socket._writableState.finished) {
          callback();
          if (duplex._readableState.endEmitted) duplex.destroy();
        } else {
          ws._socket.once("finish", function finish() {
            callback();
          });
          ws.close();
        }
      };
      duplex._read = function() {
        if (ws.isPaused) ws.resume();
      };
      duplex._write = function(chunk, encoding, callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._write(chunk, encoding, callback);
          });
          return;
        }
        ws.send(chunk, callback);
      };
      duplex.on("end", duplexOnEnd);
      duplex.on("error", duplexOnError);
      return duplex;
    }
    module.exports = createWebSocketStream2;
  }
});

// node_modules/ws/lib/subprotocol.js
var require_subprotocol = __commonJS({
  "node_modules/ws/lib/subprotocol.js"(exports, module) {
    "use strict";
    var { tokenChars } = require_validation();
    function parse(header) {
      const protocols = /* @__PURE__ */ new Set();
      let start = -1;
      let end = -1;
      let i = 0;
      for (i; i < header.length; i++) {
        const code = header.charCodeAt(i);
        if (end === -1 && tokenChars[code] === 1) {
          if (start === -1) start = i;
        } else if (i !== 0 && (code === 32 || code === 9)) {
          if (end === -1 && start !== -1) end = i;
        } else if (code === 44) {
          if (start === -1) {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
          if (end === -1) end = i;
          const protocol2 = header.slice(start, end);
          if (protocols.has(protocol2)) {
            throw new SyntaxError(`The "${protocol2}" subprotocol is duplicated`);
          }
          protocols.add(protocol2);
          start = end = -1;
        } else {
          throw new SyntaxError(`Unexpected character at index ${i}`);
        }
      }
      if (start === -1 || end !== -1) {
        throw new SyntaxError("Unexpected end of input");
      }
      const protocol = header.slice(start, i);
      if (protocols.has(protocol)) {
        throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
      }
      protocols.add(protocol);
      return protocols;
    }
    module.exports = { parse };
  }
});

// node_modules/ws/lib/websocket-server.js
var require_websocket_server = __commonJS({
  "node_modules/ws/lib/websocket-server.js"(exports, module) {
    "use strict";
    var EventEmitter = __require("events");
    var http5 = __require("http");
    var { Duplex } = __require("stream");
    var { createHash: createHash2 } = __require("crypto");
    var extension2 = require_extension();
    var PerMessageDeflate2 = require_permessage_deflate();
    var subprotocol2 = require_subprotocol();
    var WebSocket2 = require_websocket();
    var { CLOSE_TIMEOUT, GUID, kWebSocket } = require_constants();
    var keyRegex = /^[+/0-9A-Za-z]{22}==$/;
    var RUNNING = 0;
    var CLOSING = 1;
    var CLOSED = 2;
    var WebSocketServer2 = class extends EventEmitter {
      /**
       * Create a `WebSocketServer` instance.
       *
       * @param {Object} options Configuration options
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Boolean} [options.autoPong=true] Specifies whether or not to
       *     automatically send a pong in response to a ping
       * @param {Number} [options.backlog=511] The maximum length of the queue of
       *     pending connections
       * @param {Boolean} [options.clientTracking=true] Specifies whether or not to
       *     track clients
       * @param {Number} [options.closeTimeout=30000] Duration in milliseconds to
       *     wait for the closing handshake to finish after `websocket.close()` is
       *     called
       * @param {Function} [options.handleProtocols] A hook to handle protocols
       * @param {String} [options.host] The hostname where to bind the server
       * @param {Number} [options.maxBufferedChunks=262144] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=16384] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=104857600] The maximum allowed message
       *     size
       * @param {Number} [options.maxPendingAutoPongs=60] The maximum number of
       *     pending automatic pongs
       * @param {Boolean} [options.noServer=false] Enable no server mode
       * @param {String} [options.path] Accept only connections matching this path
       * @param {(Boolean|Object)} [options.perMessageDeflate=false] Enable/disable
       *     permessage-deflate
       * @param {Number} [options.port] The port where to bind the server
       * @param {(http.Server|https.Server)} [options.server] A pre-created HTTP/S
       *     server to use
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @param {Function} [options.verifyClient] A hook to reject connections
       * @param {Function} [options.WebSocket=WebSocket] Specifies the `WebSocket`
       *     class to use. It must be the `WebSocket` class or class that extends it
       * @param {Function} [callback] A listener for the `listening` event
       */
      constructor(options, callback) {
        super();
        options = {
          allowSynchronousEvents: true,
          autoPong: true,
          maxBufferedChunks: 256 * 1024,
          maxFragments: 16 * 1024,
          maxPayload: 100 * 1024 * 1024,
          maxPendingAutoPongs: 60,
          skipUTF8Validation: false,
          perMessageDeflate: false,
          handleProtocols: null,
          clientTracking: true,
          closeTimeout: CLOSE_TIMEOUT,
          verifyClient: null,
          noServer: false,
          backlog: null,
          // use default (511 as implemented in net.js)
          server: null,
          host: null,
          path: null,
          port: null,
          WebSocket: WebSocket2,
          ...options
        };
        if (options.port == null && !options.server && !options.noServer || options.port != null && (options.server || options.noServer) || options.server && options.noServer) {
          throw new TypeError(
            'One and only one of the "port", "server", or "noServer" options must be specified'
          );
        }
        if (options.port != null) {
          this._server = http5.createServer((req, res) => {
            const body = http5.STATUS_CODES[426];
            res.writeHead(426, {
              "Content-Length": body.length,
              "Content-Type": "text/plain"
            });
            res.end(body);
          });
          this._server.listen(
            options.port,
            options.host,
            options.backlog,
            callback
          );
        } else if (options.server) {
          this._server = options.server;
        }
        if (this._server) {
          const emitConnection = this.emit.bind(this, "connection");
          this._removeListeners = addListeners(this._server, {
            listening: this.emit.bind(this, "listening"),
            error: this.emit.bind(this, "error"),
            upgrade: (req, socket, head) => {
              this.handleUpgrade(req, socket, head, emitConnection);
            }
          });
        }
        if (options.perMessageDeflate === true) options.perMessageDeflate = {};
        if (options.clientTracking) {
          this.clients = /* @__PURE__ */ new Set();
          this._shouldEmitClose = false;
        }
        this.options = options;
        this._state = RUNNING;
      }
      /**
       * Returns the bound address, the address family name, and port of the server
       * as reported by the operating system if listening on an IP socket.
       * If the server is listening on a pipe or UNIX domain socket, the name is
       * returned as a string.
       *
       * @return {(Object|String|null)} The address of the server
       * @public
       */
      address() {
        if (this.options.noServer) {
          throw new Error('The server is operating in "noServer" mode');
        }
        if (!this._server) return null;
        return this._server.address();
      }
      /**
       * Stop the server from accepting new connections and emit the `'close'` event
       * when all existing connections are closed.
       *
       * @param {Function} [cb] A one-time listener for the `'close'` event
       * @public
       */
      close(cb) {
        if (this._state === CLOSED) {
          if (cb) {
            this.once("close", () => {
              cb(new Error("The server is not running"));
            });
          }
          process.nextTick(emitClose, this);
          return;
        }
        if (cb) this.once("close", cb);
        if (this._state === CLOSING) return;
        this._state = CLOSING;
        if (this.options.noServer || this.options.server) {
          if (this._server) {
            this._removeListeners();
            this._removeListeners = this._server = null;
          }
          if (this.clients) {
            if (!this.clients.size) {
              process.nextTick(emitClose, this);
            } else {
              this._shouldEmitClose = true;
            }
          } else {
            process.nextTick(emitClose, this);
          }
        } else {
          const server = this._server;
          this._removeListeners();
          this._removeListeners = this._server = null;
          server.close(() => {
            emitClose(this);
          });
        }
      }
      /**
       * See if a given request should be handled by this server instance.
       *
       * @param {http.IncomingMessage} req Request object to inspect
       * @return {Boolean} `true` if the request is valid, else `false`
       * @public
       */
      shouldHandle(req) {
        if (this.options.path) {
          const index = req.url.indexOf("?");
          const pathname = index !== -1 ? req.url.slice(0, index) : req.url;
          if (pathname !== this.options.path) return false;
        }
        return true;
      }
      /**
       * Handle a HTTP Upgrade request.
       *
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @public
       */
      handleUpgrade(req, socket, head, cb) {
        socket.on("error", socketOnError);
        const key = req.headers["sec-websocket-key"];
        const upgrade = req.headers.upgrade;
        const version = +req.headers["sec-websocket-version"];
        if (req.method !== "GET") {
          const message = "Invalid HTTP method";
          abortHandshakeOrEmitwsClientError(this, req, socket, 405, message);
          return;
        }
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          const message = "Invalid Upgrade header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (key === void 0 || !keyRegex.test(key)) {
          const message = "Missing or invalid Sec-WebSocket-Key header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (version !== 13 && version !== 8) {
          const message = "Missing or invalid Sec-WebSocket-Version header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message, {
            "Sec-WebSocket-Version": "13, 8"
          });
          return;
        }
        if (!this.shouldHandle(req)) {
          abortHandshake(socket, 400);
          return;
        }
        const secWebSocketProtocol = req.headers["sec-websocket-protocol"];
        let protocols = /* @__PURE__ */ new Set();
        if (secWebSocketProtocol !== void 0) {
          try {
            protocols = subprotocol2.parse(secWebSocketProtocol);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Protocol header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        const secWebSocketExtensions = req.headers["sec-websocket-extensions"];
        const extensions = {};
        if (this.options.perMessageDeflate && secWebSocketExtensions !== void 0) {
          const perMessageDeflate = new PerMessageDeflate2({
            ...this.options.perMessageDeflate,
            isServer: true,
            maxPayload: this.options.maxPayload
          });
          try {
            const offers = extension2.parse(secWebSocketExtensions);
            if (offers[PerMessageDeflate2.extensionName]) {
              perMessageDeflate.accept(offers[PerMessageDeflate2.extensionName]);
              extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
            }
          } catch (err) {
            const message = "Invalid or unacceptable Sec-WebSocket-Extensions header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        if (this.options.verifyClient) {
          const info = {
            origin: req.headers[`${version === 8 ? "sec-websocket-origin" : "origin"}`],
            secure: !!(req.socket.authorized || req.socket.encrypted),
            req
          };
          if (this.options.verifyClient.length === 2) {
            this.options.verifyClient(info, (verified, code, message, headers) => {
              if (!verified) {
                return abortHandshake(socket, code || 401, message, headers);
              }
              this.completeUpgrade(
                extensions,
                key,
                protocols,
                req,
                socket,
                head,
                cb
              );
            });
            return;
          }
          if (!this.options.verifyClient(info)) return abortHandshake(socket, 401);
        }
        this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
      }
      /**
       * Upgrade the connection to WebSocket.
       *
       * @param {Object} extensions The accepted extensions
       * @param {String} key The value of the `Sec-WebSocket-Key` header
       * @param {Set} protocols The subprotocols
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @throws {Error} If called more than once with the same socket
       * @private
       */
      completeUpgrade(extensions, key, protocols, req, socket, head, cb) {
        if (!socket.readable || !socket.writable) return socket.destroy();
        if (socket[kWebSocket]) {
          throw new Error(
            "server.handleUpgrade() was called more than once with the same socket, possibly due to a misconfiguration"
          );
        }
        if (this._state > RUNNING) return abortHandshake(socket, 503);
        const digest = createHash2("sha1").update(key + GUID).digest("base64");
        const headers = [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${digest}`
        ];
        const ws = new this.options.WebSocket(null, void 0, this.options);
        if (protocols.size) {
          const protocol = this.options.handleProtocols ? this.options.handleProtocols(protocols, req) : protocols.values().next().value;
          if (protocol) {
            headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
            ws._protocol = protocol;
          }
        }
        if (extensions[PerMessageDeflate2.extensionName]) {
          const params = extensions[PerMessageDeflate2.extensionName].params;
          const value = extension2.format({
            [PerMessageDeflate2.extensionName]: [params]
          });
          headers.push(`Sec-WebSocket-Extensions: ${value}`);
          ws._extensions = extensions;
        }
        this.emit("headers", headers, req);
        socket.write(headers.concat("\r\n").join("\r\n"));
        socket.removeListener("error", socketOnError);
        ws.setSocket(socket, head, {
          allowSynchronousEvents: this.options.allowSynchronousEvents,
          maxBufferedChunks: this.options.maxBufferedChunks,
          maxFragments: this.options.maxFragments,
          maxPayload: this.options.maxPayload,
          skipUTF8Validation: this.options.skipUTF8Validation
        });
        if (this.clients) {
          this.clients.add(ws);
          ws.on("close", () => {
            this.clients.delete(ws);
            if (this._shouldEmitClose && !this.clients.size) {
              process.nextTick(emitClose, this);
            }
          });
        }
        cb(ws, req);
      }
    };
    module.exports = WebSocketServer2;
    function addListeners(server, map) {
      for (const event of Object.keys(map)) server.on(event, map[event]);
      return function removeListeners() {
        for (const event of Object.keys(map)) {
          server.removeListener(event, map[event]);
        }
      };
    }
    function emitClose(server) {
      server._state = CLOSED;
      server.emit("close");
    }
    function socketOnError() {
      this.destroy();
    }
    function abortHandshake(socket, code, message, headers) {
      message = message || http5.STATUS_CODES[code];
      headers = {
        Connection: "close",
        "Content-Type": "text/html",
        "Content-Length": Buffer.byteLength(message),
        ...headers
      };
      socket.once("finish", socket.destroy);
      socket.end(
        `HTTP/1.1 ${code} ${http5.STATUS_CODES[code]}\r
` + Object.keys(headers).map((h) => `${h}: ${headers[h]}`).join("\r\n") + "\r\n\r\n" + message
      );
    }
    function abortHandshakeOrEmitwsClientError(server, req, socket, code, message, headers) {
      if (server.listenerCount("wsClientError")) {
        const err = new Error(message);
        Error.captureStackTrace(err, abortHandshakeOrEmitwsClientError);
        server.emit("wsClientError", err, socket, req);
      } else {
        abortHandshake(socket, code, message, headers);
      }
    }
  }
});

// examples/plugins/api-studio/src/shared/types/base.ts
var PLUGIN_ID = "community.api-studio";
var MAX_HISTORY_ENTRIES = 50;
var MAX_RESPONSE_BYTES = 512 * 1024;
var MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;
var MAX_BINARY_RESPONSE_BYTES = 2 * 1024 * 1024;
var MAX_WS_MESSAGES = 200;
var MAX_WS_FRAME_CHARS = 65536;
var MAX_SSE_EVENTS = 500;
var MAX_SSE_EVENT_CHARS = 131072;
var MAX_SSE_AGGREGATED_CHARS = 2e5;
var DEFAULT_HTTP_TIMEOUT_MS = 8500;
var MAX_RPC_HTTP_TIMEOUT_MS = 9e3;
var REDACTED_VALUE = "***REDACTED***";
var HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
var PARAM_VALUE_TYPES = ["string", "integer", "number", "boolean", "array"];

// examples/plugins/api-studio/src/shared/types/runtime.ts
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
    ...overrides?.mockRules ? { mockRules: overrides.mockRules } : {},
    docMeta: overrides?.docMeta,
    source: overrides?.source ?? { kind: "manual" },
    updatedAt: overrides?.updatedAt ?? now
  };
}

// examples/plugins/api-studio/src/worker/credentials.ts
import { randomUUID as randomUUID5 } from "node:crypto";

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
function validateWebSocketUrlSafety(rawUrl, options) {
  return validateRequestUrlSafety(rawUrl, {
    blockCloudMetadata: options?.blockCloudMetadata,
    allowedProtocols: ["ws:", "wss:"]
  });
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

// examples/plugins/api-studio/src/worker/host-bridge.ts
function createHostBridge(options) {
  return createWorkerHostBridge({
    idPrefix: "api-studio-hc",
    ...options
  });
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
function scopedAuthSecretCredentialKey(projectId, scopeKind, scopeId) {
  if (scopeKind === "endpoint") {
    return `endpoint-auth:${sanitizeSegment(projectId)}:${sanitizeSegment(scopeId)}`;
  }
  return `${scopeKind}-auth:${sanitizeSegment(projectId)}:${sanitizeSegment(scopeId)}`;
}
function oauth2TokenCredentialKey(projectId, scopeKind, scopeId, tokenKind) {
  return `oauth2-${tokenKind}:${sanitizeSegment(projectId)}:${scopeKind}:${sanitizeSegment(scopeId)}`;
}

// examples/plugins/api-studio/src/worker/runtime-state.ts
import { join } from "node:path";

// examples/plugins/api-studio/src/shared/schema-engine/ref-resolver.ts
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
      if (cursor && typeof cursor === "object" && !Array.isArray(cursor) && Object.prototype.hasOwnProperty.call(cursor, part)) {
        cursor = cursor[part];
      } else {
        cursor = void 0;
        break;
      }
    }
    const defName = parts.length === 3 ? parts[2] : void 0;
    if (cursor === void 0 && defName !== void 0 && parts[0] === "components" && parts[1] === "schemas" && rootDoc.definitions && typeof rootDoc.definitions === "object" && !Array.isArray(rootDoc.definitions) && Object.prototype.hasOwnProperty.call(rootDoc.definitions, defName)) {
      cursor = rootDoc.definitions[defName];
    }
    const resolved = resolveSchemaRef(cursor, rootDoc, nextVisited);
    if (!resolved) return null;
    const siblingKeys = Object.keys(obj).filter((k) => k !== "$ref");
    if (siblingKeys.length === 0) return resolved;
    const merged = {};
    for (const [k, v] of Object.entries(resolved)) {
      Object.defineProperty(merged, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
    for (const k of siblingKeys) {
      Object.defineProperty(merged, k, {
        value: obj[k],
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
    return merged;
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
      for (const [k, v] of Object.entries(resolved.properties)) {
        Object.defineProperty(mergedProps, k, {
          value: v,
          enumerable: true,
          writable: true,
          configurable: true
        });
      }
    }
    if (Array.isArray(resolved.required)) {
      for (const req of resolved.required) {
        if (typeof req === "string") mergedReq.add(req);
      }
    }
    if (Array.isArray(resolved.allOf) && depth < 4) {
      const sub = mergeAllOf(resolved.allOf, rootDoc, depth + 1);
      if (sub.properties && typeof sub.properties === "object") {
        for (const [k, v] of Object.entries(sub.properties)) {
          Object.defineProperty(mergedProps, k, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true
          });
        }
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

// examples/plugins/api-studio/src/shared/schema-engine/example-generator.ts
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
          Object.defineProperty(result, key, {
            value: generateExampleFromSchema(propSchema, rootDoc, depth + 1, key),
            enumerable: true,
            writable: true,
            configurable: true
          });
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

// examples/plugins/api-studio/src/shared/schema-engine/infer.ts
var ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
var URI_RE = /^https?:\/\/[^\s]+$/iu;

// examples/plugins/api-studio/src/shared/schema-engine/validator.ts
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
var MAX_REGEX_PATTERN_LENGTH = 256;
var MAX_REGEX_INPUT_LENGTH = 4096;
function isSafeRegexPattern(pattern) {
  if (pattern.length === 0 || pattern.length > MAX_REGEX_PATTERN_LENGTH) return false;
  if (/\\(?:[1-9]|k<[^>]+>)/u.test(pattern)) return false;
  const stack = [];
  let inCharClass = false;
  let unboundedCount = 0;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === void 0) continue;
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
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === "|") {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      continue;
    }
    if (ch === ")") {
      const frame = stack.pop();
      if (!frame) continue;
      const nextCh = pattern[i + 1];
      const groupQuantified = nextCh === "+" || nextCh === "*" || nextCh === "?" || nextCh === "{";
      if (groupQuantified && (frame.hasQuantifier || frame.hasAlternation)) {
        return false;
      }
      const top = stack[stack.length - 1];
      if (top) {
        if (frame.hasQuantifier || groupQuantified) top.hasQuantifier = true;
        if (frame.hasAlternation) top.hasAlternation = true;
      }
      continue;
    }
    if (ch === "+" || ch === "*" || ch === "{") {
      const prevCh = i > 0 ? pattern[i - 1] : "";
      if (prevCh === "+" || prevCh === "*" || prevCh === "?" || prevCh === "}") {
        return false;
      }
      if (ch === "+" || ch === "*" || ch === "{" && /^\{\d+,\s*\}/u.test(pattern.slice(i))) {
        unboundedCount += 1;
        if (unboundedCount >= 4) return false;
      }
      const top = stack[stack.length - 1];
      if (top) {
        top.hasQuantifier = true;
      }
    }
  }
  return true;
}
function isValidIpv4(val) {
  const parts = val.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^(?:0|[1-9]\d{0,2})$/u.test(p) && Number(p) >= 0 && Number(p) <= 255);
}
function matchesStringFormat(val, format) {
  switch (format) {
    case "email":
      return EMAIL_RE.test(val);
    case "uuid":
    case "guid":
      return UUID_RE.test(val);
    case "date-time":
      return ISO_DATETIME_RE.test(val);
    case "date":
      return ISO_DATE_RE.test(val);
    case "uri":
    case "url":
      return URI_RE.test(val);
    case "ipv4":
      return isValidIpv4(val);
    default:
      return true;
  }
}
function validateResponseAgainstSchema(data, rawSchema, rootDoc, options) {
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (!rawSchema) {
    return { checked: false, valid: true, violations: [], checkedAt };
  }
  const violations = [];
  const MAX_VIOLATIONS = 40;
  const strictAdditional = Boolean(options?.strictAdditionalProperties);
  function walkInto(val, nodeSchema, path, depth, outViolations) {
    if (outViolations.length >= MAX_VIOLATIONS || depth > 10) return;
    const schema = resolveSchemaRef(nodeSchema, rootDoc);
    if (!schema) return;
    if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
      const merged = mergeAllOf(schema.allOf, rootDoc, depth + 1);
      walkInto(val, merged, path, depth + 1, outViolations);
      return;
    }
    if (val === null && schema.nullable === true) {
      return;
    }
    const matchesSubSchema = (sub, nextDepth) => {
      const subViolations = [];
      walkInto(val, sub, path, nextDepth, subViolations);
      return subViolations.length === 0;
    };
    if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
      if (depth >= 10) return;
      const anyMatch = schema.anyOf.some((sub) => matchesSubSchema(sub, depth + 1));
      if (!anyMatch) {
        outViolations.push({
          path,
          kind: "type-mismatch",
          expected: "anyOf schema match",
          actual: getRuntimeType(val),
          message: `Value at "${path}" did not satisfy anyOf schemas`
        });
      }
      return;
    }
    if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
      if (depth >= 10) return;
      const matchCount = schema.oneOf.filter((sub) => matchesSubSchema(sub, depth + 1)).length;
      if (matchCount !== 1) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: "exactly 1 oneOf match",
          actual: `${matchCount} matches`,
          message: `Value at "${path}" matched ${matchCount} oneOf schemas (expected exactly 1)`
        });
      }
      return;
    }
    const expectedTypes = Array.isArray(schema.type) ? schema.type.filter((t) => typeof t === "string") : typeof schema.type === "string" ? [schema.type] : schema.properties ? ["object"] : schema.items ? ["array"] : [];
    if (expectedTypes.length > 0) {
      const matched = expectedTypes.some((t) => matchesSchemaType(val, t));
      if (!matched) {
        outViolations.push({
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
        outViolations.push({
          path,
          kind: "enum-mismatch",
          expected: schema.enum.map((v) => JSON.stringify(v)).join(", "),
          actual: JSON.stringify(val),
          message: `Value ${JSON.stringify(val)} is not in enum [${schema.enum.map((v) => JSON.stringify(v)).join(", ")}]`
        });
      }
    }
    if (typeof val === "string") {
      if (typeof schema.minLength === "number" && Number.isFinite(schema.minLength) && val.length < schema.minLength) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `minLength ${schema.minLength}`,
          actual: `length ${val.length}`,
          message: `String length ${val.length} is less than minLength ${schema.minLength}`
        });
      }
      if (typeof schema.maxLength === "number" && Number.isFinite(schema.maxLength) && val.length > schema.maxLength) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `maxLength ${schema.maxLength}`,
          actual: `length ${val.length}`,
          message: `String length ${val.length} exceeds maxLength ${schema.maxLength}`
        });
      }
      if (typeof schema.format === "string" && schema.format.trim() && !matchesStringFormat(val, schema.format.trim())) {
        outViolations.push({
          path,
          kind: "format-mismatch",
          expected: schema.format.trim(),
          actual: val.slice(0, 60),
          message: `String does not match format "${schema.format.trim()}"`
        });
      }
      if (typeof schema.pattern === "string" && schema.pattern.length > 0 && val.length <= MAX_REGEX_INPUT_LENGTH) {
        if (isSafeRegexPattern(schema.pattern)) {
          try {
            const re = new RegExp(schema.pattern, "u");
            if (!re.test(val)) {
              outViolations.push({
                path,
                kind: "constraint-mismatch",
                expected: `pattern /${schema.pattern}/`,
                actual: val.slice(0, 60),
                message: `String does not match pattern /${schema.pattern}/`
              });
            }
          } catch {
          }
        }
      }
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      if (typeof schema.minimum === "number" && Number.isFinite(schema.minimum)) {
        const isExcl = schema.exclusiveMinimum === true;
        if (isExcl ? val <= schema.minimum : val < schema.minimum) {
          outViolations.push({
            path,
            kind: "constraint-mismatch",
            expected: `${isExcl ? ">" : ">="} ${schema.minimum}`,
            actual: String(val),
            message: `Number ${val} must be ${isExcl ? ">" : ">="} ${schema.minimum}`
          });
        }
      }
      if (typeof schema.exclusiveMinimum === "number" && Number.isFinite(schema.exclusiveMinimum) && val <= schema.exclusiveMinimum) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `> ${schema.exclusiveMinimum}`,
          actual: String(val),
          message: `Number ${val} must be > ${schema.exclusiveMinimum}`
        });
      }
      if (typeof schema.maximum === "number" && Number.isFinite(schema.maximum)) {
        const isExcl = schema.exclusiveMaximum === true;
        if (isExcl ? val >= schema.maximum : val > schema.maximum) {
          outViolations.push({
            path,
            kind: "constraint-mismatch",
            expected: `${isExcl ? "<" : "<="} ${schema.maximum}`,
            actual: String(val),
            message: `Number ${val} must be ${isExcl ? "<" : "<="} ${schema.maximum}`
          });
        }
      }
      if (typeof schema.exclusiveMaximum === "number" && Number.isFinite(schema.exclusiveMaximum) && val >= schema.exclusiveMaximum) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `< ${schema.exclusiveMaximum}`,
          actual: String(val),
          message: `Number ${val} must be < ${schema.exclusiveMaximum}`
        });
      }
      if (typeof schema.multipleOf === "number" && Number.isFinite(schema.multipleOf) && schema.multipleOf > 0) {
        const quotient = val / schema.multipleOf;
        const remainder = Math.abs(val - Math.round(quotient) * schema.multipleOf);
        const tolerance = Math.max(1e-9 * Math.abs(schema.multipleOf), 1e-12);
        const isTooSmallNonZero = val !== 0 && Math.abs(val) < schema.multipleOf - tolerance;
        if (isTooSmallNonZero || remainder > tolerance) {
          outViolations.push({
            path,
            kind: "constraint-mismatch",
            expected: `multipleOf ${schema.multipleOf}`,
            actual: String(val),
            message: `Number ${val} is not a multiple of ${schema.multipleOf}`
          });
        }
      }
    }
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      const objVal = val;
      const ownKeys = Object.keys(objVal);
      if (typeof schema.minProperties === "number" && ownKeys.length < schema.minProperties) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `minProperties ${schema.minProperties}`,
          actual: `${ownKeys.length} properties`,
          message: `Object has ${ownKeys.length} properties (minimum ${schema.minProperties})`
        });
      }
      if (typeof schema.maxProperties === "number" && ownKeys.length > schema.maxProperties) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `maxProperties ${schema.maxProperties}`,
          actual: `${ownKeys.length} properties`,
          message: `Object has ${ownKeys.length} properties (maximum ${schema.maxProperties})`
        });
      }
      const required = Array.isArray(schema.required) ? schema.required.filter((r) => typeof r === "string") : [];
      for (const reqKey of required) {
        if (!Object.prototype.hasOwnProperty.call(objVal, reqKey) || objVal[reqKey] === void 0) {
          outViolations.push({
            path: `${path}.${reqKey}`,
            kind: "missing-required",
            expected: "required field",
            actual: "missing",
            message: `Missing required field "${reqKey}"`
          });
        }
      }
      const props = asSchemaObject(schema.properties);
      const disallowExtra = schema.additionalProperties === false || strictAdditional && schema.additionalProperties !== true && props !== null;
      if (disallowExtra) {
        for (const k of ownKeys) {
          if (outViolations.length >= MAX_VIOLATIONS) break;
          if (!props || !Object.prototype.hasOwnProperty.call(props, k)) {
            outViolations.push({
              path: `${path}.${k}`,
              kind: "additional-property",
              expected: "declared property",
              actual: k,
              message: `Unexpected additional property "${k}"`
            });
          }
        }
      }
      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          if (Object.prototype.hasOwnProperty.call(objVal, key) && objVal[key] !== void 0) {
            walkInto(objVal[key], propSchema, `${path}.${key}`, depth + 1, outViolations);
          }
        }
      }
    } else if (Array.isArray(val)) {
      if (typeof schema.minItems === "number" && Number.isFinite(schema.minItems) && val.length < schema.minItems) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `minItems ${schema.minItems}`,
          actual: `${val.length} items`,
          message: `Array has ${val.length} items (minimum ${schema.minItems})`
        });
      }
      if (typeof schema.maxItems === "number" && Number.isFinite(schema.maxItems) && val.length > schema.maxItems) {
        outViolations.push({
          path,
          kind: "constraint-mismatch",
          expected: `maxItems ${schema.maxItems}`,
          actual: `${val.length} items`,
          message: `Array has ${val.length} items (maximum ${schema.maxItems})`
        });
      }
      if (schema.uniqueItems === true && val.length <= 500) {
        const canonicalSerialize = (item, d = 0) => {
          if (d > 8) return '"[DepthCap]"';
          if (item === null || typeof item !== "object") return JSON.stringify(item);
          if (Array.isArray(item)) {
            return `[${item.map((el) => canonicalSerialize(el, d + 1)).join(",")}]`;
          }
          const rec = item;
          const sortedKeys = Object.keys(rec).sort();
          return `{${sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(rec[k], d + 1)}`).join(",")}}`;
        };
        const seen = /* @__PURE__ */ new Set();
        for (let i = 0; i < val.length; i++) {
          const serialized = canonicalSerialize(val[i]);
          if (seen.has(serialized)) {
            outViolations.push({
              path: `${path}[${i}]`,
              kind: "constraint-mismatch",
              expected: "unique items",
              actual: `duplicate at index ${i}`,
              message: `Duplicate array item at index ${i}`
            });
            break;
          }
          seen.add(serialized);
        }
      }
      if (schema.items) {
        const sampleCount = Math.min(val.length, 20);
        for (let i = 0; i < sampleCount; i++) {
          walkInto(val[i], schema.items, `${path}[${i}]`, depth + 1, outViolations);
        }
      }
    }
  }
  walkInto(data, rawSchema, "$", 0, violations);
  return {
    checked: true,
    valid: violations.length === 0,
    violations,
    checkedAt
  };
}

// examples/plugins/api-studio/src/shared/data-models/refs.ts
var SCHEMA_REF_PREFIX = "#/components/schemas/";
var SWAGGER_DEF_REF_PREFIX = "#/definitions/";
var MAX_TRAVERSAL_DEPTH = 24;
function escapeJsonPointerSegment(seg) {
  return seg.replace(/~/gu, "~0").replace(/\//gu, "~1");
}
function unescapeJsonPointerSegment(seg) {
  return seg.replace(/~1/gu, "/").replace(/~0/gu, "~");
}
function makeSchemaRef(name) {
  return `${SCHEMA_REF_PREFIX}${escapeJsonPointerSegment(name)}`;
}
function extractRefSchemaName(ref) {
  if (typeof ref !== "string") return null;
  if (ref.startsWith(SCHEMA_REF_PREFIX)) {
    const rest = ref.slice(SCHEMA_REF_PREFIX.length);
    if (!rest || rest.includes("/")) return null;
    return unescapeJsonPointerSegment(rest);
  }
  if (ref.startsWith(SWAGGER_DEF_REF_PREFIX)) {
    const rest = ref.slice(SWAGGER_DEF_REF_PREFIX.length);
    if (!rest || rest.includes("/")) return null;
    return unescapeJsonPointerSegment(rest);
  }
  return null;
}
function buildSchemaRootDoc(schemas) {
  if (!schemas) return void 0;
  const map = /* @__PURE__ */ Object.create(null);
  let count = 0;
  if (Array.isArray(schemas)) {
    for (const item of schemas) {
      if (!item || typeof item.name !== "string" || !item.name.trim()) continue;
      if (item.schema && typeof item.schema === "object" && !Array.isArray(item.schema)) {
        Object.defineProperty(map, item.name, {
          value: item.schema,
          enumerable: true,
          writable: true,
          configurable: true
        });
        count += 1;
      }
    }
  } else {
    for (const [name, schema] of Object.entries(schemas)) {
      if (!name.trim() || !schema || typeof schema !== "object" || Array.isArray(schema)) continue;
      Object.defineProperty(map, name, {
        value: schema,
        enumerable: true,
        writable: true,
        configurable: true
      });
      count += 1;
    }
  }
  if (count === 0) return void 0;
  return { components: { schemas: map } };
}
function inferSchemaRootType(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return "any";
  const obj = schema;
  if (typeof obj.$ref === "string") return "$ref";
  if (Array.isArray(obj.allOf) && obj.allOf.length > 0) return "allOf";
  if (Array.isArray(obj.oneOf) && obj.oneOf.length > 0) return "oneOf";
  if (Array.isArray(obj.anyOf) && obj.anyOf.length > 0) return "anyOf";
  if (Array.isArray(obj.enum) && obj.enum.length > 0) return "enum";
  if (typeof obj.type === "string" && obj.type) return obj.type;
  if (Array.isArray(obj.type) && obj.type.length > 0) {
    const nonNull = obj.type.find((t) => typeof t === "string" && t !== "null");
    return typeof nonNull === "string" ? nonNull : String(obj.type[0]);
  }
  if (obj.properties && typeof obj.properties === "object") return "object";
  if (obj.items) return "array";
  return "any";
}
function collectSchemaRefs(node, out = /* @__PURE__ */ new Set(), depth = 0) {
  if (depth > MAX_TRAVERSAL_DEPTH || !node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectSchemaRefs(item, out, depth + 1);
    }
    return out;
  }
  const obj = node;
  if (typeof obj.$ref === "string") {
    const name = extractRefSchemaName(obj.$ref);
    if (name) out.add(name);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object") {
      collectSchemaRefs(val, out, depth + 1);
    }
  }
  return out;
}
function findSchemaUsages(targetName, endpoints, models) {
  const usages = [];
  for (const ep of endpoints) {
    const locations = [];
    if (collectSchemaRefs(ep.requestSchema).has(targetName)) {
      locations.push("Request Body");
    }
    if (collectSchemaRefs(ep.responseSchema).has(targetName)) {
      locations.push("Response");
    } else if (ep.docMeta?.responses?.some((r) => collectSchemaRefs(r.schema).has(targetName))) {
      locations.push("Response");
    }
    if (locations.length > 0) {
      usages.push({
        kind: "endpoint",
        id: ep.id,
        name: ep.name,
        method: ep.method,
        location: locations.join(", ")
      });
    }
  }
  for (const model of models) {
    if (model.name === targetName) continue;
    if (collectSchemaRefs(model.schema).has(targetName)) {
      usages.push({
        kind: "schema",
        id: model.id,
        name: model.name,
        location: "Nested $ref"
      });
    }
  }
  return usages;
}
function rewriteSchemaRefs(node, oldName, newName, depth = 0, visited = /* @__PURE__ */ new WeakSet()) {
  if (depth > MAX_TRAVERSAL_DEPTH || !node || typeof node !== "object" || oldName === newName) {
    return { value: node, changed: false };
  }
  if (visited.has(node)) {
    return { value: node, changed: false };
  }
  visited.add(node);
  if (Array.isArray(node)) {
    let changed2 = false;
    const next2 = node.map((item) => {
      const res = rewriteSchemaRefs(item, oldName, newName, depth + 1);
      if (res.changed) changed2 = true;
      return res.value;
    });
    return { value: changed2 ? next2 : node, changed: changed2 };
  }
  const obj = node;
  let changed = false;
  const next = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "$ref" && typeof v === "string" && extractRefSchemaName(v) === oldName) {
      changed = true;
      Object.defineProperty(next, k, {
        value: makeSchemaRef(newName),
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else if (v && typeof v === "object") {
      const res = rewriteSchemaRefs(v, oldName, newName, depth + 1);
      if (res.changed) changed = true;
      Object.defineProperty(next, k, {
        value: res.value,
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else {
      Object.defineProperty(next, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
  }
  return { value: changed ? next : node, changed };
}
function resolveSchemaDeep(rawSchema, rootDoc, maxDepth = 6, seenRefs = /* @__PURE__ */ new Set()) {
  if (!rawSchema || typeof rawSchema !== "object" || Array.isArray(rawSchema)) {
    return {};
  }
  const obj = rawSchema;
  if (typeof obj.$ref === "string") {
    const refStr = obj.$ref;
    if (seenRefs.has(refStr) || maxDepth <= 0 || !rootDoc) {
      return structuredClone(obj);
    }
    const resolved = resolveSchemaRef(obj, rootDoc);
    if (!resolved) return structuredClone(obj);
    const nextSeen = new Set(seenRefs);
    nextSeen.add(refStr);
    return resolveSchemaDeep(resolved, rootDoc, maxDepth - 1, nextSeen);
  }
  if (maxDepth <= 0) return structuredClone(obj);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v)) {
      const props = {};
      for (const [pk, pv] of Object.entries(v)) {
        Object.defineProperty(props, pk, {
          value: resolveSchemaDeep(pv, rootDoc, maxDepth - 1, seenRefs),
          enumerable: true,
          writable: true,
          configurable: true
        });
      }
      Object.defineProperty(out, k, {
        value: props,
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else if (k === "items" && v && typeof v === "object" && !Array.isArray(v)) {
      Object.defineProperty(out, k, {
        value: resolveSchemaDeep(v, rootDoc, maxDepth - 1, seenRefs),
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else if ((k === "allOf" || k === "oneOf" || k === "anyOf") && Array.isArray(v)) {
      Object.defineProperty(out, k, {
        value: v.map((branch) => resolveSchemaDeep(branch, rootDoc, maxDepth - 1, seenRefs)),
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else {
      Object.defineProperty(out, k, {
        value: v && typeof v === "object" ? structuredClone(v) : v,
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
  }
  return out;
}

// examples/plugins/api-studio/src/shared/data-models/jsonc.ts
var MAX_JSONC_INPUT_CHARS = 2 * 1024 * 1024;

// examples/plugins/api-studio/src/shared/data-models/codegen.ts
function createUniqueIdentifierResolver() {
  const rawToId = /* @__PURE__ */ new Map();
  const usedIds = /* @__PURE__ */ new Set();
  return (rawName) => {
    const existing = rawToId.get(rawName);
    if (existing) return existing;
    const base = sanitizeTsIdentifier(rawName);
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}${suffix}`;
      suffix += 1;
    }
    rawToId.set(rawName, candidate);
    usedIds.add(candidate);
    return candidate;
  };
}
function sanitizeTsIdentifier(raw) {
  const cleaned = raw.replace(/[^a-zA-Z0-9_$]+/gu, "_").replace(/^_+|_+$/gu, "");
  if (!cleaned) return "Model";
  const pascal = cleaned.split("_").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
  return /^[0-9]/u.test(pascal) ? `M_${pascal}` : pascal;
}
function formatTsKey(key) {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(key) ? key : JSON.stringify(key);
}
function generateTypeScriptFromSchema(modelName, schema, rootDoc) {
  const resolveId = createUniqueIdentifierResolver();
  const emitted = /* @__PURE__ */ new Set();
  const blocks = [];
  const queue = [
    { name: modelName, schema }
  ];
  const componentsMap = rootDoc && typeof rootDoc.components === "object" && rootDoc.components && typeof rootDoc.components.schemas === "object" ? rootDoc.components.schemas : void 0;
  function enqueueRef(refName) {
    const tsName = resolveId(refName);
    if (!emitted.has(refName) && componentsMap && Object.prototype.hasOwnProperty.call(componentsMap, refName)) {
      const target = componentsMap[refName];
      if (target && typeof target === "object" && !Array.isArray(target)) {
        queue.push({ name: refName, schema: target });
      }
    }
    return tsName;
  }
  function renderType(node, indent, depth = 0) {
    if (depth > 10 || !node || typeof node !== "object" || Array.isArray(node)) return "unknown";
    const obj = node;
    let base;
    if (typeof obj.$ref === "string") {
      const refName = extractRefSchemaName(obj.$ref);
      base = refName ? enqueueRef(refName) : "unknown";
    } else if (Array.isArray(obj.enum) && obj.enum.length > 0) {
      base = obj.enum.map((v) => JSON.stringify(v)).join(" | ");
    } else if (Array.isArray(obj.allOf) && obj.allOf.length > 0) {
      base = obj.allOf.map((sub) => renderType(sub, indent, depth + 1)).join(" & ");
    } else if (Array.isArray(obj.oneOf) && obj.oneOf.length > 0) {
      base = obj.oneOf.map((sub) => renderType(sub, indent, depth + 1)).join(" | ");
    } else if (Array.isArray(obj.anyOf) && obj.anyOf.length > 0) {
      base = obj.anyOf.map((sub) => renderType(sub, indent, depth + 1)).join(" | ");
    } else {
      const rawType = Array.isArray(obj.type) ? obj.type.find((t) => typeof t === "string" && t !== "null") : obj.type;
      switch (rawType) {
        case "string":
          base = "string";
          break;
        case "number":
        case "integer":
          base = "number";
          break;
        case "boolean":
          base = "boolean";
          break;
        case "null":
          base = "null";
          break;
        case "array": {
          const itemType = renderType(obj.items, indent, depth + 1);
          base = itemType.includes(" | ") || itemType.includes(" & ") ? `Array<${itemType}>` : `${itemType}[]`;
          break;
        }
        case "object":
        default: {
          const props = obj.properties;
          if (props && typeof props === "object" && !Array.isArray(props) && Object.keys(props).length > 0) {
            const reqSet = new Set(
              Array.isArray(obj.required) ? obj.required.filter((r) => typeof r === "string") : []
            );
            const nextIndent = `${indent}  `;
            const lines = Object.entries(props).map(([k, v]) => {
              const propObj = v && typeof v === "object" && !Array.isArray(v) ? v : null;
              const desc = typeof propObj?.description === "string" && propObj.description.trim() ? `${nextIndent}/** ${propObj.description.trim().replace(/\*\//gu, "* /")} */
` : "";
              const opt = reqSet.has(k) ? "" : "?";
              return `${desc}${nextIndent}${formatTsKey(k)}${opt}: ${renderType(v, nextIndent, depth + 1)};`;
            });
            base = `{
${lines.join("\n")}
${indent}}`;
          } else if (rawType === "object") {
            base = "Record<string, unknown>";
          } else {
            base = "unknown";
          }
          break;
        }
      }
    }
    const isNullable = obj.nullable === true || Array.isArray(obj.type) && obj.type.includes("null");
    if (isNullable && base !== "null" && !base.endsWith("| null")) {
      return `${base} | null`;
    }
    return base;
  }
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    if (emitted.has(current.name)) continue;
    emitted.add(current.name);
    const tsName = resolveId(current.name);
    const desc = typeof current.schema.description === "string" && current.schema.description.trim() ? `/** ${current.schema.description.trim().replace(/\*\//gu, "* /")} */
` : "";
    const isPlainObject = !current.schema.$ref && !Array.isArray(current.schema.allOf) && !Array.isArray(current.schema.oneOf) && !Array.isArray(current.schema.anyOf) && !Array.isArray(current.schema.enum) && current.schema.properties && typeof current.schema.properties === "object" && !Array.isArray(current.schema.properties) && Object.keys(current.schema.properties).length > 0 && current.schema.nullable !== true;
    const rendered = renderType(current.schema, "");
    if (isPlainObject) {
      blocks.push(`${desc}export interface ${tsName} ${rendered}`);
    } else {
      blocks.push(`${desc}export type ${tsName} = ${rendered};`);
    }
  }
  return blocks.join("\n\n");
}
function generateZodFromSchema(modelName, schema, rootDoc) {
  const resolveId = createUniqueIdentifierResolver();
  const emittedOrder = [];
  const emittedSet = /* @__PURE__ */ new Set();
  const visitingSet = /* @__PURE__ */ new Set();
  const cyclicModels = /* @__PURE__ */ new Set();
  const modelSchemas = /* @__PURE__ */ new Map();
  modelSchemas.set(modelName, schema);
  const schemaMap = rootDoc && typeof rootDoc === "object" && rootDoc.components && typeof rootDoc.components === "object" && rootDoc.components.schemas && typeof rootDoc.components.schemas === "object" ? rootDoc.components.schemas : void 0;
  function collectDeps(name, node) {
    if (emittedSet.has(name)) return;
    if (visitingSet.has(name)) {
      cyclicModels.add(name);
      return;
    }
    visitingSet.add(name);
    const refs = collectSchemaRefs(node);
    for (const refName of refs) {
      if (refName === name) {
        cyclicModels.add(name);
        continue;
      }
      if (visitingSet.has(refName)) {
        cyclicModels.add(refName);
        continue;
      }
      if (schemaMap && Object.prototype.hasOwnProperty.call(schemaMap, refName)) {
        const targetSchema = schemaMap[refName];
        if (targetSchema && typeof targetSchema === "object") {
          modelSchemas.set(refName, targetSchema);
          collectDeps(refName, targetSchema);
        }
      }
    }
    visitingSet.delete(name);
    emittedSet.add(name);
    emittedOrder.push(name);
  }
  collectDeps(modelName, schema);
  function renderZod(node, indent, currentModel, depth = 0) {
    if (depth > 8 || !node || typeof node !== "object" || Array.isArray(node)) return "z.unknown()";
    const obj = node;
    let expr;
    if (typeof obj.$ref === "string") {
      const refName = extractRefSchemaName(obj.$ref);
      if (refName && modelSchemas.has(refName)) {
        const refVar = `${resolveId(refName)}Schema`;
        const needsLazy = refName === currentModel || cyclicModels.has(refName) || emittedOrder.indexOf(refName) > emittedOrder.indexOf(currentModel);
        expr = needsLazy ? `z.lazy(() => ${refVar})` : refVar;
      } else {
        expr = "z.unknown()";
      }
    } else if (Array.isArray(obj.allOf) && obj.allOf.length > 0) {
      const parts = obj.allOf.map((s) => renderZod(s, indent, currentModel, depth + 1));
      expr = parts.reduce((acc, cur) => `${acc}.and(${cur})`);
    } else if (Array.isArray(obj.enum) && obj.enum.length > 0) {
      const allStrings = obj.enum.every((v) => typeof v === "string");
      expr = allStrings ? `z.enum([${obj.enum.map((v) => JSON.stringify(v)).join(", ")}])` : `z.union([${obj.enum.map((v) => `z.literal(${JSON.stringify(v)})`).join(", ")}])`;
    } else if (Array.isArray(obj.oneOf) && obj.oneOf.length > 1) {
      expr = `z.union([${obj.oneOf.map((s) => renderZod(s, indent, currentModel, depth + 1)).join(", ")}])`;
    } else if (Array.isArray(obj.anyOf) && obj.anyOf.length > 1) {
      expr = `z.union([${obj.anyOf.map((s) => renderZod(s, indent, currentModel, depth + 1)).join(", ")}])`;
    } else {
      const rawType = Array.isArray(obj.type) ? obj.type.find((t) => typeof t === "string" && t !== "null") : obj.type;
      switch (rawType) {
        case "string": {
          expr = "z.string()";
          if (obj.format === "email") expr += ".email()";
          else if (obj.format === "uuid") expr += ".uuid()";
          else if (obj.format === "uri" || obj.format === "url") expr += ".url()";
          if (typeof obj.minLength === "number") expr += `.min(${obj.minLength})`;
          if (typeof obj.maxLength === "number") expr += `.max(${obj.maxLength})`;
          if (typeof obj.pattern === "string" && obj.pattern.length > 0 && obj.pattern.length <= 256) {
            expr += `.regex(new RegExp(${JSON.stringify(obj.pattern)}))`;
          }
          break;
        }
        case "integer":
        case "number": {
          expr = rawType === "integer" ? "z.number().int()" : "z.number()";
          if (typeof obj.minimum === "number") expr += `.min(${obj.minimum})`;
          if (typeof obj.maximum === "number") expr += `.max(${obj.maximum})`;
          break;
        }
        case "boolean":
          expr = "z.boolean()";
          break;
        case "null":
          expr = "z.null()";
          break;
        case "array":
          expr = `z.array(${renderZod(obj.items, indent, currentModel, depth + 1)})`;
          if (typeof obj.minItems === "number") expr += `.min(${obj.minItems})`;
          if (typeof obj.maxItems === "number") expr += `.max(${obj.maxItems})`;
          break;
        case "object":
        default: {
          const props = obj.properties;
          if (props && typeof props === "object" && !Array.isArray(props) && Object.keys(props).length > 0) {
            const reqSet = new Set(
              Array.isArray(obj.required) ? obj.required.filter((r) => typeof r === "string") : []
            );
            const nextIndent = `${indent}  `;
            const lines = Object.entries(props).map(([k, v]) => {
              let child = renderZod(v, nextIndent, currentModel, depth + 1);
              if (!reqSet.has(k)) child += ".optional()";
              return `${nextIndent}${formatTsKey(k)}: ${child},`;
            });
            expr = `z.object({
${lines.join("\n")}
${indent}})`;
          } else {
            expr = "z.record(z.string(), z.unknown())";
          }
          break;
        }
      }
    }
    if (obj.nullable === true || Array.isArray(obj.type) && obj.type.includes("null")) {
      if (!expr.endsWith(".nullable()")) expr += ".nullable()";
    }
    return expr;
  }
  const blocks = ["import { z } from 'zod';"];
  for (const name of emittedOrder) {
    const def = modelSchemas.get(name);
    if (!def) continue;
    const id = resolveId(name);
    const vName = `${id}Schema`;
    const isCyclic = cyclicModels.has(name);
    const body = renderZod(def, "", name);
    blocks.push(
      isCyclic ? `export const ${vName}: z.ZodTypeAny = ${body};` : `export const ${vName} = ${body};`
    );
  }
  const rootId = resolveId(modelName);
  blocks.push(`export type ${rootId} = z.infer<typeof ${rootId}Schema>;`);
  return blocks.join("\n\n");
}

// examples/plugins/api-studio/src/shared/cookie-jar.ts
var MAX_COOKIE_JAR_ENTRIES = 500;
var IP_LITERAL_RE = /^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-fA-F:]+\]?$/u;
function normalizeCookieDomain(raw) {
  return raw.trim().replace(/^\.+/u, "").toLowerCase();
}
function normalizeCookiePath(raw) {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || !trimmed.startsWith("/")) return "/";
  return trimmed;
}
function defaultCookiePathFromUrl(pathname) {
  if (!pathname || !pathname.startsWith("/")) return "/";
  const lastSlash = pathname.lastIndexOf("/");
  if (lastSlash <= 0) return "/";
  return pathname.slice(0, lastSlash);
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
function splitCombinedSetCookieHeader(combined) {
  const trimmed = combined.trim();
  if (!trimmed) return [];
  const parts = [];
  let start = 0;
  let inExpires = false;
  const lower = trimmed.toLowerCase();
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === ";") {
      inExpires = false;
      continue;
    }
    if (!inExpires && lower.startsWith("expires=", i)) {
      const prev = i === 0 ? ";" : trimmed[i - 1];
      if (prev === ";" || prev === " " || prev === "	") {
        inExpires = true;
      }
      continue;
    }
    if (ch === "," && !inExpires) {
      const rest = trimmed.slice(i + 1).trimStart();
      const eqIdx = rest.indexOf("=");
      const semiIdx = rest.indexOf(";");
      if (eqIdx > 0 && (semiIdx < 0 || eqIdx < semiIdx)) {
        parts.push(trimmed.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  const tail = trimmed.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}
function parseSetCookiesForUrl(rawSetCookieValues, requestUrl, nowMs = Date.now()) {
  let parsedUrl;
  try {
    parsedUrl = new URL(requestUrl);
  } catch {
    return [];
  }
  const requestHost = parsedUrl.hostname.toLowerCase();
  const defaultPath = defaultCookiePathFromUrl(parsedUrl.pathname);
  const results = [];
  const nowIso = new Date(nowMs).toISOString();
  for (const rawLine of rawSetCookieValues) {
    const segments = rawLine.split(";").map((s) => s.trim()).filter(Boolean);
    if (segments.length === 0) continue;
    const first = segments[0] ?? "";
    const eqIdx = first.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = first.slice(0, eqIdx).trim();
    const value = first.slice(eqIdx + 1).trim();
    if (!name) continue;
    let domain = requestHost;
    let hostOnly = true;
    let path = defaultPath;
    let expires;
    let maxAgeSeconds;
    let httpOnly = false;
    let secure = false;
    let sameSite;
    for (let i = 1; i < segments.length; i += 1) {
      const seg = segments[i] ?? "";
      const attrEq = seg.indexOf("=");
      const attrName = (attrEq >= 0 ? seg.slice(0, attrEq) : seg).trim().toLowerCase();
      const attrVal = attrEq >= 0 ? seg.slice(attrEq + 1).trim() : "";
      if (attrName === "domain" && attrVal) {
        const normalized = normalizeCookieDomain(attrVal);
        if (normalized) {
          domain = normalized;
          hostOnly = false;
        }
      } else if (attrName === "path" && attrVal.startsWith("/")) {
        path = attrVal;
      } else if (attrName === "max-age" && attrVal) {
        const n = Number(attrVal);
        if (Number.isFinite(n)) {
          maxAgeSeconds = Math.trunc(n);
        }
      } else if (attrName === "expires" && attrVal) {
        const ts = Date.parse(attrVal);
        if (!Number.isNaN(ts)) {
          expires = new Date(ts).toISOString();
        }
      } else if (attrName === "httponly") {
        httpOnly = true;
      } else if (attrName === "secure") {
        secure = true;
      } else if (attrName === "samesite" && attrVal) {
        sameSite = attrVal;
      }
    }
    if (!hostOnly && (!domain.includes(".") || !domainMatchesCookie(domain, requestHost, false))) {
      continue;
    }
    const MAX_COOKIE_MAX_AGE_SECONDS = 31536e4;
    let deleted = false;
    if (maxAgeSeconds !== void 0) {
      if (maxAgeSeconds <= 0) {
        deleted = true;
        expires = new Date(nowMs - 1e3).toISOString();
      } else {
        const clampedMaxAge = Math.min(maxAgeSeconds, MAX_COOKIE_MAX_AGE_SECONDS);
        expires = new Date(nowMs + clampedMaxAge * 1e3).toISOString();
      }
    } else if (expires && isCookieExpired({ expires }, nowMs)) {
      deleted = true;
    }
    const id = `ck:${domain}:${path}:${name}`;
    results.push({
      deleted,
      entry: {
        id,
        domain,
        hostOnly,
        path,
        name,
        value,
        ...expires ? { expires } : {},
        ...httpOnly ? { httpOnly: true } : {},
        ...secure ? { secure: true } : {},
        ...sameSite ? { sameSite } : {},
        enabled: true,
        updatedAt: nowIso
      }
    });
  }
  return results;
}
function applySetCookiesToJar(jar, updates, nowMs = Date.now()) {
  const byKey = /* @__PURE__ */ new Map();
  for (const item of jar) {
    if (isCookieExpired(item, nowMs)) continue;
    const key = `${normalizeCookieDomain(item.domain)}|${normalizeCookiePath(item.path)}|${item.name}`;
    byKey.set(key, item);
  }
  for (const upd of updates) {
    const key = `${normalizeCookieDomain(upd.entry.domain)}|${normalizeCookiePath(upd.entry.path)}|${upd.entry.name}`;
    if (upd.deleted) {
      byKey.delete(key);
    } else {
      byKey.set(key, upd.entry);
    }
  }
  const next = [...byKey.values()];
  if (next.length > MAX_COOKIE_JAR_ENTRIES) {
    next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return next.slice(0, MAX_COOKIE_JAR_ENTRIES);
  }
  return next;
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
function buildMergedCookieHeader(options) {
  const {
    jarCookies,
    endpointCookies = [],
    manualCookieHeader = "",
    resolveValue = (v) => v
  } = options;
  const pairs = /* @__PURE__ */ new Map();
  const secretValues = [];
  if (manualCookieHeader.trim()) {
    for (const part of manualCookieHeader.split(";")) {
      const trimmed = part.trim();
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const name = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (name) {
        pairs.set(name, val);
        if (val) secretValues.push(val);
      }
    }
  }
  const ordered = /* @__PURE__ */ new Map();
  for (const ck of jarCookies) {
    if (!ck.enabled || !ck.name.trim()) continue;
    ordered.set(ck.name.trim(), ck.value);
    if (ck.value) secretValues.push(ck.value);
  }
  for (const [k, v] of pairs.entries()) {
    ordered.set(k, v);
  }
  for (const row of endpointCookies) {
    if (!row.enabled || !row.key.trim()) continue;
    const resolvedKey = resolveValue(row.key.trim());
    const resolvedVal = resolveValue(row.value);
    if (!resolvedKey) continue;
    ordered.set(resolvedKey, resolvedVal);
    if (resolvedVal) secretValues.push(resolvedVal);
  }
  if (ordered.size === 0) {
    return { cookieHeader: null, cookieSecretValues: secretValues };
  }
  const serialized = [...ordered.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  return { cookieHeader: serialized, cookieSecretValues: secretValues };
}
function sanitizeCookieJarEntries(rawEntries, nowMs = Date.now()) {
  const byKey = /* @__PURE__ */ new Map();
  const nowIso = new Date(nowMs).toISOString();
  for (const raw of rawEntries) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw;
    const rawDomain = typeof item.domain === "string" ? item.domain.trim() : "";
    const rawName = typeof item.name === "string" ? item.name.trim() : "";
    if (!rawDomain || !rawName) continue;
    const domain = normalizeCookieDomain(rawDomain);
    if (!domain) continue;
    const path = normalizeCookiePath(typeof item.path === "string" ? item.path : "/");
    const expires = typeof item.expires === "string" && item.expires.trim() ? item.expires.trim() : void 0;
    const sameSite = item.sameSite === "Strict" || item.sameSite === "Lax" || item.sameSite === "None" ? item.sameSite : void 0;
    const key = `${domain}|${path}|${rawName}`;
    const entry = {
      id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : key,
      domain,
      path,
      name: rawName,
      value: typeof item.value === "string" ? item.value : String(item.value ?? ""),
      ...item.secure ? { secure: true } : {},
      ...item.httpOnly ? { httpOnly: true } : {},
      ...sameSite ? { sameSite } : {},
      ...expires ? { expires } : {},
      ...item.hostOnly !== void 0 ? { hostOnly: Boolean(item.hostOnly) } : {},
      enabled: item.enabled !== false,
      updatedAt: typeof item.updatedAt === "string" && item.updatedAt.trim() ? item.updatedAt : nowIso
    };
    if (isCookieExpired(entry, nowMs)) continue;
    byKey.set(key, entry);
  }
  const next = [...byKey.values()];
  if (next.length > MAX_COOKIE_JAR_ENTRIES) {
    next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return next.slice(0, MAX_COOKIE_JAR_ENTRIES);
  }
  return next;
}

// examples/plugins/api-studio/src/shared/importers/curl.ts
var import_yaml = __toESM(require_dist(), 1);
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
    if (ch === void 0) continue;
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
      const next = normalized[i + 1];
      if (next !== void 0) {
        current += next;
        hasToken = true;
        i += 1;
        continue;
      }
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
    if (token === void 0) {
      idx += 1;
      continue;
    }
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
        params.push(kvRow(eq >= 0 ? pair.slice(0, eq) : pair, eq >= 0 ? pair.slice(eq + 1) : ""));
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

// examples/plugins/api-studio/src/shared/importers/openapi/schema-deref.ts
function dereferenceSchema(raw, doc, seenRefs = /* @__PURE__ */ new Set(), depth = 0, knownSchemaNames) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  if (depth > 8) return raw;
  const obj = raw;
  if (typeof obj.$ref === "string") {
    const compName = extractRefSchemaName(obj.$ref);
    if (compName && knownSchemaNames?.has(compName)) {
      const preserved = { $ref: makeSchemaRef(compName) };
      for (const [k, v] of Object.entries(obj)) {
        if (k !== "$ref") {
          Object.defineProperty(preserved, k, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true
          });
        }
      }
      return preserved;
    }
    if (seenRefs.has(obj.$ref)) {
      return { type: "object" };
    }
    const resolved = resolveSchemaRef(obj, doc);
    if (!resolved) return void 0;
    const nextSeen = new Set(seenRefs);
    nextSeen.add(obj.$ref);
    const derefed = dereferenceSchema(resolved, doc, nextSeen, depth + 1, knownSchemaNames);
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
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true
    });
  }
  if (obj.properties && typeof obj.properties === "object" && !Array.isArray(obj.properties)) {
    const nextProps = {};
    for (const [k, v] of Object.entries(obj.properties)) {
      Object.defineProperty(nextProps, k, {
        value: dereferenceSchema(v, doc, seenRefs, depth + 1, knownSchemaNames) ?? v,
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
    out.properties = nextProps;
  }
  if (obj.items && typeof obj.items === "object") {
    out.items = dereferenceSchema(obj.items, doc, seenRefs, depth + 1, knownSchemaNames) ?? obj.items;
  }
  if (obj.additionalProperties && typeof obj.additionalProperties === "object") {
    out.additionalProperties = dereferenceSchema(obj.additionalProperties, doc, seenRefs, depth + 1, knownSchemaNames) ?? obj.additionalProperties;
  }
  for (const key of ["allOf", "oneOf", "anyOf"]) {
    if (Array.isArray(obj[key])) {
      out[key] = obj[key].map(
        (item) => dereferenceSchema(item, doc, seenRefs, depth + 1, knownSchemaNames) ?? item
      );
    }
  }
  return out;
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

// examples/plugins/api-studio/src/shared/importers/openapi/metadata-extractors.ts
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
function extractResponsesMeta(operation, doc, knownSchemaNames) {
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
        schema = dereferenceSchema(media.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
        example = extractMediaExample(media);
      }
    } else if (rawResp.schema) {
      const produces = Array.isArray(operation.produces) ? operation.produces : Array.isArray(doc.produces) ? doc.produces : [];
      contentType = (produces.find((p) => typeof p === "string" && p.includes("json")) ?? (typeof produces[0] === "string" ? produces[0] : void 0)) || "application/json";
      schema = dereferenceSchema(rawResp.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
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

// examples/plugins/api-studio/src/shared/importers/openapi/request-body.ts
function parseOpenApiRequestBody(operation, rawBodyParams, doc, knownSchemaNames) {
  let requestSchema;
  let requestBodyContentType;
  let requestBodyDescription;
  let requestBodyRequired;
  let body = { mode: "none", content: "" };
  for (const param of rawBodyParams) {
    if (!param.schema) continue;
    const resolvedBodySchema = dereferenceSchema(param.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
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
      const formEntry = entries.find(
        ([k]) => k.toLowerCase() === "application/x-www-form-urlencoded"
      );
      const multipartEntry = entries.find(([k]) => k.toLowerCase() === "multipart/form-data");
      const binaryEntry = entries.find(([k]) => k.toLowerCase() === "application/octet-stream");
      if (jsonEntry && jsonEntry[1] && typeof jsonEntry[1] === "object") {
        requestBodyContentType = jsonEntry[0];
        const media = jsonEntry[1];
        const resolvedSchema = dereferenceSchema(media.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
        if (resolvedSchema) {
          requestSchema = resolvedSchema;
        }
        const mediaExample = extractMediaExample(media);
        const example = mediaExample !== void 0 ? mediaExample : resolvedSchema ? generateExampleFromSchema(resolvedSchema, doc) : {};
        body = { mode: "json", content: JSON.stringify(example, null, 2) };
      } else if (formEntry && formEntry[1] && typeof formEntry[1] === "object") {
        requestBodyContentType = formEntry[0];
        const media = formEntry[1];
        const resolvedSchema = dereferenceSchema(media.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
        if (resolvedSchema) {
          requestSchema = resolvedSchema;
        }
        const props = resolvedSchema?.properties && typeof resolvedSchema.properties === "object" ? resolvedSchema.properties : {};
        body = {
          mode: "form-urlencoded",
          content: "",
          formRows: Object.keys(props).map((k) => kvRow(k, ""))
        };
      } else if (multipartEntry && multipartEntry[1] && typeof multipartEntry[1] === "object") {
        requestBodyContentType = multipartEntry[0];
        const media = multipartEntry[1];
        const resolvedSchema = dereferenceSchema(media.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
        if (resolvedSchema) {
          requestSchema = resolvedSchema;
        }
        const props = resolvedSchema?.properties && typeof resolvedSchema.properties === "object" ? resolvedSchema.properties : {};
        body = {
          mode: "form-data",
          content: "",
          formDataRows: Object.entries(props).map(([k, propSchema], idx) => {
            const ps = propSchema && typeof propSchema === "object" ? propSchema : {};
            const isFile = ps.format === "binary" || ps.format === "byte" || ps.contentMediaType !== void 0;
            return {
              id: `fd-${idx}-${k}`,
              key: k,
              fieldType: isFile ? "file" : "text",
              value: isFile ? "" : ps.example !== void 0 ? String(ps.example) : "",
              enabled: true,
              ...typeof ps.description === "string" && ps.description.trim() ? { description: ps.description.trim() } : {}
            };
          })
        };
      } else if (binaryEntry && binaryEntry[1] && typeof binaryEntry[1] === "object") {
        requestBodyContentType = binaryEntry[0];
        const media = binaryEntry[1];
        const resolvedSchema = dereferenceSchema(media.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
        if (resolvedSchema) {
          requestSchema = resolvedSchema;
        }
        body = {
          mode: "binary",
          content: "",
          binary: { mimeType: "application/octet-stream" }
        };
      } else if (entries[0] && entries[0][1] && typeof entries[0][1] === "object") {
        requestBodyContentType = entries[0][0];
        const media = entries[0][1];
        const resolvedSchema = dereferenceSchema(media.schema, doc, /* @__PURE__ */ new Set(), 0, knownSchemaNames);
        if (resolvedSchema) {
          requestSchema = resolvedSchema;
        }
      }
    }
  }
  return {
    body,
    requestSchema,
    requestBodyContentType,
    requestBodyDescription,
    requestBodyRequired
  };
}

// examples/plugins/api-studio/src/shared/importers/openapi.ts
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
  const collectionId = makeId("col", `${sourceKind}:${origin}:${title}`);
  const rawSchemasSource = doc.components && typeof doc.components === "object" && !Array.isArray(doc.components) && doc.components.schemas && typeof doc.components.schemas === "object" && !Array.isArray(doc.components.schemas) ? doc.components.schemas : doc.definitions && typeof doc.definitions === "object" && !Array.isArray(doc.definitions) ? doc.definitions : null;
  const knownSchemaNames = /* @__PURE__ */ new Set();
  if (rawSchemasSource) {
    for (const [schemaName, rawSchema] of Object.entries(rawSchemasSource)) {
      if (schemaName.trim() && rawSchema && typeof rawSchema === "object" && !Array.isArray(rawSchema)) {
        knownSchemaNames.add(schemaName);
      }
    }
  }
  const dataModels = [];
  if (rawSchemasSource) {
    for (const schemaName of knownSchemaNames) {
      const rawSchema = rawSchemasSource[schemaName];
      const normalized = dereferenceSchema(
        rawSchema,
        doc,
        /* @__PURE__ */ new Set([makeSchemaRef(schemaName)]),
        0,
        knownSchemaNames
      ) ?? rawSchema;
      const folderPath = typeof rawSchema["x-apifox-folder"] === "string" && rawSchema["x-apifox-folder"].trim() ? rawSchema["x-apifox-folder"].trim() : void 0;
      const schemaDesc = typeof rawSchema.description === "string" && rawSchema.description.trim() ? rawSchema.description.trim() : void 0;
      dataModels.push({
        id: makeId("schema", `${collectionId}:${schemaName}`),
        collectionId,
        name: schemaName,
        ...folderPath ? { folderPath } : {},
        ...schemaDesc ? { description: schemaDesc } : {},
        schema: normalized,
        source: {
          kind: sourceKind,
          origin,
          externalId: `${sourceKind}:${origin}:schema:${schemaName}`,
          syncedAt: now
        },
        updatedAt: now
      });
    }
  }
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
      const tagName = tags[0];
      if (tagName !== void 0) {
        let folder = folderMap.get(tagName);
        if (!folder) {
          folder = {
            id: makeId("fld", `${origin}:${tagName}`),
            name: tagName,
            parentId: null,
            source: { kind: sourceKind, origin, externalId: `tag:${tagName}`, syncedAt: now }
          };
          folderMap.set(tagName, folder);
        }
        folderId = folder.id;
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
      const pathParams = [];
      const queryParams = [];
      const headers = [];
      const parameterDocs = [];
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
        if (pIn === "path" && pName) {
          pathParams.push(kvRow(pName, exampleVal, true, pDesc, true));
        } else if (pIn === "query" && pName) {
          queryParams.push(
            kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired)
          );
        } else if (pIn === "header" && pName) {
          headers.push(
            kvRow(pName, exampleVal, pRequired || Boolean(exampleVal), pDesc, pRequired)
          );
        }
      }
      const {
        body,
        requestSchema,
        requestBodyContentType,
        requestBodyDescription,
        requestBodyRequired
      } = parseOpenApiRequestBody(operation, rawBodyParams, doc, knownSchemaNames);
      const { responses: responseDocs, primarySchema: responseSchema } = extractResponsesMeta(
        operation,
        doc,
        knownSchemaNames
      );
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
          ...pathParams.length > 0 ? { pathParams } : {},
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
    id: collectionId,
    name: title,
    ...version ? { version } : {},
    description,
    ...servers.length > 0 ? { servers } : {},
    folders: [...folderMap.values()],
    endpoints,
    ...dataModels.length > 0 ? { schemas: dataModels } : {},
    source: {
      kind: sourceKind,
      origin,
      externalId: `${sourceKind}:${origin}`,
      syncedAt: now
    },
    updatedAt: now
  };
}

// examples/plugins/api-studio/src/shared/importers/postman.ts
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
  if (type === "basic")
    return { type: "basic", username: getVal("username"), password: getVal("password") };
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
      const pathParams = [];
      const params = [];
      if (typeof req.url === "string") {
        url = req.url;
      } else if (req.url && typeof req.url === "object") {
        const urlObj = req.url;
        url = typeof urlObj.raw === "string" ? urlObj.raw : "";
        if (Array.isArray(urlObj.variable)) {
          for (const v of urlObj.variable) {
            if (!v || typeof v !== "object") continue;
            const vObj = v;
            if (typeof vObj.key === "string" && vObj.key.trim()) {
              const desc = typeof vObj.description === "string" ? vObj.description : void 0;
              pathParams.push(
                kvRow(
                  vObj.key.trim(),
                  String(vObj.value ?? ""),
                  vObj.disabled !== true,
                  desc,
                  true
                )
              );
            }
          }
        }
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
          body = {
            mode: lang === "json" || b.raw.trim().startsWith("{") ? "json" : "text",
            content: b.raw
          };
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
          ...pathParams.length > 0 ? { pathParams } : {},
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
  throw new Error(
    "Unsupported format. Expected cURL, OpenAPI 3.0, Swagger 2.0, or Postman v2.1 (JSON/YAML)."
  );
}

// examples/plugins/api-studio/src/shared/redaction-primitives.ts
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
var SENSITIVE_ENV_KEY_RE = /(?:^|[_-])(token|secret|password|passwd|pwd|api[_-]?key|private[_-]?key|access[_-]?key|credential|auth|bearer|cookie|jwt|signing[_-]?key)(?:$|[_-])/i;
function isSensitiveHeaderName(name) {
  const lower = name.trim().toLowerCase();
  if (SENSITIVE_HEADER_NAMES.has(lower)) return true;
  return lower.includes("token") || lower.includes("secret") || lower.includes("api-key");
}
function isSensitiveQueryKey(name) {
  return SENSITIVE_QUERY_KEYS.has(name.trim().toLowerCase());
}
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

// examples/plugins/api-studio/src/shared/redaction/core.ts
function shellQuote(value) {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}
function isSensitiveBodyKey(key) {
  return isSensitiveHeaderName(key) || isSensitiveQueryKey(key) || isSensitiveEnvKey(key);
}
function redactKeyValuePairs(segment, useBodyKeyRules = false) {
  const checkSensitive = useBodyKeyRules ? isSensitiveBodyKey : isSensitiveQueryKey;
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
    if (checkSensitive(decodedKey) || checkSensitive(k)) {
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

// examples/plugins/api-studio/src/shared/graphql/payload.ts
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
function buildGraphqlRequestPayload(config, fallbackContent = "", resolve) {
  const apply = (val) => resolve ? resolve(val) : val;
  const rawQuery = config?.query ?? fallbackContent ?? "";
  const query = apply(rawQuery);
  const rawOpName = config?.operationName?.trim() ?? "";
  const operationName = rawOpName ? apply(rawOpName).trim() : "";
  const rawVars = config?.variables ?? "";
  const resolvedVars = rawVars.trim() ? apply(rawVars).trim() : "";
  let parsedVariables;
  if (resolvedVars) {
    try {
      const parsed = JSON.parse(resolvedVars);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {
          ok: false,
          error: 'GraphQL variables must be a JSON object (e.g. {"id": "123"}).'
        };
      }
      parsedVariables = parsed;
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `Invalid GraphQL variables JSON: ${detail}`
      };
    }
  }
  const payload = { query };
  if (parsedVariables !== void 0) {
    payload.variables = parsedVariables;
  }
  if (operationName) {
    payload.operationName = operationName;
  }
  return {
    ok: true,
    payload,
    json: JSON.stringify(payload)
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

// examples/plugins/api-studio/src/shared/graphql/schema.ts
var MAX_SCHEMA_TYPES = 2e3;
var MAX_FIELDS_PER_TYPE = 500;
var MAX_ARGS_PER_FIELD = 100;
var MAX_TYPE_REF_DEPTH = 8;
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

// examples/plugins/api-studio/src/shared/redaction/actual-request.ts
var MAX_ACTUAL_REQUEST_BODY_CHARS = 64 * 1024;
function parseOutboundCookieHeader(cookieHeader) {
  if (!cookieHeader || !cookieHeader.trim()) return [];
  const cookies = [];
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    const name = (eq >= 0 ? trimmed.slice(0, eq) : trimmed).trim();
    if (!name) continue;
    cookies.push({
      name,
      value: REDACTED_VALUE
    });
  }
  return cookies;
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
function redactBodyContent(body, contentType, secretValues = []) {
  if (!body) return "";
  return redactActualRequestBody(body, contentType, secretValues).body ?? "";
}
function redactActualRequestBody(body, contentType, secretValues) {
  if (body === void 0) return {};
  let safe = redactSecretsInString(body, secretValues);
  if (contentType && contentType.toLowerCase().includes("application/x-www-form-urlencoded")) {
    safe = redactKeyValuePairs(safe, true);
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
function buildRedactedActualRequest(input) {
  const secrets = input.secretValues ?? [];
  let cookieHeader;
  let contentType;
  for (const [k, v] of Object.entries(input.headers)) {
    const lower = k.toLowerCase();
    if (lower === "cookie") cookieHeader = v;
    if (lower === "content-type") contentType = v;
  }
  const redactedBody = redactActualRequestBody(input.body, contentType, secrets);
  return {
    method: input.method,
    url: redactUrl(input.url, secrets),
    headers: redactHeadersRecord(input.headers, secrets),
    cookies: parseOutboundCookieHeader(cookieHeader),
    ...redactedBody.body !== void 0 ? { body: redactedBody.body } : {},
    ...redactedBody.bodyTruncated ? { bodyTruncated: true } : {}
  };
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
  } : endpoint.auth.type === "oauth2" ? {
    ...endpoint.auth,
    clientSecret: endpoint.auth.clientSecret || endpoint.auth.hasStoredSecret ? REDACTED_VALUE : ""
  } : endpoint.auth.type === "inherit" ? { type: "inherit" } : { type: "none" };
  return {
    ...endpoint,
    url: redactUrl(endpoint.url, secretValues),
    ...endpoint.pathParams ? { pathParams: redactKeyValueRows(endpoint.pathParams, "query", secretValues) } : {},
    params: redactKeyValueRows(endpoint.params, "query", secretValues),
    headers: redactKeyValueRows(endpoint.headers, "header", secretValues),
    auth,
    body: {
      ...endpoint.body,
      content: redactBodyContent(
        endpoint.body.content,
        endpoint.body.mode === "form-urlencoded" ? "application/x-www-form-urlencoded" : endpoint.body.contentType,
        secretValues
      ),
      formRows: endpoint.body.formRows ? redactKeyValueRows(endpoint.body.formRows, "query", secretValues) : void 0,
      formDataRows: endpoint.body.formDataRows ? endpoint.body.formDataRows.map((row) => ({
        ...row,
        value: row.fieldType === "text" ? isSensitiveBodyKey(row.key) ? REDACTED_VALUE : redactSecretsInString(row.value, secretValues) : "",
        base64Data: void 0
      })) : void 0,
      binary: endpoint.body.binary ? {
        fileName: endpoint.body.binary.fileName,
        mimeType: endpoint.body.binary.mimeType,
        sizeBytes: endpoint.body.binary.sizeBytes
      } : void 0,
      graphql: endpoint.body.graphql ? redactGraphqlBodyConfig(endpoint.body.graphql, secretValues) : void 0
    }
  };
}

// examples/plugins/api-studio/src/shared/redaction/curl.ts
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
  } else if (endpoint.auth.type === "oauth2" && (endpoint.auth.hasAccessToken || endpoint.auth.clientId)) {
    headerMap.set("Authorization", REDACTED_VALUE);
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
      const safeBody = redactBodyContent(
        endpoint.body.content,
        endpoint.body.mode === "json" ? "application/json" : endpoint.body.contentType,
        secretValues
      );
      parts.push("--data-raw", shellQuote(safeBody));
    }
  } else if (endpoint.body.mode === "form-urlencoded" && endpoint.body.formRows?.length) {
    const enabled = endpoint.body.formRows.filter((r) => r.enabled && r.key.trim());
    if (enabled.length > 0) {
      const encoded = enabled.map(
        (r) => `${encodeURIComponent(r.key)}=${encodeURIComponent(
          isSensitiveBodyKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secretValues)
        )}`
      ).join("&");
      parts.push("-H", shellQuote("Content-Type: application/x-www-form-urlencoded"));
      parts.push("--data-raw", shellQuote(encoded));
    }
  } else if (endpoint.body.mode === "form-data" && endpoint.body.formDataRows?.length) {
    const enabled = endpoint.body.formDataRows.filter((r) => r.enabled && r.key.trim());
    for (const r of enabled) {
      if (r.fieldType === "file") {
        const fname = (r.fileName || "file.bin").replace(/[\r\n"';]/gu, "_");
        parts.push("-F", shellQuote(`${r.key.trim()}=@${fname}`));
      } else {
        const val = isSensitiveBodyKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secretValues);
        parts.push("-F", shellQuote(`${r.key.trim()}=${val}`));
      }
    }
  } else if (endpoint.body.mode === "binary" && endpoint.body.binary?.fileName) {
    if (endpoint.body.binary.mimeType && ![...headerMap.keys()].some((k) => k.toLowerCase() === "content-type")) {
      parts.push("-H", shellQuote(`Content-Type: ${endpoint.body.binary.mimeType}`));
    }
    const fname = endpoint.body.binary.fileName.replace(/[\r\n"';]/gu, "_");
    parts.push("--data-binary", shellQuote(`@${fname}`));
  }
  return parts.join(" ");
}

// examples/plugins/api-studio/src/shared/importers/merge-diff.ts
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
  const current = matchIdx === -1 ? void 0 : existingCollections[matchIdx];
  if (!current) {
    return {
      collections: [...existingCollections, incoming],
      added: incoming.endpoints.length,
      updated: 0,
      collectionId: incoming.id
    };
  }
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
  const currentSchemas = current.schemas ?? [];
  const incomingSchemas = incoming.schemas ?? [];
  let mergedSchemas = currentSchemas;
  if (incomingSchemas.length > 0) {
    const byName = /* @__PURE__ */ new Map();
    for (const m of currentSchemas) {
      byName.set(m.name, m);
    }
    const nextSchemas = [];
    const seenSchemaNames = /* @__PURE__ */ new Set();
    for (const incModel of incomingSchemas) {
      seenSchemaNames.add(incModel.name);
      const prev = byName.get(incModel.name);
      if (prev) {
        nextSchemas.push({
          ...incModel,
          id: prev.id,
          collectionId: current.id
        });
      } else {
        nextSchemas.push({
          ...incModel,
          collectionId: current.id
        });
      }
    }
    for (const prev of currentSchemas) {
      if (!seenSchemaNames.has(prev.name)) {
        nextSchemas.push(prev);
      }
    }
    mergedSchemas = nextSchemas;
  }
  const mergedCollection = {
    ...current,
    name: incoming.name,
    version: incoming.version ?? current.version,
    description: incoming.description ?? current.description,
    servers: incoming.servers && incoming.servers.length > 0 ? incoming.servers : current.servers,
    folders: [...folderMap.values()],
    endpoints: mergedEndpoints,
    ...mergedSchemas.length > 0 ? { schemas: mergedSchemas } : {},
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

// examples/plugins/api-studio/src/worker/oauth2-service.ts
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import http2 from "node:http";

// examples/plugins/api-studio/src/shared/oauth2.ts
function base64UrlEncode(bytes) {
  let base64;
  if (typeof Buffer !== "undefined") {
    base64 = Buffer.from(bytes).toString("base64");
  } else {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) {
      const byte = bytes[i];
      if (byte !== void 0) bin += String.fromCharCode(byte);
    }
    base64 = btoa(bin);
  }
  return base64.replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}
function isOAuth2TokenExpired(expiresAt, skewSeconds = 30) {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return false;
  return Date.now() >= ts - skewSeconds * 1e3;
}
function computeExpiresAtIso(expiresInSeconds) {
  const num = typeof expiresInSeconds === "string" ? Number(expiresInSeconds) : expiresInSeconds;
  if (typeof num !== "number" || !Number.isFinite(num) || num <= 0) return void 0;
  return new Date(Date.now() + Math.trunc(num) * 1e3).toISOString();
}
function buildOAuth2AuthorizeUrl(config, params) {
  const rawAuthUrl = (config.authUrl || "").trim();
  if (!rawAuthUrl) {
    throw new Error("OAuth 2.0 Authorization URL is required.");
  }
  const url = new URL(rawAuthUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("OAuth 2.0 Authorization URL must use http:// or https:// protocol.");
  }
  url.searchParams.set("response_type", "code");
  if (config.clientId.trim()) {
    url.searchParams.set("client_id", config.clientId.trim());
  }
  if (params.redirectUri.trim()) {
    url.searchParams.set("redirect_uri", params.redirectUri.trim());
  }
  if (config.scope?.trim()) {
    url.searchParams.set("scope", config.scope.trim());
  }
  url.searchParams.set("state", params.state);
  if (config.usePkce !== false && params.codeChallenge) {
    url.searchParams.set("code_challenge", params.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  return url.toString();
}
function parseOAuth2CallbackInput(rawInput) {
  const trimmed = rawInput.trim();
  if (!trimmed) return { code: "" };
  if (/^https?:\/\//iu.test(trimmed) || trimmed.includes("?")) {
    try {
      const parsed = new URL(
        trimmed.startsWith("http") ? trimmed : `http://localhost/${trimmed.replace(/^\/+/u, "")}`
      );
      const error = parsed.searchParams.get("error") || void 0;
      const errorDesc = parsed.searchParams.get("error_description") || void 0;
      if (error) {
        return { code: "", error: errorDesc ? `${error}: ${errorDesc}` : error };
      }
      return {
        code: (parsed.searchParams.get("code") || "").trim(),
        state: (parsed.searchParams.get("state") || "").trim() || void 0
      };
    } catch {
    }
  }
  return { code: trimmed };
}

// server/infra/net/safe-http.ts
import { lookup as dnsLookupDefault } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
var NULL_BODY_STATUSES = /* @__PURE__ */ new Set([101, 204, 205, 304]);
var MAX_WEBHOOK_RESPONSE_BODY_BYTES = 8 * 1024;
function isSsrfBlockedError(err) {
  return err instanceof Error && err.code === "ERR_SSRF_BLOCKED";
}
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
function createSafeTransport(options) {
  const { fetchImpl, blockCloudMetadata, dnsLookup } = options;
  const useCustomFetch = typeof fetchImpl === "function" && fetchImpl !== fetch;
  if (!useCustomFetch) {
    return (url, init) => pinnedFetch(url, init, {
      blockCloudMetadata,
      dnsLookup
    });
  }
  return async (url, init) => {
    if (blockCloudMetadata && dnsLookup) {
      const parsed = new URL(url);
      const dnsCheck = await checkResolvedDnsSafety(parsed, dnsLookup, true);
      if (!dnsCheck.allowed) {
        const err = new Error(
          dnsCheck.reason || `Blocked SSRF DNS target "${parsed.hostname}".`
        );
        err.code = "ERR_SSRF_BLOCKED";
        throw err;
      }
    }
    return await fetchImpl(url, init);
  };
}

// examples/plugins/api-studio/src/worker/oauth2-service.ts
function generatePkcePair() {
  const codeVerifier = base64UrlEncode(randomBytes(32));
  const digest = createHash("sha256").update(codeVerifier).digest();
  const codeChallenge = base64UrlEncode(digest);
  return { codeVerifier, codeChallenge };
}
function generateOAuthState() {
  return base64UrlEncode(randomBytes(18));
}
function safeStateEqual(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
function validateTokenEndpointSafety(rawUrl, blockCloudMetadata) {
  const check = validateRequestUrlSafety(rawUrl, { blockCloudMetadata });
  if (!check.allowed || !check.parsed) {
    return { ok: false, error: check.reason || "Invalid or blocked OAuth 2.0 token URL." };
  }
  return { ok: true, url: check.parsed.toString() };
}
async function fetchOAuth2Token(options) {
  const {
    config,
    grantType,
    resolveTemplate = (s) => s,
    blockCloudMetadata = true,
    fetchImpl = fetch,
    timeoutMs = 9e3
  } = options;
  const tokenUrlRaw = resolveTemplate(config.tokenUrl.trim());
  const safety = validateTokenEndpointSafety(tokenUrlRaw, blockCloudMetadata);
  if (!safety.ok) {
    throw new Error(safety.error);
  }
  const safeTransport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup: options.dnsLookup
  });
  const clientId = resolveTemplate(config.clientId.trim());
  const clientSecret = resolveTemplate((options.clientSecret ?? config.clientSecret ?? "").trim());
  const scope = config.scope ? resolveTemplate(config.scope.trim()) : "";
  const form = new URLSearchParams();
  form.set("grant_type", grantType);
  if (clientId) form.set("client_id", clientId);
  if (clientSecret) form.set("client_secret", clientSecret);
  if (scope) form.set("scope", scope);
  if (grantType === "authorization_code") {
    const code = (options.code ?? "").trim();
    if (!code) throw new Error("Authorization code is required.");
    form.set("code", code);
    const redirectUri = resolveTemplate((options.redirectUri ?? config.redirectUri ?? "").trim());
    if (redirectUri) form.set("redirect_uri", redirectUri);
    if (options.codeVerifier) form.set("code_verifier", options.codeVerifier);
  } else if (grantType === "refresh_token") {
    const rt = (options.refreshToken ?? "").trim();
    if (!rt) throw new Error("Refresh token is unavailable.");
    form.set("refresh_token", rt);
  }
  const res = await safeTransport(safety.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json"
    },
    body: form.toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(Math.max(1e3, Math.min(15e3, timeoutMs)))
  });
  if (res.status >= 300 && res.status < 400) {
    await res.body?.cancel().catch(() => void 0);
    throw new Error(
      `OAuth 2.0 token endpoint returned HTTP ${res.status} redirect, which is blocked for security.`
    );
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!res.ok) {
    const errCode = typeof json?.error === "string" ? json.error : `HTTP ${res.status}`;
    const rawDesc = typeof json?.error_description === "string" ? json.error_description : text.slice(0, 200);
    const secretsToScrub = [
      options.clientSecret,
      options.refreshToken,
      options.code,
      options.codeVerifier
    ].filter((v) => Boolean(v && v.trim()));
    const safeDesc = redactSecretsInString(rawDesc || res.statusText, secretsToScrub);
    throw new Error(`OAuth 2.0 token request failed (${errCode}): ${safeDesc}`);
  }
  const accessToken = typeof json?.access_token === "string" ? json.access_token.trim() : "";
  if (!accessToken) {
    throw new Error("OAuth 2.0 token response did not include an access_token.");
  }
  return {
    accessToken,
    refreshToken: typeof json?.refresh_token === "string" && json.refresh_token.trim() ? json.refresh_token.trim() : void 0,
    tokenType: typeof json?.token_type === "string" && json.token_type.trim() ? json.token_type.trim() : config.tokenPrefix || "Bearer",
    scope: typeof json?.scope === "string" ? json.scope.trim() : void 0,
    expiresAt: computeExpiresAtIso(json?.expires_in)
  };
}
var PKCE_SESSION_TTL_MS = 18e4;
function closeSession(session) {
  if (session.timer) {
    clearTimeout(session.timer);
    session.timer = void 0;
  }
  if (session.server) {
    try {
      session.server.close();
    } catch {
    }
    session.server = void 0;
  }
}
function createPkceSessionManager() {
  const sessions = /* @__PURE__ */ new Map();
  function pruneExpired() {
    const now = Date.now();
    for (const [id, s] of Array.from(sessions.entries())) {
      if (now - s.createdAt > PKCE_SESSION_TTL_MS) {
        closeSession(s);
        sessions.delete(id);
      }
    }
  }
  return {
    async startSession(config, resolveTemplate = (s) => s) {
      pruneExpired();
      const id = `pkce-${randomUUID().slice(0, 12)}`;
      const state = generateOAuthState();
      const usePkce = config.usePkce !== false;
      const pkce = usePkce ? generatePkcePair() : void 0;
      const resolvedAuthUrl = resolveTemplate((config.authUrl || "").trim());
      const resolvedClientId = resolveTemplate(config.clientId.trim());
      const resolvedScope = config.scope ? resolveTemplate(config.scope.trim()) : void 0;
      let redirectUri = resolveTemplate((config.redirectUri || "").trim());
      let server;
      let listeningLocalhost = false;
      if (!redirectUri || redirectUri.toLowerCase() === "auto") {
        const localServer = http2.createServer((req, res) => {
          const parsed = new URL(req.url || "/", "http://127.0.0.1");
          if (parsed.pathname !== "/oauth2/callback") {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Not Found");
            return;
          }
          const code = parsed.searchParams.get("code") || "";
          const retState = parsed.searchParams.get("state") || "";
          const err = parsed.searchParams.get("error") || "";
          const errDesc = parsed.searchParams.get("error_description") || "";
          const sess = sessions.get(id);
          if (!sess || !safeStateEqual(retState, sess.state)) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
            res.end(
              '<!doctype html><html><body style="font-family:system-ui;padding:32px;text-align:center"><h3>Invalid OAuth state</h3><p>State mismatch detected; callback rejected.</p></body></html>'
            );
            return;
          }
          if (err) {
            sess.receivedError = errDesc ? `${err}: ${errDesc}` : err;
          } else if (code) {
            sess.receivedCode = code;
            sess.receivedState = retState;
          }
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(
            '<!doctype html><html><body style="font-family:system-ui;padding:32px;text-align:center"><h3>Authorization received</h3><p>You can close this tab and return to Atelier API Studio.</p></body></html>'
          );
          closeSession(sess);
        });
        server = localServer;
        await new Promise((resolve, reject) => {
          localServer.once("error", reject);
          localServer.listen(0, "127.0.0.1", () => {
            localServer.off("error", reject);
            resolve();
          });
        });
        const addr = localServer.address();
        redirectUri = `http://127.0.0.1:${addr.port}/oauth2/callback`;
        listeningLocalhost = true;
      }
      let authorizeUrl;
      try {
        authorizeUrl = buildOAuth2AuthorizeUrl(
          {
            authUrl: resolvedAuthUrl,
            clientId: resolvedClientId,
            scope: resolvedScope,
            redirectUri,
            usePkce
          },
          {
            state,
            redirectUri,
            codeChallenge: pkce?.codeChallenge
          }
        );
      } catch (err) {
        if (server) {
          try {
            server.close();
          } catch {
          }
        }
        throw err;
      }
      const session = {
        id,
        state,
        codeVerifier: pkce?.codeVerifier,
        redirectUri,
        authorizeUrl,
        listeningLocalhost,
        server,
        createdAt: Date.now()
      };
      session.timer = setTimeout(() => {
        closeSession(session);
        sessions.delete(id);
      }, PKCE_SESSION_TTL_MS);
      session.timer.unref?.();
      sessions.set(id, session);
      return {
        sessionId: id,
        authorizeUrl,
        redirectUri,
        state,
        listeningLocalhost
      };
    },
    getSessionStatus(sessionId) {
      pruneExpired();
      const s = sessions.get(sessionId);
      if (!s) return { found: false, completed: false };
      return {
        found: true,
        completed: Boolean(s.receivedCode || s.receivedError),
        receivedCode: Boolean(s.receivedCode),
        ...s.receivedError ? { error: s.receivedError } : {}
      };
    },
    consumeSession(sessionId, manualInput) {
      pruneExpired();
      const s = sessions.get(sessionId);
      if (!s) {
        throw new Error(
          "OAuth 2.0 authorization session expired or not found. Please restart authorization."
        );
      }
      let code = s.receivedCode || "";
      let retState = s.receivedState;
      let pastedUrlWithQuery = false;
      if (!code && manualInput?.trim()) {
        const trimmedManual = manualInput.trim();
        pastedUrlWithQuery = /^https?:\/\//iu.test(trimmedManual) || trimmedManual.includes("?");
        const parsed = parseOAuth2CallbackInput(trimmedManual);
        if (parsed.error) {
          closeSession(s);
          sessions.delete(sessionId);
          throw new Error(parsed.error);
        }
        code = parsed.code;
        retState = parsed.state;
      }
      if (!code) {
        if (s.receivedError) {
          const msg = s.receivedError;
          closeSession(s);
          sessions.delete(sessionId);
          throw new Error(msg);
        }
        throw new Error("Authorization code not received yet. Paste the code or callback URL.");
      }
      if ((pastedUrlWithQuery || retState !== void 0) && !safeStateEqual(retState || "", s.state)) {
        closeSession(s);
        sessions.delete(sessionId);
        throw new Error(
          "OAuth 2.0 state mismatch or missing state (possible CSRF). Please restart authorization."
        );
      }
      const result = {
        code,
        codeVerifier: s.codeVerifier,
        redirectUri: s.redirectUri
      };
      closeSession(s);
      sessions.delete(sessionId);
      return result;
    },
    disposeAll() {
      for (const s of sessions.values()) {
        closeSession(s);
      }
      sessions.clear();
    }
  };
}

// examples/plugins/api-studio/src/shared/inheritance.ts
function normalizeKey(kind, key) {
  const trimmed = key.trim();
  return kind === "headers" ? trimmed.toLowerCase() : trimmed;
}
function resolveScopeChain(collection, folderId) {
  if (!collection) return [];
  const chain = [
    {
      kind: "collection",
      id: collection.id,
      name: collection.name,
      defaults: collection.defaults
    }
  ];
  if (!folderId) return chain;
  const folderMap = /* @__PURE__ */ new Map();
  for (const f of collection.folders ?? []) {
    folderMap.set(f.id, f);
  }
  const foldersLeafToRoot = [];
  const visited = /* @__PURE__ */ new Set();
  let curId = folderId;
  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const folder = folderMap.get(curId);
    if (!folder) break;
    foldersLeafToRoot.push({
      kind: "folder",
      id: folder.id,
      name: folder.name,
      defaults: folder.defaults
    });
    curId = folder.parentId ?? null;
  }
  foldersLeafToRoot.reverse();
  return [...chain, ...foldersLeafToRoot];
}
function resolveEffectiveAuth(collection, endpoint) {
  if (endpoint.auth.type !== "inherit") {
    return {
      auth: endpoint.auth,
      source: {
        kind: endpoint.auth.type === "none" ? "none" : "endpoint",
        id: endpoint.id,
        name: endpoint.name
      }
    };
  }
  const chain = resolveScopeChain(collection, endpoint.folderId);
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const node = chain[i];
    const auth = node?.defaults?.auth;
    if (!auth || auth.type === "inherit") continue;
    return {
      auth,
      source: {
        kind: auth.type === "none" ? "none" : node.kind,
        id: node.id,
        name: node.name
      }
    };
  }
  return {
    auth: { type: "none" },
    source: { kind: "none" }
  };
}
function resolveInheritedRows(collection, endpoint, kind) {
  const chain = resolveScopeChain(collection, endpoint.folderId);
  if (chain.length === 0) return [];
  const ownRows = kind === "headers" ? endpoint.headers : kind === "params" ? endpoint.params : endpoint.cookies ?? [];
  const ownEnabledKeys = /* @__PURE__ */ new Set();
  for (const r of ownRows) {
    if (r.enabled && r.key.trim()) {
      ownEnabledKeys.add(normalizeKey(kind, r.key));
    }
  }
  const disabledRaw = kind === "headers" ? endpoint.disabledInheritedHeaders ?? [] : kind === "params" ? endpoint.disabledInheritedParams ?? [] : endpoint.disabledInheritedCookies ?? [];
  const disabledSet = new Set(disabledRaw.map((k) => normalizeKey(kind, k)));
  const mergedOrder = [];
  const mergedMap = /* @__PURE__ */ new Map();
  for (const node of chain) {
    const rows = node.defaults?.[kind] ?? [];
    for (const row of rows) {
      if (!row.enabled || !row.key.trim()) continue;
      const norm = normalizeKey(kind, row.key);
      if (!mergedMap.has(norm)) {
        mergedOrder.push(norm);
      }
      mergedMap.set(norm, {
        row,
        sourceKind: node.kind,
        sourceId: node.id,
        sourceName: node.name
      });
    }
  }
  return mergedOrder.flatMap((norm) => {
    const entry = mergedMap.get(norm);
    if (!entry) return [];
    return [
      {
        ...entry,
        overriddenByEndpoint: ownEnabledKeys.has(norm),
        disabledByEndpoint: disabledSet.has(norm)
      }
    ];
  });
}
function mergeEffectiveKeyValueRows(collection, endpoint, kind) {
  const inherited = resolveInheritedRows(collection, endpoint, kind);
  const activeInherited = inherited.filter((item) => !item.disabledByEndpoint && !item.overriddenByEndpoint).map((item) => item.row);
  const ownRows = kind === "headers" ? endpoint.headers : kind === "params" ? endpoint.params : endpoint.cookies ?? [];
  return [...activeInherited, ...ownRows];
}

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

// examples/plugins/api-studio/src/worker/http/auth-injector.ts
async function resolveAndInjectAuth(params) {
  const {
    endpoint,
    effectiveAuth,
    authScopeKind,
    authScopeId,
    headers,
    targetUrl,
    secretValues,
    secrets,
    resolveStr,
    blockCloudMetadata,
    fetchImpl,
    dnsLookup
  } = params;
  let storedScopeSecret = null;
  let authApiKeyHeaderLower = null;
  if (effectiveAuth.type !== "none" && effectiveAuth.type !== "inherit" && effectiveAuth.hasStoredSecret) {
    if (secrets.getScopedAuthSecret) {
      storedScopeSecret = await secrets.getScopedAuthSecret(authScopeKind, authScopeId);
    } else if (authScopeKind === "endpoint" && secrets.getEndpointAuthSecret) {
      storedScopeSecret = await secrets.getEndpointAuthSecret(endpoint.id);
    }
  }
  if (effectiveAuth.type === "bearer") {
    const rawToken = effectiveAuth.token.trim() || storedScopeSecret || "";
    const resolvedToken = rawToken ? resolveStr(rawToken) : "";
    if (resolvedToken) {
      secretValues.push(resolvedToken);
      headers.Authorization = resolvedToken.startsWith("Bearer ") ? resolvedToken : `Bearer ${resolvedToken}`;
    }
  } else if (effectiveAuth.type === "basic") {
    const u = resolveStr(effectiveAuth.username);
    const rawPass = effectiveAuth.password || storedScopeSecret || "";
    const p = resolveStr(rawPass);
    if (p) secretValues.push(p);
    const encoded = Buffer.from(`${u}:${p}`, "utf8").toString("base64");
    secretValues.push(encoded);
    headers.Authorization = `Basic ${encoded}`;
  } else if (effectiveAuth.type === "apikey" && effectiveAuth.key.trim()) {
    const k = resolveStr(effectiveAuth.key.trim());
    const rawVal = effectiveAuth.value || storedScopeSecret || "";
    const v = resolveStr(rawVal);
    if (v) secretValues.push(v);
    if (effectiveAuth.in === "query") {
      targetUrl.searchParams.set(k, v);
    } else {
      headers[k] = v;
      authApiKeyHeaderLower = k.trim().toLowerCase();
    }
  } else if (effectiveAuth.type === "oauth2") {
    let accessToken = secrets.getOAuth2Token ? await secrets.getOAuth2Token(authScopeKind, authScopeId, "access") : null;
    const expired = isOAuth2TokenExpired(effectiveAuth.expiresAt, 30);
    if ((!accessToken || expired) && effectiveAuth.tokenUrl.trim()) {
      const refreshToken = secrets.getOAuth2Token ? await secrets.getOAuth2Token(authScopeKind, authScopeId, "refresh") : null;
      if (refreshToken) secretValues.push(refreshToken);
      const clientSecret = effectiveAuth.clientSecret.trim() || storedScopeSecret || "";
      if (clientSecret) secretValues.push(clientSecret);
      try {
        let fetched = null;
        if (refreshToken) {
          fetched = await fetchOAuth2Token({
            config: effectiveAuth,
            grantType: "refresh_token",
            clientSecret,
            refreshToken,
            resolveTemplate: resolveStr,
            blockCloudMetadata,
            fetchImpl,
            dnsLookup
          });
        } else if (effectiveAuth.grantType === "client_credentials") {
          fetched = await fetchOAuth2Token({
            config: effectiveAuth,
            grantType: "client_credentials",
            clientSecret,
            resolveTemplate: resolveStr,
            blockCloudMetadata,
            fetchImpl,
            dnsLookup
          });
        }
        if (fetched?.accessToken) {
          accessToken = fetched.accessToken;
          if (secrets.setOAuth2Tokens) {
            await secrets.setOAuth2Tokens(authScopeKind, authScopeId, {
              accessToken: fetched.accessToken,
              refreshToken: fetched.refreshToken ?? refreshToken ?? void 0,
              expiresAt: fetched.expiresAt
            });
          }
        }
      } catch (oauthErr) {
        return {
          ok: false,
          error: oauthErr instanceof Error ? oauthErr.message : "OAuth 2.0 token acquisition failed."
        };
      }
    }
    if (accessToken) {
      secretValues.push(accessToken);
      const prefix = (effectiveAuth.tokenPrefix || "Bearer").trim();
      headers.Authorization = prefix ? `${prefix} ${accessToken}` : accessToken;
    }
  }
  return { ok: true, authApiKeyHeaderLower };
}

// examples/plugins/api-studio/src/worker/http/body-builder.ts
function buildHttpRequestBody(params) {
  const { endpoint, headers, secretValues, resolveStr } = params;
  let bodyPayload;
  let outboundBodySummary;
  if (endpoint.method === "GET" || endpoint.method === "HEAD") {
    return { ok: true, bodyPayload, outboundBodySummary };
  }
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
  if (endpoint.body.mode === "graphql") {
    if (!hasContentType) headers["Content-Type"] = "application/json";
    const built = buildGraphqlRequestPayload(
      endpoint.body.graphql,
      endpoint.body.content,
      resolveStr
    );
    if (!built.ok) {
      return { ok: false, error: built.error };
    }
    bodyPayload = built.json;
    outboundBodySummary = built.json;
  } else if (endpoint.body.mode === "json") {
    if (!hasContentType) headers["Content-Type"] = "application/json";
    bodyPayload = resolveStr(endpoint.body.content);
    outboundBodySummary = bodyPayload;
  } else if (endpoint.body.mode === "text" || endpoint.body.mode === "raw") {
    if (!hasContentType && endpoint.body.contentType) {
      headers["Content-Type"] = endpoint.body.contentType;
    }
    bodyPayload = resolveStr(endpoint.body.content);
    outboundBodySummary = bodyPayload;
  } else if (endpoint.body.mode === "form-urlencoded") {
    if (!hasContentType) headers["Content-Type"] = "application/x-www-form-urlencoded";
    const usp = new URLSearchParams();
    for (const row of endpoint.body.formRows ?? []) {
      if (!row.enabled || !row.key.trim()) continue;
      usp.append(resolveStr(row.key.trim()), resolveStr(row.value));
    }
    bodyPayload = usp.toString();
    outboundBodySummary = bodyPayload;
  } else if (endpoint.body.mode === "form-data") {
    for (const k of Object.keys(headers)) {
      if (k.toLowerCase() === "content-type") delete headers[k];
    }
    const fd = new FormData();
    const summaryLines = [];
    let totalUploadBytes = 0;
    for (const row of endpoint.body.formDataRows ?? []) {
      if (!row.enabled || !row.key.trim()) continue;
      const fieldKey = resolveStr(row.key.trim());
      if (row.fieldType === "file") {
        if (!row.base64Data) continue;
        const bytes = Buffer.from(row.base64Data, "base64");
        totalUploadBytes += bytes.byteLength;
        if (totalUploadBytes > MAX_UPLOAD_FILE_BYTES) {
          return {
            ok: false,
            error: `Multipart upload exceeded the ${Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB limit.`
          };
        }
        const mime = row.mimeType || "application/octet-stream";
        const fname = row.fileName || "file.bin";
        fd.append(fieldKey, new Blob([bytes], { type: mime }), fname);
        summaryLines.push(`${fieldKey}: @${fname} (${mime}, ${bytes.byteLength} B)`);
      } else {
        const val = resolveStr(row.value);
        fd.append(fieldKey, val);
        const safeVal = isSensitiveBodyKey(fieldKey) ? REDACTED_VALUE : redactSecretsInString(val, secretValues);
        summaryLines.push(`${fieldKey}: ${safeVal}`);
      }
    }
    bodyPayload = fd;
    outboundBodySummary = summaryLines.length > 0 ? `[multipart/form-data]
${summaryLines.join("\n")}` : "[multipart/form-data (empty)]";
  } else if (endpoint.body.mode === "binary" && endpoint.body.binary?.base64Data) {
    const bytes = Buffer.from(endpoint.body.binary.base64Data, "base64");
    if (bytes.byteLength > MAX_UPLOAD_FILE_BYTES) {
      return {
        ok: false,
        error: `Binary upload exceeded the ${Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB limit.`
      };
    }
    const mime = endpoint.body.binary.mimeType || "application/octet-stream";
    if (!hasContentType) headers["Content-Type"] = mime;
    bodyPayload = new Uint8Array(bytes);
    outboundBodySummary = `[binary: ${endpoint.body.binary.fileName || "file.bin"}, ${mime}, ${bytes.byteLength} B]`;
  }
  return { ok: true, bodyPayload, outboundBodySummary };
}

// examples/plugins/api-studio/src/worker/http/preprocessors.ts
async function runPreProcessors(params) {
  const {
    endpoint,
    collection,
    environment,
    secrets,
    variables,
    secretKeys,
    secretValues,
    timeoutMs,
    allowLongTimeout,
    blockCloudMetadata,
    preProcessorDepth,
    fetchImpl,
    dnsLookup,
    resolveStr,
    resolveEndpointById,
    onNonSecretExtracted,
    executeSubRequest
  } = params;
  let workingJar = params.workingJar;
  const preExtractedNonSecrets = [];
  const preExtractedSecrets = [];
  const preProcessorResults = [];
  if (!Array.isArray(endpoint.preProcessors) || endpoint.preProcessors.length === 0) {
    return { preProcessorResults, preExtractedNonSecrets, preExtractedSecrets, workingJar };
  }
  const preBudgetMs = Math.min(timeoutMs, 8e3);
  const preStart = Date.now();
  const templateRefRe = /\{\{\s*([^}\s]+)\s*\}\}/gu;
  const valueReferencesSecret = (rawTemplate, resolved) => {
    for (const match of rawTemplate.matchAll(templateRefRe)) {
      const refKey = match[1]?.trim();
      if (refKey && secretKeys.has(refKey)) return true;
    }
    if (resolved) {
      for (const sv of secretValues) {
        const trimmed = sv.trim();
        if (trimmed.length >= 4 && resolved.includes(trimmed)) return true;
      }
    }
    return false;
  };
  for (const step of endpoint.preProcessors) {
    if (!step.enabled) continue;
    const stepStart = Date.now();
    const remainingBudgetMs = preBudgetMs - (stepStart - preStart);
    if (step.type === "setVar") {
      const varName = step.targetVar.trim();
      if (!varName) {
        preProcessorResults.push({
          stepId: step.id,
          type: "setVar",
          ok: false,
          durationMs: 0,
          summary: "Skipped empty variable name",
          error: "Target variable name is empty."
        });
        continue;
      }
      const resolvedVal = resolveStr(step.value);
      variables[varName] = resolvedVal;
      const mustTreatAsSecret = Boolean(step.secret) || secretKeys.has(varName) || isSensitiveEnvKey(varName) || valueReferencesSecret(step.value, resolvedVal);
      if (mustTreatAsSecret) {
        secretKeys.add(varName);
        if (resolvedVal && !secretValues.includes(resolvedVal)) {
          secretValues.push(resolvedVal);
        }
        if (environment) {
          await secrets.setEnvSecret(environment.id, varName, resolvedVal);
          preExtractedSecrets.push(varName);
        }
        preProcessorResults.push({
          stepId: step.id,
          type: "setVar",
          ok: true,
          durationMs: Math.max(0, Date.now() - stepStart),
          summary: `Set secret {{${varName}}}`
        });
      } else {
        if (environment) {
          onNonSecretExtracted?.(environment.id, varName, resolvedVal);
          preExtractedNonSecrets.push({ key: varName, value: resolvedVal });
        }
        const safePreview = redactSecretsInString(resolvedVal, secretValues);
        preProcessorResults.push({
          stepId: step.id,
          type: "setVar",
          ok: true,
          durationMs: Math.max(0, Date.now() - stepStart),
          summary: `Set {{${varName}}} = ${safePreview.slice(0, 60)}`
        });
      }
    } else if (step.type === "wait") {
      if (remainingBudgetMs <= 0) {
        preProcessorResults.push({
          stepId: step.id,
          type: "wait",
          ok: false,
          durationMs: 0,
          summary: "Skipped wait (pre-request time budget exhausted)",
          error: `Pre-request aggregate time budget (${preBudgetMs}ms) exhausted.`
        });
        continue;
      }
      const requestedMs = Math.max(0, Math.min(5e3, Math.trunc(Number(step.delayMs) || 0)));
      const clampedMs = Math.min(requestedMs, remainingBudgetMs);
      if (clampedMs > 0) {
        await new Promise((resolve) => {
          setTimeout(resolve, clampedMs);
        });
      }
      preProcessorResults.push({
        stepId: step.id,
        type: "wait",
        ok: true,
        durationMs: Math.max(0, Date.now() - stepStart),
        summary: `Waited ${clampedMs}ms`
      });
    } else if (step.type === "runEndpoint") {
      if (remainingBudgetMs <= 0) {
        preProcessorResults.push({
          stepId: step.id,
          type: "runEndpoint",
          ok: false,
          durationMs: 0,
          summary: "Skipped prerequisite endpoint (pre-request time budget exhausted)",
          error: `Pre-request aggregate time budget (${preBudgetMs}ms) exhausted.`
        });
        continue;
      }
      if (preProcessorDepth >= 1) {
        preProcessorResults.push({
          stepId: step.id,
          type: "runEndpoint",
          ok: false,
          durationMs: 0,
          summary: "Blocked nested pre-request endpoint (max depth 1)",
          error: "Pre-request runEndpoint max recursion depth (1) reached."
        });
        continue;
      }
      if (!step.endpointId || step.endpointId === endpoint.id) {
        preProcessorResults.push({
          stepId: step.id,
          type: "runEndpoint",
          ok: false,
          durationMs: 0,
          summary: "Blocked self-referential pre-request endpoint",
          error: "Cannot invoke the same endpoint as its own pre-processor."
        });
        continue;
      }
      const prereqEp = resolveEndpointById?.(step.endpointId) ?? null;
      if (!prereqEp) {
        preProcessorResults.push({
          stepId: step.id,
          type: "runEndpoint",
          ok: false,
          durationMs: 0,
          summary: `Endpoint not found (${step.endpointId})`,
          error: `Prerequisite endpoint "${step.endpointId}" could not be found.`
        });
        continue;
      }
      const subResult = await executeSubRequest({
        endpoint: prereqEp,
        collection,
        environment,
        secrets,
        cookieJar: workingJar,
        resolveEndpointById,
        preProcessorDepth: preProcessorDepth + 1,
        timeoutMs: Math.max(500, Math.min(timeoutMs, remainingBudgetMs)),
        allowLongTimeout,
        blockCloudMetadata,
        fetchImpl,
        dnsLookup,
        onNonSecretExtracted
      });
      for (const sv of subResult.secretValues) {
        if (sv && !secretValues.includes(sv)) secretValues.push(sv);
      }
      if (subResult.updatedCookieJar) {
        workingJar = subResult.updatedCookieJar;
      }
      for (const item of subResult.extractedNonSecrets) {
        variables[item.key] = item.value;
        preExtractedNonSecrets.push(item);
      }
      for (const key of subResult.extractedSecrets) {
        secretKeys.add(key);
        preExtractedSecrets.push(key);
        if (environment) {
          const val = await secrets.getEnvSecret(environment.id, key);
          if (typeof val === "string" && val.length > 0) {
            variables[key] = val;
            if (!secretValues.includes(val)) secretValues.push(val);
          }
        }
      }
      const subOk = subResult.response.ok;
      preProcessorResults.push({
        stepId: step.id,
        type: "runEndpoint",
        ok: subOk,
        durationMs: Math.max(0, Date.now() - stepStart),
        summary: redactSecretsInString(
          `${prereqEp.method} ${prereqEp.name} \u2192 ${subResult.response.status ?? subResult.response.statusText}`,
          secretValues
        ),
        ...subResult.response.error ? { error: redactSecretsInString(subResult.response.error, secretValues) } : {}
      });
    }
  }
  return { preProcessorResults, preExtractedNonSecrets, preExtractedSecrets, workingJar };
}

// examples/plugins/api-studio/src/worker/http/response-codec.ts
import { randomUUID as randomUUID2 } from "node:crypto";
var MAX_SSRF_REDIRECTS = 5;
var REDIRECT_STATUSES = /* @__PURE__ */ new Set([301, 302, 303, 307, 308]);
function isBinaryContentType(contentType, contentDisposition = "") {
  const ct = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (ct === "image/svg+xml") return false;
  if (ct.startsWith("image/") || ct.startsWith("audio/") || ct.startsWith("video/") || ct.startsWith("font/") || ct === "application/pdf" || ct === "application/octet-stream" || ct === "application/zip" || ct === "application/gzip" || ct === "application/x-tar" || ct === "application/wasm" || ct.startsWith("application/vnd.")) {
    return true;
  }
  const cd = contentDisposition.toLowerCase();
  if (cd.includes("attachment") && !ct.startsWith("text/") && !ct.includes("json") && !ct.includes("xml")) {
    return true;
  }
  return false;
}
function parseContentDispositionFileName(header) {
  if (!header) return void 0;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;\r\n]+)/iu.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim()).replace(/[\\/\r\n]+/gu, "_");
    } catch {
      return utf8Match[1].trim().replace(/[\\/\r\n]+/gu, "_");
    }
  }
  const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/iu.exec(header);
  if (quotedMatch?.[1]) {
    return quotedMatch[1].trim().replace(/[\\/\r\n]+/gu, "_");
  }
  const plainMatch = /filename\s*=\s*([^;\s\r\n]+)/iu.exec(header);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim().replace(/[\\/\r\n]+/gu, "_");
  }
  return void 0;
}
async function readBodyCapped(response, maxBytes, asBinary = false) {
  if (!response.body) {
    const ab = await response.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length <= maxBytes) {
      return {
        text: asBinary ? "" : buf.toString("utf8"),
        bytes: buf,
        sizeBytes: buf.length,
        truncated: false
      };
    }
    const sliced = buf.subarray(0, maxBytes);
    return {
      text: asBinary ? "" : sliced.toString("utf8").replace(/\uFFFD+$/u, ""),
      bytes: sliced,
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
  const text = asBinary ? "" : merged.toString("utf8").replace(/\uFFFD+$/u, "");
  return { text, bytes: merged, sizeBytes: totalBytes, truncated };
}
function resolveTargetResponseSchema(endpoint, actualStatus) {
  const responses = endpoint.docMeta?.responses ?? [];
  const expected = endpoint.expectedResponseStatus?.trim();
  if (expected && expected !== "auto") {
    const exactExpected = responses.find((r) => r.statusCode === expected && r.schema);
    if (exactExpected?.schema) {
      return { schema: exactExpected.schema, statusCode: exactExpected.statusCode };
    }
  }
  const exactActual = responses.find((r) => r.statusCode === String(actualStatus) && r.schema);
  if (exactActual?.schema) {
    return { schema: exactActual.schema, statusCode: exactActual.statusCode };
  }
  const defaultResp = responses.find((r) => r.statusCode.toLowerCase() === "default" && r.schema);
  if (defaultResp?.schema) {
    return { schema: defaultResp.schema, statusCode: defaultResp.statusCode };
  }
  if (endpoint.responseSchema) {
    return {
      schema: endpoint.responseSchema,
      ...expected && expected !== "auto" ? {} : { statusCode: String(actualStatus) }
    };
  }
  return null;
}
function extractRawSetCookies(res) {
  const headersWithGetSetCookie = res.headers;
  if (typeof headersWithGetSetCookie.getSetCookie === "function") {
    const list = headersWithGetSetCookie.getSetCookie();
    if (Array.isArray(list) && list.length > 0) return list;
  }
  const combined = res.headers.get("set-cookie");
  return combined ? splitCombinedSetCookieHeader(combined) : [];
}
function getManualCookieHeaderKey(headers) {
  return Object.keys(headers).find((k) => k.toLowerCase() === "cookie");
}
function stripSensitiveHeadersForCrossOrigin(headers, customApiKeyHeaderLower = null) {
  const next = {};
  for (const [key, val] of Object.entries(headers)) {
    const lower = key.trim().toLowerCase();
    if (isSensitiveHeaderName(key) || lower === "apikey" || lower === "api_key" || customApiKeyHeaderLower !== null && lower === customApiKeyHeaderLower) {
      continue;
    }
    next[key] = val;
  }
  return next;
}
function buildHistoryEntry(endpoint, response, secretValues) {
  const assertionsPassed = response.assertions.filter((a) => a.passed).length;
  return {
    id: `hist-${randomUUID2().slice(0, 12)}`,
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
      ...endpoint.pathParams ? { pathParams: redactKeyValueRows(endpoint.pathParams, "query", secretValues) } : {},
      params: redactKeyValueRows(endpoint.params, "query", secretValues),
      body: {
        ...endpoint.body,
        content: redactBodyContent(
          endpoint.body.content,
          endpoint.body.mode === "form-urlencoded" ? "application/x-www-form-urlencoded" : endpoint.body.contentType,
          secretValues
        ).slice(0, 2048),
        formRows: endpoint.body.formRows ? redactKeyValueRows(endpoint.body.formRows, "query", secretValues) : void 0,
        formDataRows: endpoint.body.formDataRows ? endpoint.body.formDataRows.map((r) => ({
          ...r,
          value: r.fieldType === "text" ? isSensitiveBodyKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secretValues) : "",
          base64Data: void 0
        })) : void 0,
        binary: endpoint.body.binary ? {
          fileName: endpoint.body.binary.fileName,
          mimeType: endpoint.body.binary.mimeType,
          sizeBytes: endpoint.body.binary.sizeBytes
        } : void 0,
        graphql: endpoint.body.graphql ? (() => {
          const safe = redactGraphqlBodyConfig(endpoint.body.graphql, secretValues);
          return {
            query: safe.query.slice(0, 2048),
            ...safe.variables ? { variables: safe.variables.slice(0, 2048) } : {},
            ...safe.operationName ? { operationName: safe.operationName.slice(0, 256) } : {}
          };
        })() : void 0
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

// examples/plugins/api-studio/src/worker/http/redirect-loop.ts
async function executeWithRedirects(params) {
  const {
    endpoint,
    outboundBodySummary,
    manualCookieHeader,
    authApiKeyHeaderLower,
    followRedirects,
    maxRedirects,
    useCookieJar,
    blockCloudMetadata,
    secretValues,
    deadlineSignal,
    safeTransport,
    resolveStr
  } = params;
  let currentUrl = params.resolvedUrl;
  let currentOrigin = params.initialOrigin;
  let isInitialOrigin = true;
  let currentMethod = endpoint.method;
  let currentHeaders = { ...params.headers };
  let currentBody = params.bodyPayload;
  let workingJar = params.workingJar;
  let lastOutboundMethod = endpoint.method;
  let lastOutboundUrl = params.resolvedUrl;
  let lastOutboundHeaders = { ...params.headers };
  let lastOutboundBody = outboundBodySummary;
  let hops = 0;
  while (true) {
    lastOutboundMethod = currentMethod;
    lastOutboundUrl = currentUrl;
    lastOutboundHeaders = { ...currentHeaders };
    lastOutboundBody = typeof currentBody === "string" ? currentBody : currentBody ? outboundBodySummary : void 0;
    const res = await safeTransport(currentUrl, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      redirect: "manual",
      signal: deadlineSignal
    });
    if (useCookieJar) {
      const hopSetCookies = extractRawSetCookies(res);
      if (hopSetCookies.length > 0) {
        const parsedHopCookies = parseSetCookiesForUrl(hopSetCookies, currentUrl);
        if (parsedHopCookies.length > 0) {
          workingJar = applySetCookiesToJar(workingJar, parsedHopCookies);
        }
      }
    }
    const meta = {
      lastOutboundMethod,
      lastOutboundUrl,
      lastOutboundHeaders,
      lastOutboundBody,
      workingJar
    };
    if (!followRedirects || !REDIRECT_STATUSES.has(res.status)) {
      return { blocked: false, res, meta };
    }
    const location = res.headers.get("location");
    if (!location) {
      return { blocked: false, res, meta };
    }
    await res.body?.cancel().catch(() => void 0);
    hops += 1;
    if (hops > maxRedirects) {
      throw new Error(`Too many redirects (exceeded ${maxRedirects} hops).`);
    }
    const nextUrlObj = new URL(location, currentUrl);
    if (nextUrlObj.protocol !== "http:" && nextUrlObj.protocol !== "https:") {
      return {
        blocked: true,
        reason: `Blocked unsupported redirect protocol "${nextUrlObj.protocol}".`,
        url: nextUrlObj.toString(),
        meta
      };
    }
    if (blockCloudMetadata) {
      const hopCheck = validateRequestUrlSafety(nextUrlObj.toString(), {
        blockCloudMetadata: true
      });
      if (!hopCheck.allowed || !hopCheck.parsed) {
        return {
          blocked: true,
          reason: hopCheck.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`,
          url: nextUrlObj.toString(),
          meta
        };
      }
    }
    const isSameOrigin = nextUrlObj.origin === currentOrigin;
    if (!isSameOrigin) {
      isInitialOrigin = false;
      currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders, authApiKeyHeaderLower);
      currentOrigin = nextUrlObj.origin;
    }
    if (useCookieJar) {
      const nextJarMatches = matchCookiesForUrl(workingJar, nextUrlObj.toString());
      const ckKey = getManualCookieHeaderKey(currentHeaders);
      if (ckKey) delete currentHeaders[ckKey];
      const nextMerged = buildMergedCookieHeader(
        isInitialOrigin ? {
          jarCookies: nextJarMatches,
          endpointCookies: endpoint.cookies,
          manualCookieHeader,
          resolveValue: resolveStr
        } : { jarCookies: nextJarMatches }
      );
      for (const sv of nextMerged.cookieSecretValues) {
        if (sv && !secretValues.includes(sv)) secretValues.push(sv);
      }
      if (nextMerged.cookieHeader) {
        currentHeaders = { ...currentHeaders, Cookie: nextMerged.cookieHeader };
      }
    }
    if (res.status === 303 || (res.status === 301 || res.status === 302) && currentMethod === "POST") {
      currentMethod = "GET";
      currentBody = void 0;
      const cleanedHeaders = {};
      for (const [k, v] of Object.entries(currentHeaders)) {
        const lower = k.toLowerCase();
        if (lower === "content-type" || lower === "content-length") continue;
        cleanedHeaders[k] = v;
      }
      currentHeaders = cleanedHeaders;
    }
    currentUrl = nextUrlObj.toString();
  }
}

// examples/plugins/api-studio/src/worker/http/response-evaluator.ts
async function evaluateHttpResponse(params) {
  const {
    res,
    endpoint,
    environment,
    secrets,
    schemaRootDoc,
    durationMs,
    timestamp,
    safeResolvedUrl,
    redactedCurl,
    lastOutboundMethod,
    lastOutboundUrl,
    lastOutboundHeaders,
    lastOutboundBody,
    secretValues,
    preProcessorResults,
    onNonSecretExtracted
  } = params;
  const responseHeaders = {};
  res.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });
  const contentType = responseHeaders["content-type"] ?? "";
  const contentDisposition = responseHeaders["content-disposition"] ?? "";
  const isBinary = isBinaryContentType(contentType, contentDisposition);
  const fileName = parseContentDispositionFileName(contentDisposition);
  const bodyCap = isBinary ? MAX_BINARY_RESPONSE_BYTES : MAX_RESPONSE_BYTES;
  const {
    text: rawText,
    bytes: rawBytes,
    sizeBytes,
    truncated
  } = await readBodyCapped(res, bodyCap, isBinary);
  const rawBody = isBinary ? `[Binary response: ${contentType || "application/octet-stream"}, ${sizeBytes} B${truncated ? ", truncated" : ""}]` : rawText;
  const bodyBase64 = isBinary ? rawBytes.toString("base64") : void 0;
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
  const validationTarget = endpoint.validationEnabled === false ? null : resolveTargetResponseSchema(endpoint, res.status);
  const schemaValidation = validationTarget ? hasJson ? {
    ...validateResponseAgainstSchema(parsedJson, validationTarget.schema, schemaRootDoc, {
      strictAdditionalProperties: Boolean(endpoint.settings?.strictAdditionalProperties)
    }),
    ...validationTarget.statusCode ? { statusCode: validationTarget.statusCode } : {}
  } : {
    checked: true,
    valid: false,
    ...validationTarget.statusCode ? { statusCode: validationTarget.statusCode } : {},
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
  const actualRequest = buildRedactedActualRequest({
    method: lastOutboundMethod,
    url: lastOutboundUrl,
    headers: lastOutboundHeaders,
    body: lastOutboundBody,
    secretValues
  });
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
    ...isBinary ? { isBinary: true, bodyBase64 } : {},
    ...fileName ? { fileName } : {},
    assertions,
    extractions: evaluatedExtractions.map((e) => e.result),
    schemaValidation,
    resolvedUrl: safeResolvedUrl,
    redactedCurl,
    actualRequest,
    ...preProcessorResults.length > 0 ? { preProcessorResults } : {},
    timestamp
  };
  return { responseRecord, extractedNonSecrets, extractedSecrets };
}

// examples/plugins/api-studio/src/worker/http/remote-spec-fetcher.ts
var MAX_REMOTE_SPEC_BYTES = 2 * 1024 * 1024;
var MAX_OFFICIAL_HUB_SPEC_BYTES = 25 * 1024 * 1024;
var MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS = 3e4;
var DEFAULT_SPEC_FETCH_TIMEOUT_MS = MAX_RPC_HTTP_TIMEOUT_MS;
async function fetchRemoteSpecSafely(options) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const dnsLookup = options.dnsLookup;
  const blockCloudMetadata = options.blockCloudMetadata !== false;
  const safeTransport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup
  });
  const maxBytes = Math.max(
    1024,
    Math.min(options.maxBytes ?? MAX_REMOTE_SPEC_BYTES, MAX_OFFICIAL_HUB_SPEC_BYTES)
  );
  const timeoutMs = Math.max(
    1e3,
    Math.min(options.timeoutMs ?? DEFAULT_SPEC_FETCH_TIMEOUT_MS, MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS)
  );
  let currentUrl = options.url.trim();
  const initialSafety = validateRequestUrlSafety(currentUrl, { blockCloudMetadata });
  if (!initialSafety.allowed || !initialSafety.parsed) {
    const safeReason = initialSafety.reason ? initialSafety.reason.startsWith("Invalid URL format:") ? `Invalid URL format: ${redactUrl(currentUrl)}` : initialSafety.reason : "Invalid remote spec URL.";
    throw new Error(safeReason);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = null;
    for (let hop = 0; hop <= MAX_SSRF_REDIRECTS; hop += 1) {
      response = await safeTransport(currentUrl, {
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
        await response.body?.cancel().catch(() => void 0);
        throw new Error(`Too many redirects (>${MAX_SSRF_REDIRECTS}) while fetching remote spec.`);
      }
      await response.body?.cancel().catch(() => void 0);
      const nextUrl = new URL(location, currentUrl).toString();
      const hopSafety = validateRequestUrlSafety(nextUrl, { blockCloudMetadata });
      if (!hopSafety.allowed || !hopSafety.parsed) {
        const safeHopReason = hopSafety.reason ? hopSafety.reason.startsWith("Invalid URL format:") ? `Invalid redirect URL format: ${redactUrl(nextUrl)}` : hopSafety.reason : "Blocked SSRF redirect target.";
        throw new Error(safeHopReason);
      }
      currentUrl = nextUrl;
    }
    if (!response) {
      throw new Error("Failed to fetch remote spec: no response received.");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => void 0);
      throw new Error(`Remote spec returned HTTP ${response.status} (${redactUrl(currentUrl)}).`);
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => void 0);
      const limitLabel = maxBytes >= 1024 * 1024 ? `${Math.round(maxBytes / (1024 * 1024))} MB` : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `Remote spec exceeds the ${limitLabel} size safety limit (${redactUrl(currentUrl)}).`
      );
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
function createOfficialHubSpecCache(options) {
  const ttlMs = Math.max(1e3, options?.ttlMs ?? 30 * 60 * 1e3);
  const maxEntries = Math.max(1, options?.maxEntries ?? 4);
  const maxTotalBytes = Math.max(1024, options?.maxTotalBytes ?? 32 * 1024 * 1024);
  const entries = /* @__PURE__ */ new Map();
  let totalBytes = 0;
  const removeEntry = (key) => {
    const existing = entries.get(key);
    if (!existing) return;
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - Math.max(0, existing.sizeBytes));
  };
  return {
    get(templateId, now = Date.now()) {
      const hit = entries.get(templateId);
      if (!hit) return null;
      if (now - hit.fetchedAt > ttlMs) {
        removeEntry(templateId);
        return null;
      }
      entries.delete(templateId);
      entries.set(templateId, hit);
      return hit;
    },
    set(templateId, entry, now = Date.now()) {
      for (const [key, existing] of Array.from(entries.entries())) {
        if (now - existing.fetchedAt > ttlMs) {
          removeEntry(key);
        }
      }
      if (entries.has(templateId)) {
        removeEntry(templateId);
      }
      const entryBytes = Math.max(0, entry.sizeBytes);
      if (entryBytes > maxTotalBytes) {
        return;
      }
      while (entries.size >= maxEntries || entries.size > 0 && totalBytes + entryBytes > maxTotalBytes) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === void 0) break;
        removeEntry(oldestKey);
      }
      entries.set(templateId, {
        ...entry,
        fetchedAt: now
      });
      totalBytes += entryBytes;
    },
    clear() {
      entries.clear();
      totalBytes = 0;
    },
    size() {
      return entries.size;
    }
  };
}

// examples/plugins/api-studio/src/worker/http-executor.ts
async function executeHttpRequest(options) {
  const {
    endpoint,
    collection = null,
    environment,
    secrets,
    blockCloudMetadata = true,
    allowLongTimeout = false,
    fetchImpl = fetch,
    onNonSecretExtracted
  } = options;
  const dnsLookup = options.dnsLookup;
  const safeTransport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup
  });
  const settings = endpoint.settings ?? {};
  const maxAllowedTimeout = allowLongTimeout ? 3e4 : MAX_RPC_HTTP_TIMEOUT_MS;
  const requestedTimeout = typeof settings.timeoutMs === "number" && Number.isFinite(settings.timeoutMs) && settings.timeoutMs > 0 ? settings.timeoutMs : Number(options.timeoutMs) || DEFAULT_HTTP_TIMEOUT_MS;
  const timeoutMs = Math.max(500, Math.min(maxAllowedTimeout, requestedTimeout));
  const followRedirects = settings.followRedirects !== false;
  const maxRedirects = typeof settings.maxRedirects === "number" && Number.isFinite(settings.maxRedirects) ? Math.max(0, Math.min(10, Math.trunc(settings.maxRedirects))) : MAX_SSRF_REDIRECTS;
  const encodePath = settings.encodePath !== false;
  const useCookieJar = settings.useCookieJar !== false;
  const preProcessorDepth = options.preProcessorDepth ?? 0;
  let workingJar = Array.isArray(options.cookieJar) ? [...options.cookieJar] : [];
  const variables = {};
  const secretKeys = new Set(
    Array.isArray(options.extraSecretKeys) ? options.extraSecretKeys.filter((k) => typeof k === "string").map((k) => k.trim()).filter(Boolean) : []
  );
  const secretValues = Array.isArray(options.extraSecretValues) ? options.extraSecretValues.filter((s) => typeof s === "string" && s.length >= 4) : [];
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
  const preResult = await runPreProcessors({
    endpoint,
    collection,
    environment,
    secrets,
    variables,
    secretKeys,
    secretValues,
    workingJar,
    timeoutMs,
    allowLongTimeout,
    blockCloudMetadata,
    preProcessorDepth,
    fetchImpl,
    dnsLookup,
    resolveStr,
    resolveEndpointById: options.resolveEndpointById,
    onNonSecretExtracted,
    executeSubRequest: executeHttpRequest
  });
  const { preProcessorResults, preExtractedNonSecrets, preExtractedSecrets } = preResult;
  workingJar = preResult.workingJar;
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
      ...preProcessorResults.length > 0 ? { preProcessorResults } : {},
      resolvedUrl: safeUrl,
      redactedCurl: buildRedactedCurl(endpoint, safeUrl, secretValues),
      timestamp: timestamp2
    };
    const historyEntry = buildHistoryEntry(endpoint, response, secretValues);
    return {
      response,
      historyEntry,
      extractedNonSecrets: preExtractedNonSecrets,
      extractedSecrets: preExtractedSecrets,
      secretValues,
      updatedCookieJar: workingJar
    };
  };
  const effectivePathParams = syncPathParams(
    endpoint.url,
    endpoint.pathParams,
    endpoint.docMeta?.parameters
  );
  for (const row of effectivePathParams) {
    if (!row.enabled || !row.key.trim()) continue;
    const resolvedVal = resolveStr(row.value);
    if (resolvedVal && isSensitiveQueryKey(row.key)) {
      secretValues.push(resolvedVal);
    }
  }
  let resolvedUrl = applyPathParamsToUrl(
    resolveStr(endpoint.url.trim()),
    effectivePathParams,
    resolveStr,
    encodePath
  );
  const urlCheck = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!urlCheck.allowed || !urlCheck.parsed) {
    return makeBlockedResult(urlCheck.reason || "Invalid or blocked request URL.", resolvedUrl);
  }
  const targetUrl = urlCheck.parsed;
  const effectiveParams = mergeEffectiveKeyValueRows(collection, endpoint, "params");
  for (const row of effectiveParams) {
    if (!row.enabled || !row.key.trim()) continue;
    targetUrl.searchParams.append(resolveStr(row.key.trim()), resolveStr(row.value));
  }
  const headers = {};
  const effectiveHeaders = mergeEffectiveKeyValueRows(collection, endpoint, "headers");
  for (const row of effectiveHeaders) {
    if (!row.enabled || !row.key.trim()) continue;
    headers[row.key.trim()] = resolveStr(row.value);
  }
  const resolvedAuthInfo = resolveEffectiveAuth(collection, endpoint);
  const effectiveAuth = resolvedAuthInfo.auth;
  const authScopeKind = resolvedAuthInfo.source.kind === "folder" || resolvedAuthInfo.source.kind === "collection" ? resolvedAuthInfo.source.kind : "endpoint";
  const authScopeId = resolvedAuthInfo.source.id || endpoint.id;
  const authResult = await resolveAndInjectAuth({
    endpoint,
    effectiveAuth,
    authScopeKind,
    authScopeId,
    headers,
    targetUrl,
    secretValues,
    secrets,
    resolveStr,
    blockCloudMetadata,
    fetchImpl,
    dnsLookup
  });
  if (!authResult.ok) {
    return makeBlockedResult(authResult.error, targetUrl.toString());
  }
  const { authApiKeyHeaderLower } = authResult;
  const effectiveCookies = mergeEffectiveKeyValueRows(collection, endpoint, "cookies");
  const manualCookieKey = getManualCookieHeaderKey(headers);
  const manualCookieHeader = manualCookieKey ? headers[manualCookieKey] : "";
  const jarMatches = useCookieJar ? matchCookiesForUrl(workingJar, targetUrl.toString()) : [];
  const mergedCookies = buildMergedCookieHeader({
    jarCookies: jarMatches,
    endpointCookies: effectiveCookies,
    manualCookieHeader,
    resolveValue: resolveStr
  });
  for (const ckSecret of mergedCookies.cookieSecretValues) {
    if (ckSecret && !secretValues.includes(ckSecret)) {
      secretValues.push(ckSecret);
    }
  }
  if (mergedCookies.cookieHeader) {
    if (manualCookieKey) delete headers[manualCookieKey];
    headers.Cookie = mergedCookies.cookieHeader;
  }
  const bodyResult = buildHttpRequestBody({
    endpoint,
    headers,
    secretValues,
    resolveStr
  });
  if (!bodyResult.ok) {
    return makeBlockedResult(bodyResult.error, targetUrl.toString());
  }
  const { bodyPayload, outboundBodySummary } = bodyResult;
  resolvedUrl = targetUrl.toString();
  const safeResolvedUrl = redactUrl(resolvedUrl, secretValues);
  const redactedCurl = buildRedactedCurl(
    { ...endpoint, headers: effectiveHeaders, params: effectiveParams, auth: effectiveAuth },
    resolvedUrl,
    secretValues
  );
  let lastOutboundMethod = endpoint.method;
  let lastOutboundUrl = resolvedUrl;
  let lastOutboundHeaders = { ...headers };
  let lastOutboundBody = outboundBodySummary;
  const timestamp = (/* @__PURE__ */ new Date()).toISOString();
  const start = Date.now();
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const deadlineSignal = options.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal;
  try {
    const redirectResult = await executeWithRedirects({
      endpoint,
      resolvedUrl,
      initialOrigin: targetUrl.origin,
      headers,
      bodyPayload,
      outboundBodySummary,
      manualCookieHeader: manualCookieHeader ?? "",
      authApiKeyHeaderLower,
      followRedirects,
      maxRedirects,
      useCookieJar,
      blockCloudMetadata,
      workingJar,
      secretValues,
      deadlineSignal,
      safeTransport,
      resolveStr
    });
    lastOutboundMethod = redirectResult.meta.lastOutboundMethod;
    lastOutboundUrl = redirectResult.meta.lastOutboundUrl;
    lastOutboundHeaders = redirectResult.meta.lastOutboundHeaders;
    lastOutboundBody = redirectResult.meta.lastOutboundBody;
    workingJar = redirectResult.meta.workingJar;
    if (redirectResult.blocked) {
      return makeBlockedResult(redirectResult.reason, redirectResult.url);
    }
    const { responseRecord, extractedNonSecrets, extractedSecrets } = await evaluateHttpResponse({
      res: redirectResult.res,
      endpoint,
      environment,
      secrets,
      schemaRootDoc: options.schemaRootDoc,
      durationMs: Math.max(0, Date.now() - start),
      timestamp,
      safeResolvedUrl,
      redactedCurl,
      lastOutboundMethod,
      lastOutboundUrl,
      lastOutboundHeaders,
      lastOutboundBody,
      secretValues,
      preProcessorResults,
      onNonSecretExtracted
    });
    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets: [...preExtractedNonSecrets, ...extractedNonSecrets],
      extractedSecrets: [...preExtractedSecrets, ...extractedSecrets],
      secretValues,
      updatedCookieJar: workingJar
    };
  } catch (err) {
    if (isSsrfBlockedError(err)) {
      return makeBlockedResult(err.message, lastOutboundUrl);
    }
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
      actualRequest: buildRedactedActualRequest({
        method: lastOutboundMethod,
        url: lastOutboundUrl,
        headers: lastOutboundHeaders,
        body: lastOutboundBody,
        secretValues
      }),
      ...preProcessorResults.length > 0 ? { preProcessorResults } : {},
      timestamp
    };
    const historyEntry = buildHistoryEntry(endpoint, responseRecord, secretValues);
    return {
      response: responseRecord,
      historyEntry,
      extractedNonSecrets: preExtractedNonSecrets,
      extractedSecrets: preExtractedSecrets,
      secretValues,
      updatedCookieJar: workingJar
    };
  }
}

// examples/plugins/api-studio/src/worker/mock-server.ts
import http3 from "node:http";

// examples/plugins/api-studio/src/shared/mock-rules.ts
var MAX_MOCK_DELAY_MS = 5e3;
var FIRST_NAMES = [
  "Alex",
  "Jordan",
  "Taylor",
  "Morgan",
  "Casey",
  "Riley",
  "Quinn",
  "Avery",
  "Lin",
  "Wei"
];
var LAST_NAMES = [
  "Chen",
  "Patel",
  "Kim",
  "Garcia",
  "Miller",
  "Smith",
  "Wang",
  "Tanaka",
  "Silva",
  "Brown"
];
var CITIES = [
  "San Francisco",
  "Seattle",
  "New York",
  "Tokyo",
  "London",
  "Singapore",
  "Shanghai",
  "Berlin",
  "Austin",
  "Toronto"
];
var DOMAINS = ["example.com", "acme.test", "demo.invalid", "sample.org"];
function pickOne(arr) {
  const item = arr[Math.floor(Math.random() * arr.length)];
  if (item === void 0) {
    throw new Error("Cannot pick from an empty array.");
  }
  return item;
}
function makeUuidV4() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/gu, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : r & 3 | 8;
    return v.toString(16);
  });
}
function clampMockDelayMs(raw) {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(MAX_MOCK_DELAY_MS, Math.trunc(raw));
}
function expandMockFakerTokens(rawText) {
  if (!rawText || !rawText.includes("{{$")) return rawText;
  return rawText.replace(/\{\{\s*(\$[a-zA-Z0-9_]+)\s*\}\}/gu, (full, token) => {
    switch (token) {
      case "$uuid":
      case "$guid":
        return makeUuidV4();
      case "$timestamp":
        return String(Math.floor(Date.now() / 1e3));
      case "$isoTimestamp":
        return (/* @__PURE__ */ new Date()).toISOString();
      case "$randomInt":
        return String(Math.floor(Math.random() * 1e4));
      case "$randomBoolean":
        return Math.random() >= 0.5 ? "true" : "false";
      case "$randomName":
        return `${pickOne(FIRST_NAMES)} ${pickOne(LAST_NAMES)}`;
      case "$randomEmail": {
        const first = pickOne(FIRST_NAMES).toLowerCase();
        const num = Math.floor(Math.random() * 900) + 100;
        return `${first}${num}@${pickOne(DOMAINS)}`;
      }
      case "$randomUrl":
        return `https://${pickOne(DOMAINS)}/items/${Math.floor(Math.random() * 9e3) + 1e3}`;
      case "$randomCity":
        return pickOne(CITIES);
      case "$randomPhone":
        return `+1-555-${String(Math.floor(Math.random() * 900) + 100)}-${String(Math.floor(Math.random() * 9e3) + 1e3)}`;
      default:
        return full;
    }
  });
}
function getNestedJsonValue(obj, dotPath) {
  if (!obj || typeof obj !== "object") return void 0;
  const parts = dotPath.split(".").map((p) => p.trim()).filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (part === "__proto__" || part === "constructor" || part === "prototype") return void 0;
    if (cur === null || cur === void 0 || typeof cur !== "object") return void 0;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return void 0;
    cur = cur[part];
  }
  return cur;
}
function evaluateMockCondition(cond, ctx) {
  const key = cond.key.trim();
  if (!key) return true;
  let actual;
  let exists = false;
  if (cond.location === "query") {
    exists = ctx.query.has(key);
    actual = exists ? ctx.query.get(key) ?? "" : void 0;
  } else if (cond.location === "header") {
    const lower = key.toLowerCase();
    const raw = ctx.headers[lower];
    if (raw !== void 0) {
      exists = true;
      actual = Array.isArray(raw) ? raw.join(", ") : String(raw);
    }
  } else if (cond.location === "body") {
    const val = getNestedJsonValue(ctx.parsedBody, key);
    if (val !== void 0) {
      exists = true;
      actual = typeof val === "string" ? val : JSON.stringify(val);
    }
  }
  if (cond.operator === "exists") return exists;
  if (!exists || actual === void 0) return false;
  if (cond.operator === "contains") {
    return actual.includes(cond.value);
  }
  return actual === cond.value;
}
function matchMockExpectationRule(rules, ctx) {
  if (!rules || rules.length === 0) return null;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const conds = rule.conditions ?? [];
    if (conds.every((c) => evaluateMockCondition(c, ctx))) {
      return rule;
    }
  }
  return null;
}
function sanitizeMockHeaderPair(key, value) {
  const cleanKey = key.trim();
  if (!cleanKey || !/^[a-zA-Z0-9-]+$/u.test(cleanKey)) return null;
  const cleanVal = value.replace(/[\r\n]/gu, " ").replace(/[^\x20-\x7E]/gu, "").trim();
  return [cleanKey, cleanVal];
}

// examples/plugins/api-studio/src/worker/mock-server.ts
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
function compileMockRoutes(collections) {
  const routes = [];
  for (const col of collections) {
    const schemaRootDoc = buildSchemaRootDoc(col.schemas);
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
        endpoint: ep,
        schemaRootDoc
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
    const enabledMockRules = (ep.mockRules ?? []).filter((r) => r.enabled);
    const needsBodyForRule = enabledMockRules.some(
      (r) => (r.conditions ?? []).some((c) => c.location === "body")
    );
    const needsBodyForSchema = Boolean(ep.requestSchema && method !== "GET" && method !== "HEAD");
    let rawBody = "";
    let parsedBody = void 0;
    let bodyJsonInvalid = false;
    if ((needsBodyForRule || needsBodyForSchema) && method !== "GET" && method !== "HEAD") {
      rawBody = await readIncomingBody(req);
      if (rawBody.trim()) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          bodyJsonInvalid = true;
        }
      }
    }
    const matchedRule = matchMockExpectationRule(enabledMockRules, {
      query: reqUrl.searchParams,
      headers: req.headers,
      parsedBody
    });
    if (matchedRule) {
      const delayMs = clampMockDelayMs(matchedRule.delayMs);
      if (delayMs > 0) {
        await new Promise((resolve) => {
          setTimeout(resolve, delayMs);
        });
      }
      const statusCode = Number.isInteger(matchedRule.statusCode) && matchedRule.statusCode >= 100 && matchedRule.statusCode <= 599 ? matchedRule.statusCode : 200;
      const customHeaders = {
        "Access-Control-Allow-Origin": "*",
        "X-API-Studio-Mock": "1"
      };
      const rawRuleLabel = (matchedRule.name || matchedRule.id).trim();
      let asciiRuleLabel = matchedRule.id;
      if (/^[\x20-\x7E]+$/u.test(rawRuleLabel)) {
        asciiRuleLabel = rawRuleLabel;
      } else {
        try {
          asciiRuleLabel = encodeURIComponent(rawRuleLabel);
        } catch {
          asciiRuleLabel = matchedRule.id;
        }
      }
      const ruleNameHeader = sanitizeMockHeaderPair(
        "X-API-Studio-Mock-Rule",
        asciiRuleLabel || matchedRule.id
      );
      if (ruleNameHeader) {
        customHeaders[ruleNameHeader[0]] = ruleNameHeader[1];
      }
      let hasContentType = false;
      for (const h of matchedRule.headers ?? []) {
        if (!h.enabled || !h.key.trim()) continue;
        const pair = sanitizeMockHeaderPair(h.key, expandMockFakerTokens(h.value));
        if (!pair) continue;
        const lowerKey = pair[0].toLowerCase();
        if (lowerKey === "access-control-allow-origin" || lowerKey.startsWith("x-api-studio-mock") || lowerKey === "content-length" || lowerKey === "transfer-encoding") {
          continue;
        }
        if (lowerKey === "content-type") hasContentType = true;
        customHeaders[pair[0]] = pair[1];
      }
      if (!hasContentType) {
        customHeaders["Content-Type"] = "application/json; charset=utf-8";
      }
      const bodyText = expandMockFakerTokens(matchedRule.body ?? "");
      res.writeHead(statusCode, customHeaders);
      res.end(bodyText);
      return;
    }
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
    if (needsBodyForSchema && ep.requestSchema) {
      if (bodyJsonInvalid) {
        sendJson(res, 400, {
          error: "MOCK_INVALID_JSON",
          message: "Request body must be valid JSON."
        });
        return;
      }
      const resolvedReqSchema = resolveSchemaRef(ep.requestSchema, matched.schemaRootDoc) ?? ep.requestSchema;
      const requiredFields = Array.isArray(resolvedReqSchema.required) ? resolvedReqSchema.required.filter((f) => typeof f === "string") : [];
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
    const mockPayload = ep.responseSchema ? generateExampleFromSchema(ep.responseSchema, matched.schemaRootDoc) : {
      mock: true,
      endpoint: ep.name,
      method: ep.method,
      path: pathname,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    sendJson(res, method === "POST" ? 201 : 200, mockPayload);
  }
  return {
    async start(collections, port = 0) {
      if (server) {
        routes = compileMockRoutes(collections);
        state = { ...state, routeCount: routes.length };
        emit();
        return { ...state };
      }
      routes = compileMockRoutes(collections);
      const nextServer = http3.createServer((req, res) => {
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
    updateRoutes(collections) {
      routes = compileMockRoutes(collections);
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

// examples/plugins/api-studio/src/worker/sse-client.ts
import { lookup as dnsLookupDefault3 } from "node:dns/promises";
import http4 from "node:http";
import https2 from "node:https";

// examples/plugins/api-studio/src/shared/sse.ts
var RAW_JSON_SENSITIVE_PAIR_RE2 = /("(?:[^"\\]*(?:password|passwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?secret|authorization|cookie|credential)[^"\\]*)"\s*:\s*")((?:\\.|[^"\\])*)("|$)/giu;
function redactSseText(text, secretValues = []) {
  if (!text) return text;
  let out = redactSecretsInString(text, secretValues);
  out = out.replace(
    RAW_JSON_SENSITIVE_PAIR_RE2,
    (_m, prefix, val, suffix) => {
      const trimmed = val.trim();
      if (!trimmed || /^\{\{[^}]+\}\}$/u.test(trimmed) || trimmed === REDACTED_VALUE) {
        return `${prefix}${val}${suffix}`;
      }
      return `${prefix}${REDACTED_VALUE}${suffix || '"'}`;
    }
  );
  return out;
}
function createSseParser(maxEventChars = MAX_SSE_EVENT_CHARS) {
  let buffer = "";
  let firstChunk = true;
  let eventName = "";
  let dataLines = [];
  let dataCharCount = 0;
  let rawDataBytes = 0;
  let dataTruncated = false;
  let lastEventId;
  let currentEventId;
  let retryMs;
  let hasField = false;
  const dispatchIfReady = (out) => {
    if (!hasField && dataLines.length === 0) {
      eventName = "";
      currentEventId = void 0;
      retryMs = void 0;
      return;
    }
    if (dataLines.length === 0) {
      eventName = "";
      currentEventId = void 0;
      retryMs = void 0;
      hasField = false;
      return;
    }
    const joined = dataLines.join("\n");
    const sizeBytes = rawDataBytes;
    let finalData = joined;
    let truncated = dataTruncated;
    if (finalData.length > maxEventChars) {
      finalData = `${finalData.slice(0, maxEventChars)}
\u2026 [truncated]`;
      truncated = true;
    } else if (dataTruncated && !finalData.endsWith("\u2026 [truncated]")) {
      finalData = `${finalData}
\u2026 [truncated]`;
    }
    out.push({
      event: eventName || "message",
      data: finalData,
      ...currentEventId !== void 0 ? { eventId: currentEventId } : lastEventId !== void 0 ? { eventId: lastEventId } : {},
      ...retryMs !== void 0 ? { retryMs } : {},
      sizeBytes,
      ...truncated ? { truncated: true } : {}
    });
    eventName = "";
    dataLines = [];
    dataCharCount = 0;
    rawDataBytes = 0;
    dataTruncated = false;
    currentEventId = void 0;
    retryMs = void 0;
    hasField = false;
  };
  const processLine = (line, out) => {
    if (line === "") {
      dispatchIfReady(out);
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
    const colonIdx = line.indexOf(":");
    let field;
    let value;
    if (colonIdx === -1) {
      field = line;
      value = "";
    } else {
      field = line.slice(0, colonIdx);
      value = line.slice(colonIdx + 1);
      if (value.startsWith(" ")) {
        value = value.slice(1);
      }
    }
    hasField = true;
    if (field === "event") {
      eventName = value;
    } else if (field === "data") {
      rawDataBytes += (dataLines.length > 0 ? 1 : 0) + new TextEncoder().encode(value).byteLength;
      if (dataCharCount < maxEventChars) {
        const remaining = maxEventChars - dataCharCount;
        if (value.length > remaining) {
          dataLines.push(value.slice(0, remaining));
          dataCharCount = maxEventChars;
          dataTruncated = true;
        } else {
          dataLines.push(value);
          dataCharCount += value.length + 1;
        }
      } else {
        dataTruncated = true;
      }
    } else if (field === "id") {
      if (!value.includes("\0")) {
        lastEventId = value;
        currentEventId = value;
      }
    } else if (field === "retry") {
      if (/^\d+$/u.test(value)) {
        const parsed = Number.parseInt(value, 10);
        if (Number.isSafeInteger(parsed) && parsed >= 0) {
          retryMs = parsed;
        }
      }
    }
  };
  return {
    feed(chunk) {
      if (!chunk) return [];
      let text = chunk;
      if (firstChunk) {
        firstChunk = false;
        if (text.startsWith("\uFEFF")) {
          text = text.slice(1);
        }
      }
      buffer += text;
      const out = [];
      let lineStart = 0;
      for (let i = 0; i < buffer.length; i += 1) {
        const ch = buffer[i];
        if (ch === "\r") {
          if (i + 1 === buffer.length) {
            break;
          }
          const line = buffer.slice(lineStart, i);
          processLine(line, out);
          if (buffer[i + 1] === "\n") {
            i += 1;
          }
          lineStart = i + 1;
        } else if (ch === "\n") {
          const line = buffer.slice(lineStart, i);
          processLine(line, out);
          lineStart = i + 1;
        }
      }
      buffer = buffer.slice(lineStart);
      return out;
    },
    flush() {
      const out = [];
      if (buffer.length > 0) {
        const trailing = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
        buffer = "";
        if (trailing.length > 0) {
          processLine(trailing, out);
        }
      }
      dispatchIfReady(out);
      return out;
    }
  };
}
function extractLlmStreamDelta(data, eventName) {
  const trimmed = data.trim();
  if (!trimmed) return {};
  if (trimmed === "[DONE]") return { done: true };
  if (!trimmed.startsWith("{")) return {};
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const obj = parsed;
  let text = "";
  let reasoning = "";
  let done = false;
  if (Array.isArray(obj.choices)) {
    for (const choice of obj.choices) {
      if (!choice || typeof choice !== "object") continue;
      const c = choice;
      const delta = c.delta;
      if (delta && typeof delta === "object") {
        if (typeof delta.content === "string") text += delta.content;
        if (typeof delta.reasoning_content === "string") reasoning += delta.reasoning_content;
        if (typeof delta.reasoning === "string") reasoning += delta.reasoning;
      }
      if (typeof c.finish_reason === "string" && c.finish_reason.length > 0) {
        done = true;
      }
    }
  }
  const typeField = typeof obj.type === "string" ? obj.type : eventName ?? "";
  if (typeField === "response.output_text.delta" && typeof obj.delta === "string") {
    text += obj.delta;
  } else if ((typeField === "response.reasoning_summary_text.delta" || typeField === "response.reasoning_text.delta") && typeof obj.delta === "string") {
    reasoning += obj.delta;
  } else if (typeField === "response.completed") {
    done = true;
  }
  if (typeField === "content_block_delta" && obj.delta && typeof obj.delta === "object") {
    const delta = obj.delta;
    if (delta.type === "text_delta" && typeof delta.text === "string") {
      text += delta.text;
    } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
      reasoning += delta.thinking;
    } else if (typeof delta.text === "string") {
      text += delta.text;
    }
  } else if (typeField === "message_stop") {
    done = true;
  }
  if (Array.isArray(obj.candidates)) {
    for (const cand of obj.candidates) {
      if (!cand || typeof cand !== "object") continue;
      const c = cand;
      const content = c.content;
      if (content && Array.isArray(content.parts)) {
        for (const part of content.parts) {
          if (!part || typeof part !== "object") continue;
          const p = part;
          if (typeof p.text === "string") {
            if (p.thought === true) {
              reasoning += p.text;
            } else {
              text += p.text;
            }
          }
        }
      }
      if (typeof c.finishReason === "string" && c.finishReason.length > 0) {
        done = true;
      }
    }
  }
  return {
    ...text ? { text } : {},
    ...reasoning ? { reasoning } : {},
    ...done ? { done: true } : {}
  };
}

// examples/plugins/api-studio/src/worker/sse/transport.ts
import { lookup as dnsLookupDefault2 } from "node:dns/promises";
var SSE_CONNECT_TIMEOUT_MS = 12e3;
var SSE_MAX_REDIRECTS = 5;
var SSE_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
function createInitialSseState() {
  return {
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
  };
}
function buildSafeLookup2(blockCloudMetadata, customDnsLookup) {
  return ((hostname, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    const opts = typeof options === "object" && options !== null ? options : typeof options === "number" ? { family: options } : {};
    if (!cb) return;
    const lookupImpl = customDnsLookup ?? (async (host, o) => {
      const raw = await dnsLookupDefault2(host, o);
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
      cb(err);
    });
  });
}
function collectUrlSecrets(rawUrl, out) {
  try {
    const u = new URL(rawUrl);
    if (u.password && !/^\{\{[^}]+\}\}$/u.test(u.password.trim())) {
      out.push(u.password);
    }
    for (const [k, v] of u.searchParams.entries()) {
      const trimmed = v.trim();
      if (isSensitiveQueryKey(k) && trimmed.length >= 4 && !/^\{\{[^}]+\}\}$/u.test(trimmed)) {
        out.push(trimmed);
      }
    }
    if (u.hash && u.hash.length > 1) {
      const frag = u.hash.slice(1);
      if (frag.includes("=")) {
        const fp = new URLSearchParams(frag);
        for (const [k, v] of fp.entries()) {
          const trimmed = v.trim();
          if (isSensitiveQueryKey(k) && trimmed.length >= 4 && !/^\{\{[^}]+\}\}$/u.test(trimmed)) {
            out.push(trimmed);
          }
        }
      }
    }
  } catch {
  }
}
function flattenResponseHeaders(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === void 0) continue;
    out[k] = Array.isArray(v) ? v.join(", ") : v;
  }
  return out;
}
function appendCapped(current, delta, maxChars) {
  if (!delta) return { value: current, truncated: false };
  if (current.length >= maxChars) return { value: current, truncated: true };
  const remaining = maxChars - current.length;
  if (delta.length > remaining) {
    return { value: current + delta.slice(0, remaining), truncated: true };
  }
  return { value: current + delta, truncated: false };
}
async function resolveSseEnvVars(env, secrets) {
  const vars = {};
  const secretValues = [];
  if (!env) return { vars, secretValues };
  const hasExplicitBaseUrlRow = env.variables.some((v) => v.enabled && v.key.trim() === "baseUrl");
  if (env.baseUrl?.trim() && !hasExplicitBaseUrlRow) {
    vars.baseUrl = env.baseUrl.trim();
  }
  for (const v of env.variables) {
    if (!v.enabled) continue;
    const key = v.key.trim();
    if (!key) continue;
    if (v.secret) {
      const stored = await secrets.getEnvSecret(env.id, key);
      const val = stored ?? v.value;
      vars[key] = val;
      if (val) secretValues.push(val);
    } else {
      vars[key] = v.value;
    }
  }
  return { vars, secretValues };
}

// examples/plugins/api-studio/src/worker/sse/request-builder.ts
function buildSseRequestSpec(params) {
  const { options, method, rawUrl, blockCloudMetadata, vars, secretValues, startedAt } = params;
  let resolvedUrl = resolveTemplateString(rawUrl, { variables: vars }).trim();
  if (!resolvedUrl) {
    return {
      ok: false,
      errorState: {
        ...createInitialSseState(),
        status: "error",
        method,
        lastError: "SSE URL is required."
      }
    };
  }
  const queryEntries = [];
  for (const p of options.params ?? []) {
    if (!p.enabled || !p.key.trim()) continue;
    const k = resolveTemplateString(p.key.trim(), { variables: vars });
    const v = resolveTemplateString(p.value, { variables: vars });
    queryEntries.push([k, v]);
    if (isSensitiveQueryKey(k) && v.trim().length >= 4) {
      secretValues.push(v.trim());
    }
  }
  const headersRecord = {};
  const deleteHeaderCI = (rec, target) => {
    const lower = target.toLowerCase();
    for (const k of Object.keys(rec)) {
      if (k.toLowerCase() === lower) delete rec[k];
    }
  };
  for (const h of options.headers ?? []) {
    if (!h.enabled || !h.key.trim()) continue;
    const key = resolveTemplateString(h.key.trim(), { variables: vars });
    const val = resolveTemplateString(h.value, { variables: vars });
    deleteHeaderCI(headersRecord, key);
    headersRecord[key] = val;
    if (isSensitiveHeaderName(key) && val.trim().length >= 4) {
      const trimmedVal = val.trim();
      secretValues.push(trimmedVal);
      const schemeMatch = /^(?:Bearer|Basic)\s+(.+)$/iu.exec(trimmedVal);
      if (schemeMatch && schemeMatch[1] && schemeMatch[1].trim().length >= 4) {
        secretValues.push(schemeMatch[1].trim());
      }
    }
  }
  const auth = options.auth;
  let authApiKeyHeaderLower = null;
  if (auth && auth.type === "bearer" && auth.token) {
    const tok = resolveTemplateString(auth.token, { variables: vars });
    if (tok) {
      deleteHeaderCI(headersRecord, "Authorization");
      headersRecord["Authorization"] = `Bearer ${tok}`;
      secretValues.push(tok);
    }
  } else if (auth && auth.type === "basic" && (auth.username || auth.password)) {
    const u = resolveTemplateString(auth.username, { variables: vars });
    const p = resolveTemplateString(auth.password, { variables: vars });
    const encoded = Buffer.from(`${u}:${p}`, "utf8").toString("base64");
    deleteHeaderCI(headersRecord, "Authorization");
    headersRecord["Authorization"] = `Basic ${encoded}`;
    if (p) secretValues.push(p);
    secretValues.push(encoded);
  } else if (auth && auth.type === "apikey" && auth.key && auth.value) {
    const k = resolveTemplateString(auth.key, { variables: vars });
    const v = resolveTemplateString(auth.value, { variables: vars });
    if (v) secretValues.push(v);
    if (auth.in === "query") {
      queryEntries.push([k, v]);
    } else {
      deleteHeaderCI(headersRecord, k);
      headersRecord[k] = v;
      authApiKeyHeaderLower = k.toLowerCase();
    }
  }
  if (queryEntries.length > 0) {
    try {
      const parsedForQuery = new URL(resolvedUrl);
      for (const [k, v] of queryEntries) {
        parsedForQuery.searchParams.append(k, v);
      }
      resolvedUrl = parsedForQuery.toString();
    } catch {
    }
  }
  collectUrlSecrets(resolvedUrl, secretValues);
  let requestBodyBuf;
  const bodyCfg = options.body;
  const hasBody = method !== "GET" && method !== "HEAD" && bodyCfg && bodyCfg.mode !== "none";
  if (hasBody && bodyCfg) {
    if (bodyCfg.mode === "graphql") {
      const gqlRes = buildGraphqlRequestPayload(
        bodyCfg.graphql,
        bodyCfg.content,
        (s) => resolveTemplateString(s, { variables: vars })
      );
      if (!gqlRes.ok) {
        return {
          ok: false,
          errorState: {
            ...createInitialSseState(),
            status: "error",
            method,
            url: redactUrl(rawUrl, secretValues),
            redactedUrl: redactUrl(resolvedUrl, secretValues),
            lastError: redactSecretsInString(
              gqlRes.error ?? "Invalid GraphQL payload.",
              secretValues
            )
          }
        };
      }
      for (const s of extractGraphqlVariableSecrets(bodyCfg.graphql?.variables ?? "")) {
        secretValues.push(s);
      }
      requestBodyBuf = Buffer.from(gqlRes.json ?? "", "utf8");
      if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === "content-type")) {
        headersRecord["Content-Type"] = "application/json";
      }
    } else if (bodyCfg.mode === "form-urlencoded") {
      const form = new URLSearchParams();
      for (const row of bodyCfg.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        const k = resolveTemplateString(row.key.trim(), { variables: vars });
        const v = resolveTemplateString(row.value, { variables: vars });
        form.append(k, v);
        if (isSensitiveQueryKey(k) && v.trim().length >= 4) {
          secretValues.push(v.trim());
        }
      }
      requestBodyBuf = Buffer.from(form.toString(), "utf8");
      if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === "content-type")) {
        headersRecord["Content-Type"] = "application/x-www-form-urlencoded";
      }
    } else {
      const resolvedBody = resolveTemplateString(bodyCfg.content ?? "", { variables: vars });
      if (resolvedBody) {
        requestBodyBuf = Buffer.from(resolvedBody, "utf8");
        if (bodyCfg.mode === "json" && !Object.keys(headersRecord).some((k) => k.toLowerCase() === "content-type")) {
          headersRecord["Content-Type"] = "application/json";
        }
      }
    }
  }
  if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === "accept")) {
    headersRecord["Accept"] = "text/event-stream";
  }
  if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === "cache-control")) {
    headersRecord["Cache-Control"] = "no-cache";
  }
  if (requestBodyBuf && !Object.keys(headersRecord).some((k) => k.toLowerCase() === "content-length")) {
    headersRecord["Content-Length"] = String(requestBodyBuf.byteLength);
  }
  const safeUrl = redactUrl(resolvedUrl, secretValues);
  const safety = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!safety.allowed || !safety.parsed) {
    return {
      ok: false,
      errorState: {
        ...createInitialSseState(),
        status: "error",
        method,
        url: redactUrl(rawUrl, secretValues),
        redactedUrl: safeUrl,
        startedAt,
        lastError: redactSecretsInString(safety.reason ?? "Blocked SSE target URL.", secretValues)
      }
    };
  }
  return {
    ok: true,
    parsedUrl: safety.parsed,
    safeUrl,
    headersRecord,
    requestBodyBuf,
    authApiKeyHeaderLower
  };
}

// examples/plugins/api-studio/src/worker/sse/stream-parser.ts
import { randomUUID as randomUUID3 } from "node:crypto";
function attachSseStreamHandlers(params) {
  const {
    res,
    startedMs,
    isStale,
    isDisposed,
    getState,
    setState,
    getActiveSecrets,
    destroyTransport,
    emitState,
    onEvent
  } = params;
  const parser = createSseParser(MAX_SSE_EVENT_CHARS);
  const decoder = new TextDecoder("utf-8");
  const emitParsedEvents = (events) => {
    for (const parsed of events) {
      if (isStale()) return;
      const currentState = getState();
      const activeSecrets = getActiveSecrets();
      const seq = currentState.eventCount + 1;
      const nowMs = Date.now();
      const elapsedMs = nowMs - startedMs;
      const ttftMs = currentState.ttftMs === void 0 ? elapsedMs : currentState.ttftMs;
      const safeData = redactSseText(parsed.data, activeSecrets);
      const safeEventName = redactSecretsInString(parsed.event, activeSecrets);
      const safeEventId = parsed.eventId !== void 0 ? redactSecretsInString(parsed.eventId, activeSecrets) : void 0;
      const llm = extractLlmStreamDelta(safeData, safeEventName);
      let aggregatedText = currentState.aggregatedText;
      let aggregatedReasoning = currentState.aggregatedReasoning;
      let aggregatedTruncated = Boolean(currentState.aggregatedTruncated);
      if (llm.text) {
        const nextText = appendCapped(aggregatedText, llm.text, MAX_SSE_AGGREGATED_CHARS);
        aggregatedText = nextText.value;
        if (nextText.truncated) aggregatedTruncated = true;
      }
      if (llm.reasoning) {
        const nextReason = appendCapped(
          aggregatedReasoning,
          llm.reasoning,
          MAX_SSE_AGGREGATED_CHARS
        );
        aggregatedReasoning = nextReason.value;
        if (nextReason.truncated) aggregatedTruncated = true;
      }
      const record = {
        id: randomUUID3(),
        seq,
        event: safeEventName,
        ...safeEventId !== void 0 ? { eventId: safeEventId } : {},
        ...parsed.retryMs !== void 0 ? { retryMs: parsed.retryMs } : {},
        data: safeData,
        sizeBytes: parsed.sizeBytes,
        ...parsed.truncated ? { truncated: true } : {},
        timestamp: new Date(nowMs).toISOString(),
        elapsedMs,
        ...llm.text ? { llmDelta: llm.text } : {},
        ...llm.reasoning ? { llmReasoningDelta: llm.reasoning } : {}
      };
      let nextEvents = [...currentState.events, record];
      let dropped = currentState.droppedEvents;
      if (nextEvents.length > MAX_SSE_EVENTS) {
        dropped += nextEvents.length - MAX_SSE_EVENTS;
        nextEvents = nextEvents.slice(nextEvents.length - MAX_SSE_EVENTS);
      }
      const nextState = {
        ...currentState,
        ttftMs,
        durationMs: elapsedMs,
        eventCount: seq,
        droppedEvents: dropped,
        aggregatedText,
        aggregatedReasoning,
        ...aggregatedTruncated ? { aggregatedTruncated: true } : {},
        events: nextEvents
      };
      setState(nextState);
      if (!isDisposed()) {
        onEvent({
          type: "event",
          event: record,
          stats: {
            ttftMs: nextState.ttftMs,
            durationMs: elapsedMs,
            totalBytes: nextState.totalBytes,
            eventCount: nextState.eventCount,
            droppedEvents: nextState.droppedEvents,
            ...nextState.aggregatedTruncated ? { aggregatedTruncated: true } : {}
          }
        });
      }
    }
  };
  res.on("data", (chunk) => {
    if (isStale()) return;
    const currentState = getState();
    const chunkBytes = chunk.byteLength;
    currentState.totalBytes += chunkBytes;
    if (currentState.ttftMs === void 0 && chunkBytes > 0) {
      currentState.ttftMs = Date.now() - startedMs;
    }
    if (currentState.totalBytes > SSE_MAX_TOTAL_BYTES) {
      destroyTransport();
      setState({
        ...currentState,
        status: "stopped",
        completedAt: (/* @__PURE__ */ new Date()).toISOString(),
        durationMs: Date.now() - startedMs,
        lastError: `SSE stream reached safety cap (${Math.round(SSE_MAX_TOTAL_BYTES / (1024 * 1024))} MiB) and was stopped automatically.`
      });
      emitState();
      return;
    }
    const textChunk = decoder.decode(chunk, { stream: true });
    const events = parser.feed(textChunk);
    if (events.length > 0) {
      emitParsedEvents(events);
    }
  });
  res.on("end", () => {
    if (isStale()) return;
    const trailing = decoder.decode();
    if (trailing) {
      const evs = parser.feed(trailing);
      if (evs.length > 0) emitParsedEvents(evs);
    }
    const flushed = parser.flush();
    if (flushed.length > 0) emitParsedEvents(flushed);
    destroyTransport();
    setState({
      ...getState(),
      status: "completed",
      completedAt: (/* @__PURE__ */ new Date()).toISOString(),
      durationMs: Date.now() - startedMs
    });
    emitState();
  });
  res.on("error", (err) => {
    if (isStale()) return;
    destroyTransport();
    setState({
      ...getState(),
      status: "error",
      completedAt: (/* @__PURE__ */ new Date()).toISOString(),
      durationMs: Date.now() - startedMs,
      lastError: redactSecretsInString(
        err.message || "SSE stream interrupted.",
        getActiveSecrets()
      )
    });
    emitState();
  });
  res.on("close", () => {
    if (isStale()) return;
    if (getState().status === "streaming" && !res.complete) {
      destroyTransport();
      setState({
        ...getState(),
        status: "error",
        completedAt: (/* @__PURE__ */ new Date()).toISOString(),
        durationMs: Date.now() - startedMs,
        lastError: "SSE connection closed prematurely before stream ended."
      });
      emitState();
    }
  });
}

// examples/plugins/api-studio/src/worker/sse-client.ts
function createSseClientManager(onEvent) {
  let activeReq = null;
  let activeRes = null;
  let connSeq = 0;
  let activeSecrets = [];
  let disposed = false;
  let state = createInitialSseState();
  const snapshot = () => ({
    ...state,
    ...state.responseHeaders ? { responseHeaders: { ...state.responseHeaders } } : {},
    events: [...state.events]
  });
  const emitState = () => {
    if (disposed) return;
    onEvent({ type: "state", state: snapshot() });
  };
  const destroyTransport = () => {
    const req = activeReq;
    const res = activeRes;
    activeReq = null;
    activeRes = null;
    if (res) {
      res.removeAllListeners();
      try {
        res.destroy();
      } catch {
      }
    }
    if (req) {
      req.removeAllListeners();
      try {
        req.destroy();
      } catch {
      }
    }
  };
  return {
    getState() {
      return snapshot();
    },
    async connect(options) {
      const mySeq = ++connSeq;
      destroyTransport();
      const method = options.method ?? "GET";
      const rawUrl = options.url.trim();
      const blockCloudMetadata = options.blockCloudMetadata !== false;
      const { vars, secretValues } = await resolveSseEnvVars(options.environment, options.secrets);
      if (mySeq !== connSeq || disposed) {
        return snapshot();
      }
      const startedMs = Date.now();
      const startedAt = new Date(startedMs).toISOString();
      const reqSpec = buildSseRequestSpec({
        options,
        method,
        rawUrl,
        blockCloudMetadata,
        vars,
        secretValues,
        startedAt
      });
      if (!reqSpec.ok) {
        state = reqSpec.errorState;
        emitState();
        return snapshot();
      }
      const { parsedUrl, safeUrl, headersRecord, requestBodyBuf, authApiKeyHeaderLower } = reqSpec;
      const lookupImpl = options.dnsLookup ?? (async (host, o) => {
        const raw = await dnsLookupDefault3(host, o);
        return Array.isArray(raw) ? raw : [raw];
      });
      const verifyTargetHost = async (targetUrl) => {
        if (!blockCloudMetadata) return null;
        if (isIpLiteralHost(targetUrl.hostname)) return null;
        try {
          const records = await lookupImpl(targetUrl.hostname, { all: true });
          for (const rec of records) {
            if (isBlockedIpAddress(rec.address)) {
              return `Blocked SSRF target "${targetUrl.hostname}" (resolved to restricted IP ${rec.address}).`;
            }
          }
          return null;
        } catch (err) {
          return `DNS lookup failed for "${targetUrl.hostname}": ${err instanceof Error ? err.message : String(err)}`;
        }
      };
      const initialDnsError = await verifyTargetHost(parsedUrl);
      if (mySeq !== connSeq || disposed) {
        return snapshot();
      }
      if (initialDnsError) {
        state = {
          ...createInitialSseState(),
          status: "error",
          method,
          url: redactUrl(rawUrl, secretValues),
          redactedUrl: safeUrl,
          startedAt,
          lastError: redactSecretsInString(initialDnsError, secretValues)
        };
        emitState();
        return snapshot();
      }
      activeSecrets = secretValues;
      state = {
        ...createInitialSseState(),
        status: "connecting",
        method,
        url: redactUrl(rawUrl, activeSecrets),
        redactedUrl: safeUrl,
        startedAt
      };
      emitState();
      const safeLookup = buildSafeLookup2(blockCloudMetadata, options.dnsLookup);
      const openHop = async (targetUrl, hopMethod, hopHeaders, hopBody, redirectCount) => {
        if (mySeq !== connSeq || disposed) return snapshot();
        return new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve(snapshot());
            }
          };
          const transport = targetUrl.protocol === "https:" ? https2 : http4;
          const req = transport.request(
            targetUrl,
            {
              method: hopMethod,
              headers: hopHeaders,
              lookup: safeLookup,
              timeout: SSE_CONNECT_TIMEOUT_MS
            },
            (res) => {
              if (mySeq !== connSeq || disposed) {
                res.destroy();
                finish();
                return;
              }
              activeRes = res;
              const statusCode = res.statusCode ?? 0;
              const statusMessage = res.statusMessage ?? "";
              const locationHeader = res.headers.location;
              if (statusCode >= 300 && statusCode < 400 && typeof locationHeader === "string" && locationHeader.trim()) {
                res.resume();
                if (redirectCount >= SSE_MAX_REDIRECTS) {
                  destroyTransport();
                  state = {
                    ...state,
                    status: "error",
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    completedAt: (/* @__PURE__ */ new Date()).toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: `Too many redirects (exceeded ${SSE_MAX_REDIRECTS} hops).`
                  };
                  emitState();
                  finish();
                  return;
                }
                let nextUrl;
                try {
                  nextUrl = new URL(locationHeader, targetUrl);
                } catch {
                  destroyTransport();
                  state = {
                    ...state,
                    status: "error",
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    completedAt: (/* @__PURE__ */ new Date()).toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: `Invalid redirect URL: ${redactUrl(locationHeader, activeSecrets)}`
                  };
                  emitState();
                  finish();
                  return;
                }
                collectUrlSecrets(nextUrl.toString(), activeSecrets);
                const hopSafety = validateRequestUrlSafety(nextUrl.toString(), {
                  blockCloudMetadata
                });
                if (!hopSafety.allowed || !hopSafety.parsed) {
                  destroyTransport();
                  state = {
                    ...state,
                    status: "error",
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    completedAt: (/* @__PURE__ */ new Date()).toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: redactSecretsInString(
                      hopSafety.reason ?? "Blocked redirect target.",
                      activeSecrets
                    )
                  };
                  emitState();
                  finish();
                  return;
                }
                const nextHeaders = { ...hopHeaders };
                const crossOrigin = nextUrl.origin !== targetUrl.origin;
                if (crossOrigin) {
                  for (const k of Object.keys(nextHeaders)) {
                    const lower = k.toLowerCase();
                    if (isSensitiveHeaderName(k) || authApiKeyHeaderLower !== null && lower === authApiKeyHeaderLower) {
                      delete nextHeaders[k];
                    }
                  }
                }
                const nextMethod = statusCode === 303 || (statusCode === 301 || statusCode === 302) && hopMethod === "POST" ? "GET" : hopMethod;
                const nextBody = nextMethod === "GET" || nextMethod === "HEAD" ? void 0 : hopBody;
                if (!nextBody) {
                  for (const k of Object.keys(nextHeaders)) {
                    if (k.toLowerCase() === "content-length") delete nextHeaders[k];
                  }
                }
                destroyTransport();
                void verifyTargetHost(nextUrl).then((dnsErr) => {
                  if (mySeq !== connSeq || disposed) {
                    finish();
                    return;
                  }
                  if (dnsErr) {
                    destroyTransport();
                    state = {
                      ...state,
                      status: "error",
                      httpStatus: statusCode,
                      statusText: statusMessage,
                      completedAt: (/* @__PURE__ */ new Date()).toISOString(),
                      durationMs: Date.now() - startedMs,
                      lastError: redactSecretsInString(dnsErr, activeSecrets)
                    };
                    emitState();
                    finish();
                    return;
                  }
                  state = {
                    ...state,
                    redactedUrl: redactUrl(nextUrl.toString(), activeSecrets)
                  };
                  void openHop(nextUrl, nextMethod, nextHeaders, nextBody, redirectCount + 1).then(
                    () => finish()
                  );
                });
                return;
              }
              req.setTimeout(0);
              const safeHeaders = redactHeadersRecord(
                flattenResponseHeaders(res.headers),
                activeSecrets
              );
              if (statusCode < 200 || statusCode >= 300) {
                const errChunks = [];
                let errBytes = 0;
                res.on("data", (chunk) => {
                  if (errBytes < 16384) {
                    errChunks.push(chunk);
                    errBytes += chunk.byteLength;
                  }
                });
                res.on("end", () => {
                  if (mySeq !== connSeq || disposed) {
                    finish();
                    return;
                  }
                  destroyTransport();
                  const rawErrText = Buffer.concat(errChunks).toString("utf8").trim().slice(0, 1e3);
                  const safeErrBody = rawErrText ? redactSseText(rawErrText, activeSecrets) : "";
                  state = {
                    ...state,
                    status: "error",
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    responseHeaders: safeHeaders,
                    completedAt: (/* @__PURE__ */ new Date()).toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: safeErrBody ? `HTTP ${statusCode} ${statusMessage}: ${safeErrBody}` : `HTTP ${statusCode} ${statusMessage}`.trim()
                  };
                  emitState();
                  finish();
                });
                res.on("error", (err) => {
                  if (mySeq !== connSeq || disposed) {
                    finish();
                    return;
                  }
                  destroyTransport();
                  state = {
                    ...state,
                    status: "error",
                    httpStatus: statusCode,
                    statusText: statusMessage,
                    responseHeaders: safeHeaders,
                    completedAt: (/* @__PURE__ */ new Date()).toISOString(),
                    durationMs: Date.now() - startedMs,
                    lastError: redactSecretsInString(
                      err.message || "SSE response error",
                      activeSecrets
                    )
                  };
                  emitState();
                  finish();
                });
                return;
              }
              state = {
                ...state,
                status: "streaming",
                httpStatus: statusCode,
                statusText: statusMessage,
                responseHeaders: safeHeaders
              };
              emitState();
              finish();
              attachSseStreamHandlers({
                res,
                startedMs,
                isStale: () => mySeq !== connSeq || disposed,
                isDisposed: () => disposed,
                getState: () => state,
                setState: (next) => {
                  state = next;
                },
                getActiveSecrets: () => activeSecrets,
                destroyTransport,
                emitState,
                onEvent
              });
            }
          );
          activeReq = req;
          req.on("timeout", () => {
            if (mySeq !== connSeq || disposed) {
              finish();
              return;
            }
            destroyTransport();
            state = {
              ...state,
              status: "error",
              completedAt: (/* @__PURE__ */ new Date()).toISOString(),
              durationMs: Date.now() - startedMs,
              lastError: `SSE connection timed out after ${SSE_CONNECT_TIMEOUT_MS}ms.`
            };
            emitState();
            finish();
          });
          req.on("error", (err) => {
            if (mySeq !== connSeq || disposed) {
              finish();
              return;
            }
            destroyTransport();
            state = {
              ...state,
              status: "error",
              completedAt: (/* @__PURE__ */ new Date()).toISOString(),
              durationMs: Date.now() - startedMs,
              lastError: redactSecretsInString(
                err.message || "SSE connection failed.",
                activeSecrets
              )
            };
            emitState();
            finish();
          });
          if (hopBody && hopBody.byteLength > 0) {
            req.write(hopBody);
          }
          req.end();
        });
      };
      return openHop(parsedUrl, method, headersRecord, requestBodyBuf, 0);
    },
    stop() {
      connSeq += 1;
      destroyTransport();
      activeSecrets = [];
      if (state.status === "connecting" || state.status === "streaming") {
        const startedMs = state.startedAt ? Date.parse(state.startedAt) : Date.now();
        state = {
          ...state,
          status: "stopped",
          completedAt: (/* @__PURE__ */ new Date()).toISOString(),
          durationMs: Number.isFinite(startedMs) ? Math.max(0, Date.now() - startedMs) : state.durationMs
        };
        emitState();
      }
      return snapshot();
    },
    clear() {
      state = {
        ...state,
        events: [],
        eventCount: 0,
        droppedEvents: 0,
        totalBytes: 0,
        aggregatedText: "",
        aggregatedReasoning: "",
        aggregatedTruncated: false,
        lastError: void 0
      };
      emitState();
      return snapshot();
    },
    dispose() {
      disposed = true;
      connSeq += 1;
      destroyTransport();
      activeSecrets = [];
    }
  };
}

// examples/plugins/api-studio/src/worker/ws-client.ts
import { randomUUID as randomUUID4 } from "node:crypto";

// node_modules/ws/wrapper.mjs
var import_stream = __toESM(require_stream(), 1);
var import_extension = __toESM(require_extension(), 1);
var import_permessage_deflate = __toESM(require_permessage_deflate(), 1);
var import_receiver = __toESM(require_receiver(), 1);
var import_sender = __toESM(require_sender(), 1);
var import_subprotocol = __toESM(require_subprotocol(), 1);
var import_websocket = __toESM(require_websocket(), 1);
var import_websocket_server = __toESM(require_websocket_server(), 1);
var wrapper_default = import_websocket.default;

// examples/plugins/api-studio/src/worker/ws/config.ts
import { lookup as dnsLookupDefault4 } from "node:dns/promises";
var WS_HANDSHAKE_TIMEOUT_MS = 8e3;
var WS_MAX_PAYLOAD_BYTES = 1024 * 1024;
var WS_HEARTBEAT_MIN_MS = 100;
var WS_HEARTBEAT_MAX_MS = 3e5;
var WS_HEARTBEAT_DEFAULT_MS = 3e4;
var WS_RECONNECT_MIN_ATTEMPTS = 1;
var WS_RECONNECT_MAX_ATTEMPTS = 20;
var WS_RECONNECT_DEFAULT_ATTEMPTS = 5;
var WS_RECONNECT_MIN_DELAY_MS = 50;
var WS_RECONNECT_MAX_DELAY_MS = 6e4;
var WS_RECONNECT_DEFAULT_INITIAL_MS = 1e3;
var WS_RECONNECT_DEFAULT_MAX_MS = 3e4;
function clampInt(raw, min, max, fallback) {
  const num = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : fallback;
  return Math.min(Math.max(num, min), max);
}
function normalizeHeartbeatConfig(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const mode = raw.mode === "payload" ? "payload" : "ping";
  const intervalMs = clampInt(
    raw.intervalMs,
    WS_HEARTBEAT_MIN_MS,
    WS_HEARTBEAT_MAX_MS,
    WS_HEARTBEAT_DEFAULT_MS
  );
  const payload = typeof raw.payload === "string" ? raw.payload : void 0;
  return {
    enabled: Boolean(raw.enabled),
    intervalMs,
    mode,
    ...payload !== void 0 ? { payload } : {}
  };
}
function normalizeReconnectConfig(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const maxAttempts = clampInt(
    raw.maxAttempts,
    WS_RECONNECT_MIN_ATTEMPTS,
    WS_RECONNECT_MAX_ATTEMPTS,
    WS_RECONNECT_DEFAULT_ATTEMPTS
  );
  const initialDelayMs = clampInt(
    raw.initialDelayMs,
    WS_RECONNECT_MIN_DELAY_MS,
    WS_RECONNECT_MAX_DELAY_MS,
    WS_RECONNECT_DEFAULT_INITIAL_MS
  );
  const maxDelayMs = Math.max(
    initialDelayMs,
    clampInt(
      raw.maxDelayMs,
      WS_RECONNECT_MIN_DELAY_MS,
      WS_RECONNECT_MAX_DELAY_MS,
      WS_RECONNECT_DEFAULT_MAX_MS
    )
  );
  return {
    enabled: Boolean(raw.enabled),
    maxAttempts,
    initialDelayMs,
    maxDelayMs
  };
}
function rawDataToText(data) {
  let buf;
  if (Buffer.isBuffer(data)) {
    buf = data;
  } else if (Array.isArray(data)) {
    buf = Buffer.concat(data);
  } else if (data instanceof ArrayBuffer) {
    buf = Buffer.from(data);
  } else {
    buf = Buffer.from(String(data), "utf8");
  }
  const sizeBytes = buf.byteLength;
  const fullText = buf.toString("utf8");
  if (fullText.length <= MAX_WS_FRAME_CHARS) {
    return { text: fullText, sizeBytes, truncated: false };
  }
  return {
    text: `${fullText.slice(0, MAX_WS_FRAME_CHARS)}
\u2026 [truncated ${sizeBytes} bytes]`,
    sizeBytes,
    truncated: true
  };
}
function buildSafeLookup3(blockCloudMetadata, customDnsLookup) {
  return ((hostname, options, callback) => {
    const cb = typeof options === "function" ? options : callback;
    const opts = typeof options === "object" && options !== null ? options : typeof options === "number" ? { family: options } : {};
    if (!cb) return;
    const lookupImpl = customDnsLookup ?? (async (host, o) => {
      const raw = await dnsLookupDefault4(host, o);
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
      cb(err);
    });
  });
}
async function resolveWsEnvVars(environment, secrets) {
  const varMap = {};
  const secretValues = [];
  if (!environment) return { varMap, secretValues };
  const hasExplicitBaseUrlRow = environment.variables.some((v) => v.key.trim() === "baseUrl");
  if (environment.baseUrl && !hasExplicitBaseUrlRow) {
    varMap.baseUrl = environment.baseUrl;
  }
  for (const v of environment.variables) {
    const key = v.key.trim();
    if (!v.enabled || !key) continue;
    if (v.secret) {
      const secretVal = await secrets.getEnvSecret(environment.id, key);
      if (secretVal !== null && secretVal !== "") {
        varMap[key] = secretVal;
        secretValues.push(secretVal);
      } else if (v.value) {
        varMap[key] = v.value;
        secretValues.push(v.value);
      }
    } else {
      varMap[key] = v.value;
    }
  }
  return { varMap, secretValues };
}

// examples/plugins/api-studio/src/shared/exporters/redaction.ts
function isTemplatePlaceholder2(value) {
  return /^\s*\{\{[^{}]+\}\}\s*$/u.test(value);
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

// examples/plugins/api-studio/src/shared/exporters/ws-transcript.ts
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

// examples/plugins/api-studio/src/worker/ws/heartbeat.ts
function createWsHeartbeatController(deps) {
  let heartbeatTimer = null;
  let pendingPingSentAt = null;
  let activePongSocket = null;
  let activePongHandler = null;
  function stop() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (activePongSocket && activePongHandler) {
      activePongSocket.off("pong", activePongHandler);
    }
    activePongSocket = null;
    activePongHandler = null;
    pendingPingSentAt = null;
  }
  function start(ws, mySeq, config, resolveStr) {
    stop();
    if (!config?.enabled) return;
    if (config.mode === "ping") {
      const onPong = () => {
        if (!deps.isActive(ws, mySeq)) return;
        const rtt = pendingPingSentAt !== null ? Math.max(0, Date.now() - pendingPingSentAt) : void 0;
        pendingPingSentAt = null;
        const cur = deps.getState();
        deps.setState({
          ...cur,
          pongsReceived: (cur.pongsReceived ?? 0) + 1,
          ...rtt !== void 0 ? { lastRttMs: rtt } : {}
        });
        deps.emitState();
      };
      activePongSocket = ws;
      activePongHandler = onPong;
      ws.on("pong", onPong);
    }
    heartbeatTimer = setInterval(() => {
      if (!deps.isActive(ws, mySeq) || ws.readyState !== wrapper_default.OPEN) {
        stop();
        return;
      }
      if (config.mode === "ping") {
        try {
          pendingPingSentAt = Date.now();
          ws.ping();
          const cur = deps.getState();
          deps.setState({
            ...cur,
            pingsSent: (cur.pingsSent ?? 0) + 1
          });
          deps.emitState();
        } catch {
          stop();
        }
        return;
      }
      const rawPayload = config.payload ?? "";
      const resolvedPayload = resolveStr(rawPayload);
      if (!resolvedPayload) return;
      const byteLen = Buffer.byteLength(resolvedPayload, "utf8");
      if (byteLen > WS_MAX_PAYLOAD_BYTES) return;
      try {
        ws.send(resolvedPayload);
        const truncated = resolvedPayload.length > MAX_WS_FRAME_CHARS;
        const storedText = truncated ? `${resolvedPayload.slice(0, MAX_WS_FRAME_CHARS)}
\u2026 [truncated ${byteLen} bytes]` : resolvedPayload;
        const scrubbedText = redactWsPayloadText(storedText, deps.getActiveSecrets());
        deps.pushFrame("sent", scrubbedText, byteLen, truncated);
        const cur = deps.getState();
        deps.setState({
          ...cur,
          pingsSent: (cur.pingsSent ?? 0) + 1
        });
        deps.emitState();
      } catch {
        stop();
      }
    }, config.intervalMs);
  }
  return { start, stop };
}

// examples/plugins/api-studio/src/worker/ws/preflight.ts
import { lookup as dnsLookupDefault5 } from "node:dns/promises";
async function runWsConnectPreflight(params) {
  const { options, blockCloudMetadata, secretValues, heartbeat, resolveStr, isStale } = params;
  const rawUrl = options.url.trim();
  const resolvedUrl = resolveStr(rawUrl);
  try {
    const parsedForSecrets = new URL(resolvedUrl);
    parsedForSecrets.searchParams.forEach((val, key) => {
      if (isSensitiveQueryKey(key) && val.trim() && !/^\{\{[^{}]+\}\}$/u.test(val.trim())) {
        secretValues.push(val.trim());
      }
    });
  } catch {
  }
  const headers = {};
  for (const row of options.headers ?? []) {
    if (!row.enabled || !row.key.trim()) continue;
    const k = row.key.trim();
    const v = resolveStr(row.value);
    headers[k] = v;
    if (isSensitiveHeaderName(k) && v.trim()) {
      secretValues.push(v.trim());
      const stripped = v.trim().replace(/^(?:Bearer|Basic)\s+/iu, "").trim();
      if (stripped && stripped !== v.trim()) {
        secretValues.push(stripped);
      }
    }
  }
  const protocols = (options.protocols ?? []).map((p) => resolveStr(p).trim()).filter(Boolean);
  const safeUrl = redactUrl(resolvedUrl || rawUrl, secretValues);
  const safeHeartbeat = heartbeat ? {
    ...heartbeat,
    ...heartbeat.payload !== void 0 ? { payload: redactWsPayloadText(heartbeat.payload, secretValues) } : {}
  } : void 0;
  const urlCheck = validateWebSocketUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!urlCheck.allowed || !urlCheck.parsed) {
    const reason = redactSecretsInString(
      urlCheck.reason || "Invalid or blocked WebSocket URL.",
      secretValues
    );
    return { status: "blocked", safeUrl, safeHeartbeat, reason };
  }
  const parsedHost = urlCheck.parsed.hostname.trim().toLowerCase();
  if (blockCloudMetadata && parsedHost && parsedHost !== "localhost" && !isIpLiteralHost(parsedHost)) {
    const lookupImpl = options.dnsLookup ?? (async (host, o) => {
      const raw = await dnsLookupDefault5(host, o);
      return Array.isArray(raw) ? raw : [raw];
    });
    try {
      const records = await lookupImpl(parsedHost, { all: true });
      if (isStale()) {
        return { status: "stale" };
      }
      for (const rec of records) {
        if (isBlockedIpAddress(rec.address)) {
          const reason = `Blocked SSRF target "${urlCheck.parsed.hostname}" (resolved to restricted IP ${rec.address}).`;
          return { status: "blocked", safeUrl, safeHeartbeat, reason };
        }
      }
    } catch {
    }
  }
  if (isStale()) {
    return { status: "stale" };
  }
  return { status: "ok", resolvedUrl, safeUrl, safeHeartbeat, headers, protocols };
}

// examples/plugins/api-studio/src/worker/ws-client.ts
function createWsClientManager(onEvent) {
  let socket = null;
  let connSeq = 0;
  let activeSecrets = [];
  let disposed = false;
  let manualDisconnect = false;
  let reconnectTimer = null;
  let state = {
    status: "disconnected",
    url: "",
    redactedUrl: "",
    messages: []
  };
  function snapshot() {
    return {
      ...state,
      ...state.heartbeat ? { heartbeat: { ...state.heartbeat } } : {},
      ...state.reconnect ? { reconnect: { ...state.reconnect } } : {},
      messages: [...state.messages]
    };
  }
  function emitState() {
    if (disposed) return;
    onEvent({ type: "state", state: snapshot() });
  }
  function cancelReconnectTimer() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }
  function pushFrame(direction, rawText, sizeBytes, truncated) {
    const safePayload = redactSecretsInString(rawText, activeSecrets);
    const frame = {
      id: `wsf-${randomUUID4().slice(0, 8)}`,
      direction,
      payload: safePayload,
      sizeBytes: sizeBytes ?? Buffer.byteLength(rawText, "utf8"),
      ...truncated ? { truncated: true } : {},
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    state.messages = [...state.messages, frame].slice(-MAX_WS_MESSAGES);
    if (!disposed) {
      onEvent({ type: "frame", frame });
    }
    return frame;
  }
  const heartbeatController = createWsHeartbeatController({
    isActive: (ws, mySeq) => mySeq === connSeq && !disposed && socket === ws,
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    getActiveSecrets: () => activeSecrets,
    emitState,
    pushFrame
  });
  function closeExistingSocket(code = 1e3, reason = "Client reconnecting") {
    if (!socket) return;
    const prev = socket;
    socket = null;
    try {
      if (prev.readyState === wrapper_default.OPEN || prev.readyState === wrapper_default.CONNECTING) {
        prev.close(code, reason);
      } else {
        prev.terminate();
      }
    } catch {
      try {
        prev.terminate();
      } catch {
      }
    }
  }
  async function openAttempt(options, mySeq, attempt, heartbeat, reconnect) {
    if (mySeq !== connSeq || disposed || manualDisconnect) {
      return snapshot();
    }
    const blockCloudMetadata = options.blockCloudMetadata !== false;
    const { varMap, secretValues } = await resolveWsEnvVars(options.environment, options.secrets);
    if (mySeq !== connSeq || disposed || manualDisconnect) {
      return snapshot();
    }
    const resolveStr = (input) => resolveTemplateString(input, { variables: varMap });
    const preflight = await runWsConnectPreflight({
      options,
      blockCloudMetadata,
      secretValues,
      heartbeat,
      resolveStr,
      isStale: () => mySeq !== connSeq || disposed || manualDisconnect
    });
    activeSecrets = secretValues;
    if (preflight.status === "stale") {
      return snapshot();
    }
    if (preflight.status === "blocked") {
      state = {
        ...state,
        status: "error",
        url: preflight.safeUrl,
        redactedUrl: preflight.safeUrl,
        protocol: void 0,
        connectedAt: void 0,
        heartbeat: preflight.safeHeartbeat,
        reconnect,
        nextReconnectAt: void 0,
        lastError: preflight.reason
      };
      pushFrame("system", `Connection blocked: ${preflight.reason}`);
      emitState();
      return snapshot();
    }
    const { resolvedUrl, safeUrl, safeHeartbeat, headers, protocols } = preflight;
    state = {
      ...state,
      status: attempt > 0 ? "reconnecting" : "connecting",
      url: safeUrl,
      redactedUrl: safeUrl,
      protocol: void 0,
      connectedAt: void 0,
      heartbeat: safeHeartbeat,
      reconnect,
      reconnectAttempt: attempt,
      nextReconnectAt: void 0,
      lastError: void 0
    };
    pushFrame(
      "system",
      attempt > 0 ? `Reconnecting to ${safeUrl} (attempt ${attempt}/${reconnect?.maxAttempts ?? attempt})\u2026` : `Connecting to ${safeUrl}\u2026`
    );
    emitState();
    return await new Promise((resolvePromise) => {
      let settled = false;
      let didOpen = false;
      let ssrfBlocked = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolvePromise(snapshot());
        }
      };
      let ws;
      try {
        ws = new wrapper_default(resolvedUrl, protocols.length > 0 ? protocols : void 0, {
          headers,
          handshakeTimeout: WS_HANDSHAKE_TIMEOUT_MS,
          maxPayload: WS_MAX_PAYLOAD_BYTES,
          lookup: buildSafeLookup3(blockCloudMetadata, options.dnsLookup)
        });
      } catch (err) {
        const msg = redactSecretsInString(
          err instanceof Error ? err.message : String(err),
          secretValues
        );
        state = {
          ...state,
          status: "error",
          lastError: msg,
          nextReconnectAt: void 0
        };
        pushFrame("system", `Connection failed: ${msg}`);
        emitState();
        finish();
        return;
      }
      socket = ws;
      ws.on("open", () => {
        if (mySeq !== connSeq || disposed || manualDisconnect) {
          ws.close(1e3, "Stale connection");
          finish();
          return;
        }
        didOpen = true;
        state = {
          ...state,
          status: "connected",
          protocol: ws.protocol || void 0,
          connectedAt: (/* @__PURE__ */ new Date()).toISOString(),
          reconnectAttempt: 0,
          nextReconnectAt: void 0,
          lastError: void 0
        };
        pushFrame(
          "system",
          `Connected to ${safeUrl}${ws.protocol ? ` (subprotocol: ${ws.protocol})` : ""}`
        );
        heartbeatController.start(ws, mySeq, heartbeat, resolveStr);
        emitState();
        finish();
      });
      ws.on("message", (data) => {
        if (mySeq !== connSeq || disposed) return;
        const { text, sizeBytes, truncated } = rawDataToText(data);
        pushFrame("received", text, sizeBytes, truncated);
      });
      ws.on("error", (err) => {
        if (mySeq !== connSeq || disposed) {
          finish();
          return;
        }
        const code = err.code;
        if (code === "ERR_SSRF_BLOCKED" || /Blocked SSRF target/iu.test(err.message || "")) {
          ssrfBlocked = true;
        }
        const msg = redactSecretsInString(err.message || "WebSocket error", secretValues);
        state = {
          ...state,
          status: "error",
          lastError: msg
        };
        pushFrame("system", `Error: ${msg}`);
        emitState();
        if (didOpen || !reconnect?.enabled || ssrfBlocked) {
          finish();
        }
      });
      ws.on("close", (code, reasonBuf) => {
        if (mySeq !== connSeq || disposed) {
          finish();
          return;
        }
        heartbeatController.stop();
        if (socket === ws) {
          socket = null;
        }
        const reason = redactSecretsInString(reasonBuf?.toString("utf8") ?? "", secretValues);
        const wasError = state.status === "error";
        const baseAttempt = didOpen ? 0 : attempt;
        const canReconnect = !manualDisconnect && !ssrfBlocked && Boolean(reconnect?.enabled) && baseAttempt < (reconnect?.maxAttempts ?? 0);
        if (canReconnect && reconnect) {
          const nextAttempt = baseAttempt + 1;
          const delayMs = Math.min(
            reconnect.maxDelayMs,
            Math.round(reconnect.initialDelayMs * Math.pow(2, baseAttempt))
          );
          const nextReconnectAt = new Date(Date.now() + delayMs).toISOString();
          state = {
            ...state,
            status: "reconnecting",
            connectedAt: void 0,
            reconnectAttempt: nextAttempt,
            nextReconnectAt
          };
          pushFrame(
            "system",
            `Disconnected (code ${code}${reason ? `: ${reason}` : ""}) \u2014 reconnecting in ${delayMs}ms (attempt ${nextAttempt}/${reconnect.maxAttempts})`
          );
          emitState();
          finish();
          cancelReconnectTimer();
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (mySeq !== connSeq || disposed || manualDisconnect) return;
            void openAttempt(options, mySeq, nextAttempt, heartbeat, reconnect);
          }, delayMs);
          return;
        }
        state = {
          ...state,
          status: wasError ? "error" : "disconnected",
          connectedAt: void 0,
          nextReconnectAt: void 0
        };
        const exhaustedNote = !manualDisconnect && !ssrfBlocked && reconnect?.enabled && baseAttempt >= reconnect.maxAttempts ? ` (max reconnect attempts ${reconnect.maxAttempts} reached)` : "";
        pushFrame(
          "system",
          `Disconnected (code ${code}${reason ? `: ${reason}` : ""})${exhaustedNote}`
        );
        emitState();
        finish();
      });
    });
  }
  async function connect(options) {
    const mySeq = ++connSeq;
    manualDisconnect = false;
    cancelReconnectTimer();
    heartbeatController.stop();
    closeExistingSocket(1e3, "Switching WebSocket connection");
    const heartbeat = normalizeHeartbeatConfig(options.heartbeat);
    const reconnect = normalizeReconnectConfig(options.reconnect);
    state = {
      ...state,
      heartbeat,
      reconnect,
      reconnectAttempt: 0,
      nextReconnectAt: void 0,
      pingsSent: 0,
      pongsReceived: 0,
      lastRttMs: void 0
    };
    return await openAttempt(options, mySeq, 0, heartbeat, reconnect);
  }
  function send(payload) {
    if (!socket || socket.readyState !== wrapper_default.OPEN) {
      return { ok: false, error: "WebSocket is not connected." };
    }
    const byteLen = Buffer.byteLength(payload, "utf8");
    if (byteLen > WS_MAX_PAYLOAD_BYTES) {
      return {
        ok: false,
        error: `Payload exceeds maximum size (${WS_MAX_PAYLOAD_BYTES} bytes).`
      };
    }
    try {
      socket.send(payload);
      const truncated = payload.length > MAX_WS_FRAME_CHARS;
      const storedText = truncated ? `${payload.slice(0, MAX_WS_FRAME_CHARS)}
\u2026 [truncated ${byteLen} bytes]` : payload;
      const frame = pushFrame("sent", storedText, byteLen, truncated);
      return { ok: true, frame };
    } catch (err) {
      const msg = redactSecretsInString(
        err instanceof Error ? err.message : String(err),
        activeSecrets
      );
      return { ok: false, error: msg };
    }
  }
  function disconnect(code = 1e3, reason = "Client closed") {
    manualDisconnect = true;
    connSeq += 1;
    const wasReconnecting = state.status === "reconnecting" || Boolean(reconnectTimer);
    cancelReconnectTimer();
    heartbeatController.stop();
    const hadSocket = Boolean(socket);
    closeExistingSocket(code, reason);
    state = {
      ...state,
      status: "disconnected",
      connectedAt: void 0,
      reconnectAttempt: 0,
      nextReconnectAt: void 0,
      lastError: void 0
    };
    if (hadSocket) {
      pushFrame("system", `Disconnected by client (code ${code})`);
    } else if (wasReconnecting) {
      pushFrame("system", "Auto-reconnect cancelled by client");
    }
    emitState();
    return snapshot();
  }
  function clear() {
    state = {
      ...state,
      messages: []
    };
    emitState();
    return snapshot();
  }
  function dispose() {
    disposed = true;
    manualDisconnect = true;
    connSeq += 1;
    cancelReconnectTimer();
    heartbeatController.stop();
    closeExistingSocket(1e3, "Worker shutting down");
  }
  return {
    getState: snapshot,
    connect,
    send,
    disconnect,
    clear,
    dispose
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
  const collections = [];
  const discoveredFiles = [];
  const cliTools = [];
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
          cliTools.push({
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
        cliTools.push({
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
            collections.push(importOpenApiDocument(doc, relPath, "workspace-scan"));
          } else if (Array.isArray(doc.item) && doc.info && typeof doc.info === "object") {
            collections.push(importPostmanCollection(doc, relPath));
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
    collections,
    discoveredFiles,
    cliTools,
    errors
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite-store.ts
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// examples/plugins/api-studio/src/worker/storage/sqlite/query-codec.ts
function safeJsonParse(raw, fallback) {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function buildSafeFtsQuery(rawQuery) {
  const tokens = rawQuery.trim().split(/[^a-zA-Z0-9_\u4e00-\u9fff]+/u).map((t) => t.trim()).filter((t) => t.length > 0).slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((tok) => `"${tok.replace(/"/g, '""')}"*`).join(" AND ");
}
function extractEndpointTags(ep) {
  return Array.isArray(ep.docMeta?.tags) ? ep.docMeta.tags.filter((t) => typeof t === "string" && t.trim().length > 0) : [];
}
function toEndpointIndexItem(ep) {
  const tags = extractEndpointTags(ep);
  const cases = Array.isArray(ep.cases) ? ep.cases.map((c) => ({ id: c.id, name: c.name })) : void 0;
  return {
    id: ep.id,
    folderId: ep.folderId ?? null,
    name: ep.name,
    method: ep.method,
    url: ep.url,
    ...ep.description ? { description: ep.description.slice(0, 160) } : {},
    ...tags.length > 0 ? { tags } : {},
    hasResponseSchema: Boolean(ep.responseSchema),
    ...cases && cases.length > 0 ? { caseCount: cases.length, cases } : {},
    updatedAt: ep.updatedAt
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite/collections-repo/collection-mutations.ts
function createCollectionMutations(ctx) {
  const { db, runInTransaction } = ctx;
  function upsertCollectionInternal(collection, sortOrder) {
    const existingOrderRow = db.prepare("SELECT sort_order FROM collections WHERE id = ?").get(collection.id);
    const resolvedOrder = sortOrder !== void 0 ? sortOrder : existingOrderRow?.sort_order !== void 0 ? existingOrderRow.sort_order : Number(
      db.prepare(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM collections"
      ).get()?.next_order ?? 0
    );
    const metaJson = JSON.stringify({
      ...collection.servers ? { servers: collection.servers } : {},
      ...collection.defaults ? { defaults: collection.defaults } : {},
      ...collection.wsSessions ? { wsSessions: collection.wsSessions } : {},
      ...collection.source ? { source: collection.source } : {}
    });
    db.prepare(
      `INSERT INTO collections (id, name, version, description, meta_json, sort_order, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         version = excluded.version,
         description = excluded.description,
         meta_json = excluded.meta_json,
         sort_order = excluded.sort_order,
         updated_at = excluded.updated_at`
    ).run(
      collection.id,
      collection.name,
      collection.version ?? null,
      collection.description ?? "",
      metaJson,
      resolvedOrder,
      collection.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
    );
    db.prepare("DELETE FROM folders WHERE collection_id = ?").run(collection.id);
    db.prepare("DELETE FROM endpoints WHERE collection_id = ?").run(collection.id);
    db.prepare("DELETE FROM endpoints_fts WHERE collection_id = ?").run(collection.id);
    const insertFolder = db.prepare(
      "INSERT INTO folders (id, collection_id, parent_id, name, source_json, defaults_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    collection.folders.forEach((folder, idx) => {
      insertFolder.run(
        folder.id,
        collection.id,
        folder.parentId ?? null,
        folder.name,
        folder.source ? JSON.stringify(folder.source) : null,
        folder.defaults ? JSON.stringify(folder.defaults) : null,
        idx
      );
    });
    const insertEndpoint = db.prepare(
      `INSERT INTO endpoints (
        id, collection_id, folder_id, method, url, name, description,
        tags_json, cases_summary_json, has_response_schema, sort_order, definition_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertFts = db.prepare(
      `INSERT INTO endpoints_fts (endpoint_id, collection_id, name, method, url, description, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    collection.endpoints.forEach((ep, idx) => {
      const tags = extractEndpointTags(ep);
      const casesSummary = Array.isArray(ep.cases) ? ep.cases.map((c) => ({ id: c.id, name: c.name })) : [];
      insertEndpoint.run(
        ep.id,
        collection.id,
        ep.folderId ?? null,
        ep.method,
        ep.url,
        ep.name,
        ep.description ?? "",
        JSON.stringify(tags),
        JSON.stringify(casesSummary),
        ep.responseSchema ? 1 : 0,
        idx,
        JSON.stringify(ep),
        ep.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
      );
      insertFts.run(
        ep.id,
        collection.id,
        ep.name,
        ep.method,
        ep.url,
        ep.description ?? "",
        tags.join(" ")
      );
    });
    if (collection.schemas !== void 0) {
      db.prepare("DELETE FROM schemas WHERE collection_id = ?").run(collection.id);
      db.prepare("DELETE FROM schemas_fts WHERE collection_id = ?").run(collection.id);
      const deleteSchemaFtsById = db.prepare("DELETE FROM schemas_fts WHERE schema_id = ?");
      const insertSchema = db.prepare(
        `INSERT OR REPLACE INTO schemas (
          id, collection_id, name, folder_path, description, root_type, schema_json, source_json, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertSchemaFts = db.prepare(
        `INSERT INTO schemas_fts (schema_id, collection_id, name, folder_path, description)
         VALUES (?, ?, ?, ?, ?)`
      );
      const seenNames = /* @__PURE__ */ new Set();
      collection.schemas.forEach((model, idx) => {
        const cleanName = model.name.trim();
        if (!cleanName || seenNames.has(cleanName)) return;
        seenNames.add(cleanName);
        const rootType = inferSchemaRootType(model.schema);
        deleteSchemaFtsById.run(model.id);
        insertSchema.run(
          model.id,
          collection.id,
          cleanName,
          model.folderPath ?? "",
          model.description ?? "",
          rootType,
          JSON.stringify(model.schema ?? {}),
          model.source ? JSON.stringify(model.source) : null,
          idx,
          model.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
        );
        insertSchemaFts.run(
          model.id,
          collection.id,
          cleanName,
          model.folderPath ?? "",
          model.description ?? ""
        );
      });
    }
  }
  return {
    upsertCollectionInternal,
    upsertCollection(collection) {
      runInTransaction(() => {
        upsertCollectionInternal(collection);
      });
    },
    replaceCollectionFolders(collectionId, folders) {
      runInTransaction(() => {
        db.prepare("DELETE FROM folders WHERE collection_id = ?").run(collectionId);
        const insertFolder = db.prepare(
          "INSERT INTO folders (id, collection_id, parent_id, name, source_json, defaults_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)"
        );
        folders.forEach((folder, idx) => {
          insertFolder.run(
            folder.id,
            collectionId,
            folder.parentId ?? null,
            folder.name,
            folder.source ? JSON.stringify(folder.source) : null,
            folder.defaults ? JSON.stringify(folder.defaults) : null,
            idx
          );
        });
        db.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").run(
          (/* @__PURE__ */ new Date()).toISOString(),
          collectionId
        );
      });
    },
    updateCollectionMeta(collectionId, patch) {
      runInTransaction(() => {
        const row = db.prepare(
          "SELECT name, version, description, meta_json, updated_at FROM collections WHERE id = ?"
        ).get(collectionId);
        if (!row) return;
        const currentMeta = safeJsonParse(row.meta_json, {});
        const nextMeta = { ...currentMeta };
        if ("servers" in patch) {
          if (patch.servers) nextMeta.servers = patch.servers;
          else delete nextMeta.servers;
        }
        if ("defaults" in patch) {
          if (patch.defaults) nextMeta.defaults = patch.defaults;
          else delete nextMeta.defaults;
        }
        if ("wsSessions" in patch) {
          if (patch.wsSessions) nextMeta.wsSessions = patch.wsSessions;
          else delete nextMeta.wsSessions;
        }
        if ("source" in patch) {
          if (patch.source) nextMeta.source = patch.source;
          else delete nextMeta.source;
        }
        db.prepare(
          `UPDATE collections
           SET name = ?, version = ?, description = ?, meta_json = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          patch.name ?? row.name,
          patch.version !== void 0 ? patch.version : row.version,
          patch.description !== void 0 ? patch.description : row.description,
          JSON.stringify(nextMeta),
          patch.updatedAt ?? (/* @__PURE__ */ new Date()).toISOString(),
          collectionId
        );
      });
    },
    deleteCollection(collectionId) {
      return runInTransaction(() => {
        db.prepare("DELETE FROM endpoints_fts WHERE collection_id = ?").run(collectionId);
        db.prepare("DELETE FROM schemas_fts WHERE collection_id = ?").run(collectionId);
        const res = db.prepare("DELETE FROM collections WHERE id = ?").run(collectionId);
        return Number(res.changes ?? 0) > 0;
      });
    }
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite/collections-repo/row-mappers.ts
function loadFoldersForCollection(db, collectionId) {
  const rows = db.prepare(
    "SELECT id, name, parent_id, source_json, defaults_json FROM folders WHERE collection_id = ? ORDER BY sort_order ASC"
  ).all(collectionId);
  return rows.map((r) => {
    const source = r.source_json ? safeJsonParse(r.source_json, void 0) : void 0;
    const defaults = r.defaults_json ? safeJsonParse(r.defaults_json, void 0) : void 0;
    return {
      id: r.id,
      name: r.name,
      ...r.parent_id !== null ? { parentId: r.parent_id } : { parentId: null },
      ...defaults ? { defaults } : {},
      ...source ? { source } : {}
    };
  });
}
function buildCollectionSummaryFromRow(db, row) {
  const meta = safeJsonParse(row.meta_json, {});
  const folders = loadFoldersForCollection(db, row.id);
  const endpointCount = typeof row.endpoint_count === "number" ? row.endpoint_count : Number(
    db.prepare("SELECT COUNT(*) AS cnt FROM endpoints WHERE collection_id = ?").get(row.id)?.cnt ?? 0
  );
  return {
    id: row.id,
    name: row.name,
    ...row.version ? { version: row.version } : {},
    ...row.description ? { description: row.description } : {},
    ...meta.servers ? { servers: meta.servers } : {},
    ...meta.defaults ? { defaults: meta.defaults } : {},
    folders,
    ...meta.wsSessions ? { wsSessions: meta.wsSessions } : {},
    ...meta.source ? { source: meta.source } : {},
    endpointCount,
    schemaCount: Number(
      db.prepare("SELECT COUNT(*) AS cnt FROM schemas WHERE collection_id = ?").get(row.id)?.cnt ?? 0
    ),
    updatedAt: row.updated_at
  };
}
function mapEndpointIndexRow(r) {
  const tags = safeJsonParse(r.tags_json, []);
  const cases = safeJsonParse(r.cases_summary_json, []);
  return {
    id: r.id,
    folderId: r.folder_id,
    name: r.name,
    method: r.method,
    url: r.url,
    ...r.description ? { description: r.description.slice(0, 160) } : {},
    ...tags.length > 0 ? { tags } : {},
    hasResponseSchema: r.has_response_schema === 1,
    ...cases.length > 0 ? { caseCount: cases.length, cases } : {},
    updatedAt: r.updated_at
  };
}
function mapSchemaIndexRow(r) {
  return {
    id: r.id,
    collectionId: r.collection_id,
    name: r.name,
    ...r.folder_path ? { folderPath: r.folder_path } : {},
    ...r.description ? { description: r.description.slice(0, 160) } : {},
    rootType: r.root_type || "object",
    updatedAt: r.updated_at
  };
}
function mapFullSchemaRow(r) {
  return {
    id: r.id,
    collectionId: r.collection_id,
    name: r.name,
    ...r.folder_path ? { folderPath: r.folder_path } : {},
    ...r.description ? { description: r.description } : {},
    schema: safeJsonParse(r.schema_json, {
      type: "object",
      properties: {}
    }),
    ...r.source_json ? { source: safeJsonParse(r.source_json, void 0) } : {},
    updatedAt: r.updated_at
  };
}
function mapFtsEndpointSearchRow(r) {
  return {
    collectionId: r.collection_id,
    collectionName: r.collection_name,
    endpointId: r.endpoint_id,
    name: r.name,
    method: r.method,
    url: r.url,
    ...r.description ? { description: r.description } : {},
    hasResponseSchema: r.has_response_schema === 1
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite/collections-repo/collection-queries.ts
function createCollectionQueries(ctx) {
  const { db } = ctx;
  const queries = {
    listCollectionSummaries() {
      const rows = db.prepare(
        `SELECT c.id, c.name, c.version, c.description, c.meta_json, c.updated_at,
                  (SELECT COUNT(*) FROM endpoints e WHERE e.collection_id = c.id) AS endpoint_count
           FROM collections c
           ORDER BY c.sort_order ASC, c.updated_at DESC`
      ).all();
      return rows.map((row) => buildCollectionSummaryFromRow(db, row));
    },
    getCollectionIndex(collectionId) {
      const row = db.prepare(
        `SELECT c.id, c.name, c.version, c.description, c.meta_json, c.updated_at,
                  (SELECT COUNT(*) FROM endpoints e WHERE e.collection_id = c.id) AS endpoint_count
           FROM collections c WHERE c.id = ?`
      ).get(collectionId);
      if (!row) return null;
      const summary = buildCollectionSummaryFromRow(db, row);
      const epRows = db.prepare(
        `SELECT id, folder_id, name, method, url, description, tags_json, cases_summary_json,
                  has_response_schema, updated_at
           FROM endpoints
           WHERE collection_id = ?
           ORDER BY sort_order ASC`
      ).all(collectionId);
      const schemaRows = db.prepare(
        `SELECT id, collection_id, name, folder_path, description, root_type, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`
      ).all(collectionId);
      return {
        collection: summary,
        endpoints: epRows.map(mapEndpointIndexRow),
        schemas: schemaRows.map(mapSchemaIndexRow)
      };
    },
    getFullCollection(collectionId) {
      const row = db.prepare(
        "SELECT id, name, version, description, meta_json, updated_at FROM collections WHERE id = ?"
      ).get(collectionId);
      if (!row) return null;
      const summary = buildCollectionSummaryFromRow(db, row);
      const epRows = db.prepare(
        "SELECT definition_json FROM endpoints WHERE collection_id = ? ORDER BY sort_order ASC"
      ).all(collectionId);
      const endpoints = epRows.map((r) => safeJsonParse(r.definition_json, null)).filter((ep) => ep !== null);
      const sRows = db.prepare(
        `SELECT id, collection_id, name, folder_path, description, schema_json, source_json, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`
      ).all(collectionId);
      const loadedSchemas = sRows.map(mapFullSchemaRow);
      return {
        id: summary.id,
        name: summary.name,
        ...summary.version ? { version: summary.version } : {},
        ...summary.description ? { description: summary.description } : {},
        ...summary.servers ? { servers: summary.servers } : {},
        ...summary.defaults ? { defaults: summary.defaults } : {},
        folders: summary.folders,
        endpoints,
        ...loadedSchemas.length > 0 ? { schemas: loadedSchemas } : {},
        ...summary.wsSessions ? { wsSessions: summary.wsSessions } : {},
        ...summary.source ? { source: summary.source } : {},
        updatedAt: summary.updatedAt
      };
    },
    loadAllFullCollections() {
      const rows = db.prepare("SELECT id FROM collections ORDER BY sort_order ASC, updated_at DESC").all();
      const results = [];
      for (const row of rows) {
        const col = queries.getFullCollection(row.id);
        if (col) results.push(col);
      }
      return results;
    }
  };
  return queries;
}

// examples/plugins/api-studio/src/worker/storage/sqlite/collections-repo/endpoint-ops.ts
function createEndpointOps(ctx) {
  const { db, runInTransaction } = ctx;
  return {
    getEndpoint(endpointId) {
      const row = db.prepare(
        `SELECT e.collection_id, c.name AS collection_name, e.definition_json
           FROM endpoints e
           JOIN collections c ON c.id = e.collection_id
           WHERE e.id = ?`
      ).get(endpointId);
      if (!row) return null;
      const endpoint = safeJsonParse(row.definition_json, null);
      if (!endpoint) return null;
      return {
        collectionId: row.collection_id,
        collectionName: row.collection_name,
        endpoint
      };
    },
    upsertEndpoint(collectionId, endpoint) {
      runInTransaction(() => {
        const existingOwner = db.prepare("SELECT collection_id, sort_order FROM endpoints WHERE id = ?").get(endpoint.id);
        if (existingOwner?.collection_id && existingOwner.collection_id !== collectionId) {
          throw new Error(
            `Endpoint "${endpoint.id}" already belongs to collection "${existingOwner.collection_id}".`
          );
        }
        const existingOrderRow = existingOwner?.collection_id === collectionId ? existingOwner : void 0;
        const sortOrder = existingOrderRow?.sort_order !== void 0 ? existingOrderRow.sort_order : Number(
          db.prepare(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM endpoints WHERE collection_id = ?"
          ).get(collectionId)?.next_order ?? 0
        );
        const tags = extractEndpointTags(endpoint);
        const casesSummary = Array.isArray(endpoint.cases) ? endpoint.cases.map((c) => ({ id: c.id, name: c.name })) : [];
        const updatedAt = endpoint.updatedAt || (/* @__PURE__ */ new Date()).toISOString();
        db.prepare(
          `INSERT INTO endpoints (
             id, collection_id, folder_id, method, url, name, description,
             tags_json, cases_summary_json, has_response_schema, sort_order, definition_json, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             collection_id = excluded.collection_id,
             folder_id = excluded.folder_id,
             method = excluded.method,
             url = excluded.url,
             name = excluded.name,
             description = excluded.description,
             tags_json = excluded.tags_json,
             cases_summary_json = excluded.cases_summary_json,
             has_response_schema = excluded.has_response_schema,
             sort_order = excluded.sort_order,
             definition_json = excluded.definition_json,
             updated_at = excluded.updated_at`
        ).run(
          endpoint.id,
          collectionId,
          endpoint.folderId ?? null,
          endpoint.method,
          endpoint.url,
          endpoint.name,
          endpoint.description ?? "",
          JSON.stringify(tags),
          JSON.stringify(casesSummary),
          endpoint.responseSchema ? 1 : 0,
          sortOrder,
          JSON.stringify(endpoint),
          updatedAt
        );
        db.prepare("DELETE FROM endpoints_fts WHERE endpoint_id = ? AND collection_id = ?").run(
          endpoint.id,
          collectionId
        );
        db.prepare(
          `INSERT INTO endpoints_fts (endpoint_id, collection_id, name, method, url, description, tags)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          endpoint.id,
          collectionId,
          endpoint.name,
          endpoint.method,
          endpoint.url,
          endpoint.description ?? "",
          tags.join(" ")
        );
        db.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").run(
          updatedAt,
          collectionId
        );
      });
    },
    deleteEndpoint(collectionId, endpointId) {
      return runInTransaction(() => {
        db.prepare("DELETE FROM endpoints_fts WHERE endpoint_id = ? AND collection_id = ?").run(
          endpointId,
          collectionId
        );
        const res = db.prepare("DELETE FROM endpoints WHERE id = ? AND collection_id = ?").run(endpointId, collectionId);
        return Number(res.changes ?? 0) > 0;
      });
    },
    searchEndpointsFts(options) {
      const query = (options.query ?? "").trim();
      const collectionId = (options.collectionId ?? "").trim();
      const method = (options.method ?? "").trim().toUpperCase();
      const limit = Math.max(1, Math.min(200, options.limit ?? 100));
      const ftsExpr = query ? buildSafeFtsQuery(query) : null;
      if (ftsExpr) {
        const conditions2 = ["endpoints_fts MATCH ?"];
        const params2 = [ftsExpr];
        if (collectionId) {
          conditions2.push("(c.id = ? OR c.name = ?)");
          params2.push(collectionId, collectionId);
        }
        if (method) {
          conditions2.push("e.method = ?");
          params2.push(method);
        }
        params2.push(limit);
        const rows2 = db.prepare(
          `SELECT e.collection_id, c.name AS collection_name, e.id AS endpoint_id,
                    e.name, e.method, e.url, e.description, e.has_response_schema
             FROM endpoints_fts
             JOIN endpoints e ON e.id = endpoints_fts.endpoint_id AND e.collection_id = endpoints_fts.collection_id
             JOIN collections c ON c.id = e.collection_id
             WHERE ${conditions2.join(" AND ")}
             ORDER BY bm25(endpoints_fts) ASC, e.sort_order ASC
             LIMIT ?`
        ).all(...params2);
        if (rows2.length > 0) {
          return rows2.map(mapFtsEndpointSearchRow);
        }
      }
      const conditions = [];
      const params = [];
      if (collectionId) {
        conditions.push("(c.id = ? OR c.name = ?)");
        params.push(collectionId, collectionId);
      }
      if (method) {
        conditions.push("e.method = ?");
        params.push(method);
      }
      if (query) {
        const escapedQuery = query.toLowerCase().replace(/[\\%_]/g, "\\$&");
        const pattern = `%${escapedQuery}%`;
        conditions.push(
          "(LOWER(e.name) LIKE ? ESCAPE '\\' OR LOWER(e.url) LIKE ? ESCAPE '\\' OR LOWER(e.description) LIKE ? ESCAPE '\\')"
        );
        params.push(pattern, pattern, pattern);
      }
      params.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const rows = db.prepare(
        `SELECT e.collection_id, c.name AS collection_name, e.id AS endpoint_id,
                  e.name, e.method, e.url, e.description, e.has_response_schema
           FROM endpoints e
           JOIN collections c ON c.id = e.collection_id
           ${whereClause}
           ORDER BY c.sort_order ASC, e.sort_order ASC
           LIMIT ?`
      ).all(...params);
      return rows.map(mapFtsEndpointSearchRow);
    }
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite/collections-repo.ts
function createCollectionsRepo(ctx) {
  return {
    ...createCollectionMutations(ctx),
    ...createCollectionQueries(ctx),
    ...createEndpointOps(ctx)
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite/types.ts
var API_STUDIO_DB_SCHEMA_VERSION = 3;

// examples/plugins/api-studio/src/worker/storage/sqlite/ddl.ts
function initializeApiStudioSchema(db) {
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  const versionRow = db.prepare("PRAGMA user_version").get();
  const currentVersion = Number(versionRow?.user_version ?? 0);
  if (currentVersion < API_STUDIO_DB_SCHEMA_VERSION) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        version TEXT,
        description TEXT NOT NULL DEFAULT '',
        meta_json TEXT NOT NULL DEFAULT '{}',
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        parent_id TEXT,
        name TEXT NOT NULL,
        source_json TEXT,
        defaults_json TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_folders_collection ON folders(collection_id, sort_order);

      CREATE TABLE IF NOT EXISTS endpoints (
        id TEXT PRIMARY KEY,
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        folder_id TEXT,
        method TEXT NOT NULL,
        url TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        cases_summary_json TEXT NOT NULL DEFAULT '[]',
        has_response_schema INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        definition_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_endpoints_collection ON endpoints(collection_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_endpoints_method ON endpoints(collection_id, method);

      CREATE VIRTUAL TABLE IF NOT EXISTS endpoints_fts USING fts5(
        endpoint_id UNINDEXED,
        collection_id UNINDEXED,
        name,
        method,
        url,
        description,
        tags,
        tokenize = 'unicode61'
      );

      CREATE TABLE IF NOT EXISTS environments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kv_meta (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS request_history (
        id TEXT PRIMARY KEY,
        endpoint_id TEXT,
        method TEXT NOT NULL,
        url TEXT NOT NULL,
        status INTEGER,
        duration_ms INTEGER,
        entry_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_history_created ON request_history(created_at DESC);
    `);
    db.exec("BEGIN IMMEDIATE");
    try {
      if (currentVersion < 2) {
        db.exec(`
          CREATE TABLE IF NOT EXISTS schemas (
            id TEXT PRIMARY KEY,
            collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            folder_path TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            root_type TEXT NOT NULL DEFAULT 'object',
            schema_json TEXT NOT NULL,
            source_json TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            UNIQUE(collection_id, name)
          );
          CREATE INDEX IF NOT EXISTS idx_schemas_collection ON schemas(collection_id, sort_order);

          CREATE VIRTUAL TABLE IF NOT EXISTS schemas_fts USING fts5(
            schema_id UNINDEXED,
            collection_id UNINDEXED,
            name,
            folder_path,
            description,
            tokenize = 'unicode61'
          );
        `);
      }
      const folderCols = db.prepare("PRAGMA table_info(folders)").all();
      if (!folderCols.some((c) => c.name === "defaults_json")) {
        db.exec("ALTER TABLE folders ADD COLUMN defaults_json TEXT;");
      }
      db.exec(`PRAGMA user_version = ${API_STUDIO_DB_SCHEMA_VERSION};`);
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
      }
      throw err;
    }
  }
}

// examples/plugins/api-studio/src/worker/storage/sqlite/schemas-repo.ts
function createSchemasRepo(ctx) {
  const { db, runInTransaction } = ctx;
  return {
    listSchemas(collectionId) {
      const rows = db.prepare(
        `SELECT id, collection_id, name, folder_path, description, root_type, updated_at
           FROM schemas
           WHERE collection_id = ?
           ORDER BY sort_order ASC, name ASC`
      ).all(collectionId);
      return rows.map((r) => ({
        id: r.id,
        collectionId: r.collection_id,
        name: r.name,
        ...r.folder_path ? { folderPath: r.folder_path } : {},
        ...r.description ? { description: r.description.slice(0, 160) } : {},
        rootType: r.root_type || "object",
        updatedAt: r.updated_at
      }));
    },
    getSchema(schemaId) {
      const row = db.prepare(
        `SELECT s.id, s.collection_id, c.name AS collection_name, s.name, s.folder_path, s.description, s.schema_json, s.source_json, s.updated_at
           FROM schemas s
           JOIN collections c ON c.id = s.collection_id
           WHERE s.id = ?`
      ).get(schemaId);
      if (!row) return null;
      return {
        collectionId: row.collection_id,
        collectionName: row.collection_name,
        schema: {
          id: row.id,
          collectionId: row.collection_id,
          name: row.name,
          ...row.folder_path ? { folderPath: row.folder_path } : {},
          ...row.description ? { description: row.description } : {},
          schema: safeJsonParse(row.schema_json, {
            type: "object",
            properties: {}
          }),
          ...row.source_json ? { source: safeJsonParse(row.source_json, void 0) } : {},
          updatedAt: row.updated_at
        }
      };
    },
    getSchemaByName(collectionId, name) {
      const row = db.prepare(
        `SELECT id, collection_id, name, folder_path, description, schema_json, source_json, updated_at
           FROM schemas
           WHERE collection_id = ? AND name = ?`
      ).get(collectionId, name);
      if (!row) return null;
      return {
        id: row.id,
        collectionId: row.collection_id,
        name: row.name,
        ...row.folder_path ? { folderPath: row.folder_path } : {},
        ...row.description ? { description: row.description } : {},
        schema: safeJsonParse(row.schema_json, {
          type: "object",
          properties: {}
        }),
        ...row.source_json ? { source: safeJsonParse(row.source_json, void 0) } : {},
        updatedAt: row.updated_at
      };
    },
    getSchemaMapForCollection(collectionId) {
      const rows = db.prepare(
        "SELECT name, schema_json FROM schemas WHERE collection_id = ? ORDER BY sort_order ASC, name ASC"
      ).all(collectionId);
      const map = /* @__PURE__ */ Object.create(null);
      for (const r of rows) {
        const parsed = safeJsonParse(r.schema_json, null);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          Object.defineProperty(map, r.name, {
            value: parsed,
            enumerable: true,
            writable: true,
            configurable: true
          });
        }
      }
      return map;
    },
    upsertSchema(collectionId, model) {
      const cleanName = model.name.trim();
      if (!cleanName) {
        throw new Error("Data model name cannot be empty.");
      }
      return runInTransaction(() => {
        const existingById = db.prepare("SELECT collection_id, name, sort_order FROM schemas WHERE id = ?").get(model.id);
        if (existingById?.collection_id && existingById.collection_id !== collectionId) {
          throw new Error(
            `Data model "${model.id}" already belongs to collection "${existingById.collection_id}".`
          );
        }
        const conflictByName = db.prepare("SELECT id FROM schemas WHERE collection_id = ? AND name = ? AND id != ?").get(collectionId, cleanName, model.id);
        if (conflictByName?.id) {
          throw new Error(`A data model named "${cleanName}" already exists in this collection.`);
        }
        const renamedFrom = existingById?.name && existingById.name !== cleanName ? existingById.name : void 0;
        const sortOrder = existingById?.sort_order !== void 0 ? existingById.sort_order : Number(
          db.prepare(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM schemas WHERE collection_id = ?"
          ).get(collectionId)?.next_order ?? 0
        );
        const updatedAt = model.updatedAt || (/* @__PURE__ */ new Date()).toISOString();
        const rootType = inferSchemaRootType(model.schema);
        const selfRewritten = renamedFrom ? rewriteSchemaRefs(model.schema, renamedFrom, cleanName).value : model.schema;
        db.prepare(
          `INSERT INTO schemas (
            id, collection_id, name, folder_path, description, root_type, schema_json, source_json, sort_order, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            folder_path = excluded.folder_path,
            description = excluded.description,
            root_type = excluded.root_type,
            schema_json = excluded.schema_json,
            source_json = excluded.source_json,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at`
        ).run(
          model.id,
          collectionId,
          cleanName,
          model.folderPath ?? "",
          model.description ?? "",
          rootType,
          JSON.stringify(selfRewritten ?? {}),
          model.source ? JSON.stringify(model.source) : null,
          sortOrder,
          updatedAt
        );
        db.prepare("DELETE FROM schemas_fts WHERE schema_id = ?").run(model.id);
        db.prepare(
          `INSERT INTO schemas_fts (schema_id, collection_id, name, folder_path, description)
           VALUES (?, ?, ?, ?, ?)`
        ).run(model.id, collectionId, cleanName, model.folderPath ?? "", model.description ?? "");
        let rewrittenEndpoints = 0;
        let rewrittenSchemas = 0;
        if (renamedFrom) {
          const otherSchemas = db.prepare("SELECT id, schema_json FROM schemas WHERE collection_id = ? AND id != ?").all(collectionId, model.id);
          const updateSchemaJson = db.prepare(
            "UPDATE schemas SET schema_json = ?, updated_at = ? WHERE id = ?"
          );
          for (const row of otherSchemas) {
            const parsed = safeJsonParse(row.schema_json, null);
            if (!parsed) continue;
            const res = rewriteSchemaRefs(parsed, renamedFrom, cleanName);
            if (res.changed) {
              updateSchemaJson.run(JSON.stringify(res.value), updatedAt, row.id);
              rewrittenSchemas += 1;
            }
          }
          const colEndpoints = db.prepare("SELECT id, definition_json FROM endpoints WHERE collection_id = ?").all(collectionId);
          const updateEpJson = db.prepare(
            "UPDATE endpoints SET definition_json = ?, updated_at = ? WHERE id = ?"
          );
          for (const row of colEndpoints) {
            const parsed = safeJsonParse(row.definition_json, null);
            if (!parsed) continue;
            const res = rewriteSchemaRefs(parsed, renamedFrom, cleanName);
            if (res.changed) {
              updateEpJson.run(JSON.stringify(res.value), updatedAt, row.id);
              rewrittenEndpoints += 1;
            }
          }
        }
        db.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").run(
          updatedAt,
          collectionId
        );
        return { ...renamedFrom ? { renamedFrom } : {}, rewrittenEndpoints, rewrittenSchemas };
      });
    },
    deleteSchema(collectionId, schemaId) {
      return runInTransaction(() => {
        const res = db.prepare("DELETE FROM schemas WHERE id = ? AND collection_id = ?").run(schemaId, collectionId);
        if (Number(res.changes ?? 0) > 0) {
          db.prepare("DELETE FROM schemas_fts WHERE schema_id = ?").run(schemaId);
          db.prepare("UPDATE collections SET updated_at = ? WHERE id = ?").run(
            (/* @__PURE__ */ new Date()).toISOString(),
            collectionId
          );
          return true;
        }
        return false;
      });
    },
    getSchemaUsages(collectionId, schemaName) {
      const epRows = db.prepare(
        "SELECT definition_json FROM endpoints WHERE collection_id = ? ORDER BY sort_order ASC"
      ).all(collectionId);
      const endpoints = epRows.map((r) => safeJsonParse(r.definition_json, null)).filter((e) => e !== null);
      const sRows = db.prepare(
        "SELECT id, collection_id, name, folder_path, description, schema_json, updated_at FROM schemas WHERE collection_id = ?"
      ).all(collectionId);
      const models = sRows.map((r) => ({
        id: r.id,
        collectionId: r.collection_id,
        name: r.name,
        ...r.folder_path ? { folderPath: r.folder_path } : {},
        ...r.description ? { description: r.description } : {},
        schema: safeJsonParse(r.schema_json, {}),
        updatedAt: r.updated_at
      }));
      return findSchemaUsages(schemaName, endpoints, models);
    },
    searchSchemasFts(options) {
      const limit = Math.max(1, Math.min(options.limit ?? 40, 200));
      const query = (options.query ?? "").trim();
      const ftsQuery = query ? buildSafeFtsQuery(query) : null;
      if (ftsQuery) {
        const whereCol = options.collectionId ? "AND schemas_fts.collection_id = ?" : "";
        const params2 = [ftsQuery];
        if (options.collectionId) params2.push(options.collectionId);
        params2.push(limit);
        const rows2 = db.prepare(
          `SELECT s.id AS schema_id, s.collection_id, c.name AS collection_name,
                    s.name, s.folder_path, s.root_type, s.description
             FROM schemas_fts
             JOIN schemas s ON s.id = schemas_fts.schema_id AND s.collection_id = schemas_fts.collection_id
             JOIN collections c ON c.id = s.collection_id
             WHERE schemas_fts MATCH ? ${whereCol}
             ORDER BY bm25(schemas_fts), s.name ASC
             LIMIT ?`
        ).all(...params2);
        return rows2.map((r) => ({
          schemaId: r.schema_id,
          collectionId: r.collection_id,
          collectionName: r.collection_name,
          name: r.name,
          ...r.folder_path ? { folderPath: r.folder_path } : {},
          rootType: r.root_type || "object",
          ...r.description ? { description: r.description.slice(0, 160) } : {}
        }));
      }
      const conditions = [];
      const params = [];
      if (options.collectionId) {
        conditions.push("s.collection_id = ?");
        params.push(options.collectionId);
      }
      if (query) {
        const escapedQuery = query.toLowerCase().replace(/[\\%_]/g, "\\$&");
        const pattern = `%${escapedQuery}%`;
        conditions.push(
          "(LOWER(s.name) LIKE ? ESCAPE '\\' OR LOWER(s.folder_path) LIKE ? ESCAPE '\\' OR LOWER(s.description) LIKE ? ESCAPE '\\')"
        );
        params.push(pattern, pattern, pattern);
      }
      params.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const rows = db.prepare(
        `SELECT s.id AS schema_id, s.collection_id, c.name AS collection_name,
                  s.name, s.folder_path, s.root_type, s.description
           FROM schemas s
           JOIN collections c ON c.id = s.collection_id
           ${whereClause}
           ORDER BY s.sort_order ASC, s.name ASC
           LIMIT ?`
      ).all(...params);
      return rows.map((r) => ({
        schemaId: r.schema_id,
        collectionId: r.collection_id,
        collectionName: r.collection_name,
        name: r.name,
        ...r.folder_path ? { folderPath: r.folder_path } : {},
        rootType: r.root_type || "object",
        ...r.description ? { description: r.description.slice(0, 160) } : {}
      }));
    }
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite/workspace-repo.ts
function createWorkspaceRepo(ctx, deps) {
  const { db, runInTransaction } = ctx;
  const { upsertCollectionInternal } = deps;
  return {
    isEmpty() {
      const row = db.prepare("SELECT COUNT(*) AS cnt FROM collections").get();
      return Number(row?.cnt ?? 0) === 0;
    },
    hasMigratedFromKv() {
      const row = db.prepare("SELECT value_json FROM kv_meta WHERE key = 'migratedFromKv'").get();
      return safeJsonParse(row?.value_json, false) === true;
    },
    markMigratedFromKv() {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      db.prepare(
        `INSERT INTO kv_meta (key, value_json, updated_at) VALUES ('migratedFromKv', 'true', ?)
         ON CONFLICT(key) DO UPDATE SET value_json = 'true', updated_at = excluded.updated_at`
      ).run(now);
    },
    listEnvironments() {
      const rows = db.prepare("SELECT data_json FROM environments ORDER BY sort_order ASC").all();
      return rows.map((r) => safeJsonParse(r.data_json, null)).filter((env) => env !== null);
    },
    replaceEnvironments(environments) {
      runInTransaction(() => {
        db.prepare("DELETE FROM environments").run();
        const insert = db.prepare(
          "INSERT INTO environments (id, name, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?, ?)"
        );
        environments.forEach((env, idx) => {
          insert.run(
            env.id,
            env.name,
            idx,
            JSON.stringify(env),
            env.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
          );
        });
      });
    },
    getMeta(key) {
      const row = db.prepare("SELECT value_json FROM kv_meta WHERE key = ?").get(key);
      return row ? safeJsonParse(row.value_json, null) : null;
    },
    setMeta(key, value) {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      db.prepare(
        `INSERT INTO kv_meta (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      ).run(key, JSON.stringify(value ?? null), now);
    },
    listHistory(limit = MAX_HISTORY_ENTRIES) {
      const rows = db.prepare(
        "SELECT entry_json FROM request_history ORDER BY created_at DESC, rowid DESC LIMIT ?"
      ).all(Math.max(1, Math.min(200, limit)));
      return rows.map((r) => safeJsonParse(r.entry_json, null)).filter((h) => h !== null);
    },
    appendHistory(entry) {
      runInTransaction(() => {
        db.prepare(
          `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          entry.id,
          entry.endpointId ?? null,
          entry.method,
          entry.url,
          entry.status ?? null,
          entry.durationMs ?? null,
          JSON.stringify(entry),
          entry.timestamp || (/* @__PURE__ */ new Date()).toISOString()
        );
        db.prepare(
          `DELETE FROM request_history WHERE id NOT IN (
             SELECT id FROM request_history ORDER BY created_at DESC, rowid DESC LIMIT ?
           )`
        ).run(MAX_HISTORY_ENTRIES);
      });
    },
    replaceHistory(entries) {
      runInTransaction(() => {
        db.prepare("DELETE FROM request_history").run();
        const insert = db.prepare(
          `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const entry of entries.slice(0, MAX_HISTORY_ENTRIES)) {
          insert.run(
            entry.id,
            entry.endpointId ?? null,
            entry.method,
            entry.url,
            entry.status ?? null,
            entry.durationMs ?? null,
            JSON.stringify(entry),
            entry.timestamp || (/* @__PURE__ */ new Date()).toISOString()
          );
        }
      });
    },
    clearHistory() {
      db.prepare("DELETE FROM request_history").run();
    },
    replaceAllState(input) {
      runInTransaction(() => {
        db.prepare("DELETE FROM endpoints_fts").run();
        db.prepare("DELETE FROM endpoints").run();
        db.prepare("DELETE FROM schemas_fts").run();
        db.prepare("DELETE FROM schemas").run();
        db.prepare("DELETE FROM folders").run();
        db.prepare("DELETE FROM collections").run();
        input.collections.forEach((col, idx) => {
          upsertCollectionInternal(col, idx);
        });
        db.prepare("DELETE FROM environments").run();
        const insertEnv = db.prepare(
          "INSERT INTO environments (id, name, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?, ?)"
        );
        input.environments.forEach((env, idx) => {
          insertEnv.run(
            env.id,
            env.name,
            idx,
            JSON.stringify(env),
            env.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
          );
        });
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const putMeta = db.prepare(
          `INSERT INTO kv_meta (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        );
        putMeta.run("activeEnvironmentId", JSON.stringify(input.activeEnvironmentId ?? null), now);
        if (input.activeCollectionId !== void 0) {
          putMeta.run("activeCollectionId", JSON.stringify(input.activeCollectionId ?? null), now);
        }
        if (input.apifoxConfig !== void 0) {
          putMeta.run("apifoxConfig", JSON.stringify(input.apifoxConfig), now);
        }
        if (input.cookieJar !== void 0) {
          putMeta.run("cookieJar", JSON.stringify(input.cookieJar), now);
        }
        if (input.history !== void 0) {
          db.prepare("DELETE FROM request_history").run();
          const insertHist = db.prepare(
            `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          );
          for (const entry of input.history.slice(0, MAX_HISTORY_ENTRIES)) {
            insertHist.run(
              entry.id,
              entry.endpointId ?? null,
              entry.method,
              entry.url,
              entry.status ?? null,
              entry.durationMs ?? null,
              JSON.stringify(entry),
              entry.timestamp || now
            );
          }
        }
      });
    }
  };
}

// examples/plugins/api-studio/src/worker/storage/sqlite-store.ts
function openApiStudioDb(dbPath) {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 448 });
  }
  const db = new DatabaseSync(dbPath);
  let closed = false;
  try {
    initializeApiStudioSchema(db);
  } catch (initErr) {
    try {
      db.close();
    } catch {
    }
    throw initErr;
  }
  function runInTransaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
      }
      throw error;
    }
  }
  const ctx = { db, runInTransaction };
  const { upsertCollectionInternal, ...collectionsRepo } = createCollectionsRepo(ctx);
  const schemasRepo = createSchemasRepo(ctx);
  const workspaceRepo = createWorkspaceRepo(ctx, { upsertCollectionInternal });
  return {
    dbPath,
    ...workspaceRepo,
    ...collectionsRepo,
    ...schemasRepo,
    close() {
      if (closed) return;
      closed = true;
      try {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      } catch {
      }
      db.close();
    }
  };
}

// examples/plugins/api-studio/src/worker/runtime-state.ts
var PROJECT_ID = process.env.ATELIER_PROJECT_ID || "global";
var STREAM_WINDOW_BYTES = 262144;
var METHOD_SET2 = new Set(HTTP_METHODS);
var MAX_PENDING_SYNC_BUFFERS = 4;
var MAX_PENDING_SYNC_BYTES = 50 * 1024 * 1024;
var PENDING_SYNC_TTL_MS = 6e4;
var bridge = createHostBridge();
var pkceSessions = createPkceSessionManager();
var pendingSyncBuffers = /* @__PURE__ */ new Map();
var officialHubSpecCache = createOfficialHubSpecCache({
  ttlMs: 30 * 60 * 1e3,
  maxEntries: 4
});
var activeStreams = /* @__PURE__ */ new Map();
var mockServer = createLocalMockServer((mockState) => {
  bridge.emitEvent("mock.status", mockState);
});
var wsClient = createWsClientManager((wsEvent) => {
  bridge.emitEvent("ws.event", wsEvent);
});
var sseClient = createSseClientManager((sseEvent) => {
  bridge.emitEvent("sse.event", sseEvent);
});
var workerState = {
  collections: [],
  environments: [],
  activeEnvId: null,
  history: [],
  cookies: [],
  cliTools: [],
  apifoxConfig: {
    baseUrl: "https://api.apifox.com",
    projectId: "",
    locale: "zh-CN",
    hasToken: false
  },
  activeCollectionId: null,
  studioDb: null,
  activeLoadTestController: null
};
function prunePendingSyncBuffers(now = Date.now()) {
  for (const [key, buf] of Array.from(pendingSyncBuffers.entries())) {
    if (now - buf.updatedAt > PENDING_SYNC_TTL_MS) {
      pendingSyncBuffers.delete(key);
    }
  }
}
function hydrateMemoryFromDb(db) {
  workerState.collections = db.loadAllFullCollections();
  workerState.environments = db.listEnvironments();
  workerState.activeEnvId = db.getMeta("activeEnvironmentId");
  workerState.activeCollectionId = db.getMeta("activeCollectionId");
  const savedCookies = db.getMeta("cookieJar");
  if (Array.isArray(savedCookies)) {
    workerState.cookies = sanitizeCookieJarEntries(savedCookies);
  }
  const savedApifox = db.getMeta("apifoxConfig");
  if (savedApifox && typeof savedApifox === "object") {
    workerState.apifoxConfig = { ...workerState.apifoxConfig, ...savedApifox };
  }
  workerState.history = db.listHistory(MAX_HISTORY_ENTRIES);
  if (!workerState.activeCollectionId || !workerState.collections.some((c) => c.id === workerState.activeCollectionId)) {
    workerState.activeCollectionId = workerState.collections[0]?.id ?? null;
  }
}
var PLUGIN_DATA_DIR = (process.env.ATELIER_PLUGIN_DATA_DIR || "").trim();
if (PLUGIN_DATA_DIR) {
  try {
    workerState.studioDb = openApiStudioDb(join(PLUGIN_DATA_DIR, "studio.db"));
    hydrateMemoryFromDb(workerState.studioDb);
  } catch {
    workerState.studioDb = null;
  }
}
function buildCollectionSummaryFromMemory(col) {
  return {
    id: col.id,
    name: col.name,
    ...col.version ? { version: col.version } : {},
    ...col.description ? { description: col.description } : {},
    ...col.servers ? { servers: col.servers } : {},
    ...col.defaults ? { defaults: col.defaults } : {},
    folders: col.folders,
    ...col.wsSessions ? { wsSessions: col.wsSessions } : {},
    ...col.source ? { source: col.source } : {},
    endpointCount: col.endpoints.length,
    schemaCount: (col.schemas ?? []).length,
    updatedAt: col.updatedAt
  };
}
function getCollectionIndexPayload(collectionId) {
  if (workerState.studioDb) {
    return workerState.studioDb.getCollectionIndex(collectionId);
  }
  const col = workerState.collections.find((c) => c.id === collectionId);
  if (!col) return null;
  return {
    collection: buildCollectionSummaryFromMemory(col),
    endpoints: col.endpoints.map(toEndpointIndexItem),
    schemas: (col.schemas ?? []).map((sc) => ({
      id: sc.id,
      collectionId: sc.collectionId,
      name: sc.name,
      ...sc.folderPath ? { folderPath: sc.folderPath } : {},
      ...sc.description ? { description: sc.description.slice(0, 160) } : {},
      rootType: inferSchemaRootType(sc.schema),
      updatedAt: sc.updatedAt
    }))
  };
}
function persistMergedCollection(collectionId) {
  if (!workerState.studioDb) return;
  const col = workerState.collections.find((c) => c.id === collectionId);
  if (col) {
    workerState.studioDb.upsertCollection(col);
  }
}
function listAllCollectionSummaries() {
  if (workerState.studioDb) {
    return workerState.studioDb.listCollectionSummaries();
  }
  return workerState.collections.map(buildCollectionSummaryFromMemory);
}
function pushHistory(entry) {
  workerState.history.unshift(entry);
  if (workerState.history.length > MAX_HISTORY_ENTRIES) {
    workerState.history = workerState.history.slice(0, MAX_HISTORY_ENTRIES);
  }
  workerState.studioDb?.appendHistory(entry);
}
function findEndpointById(endpointId) {
  for (const col of workerState.collections) {
    const ep = col.endpoints.find((e) => e.id === endpointId);
    if (ep) return { collection: col, endpoint: ep };
  }
  return null;
}
function resolveActiveEnvironment(envId) {
  const targetId = envId ?? workerState.activeEnvId;
  if (!targetId) return workerState.environments[0] ?? null;
  return workerState.environments.find((e) => e.id === targetId) ?? null;
}
async function runWorkspaceScan() {
  const result = await scanWorkspaceSpecs({
    readdir: async (path) => {
      const raw = await bridge.hostCall("fs", "readdir", path ? { path } : {});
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
    const merged = mergeImportedCollection(workerState.collections, col);
    workerState.collections = merged.collections;
    persistMergedCollection(merged.collectionId);
    added += merged.added;
    updated += merged.updated;
  }
  workerState.cliTools = result.cliTools;
  if (mockServer.getState().running) {
    mockServer.updateRoutes(workerState.collections);
  }
  return {
    added,
    updated,
    discoveredFiles: result.discoveredFiles,
    cliTools: workerState.cliTools,
    errors: result.errors
  };
}
async function shutdownWorkerResources() {
  bridge.dispose("Worker shutting down.");
  pkceSessions.disposeAll();
  wsClient.dispose();
  sseClient.dispose();
  try {
    await mockServer.stop();
  } catch {
  }
  workerState.studioDb?.close();
  workerState.studioDb = null;
}

// examples/plugins/api-studio/src/worker/credentials.ts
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
    const env = workerState.environments.find((e) => e.id === envId);
    if (env) {
      const existing = env.variables.find((v) => v.key === varKey);
      if (existing) {
        existing.secret = true;
        existing.value = "";
        existing.hasSecret = true;
      } else {
        env.variables.push({
          id: `var-${randomUUID5().slice(0, 8)}`,
          key: varKey,
          value: "",
          secret: true,
          enabled: true,
          hasSecret: true
        });
      }
      env.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      workerState.studioDb?.replaceEnvironments(workerState.environments);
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
  },
  async getScopedAuthSecret(scopeKind, scopeId) {
    try {
      const val = await bridge.hostCall("credentials", "get", {
        key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId)
      });
      return typeof val === "string" ? val : null;
    } catch {
      return null;
    }
  },
  async getOAuth2Token(scopeKind, scopeId, tokenKind) {
    try {
      const val = await bridge.hostCall("credentials", "get", {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, tokenKind)
      });
      return typeof val === "string" && val.length > 0 ? val : null;
    } catch {
      return null;
    }
  },
  async setOAuth2Tokens(scopeKind, scopeId, tokens) {
    await bridge.hostCall("credentials", "set", {
      key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, "access"),
      value: tokens.accessToken
    });
    if (tokens.refreshToken) {
      await bridge.hostCall("credentials", "set", {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, "refresh"),
        value: tokens.refreshToken
      });
    }
    updateScopeOAuth2Meta(scopeKind, scopeId, {
      hasAccessToken: true,
      ...tokens.refreshToken ? { hasRefreshToken: true } : {},
      ...tokens.expiresAt ? { expiresAt: tokens.expiresAt } : {}
    });
  }
};
function updateScopeOAuth2Meta(scopeKind, scopeId, meta) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (scopeKind === "collection") {
    const col = workerState.collections.find((c) => c.id === scopeId);
    if (col?.defaults?.auth?.type === "oauth2") {
      col.defaults = {
        ...col.defaults,
        auth: {
          ...col.defaults.auth,
          hasAccessToken: meta.hasAccessToken,
          ...meta.hasRefreshToken !== void 0 ? { hasRefreshToken: meta.hasRefreshToken } : {},
          expiresAt: meta.expiresAt
        }
      };
      col.updatedAt = now;
      workerState.studioDb?.updateCollectionMeta(col.id, {
        defaults: col.defaults,
        updatedAt: now
      });
    }
  } else if (scopeKind === "folder") {
    for (const col of workerState.collections) {
      const folder = col.folders.find((f) => f.id === scopeId);
      if (folder?.defaults?.auth?.type === "oauth2") {
        folder.defaults = {
          ...folder.defaults,
          auth: {
            ...folder.defaults.auth,
            hasAccessToken: meta.hasAccessToken,
            ...meta.hasRefreshToken !== void 0 ? { hasRefreshToken: meta.hasRefreshToken } : {},
            expiresAt: meta.expiresAt
          }
        };
        col.updatedAt = now;
        workerState.studioDb?.replaceCollectionFolders(col.id, col.folders);
        break;
      }
    }
  } else {
    const found = findEndpointById(scopeId);
    if (found?.endpoint.auth.type === "oauth2") {
      found.endpoint.auth = {
        ...found.endpoint.auth,
        hasAccessToken: meta.hasAccessToken,
        ...meta.hasRefreshToken !== void 0 ? { hasRefreshToken: meta.hasRefreshToken } : {},
        expiresAt: meta.expiresAt
      };
      found.endpoint.updatedAt = now;
      workerState.studioDb?.upsertEndpoint(found.collection.id, found.endpoint);
    }
  }
}
function isTemplateExpr(value) {
  return /\{\{[^}]+\}\}/u.test(value);
}
async function sanitizeScopeDefaultsForPersistence(scopeKind, scopeId, defaults) {
  if (!defaults?.auth) return defaults;
  const auth = defaults.auth;
  let secretValue = "";
  let safeAuth = auth;
  if (auth.type === "bearer" && auth.token?.trim() && !isTemplateExpr(auth.token.trim())) {
    secretValue = auth.token.trim();
    safeAuth = { ...auth, token: "", hasStoredSecret: true };
  } else if (auth.type === "basic" && auth.password?.trim() && !isTemplateExpr(auth.password.trim())) {
    secretValue = auth.password.trim();
    safeAuth = { ...auth, password: "", hasStoredSecret: true };
  } else if (auth.type === "apikey" && auth.value?.trim() && !isTemplateExpr(auth.value.trim())) {
    secretValue = auth.value.trim();
    safeAuth = { ...auth, value: "", hasStoredSecret: true };
  } else if (auth.type === "oauth2" && auth.clientSecret?.trim() && !isTemplateExpr(auth.clientSecret.trim())) {
    secretValue = auth.clientSecret.trim();
    safeAuth = { ...auth, clientSecret: "", hasStoredSecret: true };
  }
  if (secretValue) {
    await bridge.hostCall("credentials", "set", {
      key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
      value: secretValue
    });
  }
  return { ...defaults, auth: safeAuth };
}
async function buildEnvTemplateResolver(envId) {
  const env = resolveActiveEnvironment(envId ?? workerState.activeEnvId);
  const vars = {};
  if (env) {
    if (env.baseUrl) vars.baseUrl = env.baseUrl;
    for (const v of env.variables) {
      if (!v.enabled || !v.key.trim()) continue;
      if (v.secret) {
        const val = await secretResolver.getEnvSecret(env.id, v.key.trim());
        if (typeof val === "string") vars[v.key.trim()] = val;
      } else {
        vars[v.key.trim()] = v.value;
      }
    }
  }
  return (raw) => resolveTemplateString(raw, { variables: vars });
}
function upsertNonSecretEnvVar(envId, varKey, value) {
  const env = workerState.environments.find((e) => e.id === envId);
  if (!env) return;
  const existing = env.variables.find((v) => v.key === varKey);
  if (existing) {
    existing.value = value;
    existing.secret = false;
  } else {
    env.variables.push({
      id: `var-${randomUUID5().slice(0, 8)}`,
      key: varKey,
      value,
      secret: false,
      enabled: true
    });
  }
  env.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  workerState.studioDb?.replaceEnvironments(workerState.environments);
}
async function buildBootstrapPayload(requestedCollectionId) {
  const summaries = listAllCollectionSummaries();
  const preferredId = requestedCollectionId ?? workerState.activeCollectionId;
  const resolvedActiveId = preferredId && summaries.some((c) => c.id === preferredId) ? preferredId : summaries[0]?.id ?? null;
  workerState.activeCollectionId = resolvedActiveId;
  const credKeys = await listCredentialKeys();
  const safeEnvs = workerState.environments.map((env) => ({
    ...env,
    variables: env.variables.map(
      (v) => v.secret ? {
        ...v,
        value: "",
        hasSecret: credKeys.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key))
      } : v
    )
  }));
  const safeApifox = {
    ...workerState.apifoxConfig,
    hasToken: credKeys.has(apifoxTokenCredentialKey(PROJECT_ID))
  };
  return {
    storageMode: workerState.studioDb ? "sqlite" : "memory",
    migratedFromKv: workerState.studioDb ? workerState.studioDb.hasMigratedFromKv() : false,
    collections: summaries,
    activeCollectionId: resolvedActiveId,
    activeCollectionIndex: resolvedActiveId ? getCollectionIndexPayload(resolvedActiveId) : null,
    environments: safeEnvs,
    activeEnvironmentId: workerState.activeEnvId,
    cookieJar: workerState.cookies,
    apifoxConfig: safeApifox,
    history: workerState.history,
    mock: mockServer.getState()
  };
}
async function buildSafeSnapshot(options) {
  const keySet = await listCredentialKeys();
  const safeEnvs = workerState.environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? "" : v.value,
      hasSecret: v.secret ? keySet.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key)) : void 0
    }))
  }));
  const hasApifoxToken = keySet.has(apifoxTokenCredentialKey(PROJECT_ID));
  workerState.apifoxConfig = { ...workerState.apifoxConfig, hasToken: hasApifoxToken };
  return {
    ...options?.omitCollections ? {} : { collections: workerState.collections },
    environments: safeEnvs,
    activeEnvId: workerState.activeEnvId,
    history: workerState.history,
    cookies: workerState.cookies,
    apifox: workerState.apifoxConfig,
    mock: mockServer.getState(),
    cliTools: workerState.cliTools
  };
}

// examples/plugins/api-studio/src/worker/collection-runner.ts
import { randomUUID as randomUUID6 } from "node:crypto";

// examples/plugins/api-studio/src/shared/cases.ts
function cloneRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({ ...row }));
}
function cloneBody(body) {
  return {
    ...body,
    ...body.formRows ? { formRows: body.formRows.map((r) => ({ ...r })) } : {},
    ...body.graphql ? { graphql: { ...body.graphql } } : {}
  };
}
function cloneAssertions(assertions) {
  if (!Array.isArray(assertions)) return [];
  return assertions.map((a) => ({ ...a }));
}
function materializeEndpointForCase(baseEndpoint, testCase) {
  return {
    ...baseEndpoint,
    pathParams: testCase.pathParams ? cloneRows(testCase.pathParams) : cloneRows(baseEndpoint.pathParams),
    params: cloneRows(testCase.params),
    headers: cloneRows(testCase.headers),
    cookies: testCase.cookies ? cloneRows(testCase.cookies) : cloneRows(baseEndpoint.cookies),
    body: cloneBody(testCase.body),
    assertions: cloneAssertions(testCase.assertions),
    expectedResponseStatus: testCase.expectedResponseStatus ?? baseEndpoint.expectedResponseStatus
  };
}
function expandRunTargetsWithCases(endpoints, includeCases = true) {
  const out = [];
  for (const ep of endpoints) {
    const cases = includeCases && Array.isArray(ep.cases) ? ep.cases : [];
    if (cases.length === 0) {
      out.push({ endpoint: ep });
      continue;
    }
    for (const tc of cases) {
      out.push({
        endpoint: materializeEndpointForCase(ep, tc),
        caseId: tc.id,
        caseName: tc.name
      });
    }
  }
  return out;
}

// examples/plugins/api-studio/src/shared/test-data.ts
var MAX_TEST_DATASET_ROWS = 100;
var MAX_TEST_DATASET_BYTES = 512 * 1024;
function collectBaseSecretKeys(baseEnv) {
  const set = /* @__PURE__ */ new Set();
  if (!baseEnv) return set;
  for (const v of baseEnv.variables) {
    if (v.secret && v.key.trim()) set.add(v.key.trim());
  }
  return set;
}
function extractDatasetRowSecretValues(row, baseEnv) {
  const baseSecretKeys = collectBaseSecretKeys(baseEnv);
  const secrets = [];
  for (const [k, v] of Object.entries(row)) {
    if ((isSensitiveEnvKey(k) || baseSecretKeys.has(k.trim())) && v && v.length >= 4) {
      secrets.push(v);
    }
  }
  return secrets;
}
function extractDatasetRowSecretKeys(row, baseEnv) {
  const baseSecretKeys = collectBaseSecretKeys(baseEnv);
  const keys = [];
  for (const k of Object.keys(row)) {
    const trimmed = k.trim();
    if (trimmed && (isSensitiveEnvKey(trimmed) || baseSecretKeys.has(trimmed))) {
      keys.push(trimmed);
    }
  }
  return keys;
}
function mergeEnvWithDatasetRow(baseEnv, row) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const baseVars = baseEnv ? baseEnv.variables.map((v) => ({ ...v })) : [];
  const rowKeys = new Set(Object.keys(row));
  const filteredBase = baseVars.filter((v) => !rowKeys.has(v.key.trim()));
  const injectedVars = Object.entries(row).map(([key, value], idx) => ({
    id: `ds-var-${idx}-${key}`,
    key,
    value,
    enabled: true,
    secret: false
  }));
  return {
    id: baseEnv?.id ?? "env-dataset-ephemeral",
    name: baseEnv?.name ?? "Dataset Iteration",
    baseUrl: baseEnv?.baseUrl ?? "",
    variables: [...filteredBase, ...injectedVars],
    updatedAt: now
  };
}
function buildDatasetRowLabel(row, index) {
  const preferred = row["name"] || row["case"] || row["caseName"] || row["label"] || row["id"];
  if (preferred && preferred.trim()) {
    return `#${index + 1} ${preferred.trim().slice(0, 48)}`;
  }
  const firstEntry = Object.entries(row).find(([k, v]) => !isSensitiveEnvKey(k) && v.trim());
  if (firstEntry) {
    return `#${index + 1} ${firstEntry[0]}=${firstEntry[1].slice(0, 32)}`;
  }
  return `#${index + 1}`;
}

// examples/plugins/api-studio/src/worker/collection-runner.ts
function resolveSchemaRootDocForCollection(collectionId) {
  const targetColId = collectionId ?? workerState.activeCollectionId ?? workerState.collections[0]?.id ?? null;
  if (!targetColId) return void 0;
  if (workerState.studioDb) {
    const map = workerState.studioDb.getSchemaMapForCollection(targetColId);
    return buildSchemaRootDoc(map);
  }
  const memCol = workerState.collections.find((c) => c.id === targetColId);
  return buildSchemaRootDoc(memCol?.schemas);
}
async function executeCollectionRun(params) {
  if (workerState.collections.length === 0) {
    await runWorkspaceScan();
  }
  const requestedCollectionId = params.collectionId;
  const col = requestedCollectionId ? workerState.collections.find(
    (c) => c.id === requestedCollectionId || c.name.toLowerCase() === requestedCollectionId.toLowerCase()
  ) : workerState.collections[0];
  if (!col) {
    throw new Error(
      requestedCollectionId ? `Collection "${requestedCollectionId}" not found.` : "No collections available. Import an OpenAPI/Postman spec or run /api-scan first."
    );
  }
  const requestedFolderId = params.folderId;
  const folder = requestedFolderId ? col.folders.find(
    (f) => f.id === requestedFolderId || f.name.toLowerCase() === requestedFolderId.toLowerCase()
  ) : null;
  const baseEndpoints = params.folderId ? col.endpoints.filter((ep) => ep.folderId === (folder?.id ?? params.folderId)) : col.endpoints;
  const endpointFilter = params.endpointIds && params.endpointIds.length > 0 ? new Set(params.endpointIds) : null;
  const targetEndpoints = endpointFilter ? baseEndpoints.filter((ep) => endpointFilter.has(ep.id)) : baseEndpoints;
  const runTargets = expandRunTargetsWithCases(targetEndpoints, true);
  const runId = `run-${randomUUID6().slice(0, 10)}`;
  const startedAt = (/* @__PURE__ */ new Date()).toISOString();
  const startMs = Date.now();
  const env = resolveActiveEnvironment(params.envId);
  const safeDatasetRows = Array.isArray(params.datasetRows) ? params.datasetRows.slice(0, MAX_TEST_DATASET_ROWS).map((raw) => {
    const clean = /* @__PURE__ */ Object.create(null);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        const key = k.trim();
        if (!key || key === "__proto__" || key === "constructor" || key === "prototype")
          continue;
        clean[key] = typeof v === "string" ? v : String(v ?? "");
      }
    }
    return clean;
  }) : [];
  if (safeDatasetRows.length > 0) {
    const serializedBytes = Buffer.byteLength(JSON.stringify(safeDatasetRows), "utf8");
    if (serializedBytes > MAX_TEST_DATASET_BYTES) {
      throw new Error(
        `Test dataset exceeds the ${Math.round(MAX_TEST_DATASET_BYTES / 1024)} KB limit.`
      );
    }
  }
  const iterations = safeDatasetRows.length > 0 ? safeDatasetRows.map((row, idx) => ({ row, label: buildDatasetRowLabel(row, idx) })) : [{ row: null }];
  const totalRuns = runTargets.length * iterations.length;
  const datasetName = typeof params.datasetName === "string" && params.datasetName.trim() ? params.datasetName.trim() : safeDatasetRows.length > 0 ? "Test Dataset" : void 0;
  params.onChunk?.({
    kind: "start",
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    ...datasetName ? { datasetName } : {},
    ...safeDatasetRows.length > 0 ? { iterationCount: safeDatasetRows.length } : {},
    total: totalRuns
  });
  const items = [];
  let passedCount = 0;
  let failedCount = 0;
  let stopped = false;
  for (let iterIdx = 0; iterIdx < iterations.length && !stopped; iterIdx++) {
    const iter = iterations[iterIdx];
    if (!iter) continue;
    const iterEnv = iter.row ? mergeEnvWithDatasetRow(env, iter.row) : env;
    const iterSecrets = iter.row ? extractDatasetRowSecretValues(iter.row, env) : void 0;
    const iterSecretKeys = iter.row ? extractDatasetRowSecretKeys(iter.row, env) : void 0;
    const iterSecretResolver = iter.row ? { ...secretResolver, setEnvSecret: async () => {
    } } : secretResolver;
    for (let i = 0; i < runTargets.length; i++) {
      if (params.isCancelled?.()) {
        stopped = true;
        break;
      }
      let remainingTimeoutMs;
      if (typeof params.maxDurationMs === "number") {
        const elapsed = Date.now() - startMs;
        const remaining = params.maxDurationMs - elapsed;
        if (remaining < 500) {
          stopped = true;
          break;
        }
        remainingTimeoutMs = remaining;
      }
      const target = runTargets[i];
      if (!target) continue;
      const ep = target.endpoint;
      const execRes = await executeHttpRequest({
        endpoint: ep,
        collection: col,
        schemaRootDoc: resolveSchemaRootDocForCollection(col.id),
        environment: iterEnv,
        secrets: iterSecretResolver,
        cookieJar: workerState.cookies,
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: remainingTimeoutMs,
        allowLongTimeout: params.allowLongTimeout,
        blockCloudMetadata: params.blockCloudMetadata !== false,
        extraSecretValues: iterSecrets,
        extraSecretKeys: iterSecretKeys,
        onNonSecretExtracted: iter.row ? void 0 : env ? upsertNonSecretEnvVar : void 0
      });
      if (execRes.updatedCookieJar) {
        workerState.cookies = execRes.updatedCookieJar;
        workerState.studioDb?.setMeta("cookieJar", workerState.cookies);
      }
      pushHistory(execRes.historyEntry);
      const safeAssertions = redactAssertions(execRes.response.assertions, execRes.secretValues);
      const failedAssertions = safeAssertions.filter((a) => !a.passed);
      const schemaValid = execRes.response.schemaValidation?.checked ? execRes.response.schemaValidation.valid : void 0;
      const safeViolations = execRes.response.schemaValidation?.violations ? redactSchemaViolations(execRes.response.schemaValidation.violations, execRes.secretValues) : void 0;
      const itemPassed = !execRes.response.error && execRes.response.ok && failedAssertions.length === 0 && schemaValid !== false;
      if (itemPassed) passedCount += 1;
      else failedCount += 1;
      const seqIndex = iterIdx * runTargets.length + i + 1;
      const item = {
        index: seqIndex,
        total: totalRuns,
        endpointId: ep.id,
        endpointName: target.caseName ? `${ep.name} \xB7 ${target.caseName}` : ep.name,
        ...iter.row ? { iterationIndex: iterIdx + 1, rowLabel: iter.label } : {},
        ...target.caseId ? { caseId: target.caseId } : {},
        ...target.caseName ? { caseName: target.caseName } : {},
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
        stopped = true;
        break;
      }
    }
  }
  const summary = {
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    ...datasetName ? { datasetName } : {},
    ...safeDatasetRows.length > 0 ? { iterationCount: safeDatasetRows.length } : {},
    startedAt,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: Math.max(0, Date.now() - startMs),
    total: totalRuns,
    passed: passedCount,
    failed: failedCount,
    items
  };
  params.onChunk?.({ kind: "summary", runId, summary });
  return summary;
}
function drainStream(state) {
  if (state.cancelled) return;
  while (state.queue.length > 0 && state.sentBytes - state.ackedBytes < STREAM_WINDOW_BYTES) {
    const chunk = state.queue.shift();
    if (chunk === void 0) break;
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
      datasetRows: Array.isArray(input.datasetRows) ? input.datasetRows : void 0,
      datasetName: typeof input.datasetName === "string" ? input.datasetName : void 0,
      stopOnError: Boolean(input.stopOnError),
      blockCloudMetadata: input.blockCloudMetadata !== false,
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

// examples/plugins/api-studio/src/worker/handlers/auth.ts
async function handleAuthRpc(method, input) {
  switch (method) {
    case "secrets.setEndpointAuth": {
      const endpointId = String(input.endpointId ?? "").trim();
      const value = String(input.value ?? "");
      if (!endpointId) throw new Error("endpointId is required.");
      const credKey = endpointAuthCredentialKey(PROJECT_ID, endpointId);
      if (value) {
        await bridge.hostCall("credentials", "set", { key: credKey, value });
      } else {
        await bridge.hostCall("credentials", "delete", { key: credKey });
      }
      return { ok: true, hasStoredSecret: Boolean(value) };
    }
    case "secrets.setScopedAuth": {
      const scopeKindRaw = String(input.scopeKind ?? "endpoint").trim();
      const scopeKind = scopeKindRaw === "collection" || scopeKindRaw === "folder" ? scopeKindRaw : "endpoint";
      const scopeId = String(input.scopeId ?? "").trim();
      const value = String(input.value ?? "");
      if (!scopeId) throw new Error("scopeId is required.");
      const credKey = scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId);
      if (value) {
        await bridge.hostCall("credentials", "set", { key: credKey, value });
      } else {
        await bridge.hostCall("credentials", "delete", { key: credKey });
      }
      return { ok: true, hasStoredSecret: Boolean(value) };
    }
    case "oauth2.fetchToken": {
      const scopeKindRaw = String(input.scopeKind ?? "endpoint").trim();
      const scopeKind = scopeKindRaw === "collection" || scopeKindRaw === "folder" ? scopeKindRaw : "endpoint";
      const scopeId = String(input.scopeId ?? "").trim();
      const config = input.config;
      if (!scopeId || !config || config.type !== "oauth2") {
        throw new Error("scopeId and oauth2 config are required.");
      }
      const envId = typeof input.envId === "string" ? input.envId : workerState.activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      let clientSecret = config.clientSecret?.trim() || "";
      if (clientSecret && !isTemplateExpr(clientSecret)) {
        await bridge.hostCall("credentials", "set", {
          key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
          value: clientSecret
        });
      } else if (!clientSecret) {
        clientSecret = await secretResolver.getScopedAuthSecret?.(scopeKind, scopeId) || "";
      }
      const grantType = input.grantType === "refresh_token" ? "refresh_token" : "client_credentials";
      const refreshToken = grantType === "refresh_token" ? await secretResolver.getOAuth2Token?.(scopeKind, scopeId, "refresh") || void 0 : void 0;
      const tokenRes = await fetchOAuth2Token({
        config,
        grantType,
        clientSecret,
        refreshToken,
        resolveTemplate,
        blockCloudMetadata: input.blockCloudMetadata !== false
      });
      await secretResolver.setOAuth2Tokens?.(scopeKind, scopeId, {
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken ?? refreshToken,
        expiresAt: tokenRes.expiresAt
      });
      return {
        ok: true,
        hasAccessToken: true,
        hasRefreshToken: Boolean(tokenRes.refreshToken || refreshToken),
        hasStoredSecret: Boolean(clientSecret),
        tokenType: tokenRes.tokenType,
        scope: tokenRes.scope,
        expiresAt: tokenRes.expiresAt
      };
    }
    case "oauth2.startPkce": {
      const config = input.config;
      if (!config || config.type !== "oauth2") {
        throw new Error("oauth2 config is required.");
      }
      const envId = typeof input.envId === "string" ? input.envId : workerState.activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      return await pkceSessions.startSession(config, resolveTemplate);
    }
    case "oauth2.pollPkce": {
      const sessionId = String(input.sessionId ?? "").trim();
      if (!sessionId) throw new Error("sessionId is required.");
      return pkceSessions.getSessionStatus(sessionId);
    }
    case "oauth2.exchangeCode": {
      const scopeKindRaw = String(input.scopeKind ?? "endpoint").trim();
      const scopeKind = scopeKindRaw === "collection" || scopeKindRaw === "folder" ? scopeKindRaw : "endpoint";
      const scopeId = String(input.scopeId ?? "").trim();
      const sessionId = String(input.sessionId ?? "").trim();
      const manualInput = typeof input.codeOrUrl === "string" ? input.codeOrUrl : void 0;
      const config = input.config;
      if (!scopeId || !config || config.type !== "oauth2") {
        throw new Error("scopeId and oauth2 config are required.");
      }
      const consumed = pkceSessions.consumeSession(sessionId, manualInput);
      const envId = typeof input.envId === "string" ? input.envId : workerState.activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      let clientSecret = config.clientSecret?.trim() || "";
      if (clientSecret && !isTemplateExpr(clientSecret)) {
        await bridge.hostCall("credentials", "set", {
          key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
          value: clientSecret
        });
      } else if (!clientSecret) {
        clientSecret = await secretResolver.getScopedAuthSecret?.(scopeKind, scopeId) || "";
      }
      const tokenRes = await fetchOAuth2Token({
        config,
        grantType: "authorization_code",
        clientSecret,
        code: consumed.code,
        codeVerifier: consumed.codeVerifier,
        redirectUri: consumed.redirectUri || config.redirectUri,
        resolveTemplate,
        blockCloudMetadata: input.blockCloudMetadata !== false
      });
      await secretResolver.setOAuth2Tokens?.(scopeKind, scopeId, {
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken,
        expiresAt: tokenRes.expiresAt
      });
      return {
        ok: true,
        hasAccessToken: true,
        hasRefreshToken: Boolean(tokenRes.refreshToken),
        hasStoredSecret: Boolean(clientSecret),
        tokenType: tokenRes.tokenType,
        scope: tokenRes.scope,
        expiresAt: tokenRes.expiresAt
      };
    }
    case "oauth2.clearToken": {
      const scopeKindRaw = String(input.scopeKind ?? "endpoint").trim();
      const scopeKind = scopeKindRaw === "collection" || scopeKindRaw === "folder" ? scopeKindRaw : "endpoint";
      const scopeId = String(input.scopeId ?? "").trim();
      if (!scopeId) throw new Error("scopeId is required.");
      await bridge.hostCall("credentials", "delete", {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, "access")
      }).catch(() => void 0);
      await bridge.hostCall("credentials", "delete", {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, "refresh")
      }).catch(() => void 0);
      updateScopeOAuth2Meta(scopeKind, scopeId, {
        hasAccessToken: false,
        hasRefreshToken: false,
        expiresAt: void 0
      });
      return { ok: true };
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
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    case "env.deleteSecret": {
      const envId = String(input.envId ?? "").trim();
      const key = String(input.key ?? "").trim();
      if (!envId || !key) throw new Error("envId and key are required.");
      await bridge.hostCall("credentials", "delete", {
        key: envSecretCredentialKey(PROJECT_ID, envId, key)
      });
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    case "cookies.upsert": {
      const domain = normalizeCookieDomain(String(input.domain ?? ""));
      const name = String(input.name ?? "").trim();
      const value = String(input.value ?? "");
      const path = normalizeCookiePath(typeof input.path === "string" ? input.path : "/");
      if (!domain || !name) {
        throw new Error("domain and name are required.");
      }
      const entry = {
        id: typeof input.id === "string" && input.id.trim() ? input.id.trim() : `ck:${domain}:${path}:${name}`,
        domain,
        hostOnly: input.hostOnly === true,
        path,
        name,
        value,
        ...typeof input.expires === "string" && input.expires.trim() ? { expires: input.expires.trim() } : {},
        ...input.httpOnly === true ? { httpOnly: true } : {},
        ...input.secure === true ? { secure: true } : {},
        ...typeof input.sameSite === "string" && input.sameSite.trim() ? { sameSite: input.sameSite.trim() } : {},
        enabled: input.enabled !== false,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      workerState.cookies = applySetCookiesToJar(workerState.cookies, [{ entry, deleted: false }]);
      workerState.studioDb?.setMeta("cookieJar", workerState.cookies);
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    case "cookies.delete": {
      const id = String(input.id ?? "").trim();
      if (id) {
        workerState.cookies = workerState.cookies.filter((c) => c.id !== id);
        workerState.studioDb?.setMeta("cookieJar", workerState.cookies);
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    case "cookies.clear": {
      const domain = typeof input.domain === "string" ? normalizeCookieDomain(input.domain) : "";
      workerState.cookies = domain ? workerState.cookies.filter((c) => normalizeCookieDomain(c.domain) !== domain) : [];
      workerState.studioDb?.setMeta("cookieJar", workerState.cookies);
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/worker/handlers/collections.ts
async function handleCollectionsRpc(method, input) {
  switch (method) {
    case "collections.getIndex": {
      const collectionId = String(input.collectionId ?? "").trim();
      if (!collectionId) throw new Error("collectionId is required.");
      const payload = getCollectionIndexPayload(collectionId);
      if (!payload) throw new Error(`Collection "${collectionId}" not found.`);
      workerState.activeCollectionId = collectionId;
      workerState.studioDb?.setMeta("activeCollectionId", collectionId);
      return payload;
    }
    case "collections.setActive": {
      const collectionId = typeof input.collectionId === "string" && input.collectionId.trim() ? input.collectionId.trim() : null;
      workerState.activeCollectionId = collectionId;
      workerState.studioDb?.setMeta("activeCollectionId", collectionId);
      return { ok: true, activeCollectionId: workerState.activeCollectionId };
    }
    case "collections.upsert": {
      const col = input.collection;
      if (!col || !col.id || !col.name) throw new Error("Valid collection is required.");
      workerState.studioDb?.upsertCollection(col);
      workerState.studioDb?.setMeta("activeCollectionId", col.id);
      const idx = workerState.collections.findIndex((c) => c.id === col.id);
      if (idx >= 0) {
        workerState.collections[idx] = col;
      } else {
        workerState.collections.push(col);
      }
      workerState.activeCollectionId = col.id;
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return {
        ok: true,
        collectionIndex: getCollectionIndexPayload(col.id),
        collections: listAllCollectionSummaries()
      };
    }
    case "collections.delete": {
      const collectionId = String(input.collectionId ?? "").trim();
      if (!collectionId) throw new Error("collectionId is required.");
      const nextCollections = workerState.collections.filter((c) => c.id !== collectionId);
      const nextActiveId = workerState.activeCollectionId === collectionId ? nextCollections[0]?.id ?? null : workerState.activeCollectionId;
      workerState.studioDb?.deleteCollection(collectionId);
      if (workerState.activeCollectionId === collectionId) {
        workerState.studioDb?.setMeta("activeCollectionId", nextActiveId);
      }
      workerState.collections = nextCollections;
      workerState.activeCollectionId = nextActiveId;
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return {
        ok: true,
        activeCollectionId: workerState.activeCollectionId,
        collections: listAllCollectionSummaries(),
        activeCollectionIndex: workerState.activeCollectionId ? getCollectionIndexPayload(workerState.activeCollectionId) : null
      };
    }
    case "folders.upsert": {
      const collectionId = String(input.collectionId ?? "").trim();
      const folders = Array.isArray(input.folders) ? input.folders : null;
      if (!collectionId || !folders) {
        throw new Error("collectionId and folders array are required.");
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      const safeFolders = [];
      for (const f of folders) {
        if (f.defaults) {
          safeFolders.push({
            ...f,
            defaults: await sanitizeScopeDefaultsForPersistence("folder", f.id, f.defaults)
          });
        } else {
          safeFolders.push(f);
        }
      }
      workerState.studioDb?.replaceCollectionFolders(collectionId, safeFolders);
      col.folders = safeFolders;
      col.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      return { ok: true, folders: col.folders };
    }
    case "collections.updateMeta": {
      const collectionId = String(input.collectionId ?? "").trim();
      if (!collectionId) throw new Error("collectionId is required.");
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const patch = { updatedAt };
      if (typeof input.name === "string" && input.name.trim()) {
        col.name = input.name.trim();
        patch.name = col.name;
      }
      if (typeof input.version === "string") {
        col.version = input.version;
        patch.version = col.version;
      }
      if (typeof input.description === "string") {
        col.description = input.description;
        patch.description = col.description;
      }
      if (Array.isArray(input.servers)) {
        col.servers = input.servers;
        patch.servers = col.servers;
      }
      if ("defaults" in input) {
        col.defaults = await sanitizeScopeDefaultsForPersistence(
          "collection",
          collectionId,
          input.defaults
        );
        patch.defaults = col.defaults;
      }
      if (Array.isArray(input.wsSessions)) {
        col.wsSessions = input.wsSessions;
        patch.wsSessions = col.wsSessions;
      }
      if ("source" in input) {
        col.source = input.source;
        patch.source = col.source;
      }
      col.updatedAt = updatedAt;
      workerState.studioDb?.updateCollectionMeta(collectionId, patch);
      return {
        ok: true,
        collection: buildCollectionSummaryFromMemory(col)
      };
    }
    case "endpoints.get": {
      const endpointId = String(input.endpointId ?? "").trim();
      if (!endpointId) throw new Error("endpointId is required.");
      if (workerState.studioDb) {
        const found2 = workerState.studioDb.getEndpoint(endpointId);
        if (!found2) throw new Error(`Endpoint "${endpointId}" not found.`);
        return found2;
      }
      const found = findEndpointById(endpointId);
      if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
      return {
        collectionId: found.collection.id,
        collectionName: found.collection.name,
        endpoint: found.endpoint
      };
    }
    case "endpoints.upsert": {
      const collectionId = String(input.collectionId ?? "").trim();
      const endpoint = input.endpoint;
      if (!collectionId || !endpoint || !endpoint.id) {
        throw new Error("collectionId and valid endpoint are required.");
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      workerState.studioDb?.upsertEndpoint(collectionId, endpoint);
      const epIdx = col.endpoints.findIndex((e) => e.id === endpoint.id);
      if (epIdx >= 0) {
        col.endpoints[epIdx] = endpoint;
      } else {
        col.endpoints.push(endpoint);
      }
      col.updatedAt = endpoint.updatedAt || (/* @__PURE__ */ new Date()).toISOString();
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return {
        ok: true,
        indexItem: toEndpointIndexItem(endpoint)
      };
    }
    case "endpoints.delete": {
      const collectionId = String(input.collectionId ?? "").trim();
      const endpointId = String(input.endpointId ?? "").trim();
      if (!collectionId || !endpointId) {
        throw new Error("collectionId and endpointId are required.");
      }
      workerState.studioDb?.deleteEndpoint(collectionId, endpointId);
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (col) {
        col.endpoints = col.endpoints.filter((e) => e.id !== endpointId);
      }
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return { ok: true };
    }
    case "environments.save": {
      if (Array.isArray(input.environments)) {
        workerState.environments = input.environments;
      }
      if ("activeEnvironmentId" in input) {
        workerState.activeEnvId = typeof input.activeEnvironmentId === "string" ? input.activeEnvironmentId : null;
      }
      workerState.studioDb?.replaceEnvironments(workerState.environments);
      workerState.studioDb?.setMeta("activeEnvironmentId", workerState.activeEnvId);
      return { ok: true };
    }
    case "history.append": {
      const entry = input.entry;
      if (!entry || !entry.id) throw new Error("Valid history entry is required.");
      workerState.history = [entry, ...workerState.history.filter((h) => h.id !== entry.id)].slice(
        0,
        MAX_HISTORY_ENTRIES
      );
      workerState.studioDb?.appendHistory(entry);
      return { ok: true };
    }
    case "history.clear": {
      workerState.history = [];
      workerState.studioDb?.clearHistory();
      return { ok: true };
    }
    case "state.migrateFromKv": {
      let payload = input;
      const syncId = typeof input.syncId === "string" ? input.syncId.trim() : "";
      if (syncId) {
        const buf = pendingSyncBuffers.get(syncId);
        pendingSyncBuffers.delete(syncId);
        if (!buf || buf.received !== buf.total) {
          throw new Error("Incomplete chunked state.migrateFromKv payload.");
        }
        payload = JSON.parse(buf.chunks.join(""));
      }
      const nextCollections = Array.isArray(payload.collections) ? payload.collections : workerState.collections;
      const nextEnvironments = Array.isArray(payload.environments) ? payload.environments.map((env) => ({
        ...env,
        variables: (env.variables ?? []).map((v) => ({
          ...v,
          value: v.secret ? "" : v.value
        }))
      })) : workerState.environments;
      const nextActiveEnvId = "activeEnvironmentId" in payload ? typeof payload.activeEnvironmentId === "string" ? payload.activeEnvironmentId : null : workerState.activeEnvId;
      const nextActiveCollectionId = "activeCollectionId" in payload ? typeof payload.activeCollectionId === "string" ? payload.activeCollectionId : null : workerState.activeCollectionId;
      const nextCookies = Array.isArray(payload.cookies) ? sanitizeCookieJarEntries(payload.cookies) : workerState.cookies;
      const nextHistory = Array.isArray(payload.history) ? payload.history.slice(0, MAX_HISTORY_ENTRIES) : workerState.history;
      const nextApifoxConfig = payload.apifoxConfig && typeof payload.apifoxConfig === "object" ? { ...workerState.apifoxConfig, ...payload.apifoxConfig } : workerState.apifoxConfig;
      if (workerState.studioDb) {
        workerState.studioDb.replaceAllState({
          collections: nextCollections,
          environments: nextEnvironments,
          activeEnvironmentId: nextActiveEnvId,
          activeCollectionId: nextActiveCollectionId,
          apifoxConfig: nextApifoxConfig,
          cookieJar: nextCookies,
          history: nextHistory
        });
        workerState.studioDb.markMigratedFromKv();
      }
      workerState.collections = nextCollections;
      workerState.environments = nextEnvironments;
      workerState.activeEnvId = nextActiveEnvId;
      workerState.activeCollectionId = nextActiveCollectionId;
      workerState.cookies = nextCookies;
      workerState.history = nextHistory;
      workerState.apifoxConfig = nextApifoxConfig;
      if (mockServer.getState().running) mockServer.updateRoutes(workerState.collections);
      return await buildBootstrapPayload(workerState.activeCollectionId);
    }
    case "state.syncChunk": {
      const syncId = typeof input.syncId === "string" ? input.syncId.trim() : "";
      const index = typeof input.index === "number" && Number.isInteger(input.index) ? input.index : -1;
      const total = typeof input.total === "number" && Number.isInteger(input.total) ? input.total : 0;
      const data = typeof input.data === "string" ? input.data : "";
      if (!syncId || total < 1 || total > 500 || index < 0 || index >= total) {
        throw new Error("Invalid state.syncChunk payload.");
      }
      const now = Date.now();
      prunePendingSyncBuffers(now);
      let buf = pendingSyncBuffers.get(syncId);
      if (!buf) {
        if (pendingSyncBuffers.size >= MAX_PENDING_SYNC_BUFFERS) {
          const oldest = pendingSyncBuffers.keys().next().value;
          if (oldest !== void 0) pendingSyncBuffers.delete(oldest);
        }
        buf = { total, chunks: new Array(total), received: 0, totalBytes: 0, updatedAt: now };
        pendingSyncBuffers.set(syncId, buf);
      } else if (buf.total !== total) {
        throw new Error("Mismatched chunk total for state.syncChunk.");
      }
      const prevLen = buf.chunks[index]?.length ?? 0;
      const nextBytes = buf.totalBytes - prevLen + data.length;
      if (nextBytes > MAX_PENDING_SYNC_BYTES) {
        pendingSyncBuffers.delete(syncId);
        throw new Error("Chunked state.sync payload exceeds safety limit.");
      }
      if (buf.chunks[index] === void 0) {
        buf.received += 1;
      }
      buf.chunks[index] = data;
      buf.totalBytes = nextBytes;
      buf.updatedAt = now;
      return { ok: true, received: buf.received, total: buf.total };
    }
    case "state.sync": {
      const syncId = typeof input.syncId === "string" ? input.syncId.trim() : "";
      const allowCollectionReplace = !workerState.studioDb || workerState.studioDb.isEmpty() || input.forceReplaceAll === true;
      let incomingCollections = null;
      if (syncId) {
        const buf = pendingSyncBuffers.get(syncId);
        pendingSyncBuffers.delete(syncId);
        if (!buf || buf.received !== buf.total || buf.chunks.some((c) => typeof c !== "string")) {
          throw new Error("Incomplete chunked state.sync buffer.");
        }
        const parsedCols = JSON.parse(buf.chunks.join(""));
        if (!Array.isArray(parsedCols)) {
          throw new Error("Chunked state.sync collections payload must be an array.");
        }
        incomingCollections = parsedCols;
      } else if (Array.isArray(input.collections)) {
        incomingCollections = input.collections;
      }
      if (incomingCollections && allowCollectionReplace) {
        workerState.collections = incomingCollections;
      }
      if (Array.isArray(input.environments)) {
        workerState.environments = input.environments.map((env) => ({
          ...env,
          variables: (env.variables ?? []).map((v) => ({
            ...v,
            value: v.secret ? "" : v.value
          }))
        }));
      }
      if (typeof input.activeEnvId === "string" || input.activeEnvId === null) {
        workerState.activeEnvId = input.activeEnvId;
      }
      if (Array.isArray(input.history)) {
        workerState.history = input.history.slice(0, MAX_HISTORY_ENTRIES);
      }
      if (Array.isArray(input.cookies)) {
        workerState.cookies = sanitizeCookieJarEntries(input.cookies);
      }
      if (input.apifox && typeof input.apifox === "object") {
        const cfg = input.apifox;
        workerState.apifoxConfig = {
          baseUrl: cfg.baseUrl || workerState.apifoxConfig.baseUrl || "https://api.apifox.com",
          projectId: cfg.projectId ?? workerState.apifoxConfig.projectId,
          branchId: cfg.branchId,
          folderId: cfg.folderId,
          locale: cfg.locale || "zh-CN",
          hasToken: workerState.apifoxConfig.hasToken,
          lastSyncedAt: cfg.lastSyncedAt ?? workerState.apifoxConfig.lastSyncedAt
        };
      }
      if (workerState.studioDb) {
        if (allowCollectionReplace && incomingCollections) {
          workerState.studioDb.replaceAllState({
            collections: workerState.collections,
            environments: workerState.environments,
            activeEnvironmentId: workerState.activeEnvId,
            activeCollectionId: workerState.activeCollectionId,
            apifoxConfig: workerState.apifoxConfig,
            cookieJar: workerState.cookies,
            history: workerState.history
          });
        } else {
          if (Array.isArray(input.environments)) {
            workerState.studioDb.replaceEnvironments(workerState.environments);
          }
          if (typeof input.activeEnvId === "string" || input.activeEnvId === null) {
            workerState.studioDb.setMeta("activeEnvironmentId", workerState.activeEnvId);
          }
          if (Array.isArray(input.history)) {
            workerState.studioDb.replaceHistory(workerState.history);
          }
          if (Array.isArray(input.cookies)) {
            workerState.studioDb.setMeta("cookieJar", workerState.cookies);
          }
          if (input.apifox && typeof input.apifox === "object") {
            workerState.studioDb.setMeta("apifoxConfig", workerState.apifoxConfig);
          }
        }
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/worker/handlers/commands.ts
async function handleCommandsRpc(method, input) {
  switch (method) {
    case "commands.apiScan": {
      const res = await runWorkspaceScan();
      const totalEndpoints = workerState.collections.reduce(
        (sum, c) => sum + c.endpoints.length,
        0
      );
      const lines = [
        `Discovered spec files: ${res.discoveredFiles.length ? res.discoveredFiles.join(", ") : "(none)"}`,
        `Imported: +${res.added} new, ${res.updated} updated (${totalEndpoints} total endpoints across ${workerState.collections.length} workerState.collections)`
      ];
      if (res.cliTools.length > 0) {
        lines.push(
          `External CLI configs: ${res.cliTools.map((t) => `${t.kind} (${t.configPath})`).join(", ")}`
        );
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
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/shared/load-test.ts
var MAX_LOAD_TEST_REQUESTS = 200;
var MAX_LOAD_TEST_CONCURRENCY = 20;
var MAX_LOAD_TEST_DURATION_MS = 3e4;
function clampLoadTestConfig(input) {
  const rawTotal = typeof input?.totalRequests === "number" && Number.isFinite(input.totalRequests) ? Math.trunc(input.totalRequests) : 20;
  const totalRequests = Math.max(1, Math.min(MAX_LOAD_TEST_REQUESTS, rawTotal));
  const rawConc = typeof input?.concurrency === "number" && Number.isFinite(input.concurrency) ? Math.trunc(input.concurrency) : 5;
  const concurrency = Math.max(
    1,
    Math.min(MAX_LOAD_TEST_CONCURRENCY, Math.min(totalRequests, rawConc))
  );
  const rawTimeout = typeof input?.timeoutMs === "number" && Number.isFinite(input.timeoutMs) ? Math.trunc(input.timeoutMs) : 1e4;
  const timeoutMs = Math.max(500, Math.min(MAX_LOAD_TEST_DURATION_MS, rawTimeout));
  return { totalRequests, concurrency, timeoutMs };
}
function computePercentile(sortedAsc, p) {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil(p / 100 * sortedAsc.length) - 1)
  );
  return Math.round(sortedAsc[idx] ?? 0);
}
function computeLatencyStats(params) {
  const sorted = [...params.latenciesMs].sort((a, b) => a - b);
  const completed = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const safeDuration = Math.max(1, Math.round(params.totalDurationMs));
  const rps = Math.round(completed / (safeDuration / 1e3) * 10) / 10;
  const firstMs = sorted[0];
  const lastMs = sorted[completed - 1];
  return {
    url: params.url,
    method: params.method,
    totalPlanned: params.totalPlanned,
    completed,
    concurrency: params.concurrency,
    successCount: params.successCount,
    errorCount: params.errorCount,
    cancelled: params.cancelled,
    totalDurationMs: safeDuration,
    rps,
    minMs: firstMs !== void 0 ? Math.round(firstMs) : 0,
    avgMs: completed > 0 ? Math.round(sum / completed) : 0,
    p50Ms: computePercentile(sorted, 50),
    p90Ms: computePercentile(sorted, 90),
    p95Ms: computePercentile(sorted, 95),
    p99Ms: computePercentile(sorted, 99),
    maxMs: lastMs !== void 0 ? Math.round(lastMs) : 0,
    statusCounts: { ...params.statusCounts },
    sampleErrors: params.sampleErrors.slice(0, 5)
  };
}

// examples/plugins/api-studio/src/worker/handlers/http.ts
async function handleHttpRpc(method, input) {
  switch (method) {
    case "http.send": {
      const endpoint = input.endpoint;
      if (!endpoint || typeof endpoint !== "object") {
        throw new Error("endpoint object is required.");
      }
      const envId = typeof input.envId === "string" ? input.envId : workerState.activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const sendColId = (typeof input.collectionId === "string" && input.collectionId.trim() ? input.collectionId.trim() : null) ?? workerState.studioDb?.getEndpoint(endpoint.id)?.collectionId ?? findEndpointById(endpoint.id)?.collection.id ?? workerState.activeCollectionId;
      const sendCol = sendColId ? workerState.collections.find((c) => c.id === sendColId) ?? null : null;
      const result = await executeHttpRequest({
        endpoint,
        collection: sendCol,
        environment: env,
        secrets: secretResolver,
        cookieJar: workerState.cookies,
        schemaRootDoc: resolveSchemaRootDocForCollection(sendColId),
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: typeof input.timeoutMs === "number" ? input.timeoutMs : void 0,
        blockCloudMetadata: input.blockCloudMetadata !== false,
        onNonSecretExtracted: upsertNonSecretEnvVar
      });
      if (result.updatedCookieJar) {
        workerState.cookies = result.updatedCookieJar;
        workerState.studioDb?.setMeta("cookieJar", workerState.cookies);
      }
      pushHistory(result.historyEntry);
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      return {
        response: buildRedactedResponseForMcp(result.response, result.secretValues),
        historyEntry: result.historyEntry,
        extractedNonSecrets: result.extractedNonSecrets,
        extractedSecrets: result.extractedSecrets,
        snapshot
      };
    }
    case "http.loadTest.cancel": {
      if (!workerState.activeLoadTestController) return { ok: true, cancelled: false };
      workerState.activeLoadTestController.abort(new Error("Load test cancelled by user."));
      return { ok: true, cancelled: true };
    }
    case "http.loadTest": {
      if (workerState.activeLoadTestController) {
        throw new Error(
          "A load test is already in progress. Wait for it to finish before starting another."
        );
      }
      const endpoint = input.endpoint;
      if (!endpoint || typeof endpoint !== "object" || !String(endpoint.url ?? "").trim()) {
        throw new Error("endpoint object with a non-empty url is required.");
      }
      const loadController = new AbortController();
      workerState.activeLoadTestController = loadController;
      try {
        const cfg = clampLoadTestConfig({
          totalRequests: typeof input.totalRequests === "number" ? input.totalRequests : void 0,
          concurrency: typeof input.concurrency === "number" ? input.concurrency : void 0,
          timeoutMs: typeof input.timeoutMs === "number" ? input.timeoutMs : void 0
        });
        const envId = typeof input.envId === "string" ? input.envId : workerState.activeEnvId;
        const env = resolveActiveEnvironment(envId);
        const sendColId = (typeof input.collectionId === "string" && input.collectionId.trim() ? input.collectionId.trim() : null) ?? workerState.studioDb?.getEndpoint(endpoint.id)?.collectionId ?? findEndpointById(endpoint.id)?.collection.id ?? workerState.activeCollectionId;
        const sendCol = sendColId ? workerState.collections.find((c) => c.id === sendColId) ?? null : null;
        const readonlySecrets = {
          ...secretResolver,
          setEnvSecret: async () => {
          },
          setOAuth2Tokens: async () => {
          }
        };
        const latenciesMs = [];
        const statusCounts = {};
        const sampleErrors = [];
        let successCount = 0;
        let errorCount = 0;
        let nextIdx = 0;
        let cancelled = false;
        let redactedFinalUrl = redactUrl(endpoint.url);
        const startedAtMs = Date.now();
        const worker = async () => {
          while (true) {
            if (loadController.signal.aborted || Date.now() - startedAtMs >= MAX_LOAD_TEST_DURATION_MS) {
              cancelled = true;
              return;
            }
            const idx = nextIdx;
            if (idx >= cfg.totalRequests) return;
            nextIdx += 1;
            const remaining = MAX_LOAD_TEST_DURATION_MS - (Date.now() - startedAtMs);
            if (remaining <= 0) {
              cancelled = true;
              return;
            }
            const reqTimeout = Math.min(cfg.timeoutMs, remaining);
            const budgetedEndpoint = endpoint.settings?.timeoutMs && endpoint.settings.timeoutMs > reqTimeout ? { ...endpoint, settings: { ...endpoint.settings, timeoutMs: reqTimeout } } : endpoint;
            const execRes = await executeHttpRequest({
              endpoint: budgetedEndpoint,
              collection: sendCol,
              environment: env,
              secrets: readonlySecrets,
              cookieJar: workerState.cookies,
              schemaRootDoc: resolveSchemaRootDocForCollection(sendColId),
              resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
              timeoutMs: reqTimeout,
              allowLongTimeout: true,
              blockCloudMetadata: true,
              signal: loadController.signal,
              onNonSecretExtracted: void 0
            });
            if (loadController.signal.aborted) {
              cancelled = true;
              return;
            }
            redactedFinalUrl = redactUrl(
              execRes.response.resolvedUrl || endpoint.url,
              execRes.secretValues
            );
            latenciesMs.push(execRes.response.durationMs);
            if (execRes.response.status !== null) {
              const key = String(execRes.response.status);
              statusCounts[key] = (statusCounts[key] ?? 0) + 1;
            } else {
              statusCounts["ERR"] = (statusCounts["ERR"] ?? 0) + 1;
            }
            if (!execRes.response.error && execRes.response.ok) {
              successCount += 1;
            } else {
              errorCount += 1;
              if (sampleErrors.length < 5) {
                const rawErr = execRes.response.error || (execRes.response.status !== null ? `HTTP ${execRes.response.status}` : "Request failed");
                const cleanErr = redactSecretsInString(rawErr, execRes.secretValues);
                if (!sampleErrors.includes(cleanErr)) sampleErrors.push(cleanErr);
              }
            }
          }
        };
        const pool = Array.from({ length: cfg.concurrency }, () => worker());
        await Promise.all(pool);
        return computeLatencyStats({
          url: redactedFinalUrl,
          method: endpoint.method,
          totalPlanned: cfg.totalRequests,
          concurrency: cfg.concurrency,
          latenciesMs,
          totalDurationMs: Date.now() - startedAtMs,
          successCount,
          errorCount,
          cancelled,
          statusCounts,
          sampleErrors
        });
      } finally {
        if (workerState.activeLoadTestController === loadController) {
          workerState.activeLoadTestController = null;
        }
      }
    }
    case "graphql.introspect": {
      const endpoint = input.endpoint;
      if (!endpoint || typeof endpoint !== "object" || !String(endpoint.url ?? "").trim()) {
        throw new Error("endpoint object with a non-empty url is required.");
      }
      const envId = typeof input.envId === "string" ? input.envId : workerState.activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const introspectEndpoint = {
        ...endpoint,
        method: "POST",
        body: {
          mode: "graphql",
          content: "",
          graphql: {
            query: GRAPHQL_INTROSPECTION_QUERY,
            operationName: "IntrospectionQuery",
            variables: ""
          }
        },
        assertions: [],
        extractions: []
      };
      const gqlColId = (typeof input.collectionId === "string" && input.collectionId.trim() ? input.collectionId.trim() : null) ?? findEndpointById(endpoint.id)?.collection.id ?? workerState.activeCollectionId;
      const gqlCol = gqlColId ? workerState.collections.find((c) => c.id === gqlColId) ?? null : null;
      const result = await executeHttpRequest({
        endpoint: introspectEndpoint,
        collection: gqlCol,
        environment: env,
        secrets: secretResolver,
        timeoutMs: typeof input.timeoutMs === "number" && Number.isFinite(input.timeoutMs) ? Math.min(Math.max(Math.round(input.timeoutMs), 1e3), 6e4) : 15e3,
        blockCloudMetadata: true
      });
      const sourceUrl = redactUrl(result.response.resolvedUrl || endpoint.url, result.secretValues);
      if (result.response.error) {
        return {
          ok: false,
          error: redactSecretsInString(result.response.error, result.secretValues),
          status: result.response.status,
          sourceUrl
        };
      }
      const parsed = parseGraphqlIntrospection(result.response.body);
      if (!parsed.ok) {
        const statusPrefix = (result.response.status ?? 0) >= 400 ? `HTTP ${result.response.status} ${result.response.statusText}: ` : "";
        return {
          ok: false,
          error: redactSecretsInString(`${statusPrefix}${parsed.error}`, result.secretValues),
          status: result.response.status,
          sourceUrl
        };
      }
      return {
        ok: true,
        schema: parsed.schema,
        durationMs: result.response.durationMs,
        status: result.response.status,
        sourceUrl,
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/shared/hub-templates/ai-templates.ts
var openaiChatTemplate = {
  id: "openai-chat",
  name: "OpenAI Chat & Models API",
  provider: "OpenAI",
  category: "ai",
  version: "v1",
  authSummary: "Bearer Token",
  baseUrl: "https://api.openai.com/v1",
  endpointCount: 3,
  officialSpecUrl: "https://raw.githubusercontent.com/openai/openai-openapi/main/openapi.json",
  officialEndpointEstimate: "100+",
  officialSpecSizeHint: "~4.5 MB",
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
                            embedding: {
                              type: "array",
                              items: { type: "number", example: 0.0123 }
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
};
var anthropicMessagesTemplate = {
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
                            text: {
                              type: "string",
                              example: "OpenAPI 3.1 aligns fully with JSON Schema 2020-12."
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
};

// examples/plugins/api-studio/src/shared/hub-templates/demo-templates.ts
var swaggerPetstoreV3Template = {
  id: "swagger-petstore-v3",
  name: "Swagger Petstore v3",
  provider: "OpenAPI",
  category: "demo",
  version: "1.0.19",
  authSummary: "API Key (api_key)",
  baseUrl: "https://petstore3.swagger.io/api/v3",
  endpointCount: 4,
  officialSpecUrl: "https://petstore3.swagger.io/api/v3/openapi.json",
  officialEndpointEstimate: "19",
  officialSpecSizeHint: "~35 KB",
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
            status: {
              type: "string",
              enum: ["available", "pending", "sold"],
              example: "available"
            },
            photoUrls: {
              type: "array",
              items: { type: "string", example: "https://example.com/dog.png" }
            },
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
              schema: {
                type: "string",
                enum: ["available", "pending", "sold"],
                default: "available",
                example: "available"
              }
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
            {
              name: "petId",
              in: "path",
              required: true,
              schema: { type: "integer", example: 10 }
            }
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
                    status: {
                      type: "string",
                      enum: ["placed", "approved", "delivered"],
                      example: "placed"
                    }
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
};
var jsonPlaceholderDemoTemplate = {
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
            {
              name: "userId",
              in: "query",
              required: false,
              schema: { type: "integer", example: 1 }
            }
          ],
          responses: {
            "200": {
              description: "Array of posts",
              content: {
                "application/json": {
                  schema: { type: "array", items: { $ref: "#/components/schemas/Post" } }
                }
              }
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
};

// examples/plugins/api-studio/src/shared/hub-templates/github-template.ts
var githubRestTemplate = {
  id: "github-rest",
  name: "GitHub REST API (Repos & Issues)",
  provider: "GitHub",
  category: "devtools",
  version: "2022-11-28",
  authSummary: "Bearer Token",
  baseUrl: "https://api.github.com",
  endpointCount: 3,
  officialSpecUrl: "https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json",
  officialEndpointEstimate: "1,000+",
  officialSpecSizeHint: "~15 MB",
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
            html_url: {
              type: "string",
              example: "https://github.com/octocat/hello-world/issues/42"
            }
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
            {
              name: "owner",
              in: "path",
              required: true,
              schema: { type: "string", example: "octocat" }
            },
            {
              name: "repo",
              in: "path",
              required: true,
              schema: { type: "string", example: "Hello-World" }
            }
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
            {
              name: "owner",
              in: "path",
              required: true,
              schema: { type: "string", example: "octocat" }
            },
            {
              name: "repo",
              in: "path",
              required: true,
              schema: { type: "string", example: "Hello-World" }
            },
            {
              name: "state",
              in: "query",
              required: false,
              schema: {
                type: "string",
                enum: ["open", "closed", "all"],
                default: "open",
                example: "open"
              }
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
            {
              name: "owner",
              in: "path",
              required: true,
              schema: { type: "string", example: "octocat" }
            },
            {
              name: "repo",
              in: "path",
              required: true,
              schema: { type: "string", example: "Hello-World" }
            }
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
                    body: {
                      type: "string",
                      example: "Users should be able to import curated specs with one click."
                    },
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
};

// examples/plugins/api-studio/src/shared/hub-templates/stripe-template.ts
var stripePaymentsTemplate = {
  id: "stripe-payments",
  name: "Stripe Payments API",
  provider: "Stripe",
  category: "payments",
  version: "2024-06-20",
  authSummary: "Bearer Token",
  baseUrl: "https://api.stripe.com/v1",
  endpointCount: 3,
  officialSpecUrl: "https://raw.githubusercontent.com/stripe/openapi/master/openapi/spec3.json",
  officialEndpointEstimate: "500+",
  officialSpecSizeHint: "~6.5 MB",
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
            amount: {
              type: "integer",
              example: 2e3,
              description: "Amount in smallest currency unit (cents)."
            },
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
};

// examples/plugins/api-studio/src/shared/hub-templates.ts
var API_HUB_TEMPLATES = [
  openaiChatTemplate,
  anthropicMessagesTemplate,
  githubRestTemplate,
  stripePaymentsTemplate,
  swaggerPetstoreV3Template,
  jsonPlaceholderDemoTemplate
];
function findHubTemplateById(templateId, templates = API_HUB_TEMPLATES) {
  const key = templateId.trim();
  if (!key) return void 0;
  return templates.find((tpl) => tpl.id === key);
}

// examples/plugins/api-studio/src/worker/apifox-sync.ts
var MAX_APIFOX_REDIRECTS = 5;
var REDIRECT_STATUSES2 = /* @__PURE__ */ new Set([301, 302, 303, 307, 308]);
function stripAuthAndSensitiveHeaders(headers) {
  const next = {};
  for (const [key, val] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === "authorization" || lower === "proxy-authorization" || isSensitiveHeaderName(key)) {
      continue;
    }
    next[key] = val;
  }
  return next;
}
async function syncApifoxProject(options) {
  const {
    config,
    token,
    existingCollections,
    blockCloudMetadata = true,
    fetchImpl = fetch,
    dnsLookup
  } = options;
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
  const initialSafety = validateRequestUrlSafety(endpointUrl, { blockCloudMetadata });
  if (!initialSafety.allowed || !initialSafety.parsed) {
    throw new Error(initialSafety.reason || `Blocked Apifox URL: ${redactUrl(endpointUrl)}`);
  }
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
  const transport = createSafeTransport({
    fetchImpl,
    blockCloudMetadata,
    dnsLookup
  });
  const deadlineSignal = AbortSignal.timeout(DEFAULT_HTTP_TIMEOUT_MS);
  let currentUrl = initialSafety.parsed.toString();
  let currentMethod = "POST";
  let currentHeaders = {
    Authorization: `Bearer ${token.trim()}`,
    "X-Apifox-Api-Version": "2024-03-28",
    "Content-Type": "application/json"
  };
  let currentBody = JSON.stringify(requestBody);
  let res = null;
  for (let hop = 0; hop <= MAX_APIFOX_REDIRECTS; hop += 1) {
    res = await transport(currentUrl, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      redirect: "manual",
      signal: deadlineSignal
    });
    if (!REDIRECT_STATUSES2.has(res.status)) {
      break;
    }
    const location = res.headers.get("location");
    if (!location) {
      break;
    }
    await res.body?.cancel().catch(() => void 0);
    if (hop >= MAX_APIFOX_REDIRECTS) {
      throw new Error(`Apifox export failed: too many redirects (>${MAX_APIFOX_REDIRECTS}).`);
    }
    let nextUrlObj;
    try {
      nextUrlObj = new URL(location, currentUrl);
    } catch {
      throw new Error(`Apifox export failed: invalid redirect location.`);
    }
    const hopSafety = validateRequestUrlSafety(nextUrlObj.toString(), { blockCloudMetadata });
    if (!hopSafety.allowed || !hopSafety.parsed) {
      throw new Error(hopSafety.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`);
    }
    currentHeaders = stripAuthAndSensitiveHeaders(currentHeaders);
    if (res.status === 303 || (res.status === 301 || res.status === 302) && currentMethod === "POST") {
      currentMethod = "GET";
      currentBody = void 0;
      const cleanedHeaders = {};
      for (const [k, v] of Object.entries(currentHeaders)) {
        const lower = k.toLowerCase();
        if (lower === "content-type" || lower === "content-length") continue;
        cleanedHeaders[k] = v;
      }
      currentHeaders = cleanedHeaders;
    }
    currentUrl = hopSafety.parsed.toString();
  }
  if (!res) {
    throw new Error("Apifox export failed: no response received.");
  }
  if (!res.ok) {
    const snippet = await res.text().catch(() => "");
    const redactedSnippet = redactSecretsInString(snippet.slice(0, 200), [token.trim()]);
    throw new Error(
      `Apifox export failed (HTTP ${res.status}): ${redactedSnippet || res.statusText}`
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

// examples/plugins/api-studio/src/worker/handlers/import.ts
async function handleImportRpc(method, input) {
  switch (method) {
    case "apifox.setConfig": {
      const projectId = String(input.projectId ?? "").trim();
      const baseUrl = String(input.baseUrl ?? "https://api.apifox.com").trim() || "https://api.apifox.com";
      const branchId = typeof input.branchId === "string" && input.branchId.trim() ? input.branchId.trim() : void 0;
      const folderId = typeof input.folderId === "string" && input.folderId.trim() ? input.folderId.trim() : void 0;
      const locale = typeof input.locale === "string" && input.locale.trim() ? input.locale.trim() : "zh-CN";
      workerState.apifoxConfig = {
        ...workerState.apifoxConfig,
        baseUrl,
        projectId,
        branchId,
        folderId,
        locale
      };
      workerState.studioDb?.setMeta("apifoxConfig", workerState.apifoxConfig);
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
      return await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
    }
    case "apifox.sync": {
      const token = await bridge.hostCall("credentials", "get", {
        key: apifoxTokenCredentialKey(PROJECT_ID)
      });
      if (typeof token !== "string" || !token.trim()) {
        throw new Error("Please configure your Apifox Access Token in Settings first.");
      }
      const syncResult = await syncApifoxProject({
        config: workerState.apifoxConfig,
        token,
        existingCollections: workerState.collections,
        blockCloudMetadata: input.blockCloudMetadata !== false
      });
      workerState.collections = syncResult.collections;
      workerState.apifoxConfig = {
        ...workerState.apifoxConfig,
        lastSyncedAt: syncResult.syncedAt,
        hasToken: true
      };
      workerState.studioDb?.setMeta("apifoxConfig", workerState.apifoxConfig);
      persistMergedCollection(syncResult.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      bridge.emitEvent("state.updated", {
        reason: "apifox.sync",
        collectionId: syncResult.collectionId
      });
      if (workerState.studioDb) {
        const { collections: _fullCols, ...restSync } = syncResult;
        return {
          ...restSync,
          collectionIndex: getCollectionIndexPayload(syncResult.collectionId),
          collections: listAllCollectionSummaries(),
          snapshot
        };
      }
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
        throw new Error(
          "Diff preview is only available for OpenAPI, Swagger, or Postman collections."
        );
      }
      const diff = computeCollectionMergeDiff(workerState.collections, parsed.collection);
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
      const diff = computeCollectionMergeDiff(workerState.collections, parsed.collection);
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
        workerState.collections,
        collectionToMerge,
        selectedKeys ? { preserveUnmatched: true } : void 0
      );
      workerState.collections = merged.collections;
      persistMergedCollection(merged.collectionId);
      workerState.activeCollectionId = merged.collectionId;
      workerState.studioDb?.setMeta("activeCollectionId", merged.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        ...workerState.studioDb ? {
          collectionIndex: getCollectionIndexPayload(merged.collectionId),
          collections: listAllCollectionSummaries()
        } : {},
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
      const merged = mergeImportedCollection(workerState.collections, parsed.collection);
      workerState.collections = merged.collections;
      persistMergedCollection(merged.collectionId);
      workerState.activeCollectionId = merged.collectionId;
      workerState.studioDb?.setMeta("activeCollectionId", merged.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      bridge.emitEvent("state.updated", {
        reason: "import.fetchUrl",
        collectionId: merged.collectionId
      });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        finalUrl: safeFinalUrl,
        ...workerState.studioDb ? {
          collectionIndex: getCollectionIndexPayload(merged.collectionId),
          collections: listAllCollectionSummaries()
        } : {},
        snapshot
      };
    }
    case "hub.importOfficialSpec": {
      const templateId = String(input.templateId ?? "").trim();
      const forceRefresh = input.forceRefresh === true;
      const tpl = findHubTemplateById(templateId);
      if (!tpl) {
        throw new Error(`Unknown API Hub template: ${templateId || "(empty)"}.`);
      }
      if (!tpl.officialSpecUrl) {
        throw new Error(`Template "${tpl.name}" does not have an official remote OpenAPI URL.`);
      }
      let cached = false;
      let specText;
      let safeFinalUrl;
      let sizeBytes;
      const cacheHit = !forceRefresh ? officialHubSpecCache.get(tpl.id) : null;
      if (cacheHit) {
        cached = true;
        specText = cacheHit.text;
        safeFinalUrl = cacheHit.finalUrl;
        sizeBytes = cacheHit.sizeBytes;
      } else {
        const fetched = await fetchRemoteSpecSafely({
          url: tpl.officialSpecUrl,
          blockCloudMetadata: true,
          maxBytes: MAX_OFFICIAL_HUB_SPEC_BYTES,
          timeoutMs: MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS
        });
        specText = fetched.text;
        safeFinalUrl = redactUrl(fetched.finalUrl);
        sizeBytes = fetched.sizeBytes;
      }
      const parsed = autoImportSpec(specText, `api-hub-official:${tpl.id}`);
      if (parsed.kind === "curl") {
        throw new Error(
          "Official Hub spec URL did not return an OpenAPI, Swagger, or Postman specification."
        );
      }
      if (!cached) {
        officialHubSpecCache.set(tpl.id, {
          text: specText,
          finalUrl: safeFinalUrl,
          sizeBytes
        });
      }
      const merged = mergeImportedCollection(workerState.collections, parsed.collection);
      workerState.collections = merged.collections;
      workerState.activeCollectionId = merged.collectionId;
      const persistedCol = workerState.collections.find((c) => c.id === merged.collectionId);
      if (workerState.studioDb && persistedCol) {
        workerState.studioDb.upsertCollection(persistedCol);
        workerState.studioDb.setMeta("activeCollectionId", merged.collectionId);
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(workerState.collections);
      }
      const compactResponse = input.compactResponse === true;
      const snapshot = compactResponse ? void 0 : await buildSafeSnapshot();
      bridge.emitEvent("state.updated", {
        reason: "hub.importOfficialSpec",
        templateId: tpl.id,
        collectionId: merged.collectionId
      });
      return {
        kind: parsed.kind,
        templateId: tpl.id,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        endpointCount: parsed.collection.endpoints.length,
        folderCount: parsed.collection.folders.length,
        finalUrl: safeFinalUrl,
        sizeBytes,
        cached,
        ...compactResponse ? {
          collectionIndex: getCollectionIndexPayload(merged.collectionId),
          collections: listAllCollectionSummaries()
        } : { snapshot }
      };
    }
    case "workspace.scan": {
      const scanResult = await runWorkspaceScan();
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(workerState.studioDb) });
      bridge.emitEvent("state.updated", { reason: "workspace.scan" });
      return {
        ...scanResult,
        ...workerState.studioDb ? {
          collections: listAllCollectionSummaries(),
          activeCollectionIndex: workerState.activeCollectionId ? getCollectionIndexPayload(workerState.activeCollectionId) : null
        } : {},
        snapshot
      };
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/worker/handlers/realtime.ts
async function handleRealtimeRpc(method, input) {
  switch (method) {
    case "mock.start": {
      const port = typeof input.port === "number" ? input.port : 0;
      return await mockServer.start(
        workerState.studioDb ? workerState.studioDb.loadAllFullCollections() : workerState.collections,
        port
      );
    }
    case "mock.stop": {
      return await mockServer.stop();
    }
    case "mock.status":
    case "mock.keepalive": {
      return mockServer.getState();
    }
    /* ── WebSocket Real-Time Debugger ── */
    case "ws.getState":
    case "ws.keepalive": {
      return wsClient.getState();
    }
    case "ws.connect": {
      const url = typeof input.url === "string" ? input.url : "";
      const headers = Array.isArray(input.headers) ? input.headers : [];
      const protocols = Array.isArray(input.protocols) ? input.protocols.filter((p) => typeof p === "string") : [];
      const heartbeat = input.heartbeat && typeof input.heartbeat === "object" ? input.heartbeat : void 0;
      const reconnect = input.reconnect && typeof input.reconnect === "object" ? input.reconnect : void 0;
      const env = resolveActiveEnvironment(
        typeof input.envId === "string" ? input.envId : void 0
      );
      return await wsClient.connect({
        url,
        headers,
        protocols,
        heartbeat,
        reconnect,
        environment: env,
        secrets: secretResolver,
        blockCloudMetadata: true
      });
    }
    case "ws.send": {
      const payload = typeof input.payload === "string" ? input.payload : "";
      return wsClient.send(payload);
    }
    case "ws.disconnect": {
      const code = typeof input.code === "number" ? input.code : void 0;
      const reason = typeof input.reason === "string" ? input.reason : void 0;
      return wsClient.disconnect(code, reason);
    }
    case "ws.clear": {
      return wsClient.clear();
    }
    /* ── SSE Real-Time Stream Debugger ── */
    case "sse.getState":
    case "sse.keepalive": {
      return sseClient.getState();
    }
    case "sse.connect": {
      const rawMethod = typeof input.method === "string" ? input.method.toUpperCase() : "GET";
      const method2 = METHOD_SET2.has(rawMethod) ? rawMethod : "GET";
      const url = typeof input.url === "string" ? input.url : "";
      const params = Array.isArray(input.params) ? input.params : [];
      const headers = Array.isArray(input.headers) ? input.headers : [];
      const auth = input.auth && typeof input.auth === "object" ? input.auth : void 0;
      const body = input.body && typeof input.body === "object" ? input.body : void 0;
      const env = resolveActiveEnvironment(
        typeof input.envId === "string" ? input.envId : void 0
      );
      return await sseClient.connect({
        method: method2,
        url,
        params,
        headers,
        auth,
        body,
        environment: env,
        secrets: secretResolver,
        blockCloudMetadata: input.blockCloudMetadata !== false
      });
    }
    case "sse.stop": {
      return sseClient.stop();
    }
    case "sse.clear": {
      return sseClient.clear();
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/worker/handlers/schemas.ts
async function handleSchemasRpc(method, input) {
  switch (method) {
    case "schemas.list": {
      const collectionId = String(
        input.collectionId ?? workerState.activeCollectionId ?? ""
      ).trim();
      if (!collectionId) return { schemas: [] };
      if (workerState.studioDb) {
        return { schemas: workerState.studioDb.listSchemas(collectionId) };
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      return {
        schemas: (col?.schemas ?? []).map((s) => ({
          id: s.id,
          collectionId: s.collectionId,
          name: s.name,
          ...s.folderPath ? { folderPath: s.folderPath } : {},
          ...s.description ? { description: s.description.slice(0, 160) } : {},
          rootType: inferSchemaRootType(s.schema),
          updatedAt: s.updatedAt
        }))
      };
    }
    case "schemas.get": {
      const schemaId = String(input.schemaId ?? "").trim();
      if (!schemaId) throw new Error("schemaId is required.");
      if (workerState.studioDb) {
        const found = workerState.studioDb.getSchema(schemaId);
        if (!found) throw new Error(`Data model "${schemaId}" not found.`);
        return found;
      }
      for (const col of workerState.collections) {
        const found = (col.schemas ?? []).find((s) => s.id === schemaId);
        if (found) {
          return { collectionId: col.id, collectionName: col.name, schema: found };
        }
      }
      throw new Error(`Data model "${schemaId}" not found.`);
    }
    case "schemas.getMap": {
      const collectionId = String(
        input.collectionId ?? workerState.activeCollectionId ?? ""
      ).trim();
      if (!collectionId) return { schemas: {} };
      if (workerState.studioDb) {
        return { schemas: workerState.studioDb.getSchemaMapForCollection(collectionId) };
      }
      const col = workerState.collections.find((c) => c.id === collectionId);
      const map = /* @__PURE__ */ Object.create(null);
      for (const s of col?.schemas ?? []) {
        Object.defineProperty(map, s.name, {
          value: s.schema,
          enumerable: true,
          writable: true,
          configurable: true
        });
      }
      return { schemas: map };
    }
    case "schemas.upsert": {
      const collectionId = String(input.collectionId ?? "").trim();
      const model = input.schema;
      if (!collectionId || !model || typeof model !== "object") {
        throw new Error("collectionId and schema are required.");
      }
      if (!workerState.studioDb)
        throw new Error("SQLite storage is required to persist data models.");
      const res = workerState.studioDb.upsertSchema(collectionId, {
        ...model,
        collectionId,
        updatedAt: model.updatedAt || (/* @__PURE__ */ new Date()).toISOString()
      });
      const refreshedCol = workerState.studioDb.getFullCollection(collectionId);
      if (refreshedCol) {
        const idx = workerState.collections.findIndex((c) => c.id === collectionId);
        if (idx >= 0) workerState.collections[idx] = refreshedCol;
      }
      if (mockServer.getState().running)
        mockServer.updateRoutes(workerState.studioDb.loadAllFullCollections());
      return {
        ok: true,
        ...res,
        index: workerState.studioDb.getCollectionIndex(collectionId),
        schemaMap: workerState.studioDb.getSchemaMapForCollection(collectionId)
      };
    }
    case "schemas.delete": {
      const collectionId = String(input.collectionId ?? "").trim();
      const schemaId = String(input.schemaId ?? "").trim();
      if (!collectionId || !schemaId) {
        throw new Error("collectionId and schemaId are required.");
      }
      if (!workerState.studioDb)
        throw new Error("SQLite storage is required to delete data models.");
      const deleted = workerState.studioDb.deleteSchema(collectionId, schemaId);
      const refreshedCol = workerState.studioDb.getFullCollection(collectionId);
      if (refreshedCol) {
        const idx = workerState.collections.findIndex((c) => c.id === collectionId);
        if (idx >= 0) workerState.collections[idx] = refreshedCol;
      }
      if (mockServer.getState().running)
        mockServer.updateRoutes(workerState.studioDb.loadAllFullCollections());
      return {
        ok: deleted,
        index: workerState.studioDb.getCollectionIndex(collectionId),
        schemaMap: workerState.studioDb.getSchemaMapForCollection(collectionId)
      };
    }
    case "schemas.usages": {
      const collectionId = String(
        input.collectionId ?? workerState.activeCollectionId ?? ""
      ).trim();
      const name = String(input.name ?? "").trim();
      if (!collectionId || !name) return { usages: [] };
      if (workerState.studioDb)
        return { usages: workerState.studioDb.getSchemaUsages(collectionId, name) };
      const col = workerState.collections.find((c) => c.id === collectionId);
      if (!col) return { usages: [] };
      return { usages: findSchemaUsages(name, col.endpoints, col.schemas ?? []) };
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/worker/handlers/tools.ts
async function handleToolsRpc(method, input) {
  switch (method) {
    case "tools.listEndpoints": {
      const query = typeof input.query === "string" ? input.query.trim().toLowerCase() : "";
      const collectionId = typeof input.collectionId === "string" ? input.collectionId.trim() : "";
      const methodFilter = typeof input.method === "string" ? input.method.trim().toUpperCase() : "";
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        const hits = workerState.studioDb.searchEndpointsFts({
          query,
          collectionId,
          method: methodFilter,
          limit: 100
        });
        const summaries = workerState.studioDb.listCollectionSummaries();
        return {
          total: hits.length,
          collections: summaries.map((c) => ({
            id: c.id,
            name: c.name,
            endpointCount: c.endpointCount
          })),
          endpoints: hits.map((h) => ({
            ...h,
            url: redactUrl(h.url)
          }))
        };
      }
      if (workerState.collections.length === 0) {
        await runWorkspaceScan();
      }
      const list = [];
      for (const col of workerState.collections) {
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
        collections: workerState.collections.map((c) => ({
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
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        const dbFound = workerState.studioDb.getEndpoint(endpointId);
        if (dbFound) {
          return {
            collectionId: dbFound.collectionId,
            collectionName: dbFound.collectionName,
            endpoint: redactEndpointForExternal(dbFound.endpoint)
          };
        }
      }
      if (workerState.collections.length === 0) await runWorkspaceScan();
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
        const dbFound = workerState.studioDb?.getEndpoint(endpointId);
        if (dbFound) {
          endpoint = { ...dbFound.endpoint };
        } else {
          if (workerState.collections.length === 0) await runWorkspaceScan();
          const found = findEndpointById(endpointId);
          if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
          endpoint = { ...found.endpoint };
        }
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
        const extraHeaders = Object.entries(input.headers).map(
          ([k, v]) => ({
            id: `mcp-h-${k}`,
            key: k,
            value: String(v ?? ""),
            enabled: true
          })
        );
        endpoint = { ...endpoint, headers: [...endpoint.headers, ...extraHeaders] };
      }
      if (input.query && typeof input.query === "object" && !Array.isArray(input.query)) {
        const extraParams = Object.entries(input.query).map(
          ([k, v]) => ({
            id: `mcp-q-${k}`,
            key: k,
            value: String(v ?? ""),
            enabled: true
          })
        );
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
      const env = resolveActiveEnvironment(
        typeof input.envId === "string" ? input.envId : void 0
      );
      const mcpColId = endpointId ? workerState.studioDb?.getEndpoint(endpointId)?.collectionId ?? findEndpointById(endpointId)?.collection.id ?? workerState.activeCollectionId : workerState.activeCollectionId;
      const mcpCol = mcpColId ? workerState.collections.find((c) => c.id === mcpColId) ?? null : null;
      const result = await executeHttpRequest({
        endpoint,
        collection: mcpCol,
        environment: env,
        secrets: secretResolver,
        schemaRootDoc: resolveSchemaRootDocForCollection(mcpColId),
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
    case "tools.listSchemas": {
      const query = typeof input.query === "string" ? input.query.trim() : "";
      const collectionId = typeof input.collectionId === "string" ? input.collectionId.trim() : void 0;
      const limit = typeof input.limit === "number" && Number.isFinite(input.limit) ? Math.max(1, Math.min(Math.round(input.limit), 200)) : 50;
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        const hits = workerState.studioDb.searchSchemasFts({
          query: query || void 0,
          collectionId,
          limit
        });
        return { total: hits.length, schemas: hits };
      }
      if (workerState.collections.length === 0) await runWorkspaceScan();
      const out = [];
      const qLower = query.toLowerCase();
      for (const col of workerState.collections) {
        if (collectionId && col.id !== collectionId) continue;
        for (const s of col.schemas ?? []) {
          if (qLower && !s.name.toLowerCase().includes(qLower) && !(s.description ?? "").toLowerCase().includes(qLower) && !(s.folderPath ?? "").toLowerCase().includes(qLower)) {
            continue;
          }
          out.push({
            schemaId: s.id,
            collectionId: col.id,
            collectionName: col.name,
            name: s.name,
            ...s.folderPath ? { folderPath: s.folderPath } : {},
            ...s.description ? { description: s.description } : {}
          });
          if (out.length >= limit) break;
        }
        if (out.length >= limit) break;
      }
      return { total: out.length, schemas: out };
    }
    case "tools.getSchema": {
      const schemaId = typeof input.schemaId === "string" ? input.schemaId.trim() : "";
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const collectionId = typeof input.collectionId === "string" ? input.collectionId.trim() : "";
      const resolveRefs = Boolean(input.resolveRefs);
      const format = typeof input.format === "string" ? input.format : "json-schema";
      if (!schemaId && !name) {
        throw new Error("Either schemaId or name is required.");
      }
      let found = null;
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        if (schemaId) {
          found = workerState.studioDb.getSchema(schemaId);
        } else if (name) {
          const targetCols = collectionId ? [
            {
              id: collectionId,
              name: workerState.studioDb.listCollectionSummaries().find((c) => c.id === collectionId)?.name ?? collectionId
            }
          ] : workerState.studioDb.listCollectionSummaries().map((c) => ({ id: c.id, name: c.name }));
          for (const c of targetCols) {
            const byName = workerState.studioDb.getSchemaByName(c.id, name);
            if (byName) {
              found = { collectionId: c.id, collectionName: c.name, schema: byName };
              break;
            }
          }
        }
      }
      if (!found) {
        if (workerState.collections.length === 0) await runWorkspaceScan();
        for (const col of workerState.collections) {
          if (collectionId && col.id !== collectionId) continue;
          const match = (col.schemas ?? []).find(
            (s) => schemaId ? s.id === schemaId : s.name === name
          );
          if (match) {
            found = { collectionId: col.id, collectionName: col.name, schema: match };
            break;
          }
        }
      }
      if (!found) {
        throw new Error(`Data model "${schemaId || name}" not found.`);
      }
      const rootDoc = resolveSchemaRootDocForCollection(found.collectionId);
      const effectiveSchema = resolveRefs ? resolveSchemaDeep(found.schema.schema, rootDoc, 6) : found.schema.schema;
      const foundCollectionId = found.collectionId;
      const foundSchemaName = found.schema.name;
      const usages = workerState.studioDb ? workerState.studioDb.getSchemaUsages(foundCollectionId, foundSchemaName) : (() => {
        const c = workerState.collections.find((col) => col.id === foundCollectionId);
        return c ? findSchemaUsages(foundSchemaName, c.endpoints, c.schemas ?? []) : [];
      })();
      return {
        collectionId: found.collectionId,
        collectionName: found.collectionName,
        schema: {
          ...found.schema,
          schema: effectiveSchema
        },
        usages,
        ...format === "typescript" ? { code: generateTypeScriptFromSchema(found.schema.name, found.schema.schema, rootDoc) } : format === "zod" ? { code: generateZodFromSchema(found.schema.name, found.schema.schema, rootDoc) } : {}
      };
    }
    case "tools.schemaUsages": {
      const schemaId = typeof input.schemaId === "string" ? input.schemaId.trim() : "";
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const collectionId = typeof input.collectionId === "string" ? input.collectionId.trim() : "";
      if (!schemaId && !name) {
        throw new Error("Either schemaId or name is required.");
      }
      let targetCollectionId = "";
      let targetCollectionName = "";
      let targetSchemaName = "";
      let resolved = false;
      let resolvedFromDb = false;
      if (workerState.studioDb && !workerState.studioDb.isEmpty()) {
        if (schemaId) {
          const found = workerState.studioDb.getSchema(schemaId);
          if (found) {
            targetCollectionId = found.collectionId;
            targetCollectionName = found.collectionName;
            targetSchemaName = found.schema.name;
            resolved = true;
            resolvedFromDb = true;
          }
        } else {
          const summaries = workerState.studioDb.listCollectionSummaries();
          const candidates = collectionId ? summaries.filter((c) => c.id === collectionId) : summaries;
          for (const c of candidates) {
            const byName = workerState.studioDb.getSchemaByName(c.id, name);
            if (byName) {
              targetCollectionId = c.id;
              targetCollectionName = c.name;
              targetSchemaName = byName.name;
              resolved = true;
              resolvedFromDb = true;
              break;
            }
          }
        }
      }
      if (!resolved) {
        if (workerState.collections.length === 0) await runWorkspaceScan();
        for (const col of workerState.collections) {
          if (collectionId && col.id !== collectionId) continue;
          const match = (col.schemas ?? []).find(
            (s) => schemaId ? s.id === schemaId : s.name === name
          );
          if (match) {
            targetCollectionId = col.id;
            targetCollectionName = col.name;
            targetSchemaName = match.name;
            resolved = true;
            break;
          }
        }
      }
      if (!resolved || !targetCollectionId || !targetSchemaName) {
        throw new Error(`Data model "${schemaId || name}" not found.`);
      }
      const usages = resolvedFromDb && workerState.studioDb ? workerState.studioDb.getSchemaUsages(targetCollectionId, targetSchemaName) : (() => {
        const col = workerState.collections.find((c) => c.id === targetCollectionId);
        return col ? findSchemaUsages(targetSchemaName, col.endpoints, col.schemas ?? []) : [];
      })();
      return {
        collectionId: targetCollectionId,
        collectionName: targetCollectionName || targetCollectionId,
        schemaName: targetSchemaName,
        totalUsages: usages.length,
        usages
      };
    }
    default:
      throw new Error(`Unknown RPC method: ${method}`);
  }
}

// examples/plugins/api-studio/src/worker/index.ts
async function handleRpc(method, rawParams) {
  const input = rawParams && typeof rawParams === "object" ? rawParams : {};
  switch (method) {
    case "ping":
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        collections: workerState.collections.length,
        environments: workerState.environments.length,
        mockRunning: mockServer.getState().running
      };
    case "state.get":
      return await buildSafeSnapshot();
    case "workspace.bootstrap": {
      const requestedCollectionId = typeof input.collectionId === "string" && input.collectionId.trim() ? input.collectionId.trim() : null;
      return await buildBootstrapPayload(requestedCollectionId);
    }
    case "collections.getIndex":
    case "collections.setActive":
    case "collections.upsert":
    case "collections.delete":
    case "folders.upsert":
    case "collections.updateMeta":
    case "endpoints.get":
    case "endpoints.upsert":
    case "endpoints.delete":
    case "environments.save":
    case "history.append":
    case "history.clear":
    case "state.migrateFromKv":
    case "state.syncChunk":
    case "state.sync":
      return await handleCollectionsRpc(method, input);
    case "schemas.list":
    case "schemas.get":
    case "schemas.getMap":
    case "schemas.upsert":
    case "schemas.delete":
    case "schemas.usages":
      return await handleSchemasRpc(method, input);
    case "secrets.setEndpointAuth":
    case "secrets.setScopedAuth":
    case "oauth2.fetchToken":
    case "oauth2.startPkce":
    case "oauth2.pollPkce":
    case "oauth2.exchangeCode":
    case "oauth2.clearToken":
    case "env.setSecret":
    case "env.deleteSecret":
    case "cookies.upsert":
    case "cookies.delete":
    case "cookies.clear":
      return await handleAuthRpc(method, input);
    case "apifox.setConfig":
    case "apifox.sync":
    case "import.previewParse":
    case "import.previewUrl":
    case "import.parse":
    case "import.fetchUrl":
    case "hub.importOfficialSpec":
    case "workspace.scan":
      return await handleImportRpc(method, input);
    case "http.send":
    case "http.loadTest.cancel":
    case "http.loadTest":
    case "graphql.introspect":
      return await handleHttpRpc(method, input);
    case "mock.start":
    case "mock.stop":
    case "mock.status":
    case "mock.keepalive":
    case "ws.getState":
    case "ws.keepalive":
    case "ws.connect":
    case "ws.send":
    case "ws.disconnect":
    case "ws.clear":
    case "sse.getState":
    case "sse.keepalive":
    case "sse.connect":
    case "sse.stop":
    case "sse.clear":
      return await handleRealtimeRpc(method, input);
    case "commands.apiScan":
    case "commands.apiRun":
      return await handleCommandsRpc(method, input);
    case "tools.listEndpoints":
    case "tools.getEndpoint":
    case "tools.sendRequest":
    case "tools.runCollection":
    case "tools.listSchemas":
    case "tools.getSchema":
    case "tools.schemaUsages":
      return await handleToolsRpc(method, input);
    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
process.on("message", (msg) => {
  void (async () => {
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
  })();
});
process.on("disconnect", () => {
  bridge.dispose("Worker IPC channel disconnected.");
});
globalThis.__ATELIER_WORKER_HOST__?.onShutdown?.(() => shutdownWorkerResources());
process.on("beforeExit", () => {
  void shutdownWorkerResources();
});
