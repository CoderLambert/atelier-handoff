/**
 * @file 定义会话编辑器中的角色、Skill、命令、文件和引用行内节点。
 * @implementation 使用不可部分编辑的文本节点保存引用；引用文本允许包含换行。
 * @updated 2027-01-01T00:49:23+08:00
 */
import {
  $applyNodeReplacement,
  TextNode,
  type EditorConfig,
  type LexicalEditor,
  type NodeKey,
  type SerializedTextNode,
} from 'lexical';
import type { ComposerEditorReferenceValue } from './types';

type ReferenceKind = ComposerEditorReferenceValue['kind'];
type SerializedReferenceNode = SerializedTextNode & {
  kind: ReferenceKind;
  referenceId?: string;
  referenceVersion?: number;
  binding?: ComposerEditorReferenceValue['binding'];
};

export class ComposerReferenceNode extends TextNode {
  constructor(
    text = '',
    readonly kind: ReferenceKind = 'file',
    readonly referenceId?: string,
    readonly referenceVersion?: number,
    readonly binding?: ComposerEditorReferenceValue['binding'],
    key?: NodeKey,
  ) {
    super(text, key);
  }

  static getType(): string {
    return 'atelier-composer-reference';
  }

  static clone(node: ComposerReferenceNode): ComposerReferenceNode {
    return new ComposerReferenceNode(
      node.__text,
      node.kind,
      node.referenceId,
      node.referenceVersion,
      node.binding,
      node.__key,
    );
  }

  static importJSON(value: SerializedReferenceNode): ComposerReferenceNode {
    return $createComposerReferenceNode({
      text: value.text,
      kind: value.kind,
      id: value.referenceId,
      version: value.referenceVersion,
      binding: value.binding,
    })
      .updateFromJSON(value)
      .setMode('token');
  }

  exportJSON(): SerializedReferenceNode {
    return {
      ...super.exportJSON(),
      kind: this.kind,
      referenceId: this.referenceId,
      referenceVersion: this.referenceVersion,
      binding: this.binding,
    };
  }

  createDOM(config: EditorConfig, editor?: LexicalEditor): HTMLElement {
    const element = super.createDOM(config, editor);
    if (this.kind === 'agent' && this.binding) {
      element.dataset.agentMention = this.binding.slug;
      return element;
    }
    element.classList.add('composer-inline-reference', `composer-inline-${this.kind}`);
    element.dataset.referenceKind = this.kind;
    return element;
  }

  canInsertTextBefore(): false {
    return false;
  }

  canInsertTextAfter(): false {
    return false;
  }
}

export function $createComposerReferenceNode(
  value: ComposerEditorReferenceValue,
): ComposerReferenceNode {
  return $applyNodeReplacement(
    new ComposerReferenceNode(value.text, value.kind, value.id, value.version, value.binding),
  ).setMode('token');
}
