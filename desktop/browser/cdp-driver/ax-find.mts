/**
 * @file 在 CDP 无障碍树中执行语义控件查找并补齐 DOM 激活态标记。
 * @implementation 支持 role/name/exact/editable 过滤、包装器激活态和 DOM 回退识别，声明可附加会话状态的临时引用，覆盖 Neon 模型选择。
 * @updated 2027-01-02T03:03:54+08:00
 */
import { z } from 'zod';
import type { DesktopBrowserSnapshotFind } from '#shared/desktop/browser.js';
import type { GeminiObservation } from '#shared/desktop/gemini-observation.js';

export type GeminiControlRef = 'taskRef' | 'inputRef' | 'sendRef' | 'modelRef' | 'neonRef';

export interface BrowserRefTarget {
  readonly id: number;
  readonly editable: boolean;
  readonly role: string;
  readonly gemini?: {
    readonly control: GeminiControlRef;
    readonly observation: Pick<
      GeminiObservation,
      'url' | 'mode' | 'inputText' | 'userCount' | 'replyCount'
    >;
  };
}

export type CdpCommandSender = (name: string, params?: object) => Promise<unknown>;

export interface FindableAxNode {
  readonly nodeId?: string;
  readonly ignored?: boolean;
  readonly backendDOMNodeId?: number;
  readonly role?: { readonly value: string };
  readonly name?: { readonly value?: unknown };
  readonly properties?: ReadonlyArray<{
    readonly name: string;
    readonly value: { readonly value?: unknown };
  }>;
  readonly childIds?: readonly string[];
}

const MAX_FIND_MATCHES = 10;
const MAX_NAME_CHARS = 240;

const describeNodeSchema = z.object({
  node: z.object({ attributes: z.array(z.string()).optional() }),
});
const resolveNodeSchema = z.object({
  object: z.object({ objectId: z.string().min(1) }),
});
const callFnSchema = z.object({
  result: z.object({ value: z.array(z.string()).optional() }),
});

function parseAttributePairs(raw: readonly string[] | undefined): Map<string, string> {
  const attrs = new Map<string, string>();
  if (!raw) return attrs;
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const key = raw[i];
    const val = raw[i + 1];
    if (key && val !== undefined) attrs.set(key.toLowerCase(), val);
  }
  return attrs;
}

async function readDomActiveStates(
  send: CdpCommandSender,
  backendDOMNodeId: number,
): Promise<string[]> {
  const states = new Set<string>();
  try {
    const described = describeNodeSchema.safeParse(
      await send('DOM.describeNode', { backendNodeId: backendDOMNodeId }),
    );
    if (described.success) {
      const attrs = parseAttributePairs(described.data.node.attributes);
      const cls = attrs.get('class') ?? '';
      if (
        attrs.get('aria-selected') === 'true' ||
        /\b(?:mat-button-toggle-checked|mdc-tab--active)\b/.test(cls)
      ) {
        states.add('[selected]');
      }
      if (attrs.get('aria-pressed') === 'true') states.add('[pressed]');
      if (attrs.get('aria-checked') === 'true') states.add('[checked]');
      const current = attrs.get('aria-current');
      if (current && current !== 'false') states.add('[current]');
    }
  } catch {
    // Ignore when DOM domain or node is unavailable.
  }
  if (states.size > 0) return [...states];

  try {
    const resolved = resolveNodeSchema.safeParse(
      await send('DOM.resolveNode', { backendNodeId: backendDOMNodeId }),
    );
    if (!resolved.success) return [];
    const inspected = callFnSchema.safeParse(
      await send('Runtime.callFunctionOn', {
        objectId: resolved.data.object.objectId,
        returnByValue: true,
        functionDeclaration: `function() {
          if (!(this instanceof Element)) return [];
          const out = [];
          const host = this.closest('mat-button-toggle,[role="tab"],[role="radio"],[aria-selected],[aria-pressed],[aria-checked],[aria-current]');
          const nodes = host && host !== this ? [this, host] : [this];
          for (const el of nodes) {
            const cls = el.className && typeof el.className === 'string' ? el.className : '';
            if (el.getAttribute('aria-selected') === 'true' || /\\b(?:mat-button-toggle-checked|mdc-tab--active)\\b/.test(cls)) out.push('[selected]');
            if (el.getAttribute('aria-pressed') === 'true') out.push('[pressed]');
            if (el.getAttribute('aria-checked') === 'true') out.push('[checked]');
            const cur = el.getAttribute('aria-current');
            if (cur && cur !== 'false') out.push('[current]');
          }
          return out;
        }`,
      }),
    );
    if (inspected.success && inspected.data.result.value) {
      for (const flag of inspected.data.result.value) states.add(flag);
    }
  } catch {
    // Ignore in lightweight mock environments.
  }
  return [...states];
}

