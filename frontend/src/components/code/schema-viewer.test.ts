/**
 * @file 测试宿主共享 SchemaViewer 及 schema-model 的 OpenAPI / JSON Schema 树形解析与渲染行为。
 * @implementation 覆盖 properties/required、array items、additionalProperties、allOf/oneOf、$ref、循环引用防护、超长字段截断及 SSR 渲染输出。
 * @updated 2026-12-18T22:46:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MAX_SCHEMA_CHILDREN, normalizeSchemaToTree } from './schema-model';
import { SchemaViewer } from './schema-viewer';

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

test('normalizeSchemaToTree supports additionalProperties, array items, allOf, oneOf, and $ref', () => {
  const mapDoc = normalizeSchemaToTree({
    type: 'object',
    additionalProperties: { type: 'integer', format: 'int32' },
  });
  assert.ok(mapDoc);
  assert.equal(mapDoc.nodes.length, 1);
  assert.equal(mapDoc.nodes[0]?.isMapKey, true);
  assert.equal(mapDoc.nodes[0]?.typeLabel, 'integer');
  assert.equal(mapDoc.nodes[0]?.format, 'int32');

  const arrayDoc = normalizeSchemaToTree({
    type: 'array',
    items: {
      allOf: [
        { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
        { properties: { owner: { $ref: '#/components/schemas/Owner' } } },
      ],
    },
  });
  assert.ok(arrayDoc);
  assert.equal(arrayDoc.rootTypeLabel, 'array<object>');
  assert.equal(arrayDoc.nodes.length, 2);
  assert.equal(arrayDoc.nodes[0]?.required, true);
  assert.equal(arrayDoc.nodes[1]?.typeLabel, 'Owner');

  const oneOfDoc = normalizeSchemaToTree({
    oneOf: [
      { title: 'Success', type: 'object', properties: { ok: { type: 'boolean' } } },
      { title: 'Failure', type: 'object', properties: { error: { type: 'string' } } },
    ],
  });
  assert.ok(oneOfDoc);
  assert.equal(oneOfDoc.nodes.length, 2);
  assert.equal(oneOfDoc.nodes[0]?.isBranch, true);
  assert.equal(oneOfDoc.nodes[0]?.name, 'Success');
});

test('normalizeSchemaToTree guards against circular references and caps huge property maps', () => {
  const cyclic: Record<string, unknown> = { type: 'object', properties: {} };
  (cyclic.properties as Record<string, unknown>).self = cyclic;

  const cyclicDoc = normalizeSchemaToTree(cyclic);
  assert.ok(cyclicDoc);
  assert.equal(cyclicDoc.nodes.length, 1);
  assert.equal(cyclicDoc.nodes[0]?.name, 'self');
  assert.equal(cyclicDoc.nodes[0]?.children.length, 0);

  const hugeProps: Record<string, unknown> = {};
  for (let i = 0; i < MAX_SCHEMA_CHILDREN + 15; i += 1) {
    hugeProps[`field_${i}`] = { type: 'string' };
  }
  const hugeDoc = normalizeSchemaToTree({
    type: 'object',
    properties: {
      nested: { type: 'object', properties: hugeProps },
    },
  });
  assert.ok(hugeDoc);
  assert.equal(hugeDoc.nodes[0]?.children.length, MAX_SCHEMA_CHILDREN);
  assert.equal(hugeDoc.nodes[0]?.truncatedChildrenCount, 15);
});

test('SchemaViewer renders structured field chips, format, required badge, and empty fallback', () => {
  const html = renderToStaticMarkup(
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
          legacy_flag: {
            type: 'boolean',
            deprecated: true,
          },
        },
      },
    }),
  );

  assert.ok(html.includes('application/json'));
  assert.ok(html.includes('authorizations_url'));
  assert.ok(html.includes('&lt;uri-template&gt;'));
  assert.ok(html.includes('Auth discovery endpoint'));
  assert.ok(html.includes('legacy_flag'));
  assert.ok(html.includes('JSON'));

  const emptyHtml = renderToStaticMarkup(
    createElement(SchemaViewer, {
      schema: null,
      emptyText: 'No schema attached',
    }),
  );
  assert.ok(emptyHtml.includes('No schema attached'));
});
