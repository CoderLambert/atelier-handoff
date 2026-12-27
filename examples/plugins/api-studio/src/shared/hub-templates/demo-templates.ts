/**
 * @file 提供 API Hub 的示例与沙盒类公共 OpenAPI 3.0.3 模板（Petstore v3 与 JSONPlaceholder）。
 * @implementation 导出 swaggerPetstoreV3Template 与 jsonPlaceholderDemoTemplate 常量定义。
 * @updated 2026-12-27T05:25:00-06:00
 */
import type { ApiHubTemplate } from './types.js';

export const swaggerPetstoreV3Template: ApiHubTemplate = {
  id: 'swagger-petstore-v3',
  name: 'Swagger Petstore v3',
  provider: 'OpenAPI',
  category: 'demo',
  version: '1.0.19',
  authSummary: 'API Key (api_key)',
  baseUrl: 'https://petstore3.swagger.io/api/v3',
  endpointCount: 4,
  officialSpecUrl: 'https://petstore3.swagger.io/api/v3/openapi.json',
  officialEndpointEstimate: '19',
  officialSpecSizeHint: '~35 KB',
  description: {
    zh: '经典 OpenAPI 3.0 宠物商店示例，完整演示嵌套 Schema、枚举查询参数与订单接口。',
    en: 'Classic OpenAPI 3.0 Petstore showcase with nested schemas, enum query filters, and store orders.',
  },
  tags: ['OpenAPI', 'Petstore', 'Demo', 'Schema'],
  openApiSpec: {
    openapi: '3.0.3',
    info: {
      title: 'Swagger Petstore v3',
      version: '1.0.19',
      description: 'Sample Pet Store Server based on the OpenAPI 3.0 specification.',
    },
    servers: [
      { url: 'https://petstore3.swagger.io/api/v3', description: 'Swagger Petstore Public' },
      { url: 'http://127.0.0.1:4010/api/v3', description: 'Local Mock Server' },
    ],
    components: {
      securitySchemes: {
        api_key: { type: 'apiKey', in: 'header', name: 'api_key' },
      },
      schemas: {
        Pet: {
          type: 'object',
          required: ['name', 'photoUrls'],
          properties: {
            id: { type: 'integer', example: 10 },
            name: { type: 'string', example: 'doggie' },
            status: {
              type: 'string',
              enum: ['available', 'pending', 'sold'],
              example: 'available',
            },
            photoUrls: {
              type: 'array',
              items: { type: 'string', example: 'https://example.com/dog.png' },
            },
            category: {
              type: 'object',
              properties: {
                id: { type: 'integer', example: 1 },
                name: { type: 'string', example: 'Dogs' },
              },
            },
          },
        },
      },
    },
    paths: {
      '/pet/findByStatus': {
        get: {
          tags: ['Pet'],
          summary: 'Find Pets by Status',
          parameters: [
            {
              name: 'status',
              in: 'query',
              required: true,
              schema: {
                type: 'string',
                enum: ['available', 'pending', 'sold'],
                default: 'available',
                example: 'available',
              },
            },
          ],
          responses: {
            '200': {
              description: 'Matching pets',
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } },
                },
              },
            },
          },
        },
      },
      '/pet/{petId}': {
        get: {
          tags: ['Pet'],
          summary: 'Find Pet by ID',
          security: [{ api_key: [] }],
          parameters: [
            {
              name: 'petId',
              in: 'path',
              required: true,
              schema: { type: 'integer', example: 10 },
            },
          ],
          responses: {
            '200': {
              description: 'Pet record',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
            },
          },
        },
      },
      '/pet': {
        post: {
          tags: ['Pet'],
          summary: 'Add a New Pet',
          security: [{ api_key: [] }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
          },
          responses: {
            '200': {
              description: 'Created pet',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
            },
          },
        },
      },
      '/store/order': {
        post: {
          tags: ['Store'],
          summary: 'Place an Order for a Pet',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    petId: { type: 'integer', example: 10 },
                    quantity: { type: 'integer', example: 2 },
                    status: {
                      type: 'string',
                      enum: ['placed', 'approved', 'delivered'],
                      example: 'placed',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Placed order',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      id: { type: 'integer', example: 101 },
                      petId: { type: 'integer', example: 10 },
                      status: { type: 'string', example: 'placed' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

export const jsonPlaceholderDemoTemplate: ApiHubTemplate = {
  id: 'jsonplaceholder-demo',
  name: 'JSONPlaceholder Live Sandbox',
  provider: 'JSONPlaceholder',
  category: 'demo',
  version: 'v1',
  authSummary: 'No Auth (Live)',
  baseUrl: 'https://jsonplaceholder.typicode.com',
  endpointCount: 4,
  description: {
    zh: '免鉴权公网实时沙盒，导入后即可在右侧「在线运行」直接点击发送体验真实 200 响应。',
    en: 'Zero-auth live public REST sandbox ready for instant Try-It-Out requests right after import.',
  },
  tags: ['Sandbox', 'Free', 'No Auth', 'REST', 'Demo'],
  openApiSpec: {
    openapi: '3.0.3',
    info: {
      title: 'JSONPlaceholder Live Sandbox',
      version: '1.0.0',
      description: 'Free fake REST API for instant testing and prototyping without authentication.',
    },
    servers: [{ url: 'https://jsonplaceholder.typicode.com', description: 'Public Live Sandbox' }],
    components: {
      schemas: {
        Post: {
          type: 'object',
          properties: {
            userId: { type: 'integer', example: 1 },
            id: { type: 'integer', example: 1 },
            title: { type: 'string', example: 'sunt aut facere repellat provident' },
            body: { type: 'string', example: 'quia et suscipit recusandae consequuntur' },
          },
        },
      },
    },
    paths: {
      '/posts': {
        get: {
          tags: ['Posts'],
          summary: 'List Posts',
          parameters: [
            {
              name: 'userId',
              in: 'query',
              required: false,
              schema: { type: 'integer', example: 1 },
            },
          ],
          responses: {
            '200': {
              description: 'Array of posts',
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/Post' } },
                },
              },
            },
          },
        },
        post: {
          tags: ['Posts'],
          summary: 'Create a Post',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title', 'body', 'userId'],
                  properties: {
                    title: { type: 'string', example: 'Hello from API Studio' },
                    body: { type: 'string', example: 'Testing live POST request.' },
                    userId: { type: 'integer', example: 1 },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created post',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Post' } } },
            },
          },
        },
      },
      '/posts/{id}': {
        get: {
          tags: ['Posts'],
          summary: 'Get Post by ID',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 1 } },
          ],
          responses: {
            '200': {
              description: 'Single post',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Post' } } },
            },
          },
        },
      },
      '/users': {
        get: {
          tags: ['Users'],
          summary: 'List Users',
          responses: {
            '200': {
              description: 'Array of users',
              content: {
                'application/json': {
                  schema: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'integer', example: 1 },
                        name: { type: 'string', example: 'Leanne Graham' },
                        email: { type: 'string', example: 'Sincere@april.biz' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};