export async function findAccessibilityRefs(options: {
  readonly nodes: readonly FindableAxNode[];
  readonly query: DesktopBrowserSnapshotFind;
  readonly refs: Map<string, BrowserRefTarget>;
  readonly revision: number;
  readonly send: CdpCommandSender;
  readonly interactiveRoles: ReadonlySet<string>;
  readonly structuralRoles: ReadonlySet<string>;
  readonly readString: (value: unknown, maxLen: number) => string;
  readonly propertyMap: (node: FindableAxNode) => Map<string, unknown>;
  readonly isEditableNode: (role: string, props: Map<string, unknown>) => boolean;
}): Promise<string> {
  const {
    nodes,
    query,
    refs,
    revision,
    send,
    interactiveRoles,
    structuralRoles,
    readString,
    propertyMap,
    isEditableNode,
  } = options;
  const matches: string[] = [];
  const matchedIds = new Set<number>();
  const nameQuery = query.name?.replace(/\s+/g, ' ').trim().toLowerCase();
  const parentByChildId = new Map<string, FindableAxNode>();
  for (const candidate of nodes) {
    if (!candidate.childIds) continue;
    for (const cid of candidate.childIds) parentByChildId.set(cid, candidate);
  }
  refs.clear();

  for (const node of nodes) {
    const id = node.backendDOMNodeId;
    const role = node.role?.value || 'element';
    if (id === undefined || matchedIds.has(id) || node.ignored) continue;
    if (query.role && role !== query.role) continue;

    const name = readString(node.name?.value, Infinity);
    const normalizedName = name.replace(/\s+/g, ' ').trim().toLowerCase();
    if (
      nameQuery &&
      (query.exact ? normalizedName !== nameQuery : !normalizedName.includes(nameQuery))
    ) {
      continue;
    }

    const props = propertyMap(node);
    const editable = isEditableNode(role, props) && props.get('disabled') !== true;
    if (query.editable && !editable) continue;
    // Editability can be inherited by static text and nested markup in a contenteditable.
    const isControl = interactiveRoles.has(role) || (editable && props.get('focusable') === true);
    if (!isControl && (query.editable || !structuralRoles.has(role))) continue;

    matchedIds.add(id);
    if (matches.length >= MAX_FIND_MATCHES) continue;
    const ref = `r${revision}-${matches.length + 1}`;
    refs.set(ref, { id, role, editable });
    const label = name ? ` ${JSON.stringify(name.slice(0, MAX_NAME_CHARS))}` : '';
    let checked = props.get('checked');
    let pressed = props.get('pressed');
    let selected = props.get('selected');
    const current = props.get('current');
    if (
      checked !== true &&
      checked !== 'true' &&
      selected !== true &&
      selected !== 'true' &&
      pressed !== true &&
      pressed !== 'true' &&
      node.nodeId
    ) {
      let ancestor = parentByChildId.get(node.nodeId);
      for (let hop = 0; ancestor && hop < 2; hop += 1) {
        const ancRole = ancestor.role?.value ?? '';
        if (interactiveRoles.has(ancRole)) {
          const ancProps = propertyMap(ancestor);
          checked ??= ancProps.get('checked');
          selected ??= ancProps.get('selected');
          pressed ??= ancProps.get('pressed');
          break;
        }
        ancestor = ancestor.nodeId ? parentByChildId.get(ancestor.nodeId) : undefined;
      }
    }
    const states = [
      editable && '[editable]',
      (checked === true || checked === 'true') && '[checked]',
      checked === 'mixed' && '[checked=mixed]',
      (selected === true || selected === 'true') && '[selected]',
      (pressed === true || pressed === 'true') && '[pressed]',
      pressed === 'mixed' && '[pressed=mixed]',
      (current === true ||
        (typeof current === 'string' && current !== 'false' && current !== '')) &&
        '[current]',
      props.get('disabled') === true && '[disabled]',
      props.get('focused') === true && '[focused]',
      props.get('readonly') === true && '[readonly]',
    ].filter((item): item is string => Boolean(item));
    if (
      !editable &&
      !states.some(
        (s) => s === '[checked]' || s === '[selected]' || s === '[pressed]' || s === '[current]',
      )
    ) {
      for (const extra of await readDomActiveStates(send, id)) {
        if (!states.includes(extra)) states.push(extra);
      }
    }
    const placeholder = readString(props.get('placeholder'), 120);
    if (placeholder) states.push(`[placeholder=${JSON.stringify(placeholder)}]`);
    matches.push(`- ${role}${label} [ref=${ref}]${states.length ? ` ${states.join(' ')}` : ''}`);
  }

  if (matchedIds.size === 0) return '(no matching elements)';
  const summary =
    matchedIds.size > 1
      ? `; showing ${matches.length}. Narrow find if the target is ambiguous.`
      : '';
  return [`matches: ${matchedIds.size}${summary}`, ...matches].join('\n');
}
