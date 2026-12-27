/**
 * @file 针对 shared/importers/openapi.ts OpenAPI/Swagger 导入解析与边界处理的单元测试。
 * @implementation 覆盖 OpenAPI 3.0 JSON/YAML、Swagger 2.0、servers 提取、参数/响应/鉴权映射与非法输入防御。
 * @updated 2026-12-27T04:36:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { extractOpenApiServers, importOpenApiDocument } from './openapi.js';

test('extractOpenApiServers substitutes server variables and trims trailing slashes', () => {
  const servers = extractOpenApiServers({
    servers: [
      {
        url: 'https://{env}.example.com/api/v1/',
        description: 'Primary',
        variables: {
          env: { default: 'prod' },
        },
      },
      { url: 'https://staging.example.com/api/v1' },
    ],
  });
  assert.equal(servers.length, 2);
  assert.equal(servers[0]?.url, 'https://prod.example.com/api/v1');
  assert.equal(servers[0]?.description, 'Primary');
  assert.equal(servers[1]?.url, 'https://staging.example.com/api/v1');
});

test('importOpenApiDocument parses OpenAPI 3.0 JSON with folders, params, refs, and responses', () => {
  const spec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Users API', version: '2.1.0', description: 'Manage users' },
    servers: [{ url: 'https://api.example.com/v2', description: 'Prod' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
      schemas: {
        User: {
          type: 'object',
          required: ['id', 'email'],
          properties: {
            id: { type: 'string', example: 'u_1' },
            email: { type: 'string', format: 'email' },
          },
        },
      },
    },
    paths: {
      '/users/{id}': {
        get: {
          tags: ['Users'],
          summary: 'Get User',
          deprecated: true,
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'expand', in: 'query', required: false, schema: { type: 'boolean' } },
          ],
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/User' },
                },
              },
            },
          },
        },
      },
    },
  });

  const collection = importOpenApiDocument(spec);
  assert.equal(collection.name, 'Users API');
  assert.equal(collection.version, '2.1.0');
  assert.equal(collection.servers?.length, 1);
  assert.equal(collection.folders.length, 1);
  assert.equal(collection.folders[0]?.name, 'Users');
  assert.equal(collection.endpoints.length, 1);

  const ep = collection.endpoints[0]!;
  assert.equal(ep.method, 'GET');
  assert.equal(ep.name, 'Get User');
  assert.equal(ep.docMeta?.deprecated, true);
  assert.equal(ep.pathParams?.length, 1);
  assert.equal(ep.pathParams?.[0]?.key, 'id');
  assert.equal(ep.params.length, 1);
  assert.equal(ep.params[0]?.key, 'expand');
  assert.equal(ep.docMeta?.security?.[0]?.scheme, 'bearer');
  assert.equal(ep.docMeta?.responses?.[0]?.statusCode, '200');
});

test('importOpenApiDocument supports Swagger 2.0 host/basePath/definitions', () => {
  const swagger = JSON.stringify({
    swagger: '2.0',
    info: { title: 'Legacy Petstore', version: '1.0' },
    host: 'pet.example.com',
    basePath: '/v1',
    schemes: ['https'],
    definitions: {
      Pet: {
        type: 'object',
        properties: { name: { type: 'string' } },
      },
    },
    paths: {
      '/pets': {
        post: {
          summary: 'Create Pet',
          parameters: [
            {
              in: 'body',
              name: 'body',
              required: true,
              schema: { $ref: '#/definitions/Pet' },
            },
          ],
          responses: {
            '201': { description: 'Created', schema: { $ref: '#/definitions/Pet' } },
          },
        },
      },
    },
  });

  const collection = importOpenApiDocument(swagger);
  assert.equal(collection.name, 'Legacy Petstore');
  assert.equal(collection.endpoints.length, 1);
  const ep = collection.endpoints[0]!;
  assert.equal(ep.method, 'POST');
  assert.ok(ep.url.endsWith('/pets'));
  assert.ok(ep.requestSchema);
  assert.ok(ep.responseSchema);
});

test('importOpenApiDocument parses YAML OpenAPI specs and rejects invalid input', () => {
  const yaml = `
openapi: 3.0.1
info:
  title: YAML API
  version: 0.1.0
paths:
  /health:
    get:
      summary: Health Check
      responses:
        '200':
          description: OK
`;
  const collection = importOpenApiDocument(yaml);
  assert.equal(collection.name, 'YAML API');
  assert.equal(collection.endpoints[0]?.method, 'GET');

  assert.throws(() => importOpenApiDocument('{"hello":"world"}'));
  assert.throws(() => importOpenApiDocument(''));
});
