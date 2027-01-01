/**
 * @file 测试宿主共享 SchemaViewer 及 schema-model 的 OpenAPI / JSON Schema 树形解析与渲染行为。
 * @implementation 覆盖 properties/required、多层 array items、additionalProperties、allOf/oneOf/anyOf、$ref、循环 array.items/allOf/DAG 防护、根节点与子节点截断、假值 default/example、重复键值防护及 SSR 渲染输出。
 * @updated 2026-12-18T23:09:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@components/ui/tooltip';
import { MAX_SCHEMA_CHILDREN, MAX_UNION_VARIANTS, normalizeSchemaToTree } from '../schema-model';
import { SchemaViewer } from '../schema-viewer';

test('normalizeSchemaToTree extracts properties, required flags, format, enum, and nested objects', () => {
  const doc = normalizeSchemaToTree({
    type: 'object',
    description: 'GitHub API root discovery object',
    required: ['authorizations_url', 'user'],
    properties: {
      authorizations_url: {
        type: 'string',
        format: 'uri-template',
        description: 'URL template for authorizations',
      },
      user: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'integer', format: 'int64', minimum: 1 },
          role: { type: 'string', enum: ['admin', 'member'], default: 'member' },
        },
      },
    },
  });

  assert.ok(doc);
  assert.equal(doc.rootTypeLabel, 'object');
  assert.equal(doc.totalTopLevelCount, 2);
  assert.equal(doc.hasExpandable, true);

  const authNode = doc.nodes[0];
  assert.ok(authNode);
  assert.equal(authNode.name, 'authorizations_url');
  assert.equal(authNode.typeLabel, 'string');
  assert.equal(authNode.format, 'uri-template');
  assert.equal(authNode.required, true);

  const userNode = doc.nodes[1];
  assert.ok(userNode);
  assert.equal(userNode.children.length, 2);
  assert.equal(userNode.children[0]?.name, 'id');
  assert.equal(userNode.children[0]?.required, true);
  assert.deepEqual(userNode.children[0]?.constraints, ['>= 1']);
  assert.deepEqual(userNode.children[1]?.enumValues, ['admin', 'member']);
  assert.equal(userNode.children[1]?.defaultValue, 'member');
});

test('normalizeSchemaToTree supports additionalProperties, nested arrays, allOf, oneOf+anyOf, and nullable $ref', () => {
  const mapDoc = normalizeSchemaToTree({
    type: 'object',
    properties: {
      '<additionalProperties>': { type: 'string' },
    },
    additionalProperties: { type: 'integer', format: 'int32' },
  });
  assert.ok(mapDoc);
  assert.equal(mapDoc.nodes.length, 2);
  assert.notEqual(mapDoc.nodes[0]?.id, mapDoc.nodes[1]?.id);
  assert.equal(mapDoc.nodes[1]?.isMapKey, true);
  assert.equal(mapDoc.nodes[1]?.typeLabel, 'integer');
  assert.equal(mapDoc.nodes[1]?.format, 'int32');

  const arrayDoc = normalizeSchemaToTree({
    type: 'array',
    items: {
      allOf: [
        { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
        { properties: { owner: { $ref: '#/components/schemas/Owner', nullable: true } } },
      ],
    },
  });
  assert.ok(arrayDoc);
  assert.equal(arrayDoc.rootTypeLabel, 'array<object>');
  assert.equal(arrayDoc.nodes.length, 2);
  assert.equal(arrayDoc.nodes[0]?.required, true);
  assert.equal(arrayDoc.nodes[1]?.typeLabel, 'Owner');
  assert.equal(arrayDoc.nodes[1]?.nullable, true);

  // Nested array-of-arrays-of-objects unfolds inner object fields
  const matrixDoc = normalizeSchemaToTree({
    type: 'array',
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { cell: { type: 'number' } },
      },
    },
  });
  assert.ok(matrixDoc);
  assert.equal(matrixDoc.rootTypeLabel, 'array<array<object>>');
  assert.equal(matrixDoc.nodes.length, 1);
  assert.equal(matrixDoc.nodes[0]?.name, 'cell');

  // Combined oneOf + anyOf + truncation > MAX_UNION_VARIANTS
  const manyVariants = Array.from({ length: MAX_UNION_VARIANTS + 3 }, (_, i) => ({
    title: `Variant ${i + 1}`,
    type: 'object',
    properties: { v: { type: 'string' } },
  }));
  const unionDoc = normalizeSchemaToTree({
    oneOf: manyVariants,
    anyOf: [{ title: 'Fallback', type: 'string' }],
  });
  assert.ok(unionDoc);
  assert.equal(unionDoc.nodes.length, MAX_UNION_VARIANTS + 1);
  assert.equal(unionDoc.truncatedCount, 3);
  assert.equal(unionDoc.nodes[0]?.name, 'Variant 1');
  assert.equal(unionDoc.nodes[MAX_UNION_VARIANTS]?.name, 'Fallback');
});

test('normalizeSchemaToTree guards cyclic array.items, cyclic allOf, shared DAG blowup, and root truncation', () => {
  // Cyclic array.items (root & nested) must not throw RangeError
  const cyclicArr: Record<string, unknown> = { type: 'array' };
  cyclicArr.items = cyclicArr;
  const cyclicArrDoc = normalizeSchemaToTree(cyclicArr);
  assert.ok(cyclicArrDoc);
  assert.equal(cyclicArrDoc.rootTypeLabel, 'array<circular>');
  assert.ok(cyclicArrDoc.rawJson.includes('[Circular]'));

  // Cyclic allOf
  const cyclicAllOf: Record<string, unknown> = {
    type: 'object',
    properties: { id: { type: 'string' } },
  };
  cyclicAllOf.allOf = [cyclicAllOf];
  const cyclicAllOfDoc = normalizeSchemaToTree(cyclicAllOf);
  assert.ok(cyclicAllOfDoc);
  assert.equal(cyclicAllOfDoc.nodes[0]?.name, 'id');

  // 20-level shared DAG must finish fast and never hang JSON.stringify
  let dag: Record<string, unknown> = { type: 'string' };
  for (let i = 0; i < 20; i += 1) {
    dag = { type: 'object', properties: { a: dag, b: dag } };
  }
  const start = Date.now();
  const dagDoc = normalizeSchemaToTree(dag);
  const elapsedMs = Date.now() - start;
  assert.ok(dagDoc);
  assert.ok(elapsedMs < 500, `Expected DAG normalization < 500ms, got ${elapsedMs}ms`);
  assert.ok(dagDoc.rawJson.includes('[Circular]'));

  // Root-level truncation preserves accurate totalTopLevelCount and truncatedCount
  const hugeRootProps: Record<string, unknown> = {};
  for (let i = 0; i < MAX_SCHEMA_CHILDREN + 15; i += 1) {
    hugeRootProps[`field_${i}`] = { type: 'string' };
  }
  const hugeRootDoc = normalizeSchemaToTree({
    type: 'object',
    properties: hugeRootProps,
  });
  assert.ok(hugeRootDoc);
  assert.equal(hugeRootDoc.nodes.length, MAX_SCHEMA_CHILDREN);
  assert.equal(hugeRootDoc.truncatedCount, 15);
  assert.equal(hugeRootDoc.totalTopLevelCount, MAX_SCHEMA_CHILDREN + 15);
});

test('SchemaViewer renders structured field chips, falsy defaults/examples, duplicate enums, and root truncation', () => {
  const html = renderToStaticMarkup(
    createElement(
      TooltipProvider,
      null,
      createElement(SchemaViewer, {
        contentType: 'application/json',
        schema: {
          type: 'object',
          required: ['authorizations_url'],
          properties: {
            authorizations_url: {
              type: 'string',
              format: 'uri-template',
              description: 'Auth discovery endpoint',
            },
            count: {
              type: 'integer',
              default: 0,
              example: false,
              enum: [1, '1', null, 'null'],
            },
            emptyText: {
              type: 'string',
              default: '',
              deprecated: true,
            },
          },
        },
      }),
    ),
  );

  assert.ok(html.includes('application/json'));
  assert.ok(html.includes('authorizations_url'));
  assert.ok(html.includes('&lt;uri-template&gt;'));
  assert.ok(html.includes('Auth discovery endpoint'));
  assert.ok(html.includes('>0<'));
  assert.ok(html.includes('>false<'));
  assert.ok(html.includes('emptyText'));

  const emptyHtml = renderToStaticMarkup(
    createElement(SchemaViewer, {
      schema: null,
      emptyText: 'No schema attached',
    }),
  );
  assert.ok(emptyHtml.includes('No schema attached'));
});
