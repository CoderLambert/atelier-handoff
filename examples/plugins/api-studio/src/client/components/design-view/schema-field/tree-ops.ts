/**
 * @file 提供 SchemaFieldNode 树节点的不可变增删改纯函数工具。
 * @implementation 供 SchemaFieldEditor 协调字段树更新与子节点插入/删除。
 * @updated 2026-12-29T23:35:00-08:00
 */
import { makeNodeId, type SchemaFieldNode } from '../schema-tree.js';

export function createBlankFieldNode(): SchemaFieldNode {
  return {
    id: makeNodeId(),
    name: '',
    type: 'string',
    required: false,
    nullable: false,
    format: '',
    description: '',
    enumText: '',
    children: [],
  };
}

export function updateNodeByPath(
  list: SchemaFieldNode[],
  targetId: string,
  updater: (n: SchemaFieldNode) => SchemaFieldNode,
): SchemaFieldNode[] {
  return list.map((node) => {
    if (node.id === targetId) return updater(node);
    if (node.children.length > 0) {
      return { ...node, children: updateNodeByPath(node.children, targetId, updater) };
    }
    return node;
  });
}

export function deleteNodeById(list: SchemaFieldNode[], targetId: string): SchemaFieldNode[] {
  return list
    .filter((node) => node.id !== targetId)
    .map((node) =>
      node.children.length > 0
        ? { ...node, children: deleteNodeById(node.children, targetId) }
        : node,
    );
}

export function addChildToNode(list: SchemaFieldNode[], parentId: string): SchemaFieldNode[] {
  return list.map((node) => {
    if (node.id === parentId) {
      return { ...node, children: [...node.children, createBlankFieldNode()] };
    }
    if (node.children.length > 0) {
      return { ...node, children: addChildToNode(node.children, parentId) };
    }
    return node;
  });
}
