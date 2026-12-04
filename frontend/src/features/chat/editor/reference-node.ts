/**
 * @file 定义会话编辑器中的 Skill、命令、文件和引用行内节点。
 * @implementation 使用不可部分编辑的文本节点保存引用；引用文本允许包含换行。
 * @updated 2026-11-30T02:49:00+08:00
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
};

export class ComposerReferenceNode extends TextNode {
  constructor(
    text = '',
    readonly kind: ReferenceKind = 'file',
    readonly referenceId?: string,
    readonly referenceVersion?: number,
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
      node.__key,
    );
  }

  static importJSON(value: SerializedReferenceNode): ComposerReferenceNode {
    return $createComposerReferenceNode({
      text: value.text,
      kind: value.kind,
      id: value.referenceId,
      version: value.referenceVersion,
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
    };
  }

  createDOM(config: EditorConfig, editor?: LexicalEditor): HTMLElement {
    const element = super.createDOM(config, editor);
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
    new ComposerReferenceNode(value.text, value.kind, value.id, value.version),
  ).setMode('token');
}
