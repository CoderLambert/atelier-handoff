/**
 * @file 提供 API Hub 的 GitHub REST API 公共 OpenAPI 3.0.3 模板。
 * @implementation 导出 githubRestTemplate 常量定义。
 * @updated 2026-12-27T05:25:00-06:00
 */
import type { ApiHubTemplate } from './types.js';

export const githubRestTemplate: ApiHubTemplate = {
  id: 'github-rest',
  name: 'GitHub REST API (Repos & Issues)',
  provider: 'GitHub',
  category: 'devtools',
  version: '2022-11-28',
  authSummary: 'Bearer Token',
  baseUrl: 'https://api.github.com',
  endpointCount: 3,
  officialSpecUrl:
    'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
  officialEndpointEstimate: '1,000+',
  officialSpecSizeHint: '~15 MB',
  description: {
    zh: '仓库详情、Issue 列表分页查询与创建 Issue 常用开发协作接口。',
    en: 'Repository metadata, paginated issue queries, and issue creation endpoints.',
  },
  tags: ['GitHub', 'Git', 'Issues', 'DevTools'],
  openApiSpec: {
    openapi: '3.0.3',
    info: {
      title: 'GitHub REST API (Repos & Issues)',
      version: '2022-11-28',
      description: 'Core GitHub repository and issue tracking endpoints.',
    },
    servers: [{ url: 'https://api.github.com', description: 'GitHub REST API' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'PAT' },
      },
      schemas: {
        Issue: {
          type: 'object',
          properties: {
            id: { type: 'integer', example: 1001 },
            number: { type: 'integer', example: 42 },
            title: { type: 'string', example: 'Add API Hub template gallery' },
            state: { type: 'string', enum: ['open', 'closed'], example: 'open' },
            html_url: {
              type: 'string',
              example: 'https://github.com/octocat/hello-world/issues/42',
            },
          },
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/repos/{owner}/{repo}': {
        get: {
          tags: ['Repositories'],
          summary: 'Get a Repository',
          parameters: [
            {
              name: 'owner',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'octocat' },
            },
            {
              name: 'repo',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'Hello-World' },
            },
          ],
          responses: {
            '200': {
              description: 'Repository details',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      id: { type: 'integer', example: 1296269 },
                      full_name: { type: 'string', example: 'octocat/Hello-World' },
                      stargazers_count: { type: 'integer', example: 2500 },
                      default_branch: { type: 'string', example: 'main' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/repos/{owner}/{repo}/issues': {
        get: {
          tags: ['Issues'],
          summary: 'List Repository Issues',
          parameters: [
            {
              name: 'owner',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'octocat' },
            },
            {
              name: 'repo',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'Hello-World' },
            },
            {
              name: 'state',
              in: 'query',
              required: false,
              schema: {
                type: 'string',
                enum: ['open', 'closed', 'all'],
                default: 'open',
                example: 'open',
              },
            },
            {
              name: 'per_page',
              in: 'query',
              required: false,
              schema: { type: 'integer', default: 20, example: 20 },
            },
          ],
          responses: {
            '200': {
              description: 'List of issues',
              content: {
                'application/json': {
                  schema: { type: 'array', items: { $ref: '#/components/schemas/Issue' } },
                },
              },
            },
          },
        },
        post: {
          tags: ['Issues'],
          summary: 'Create an Issue',
          parameters: [
            {
              name: 'owner',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'octocat' },
            },
            {
              name: 'repo',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'Hello-World' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title'],
                  properties: {
                    title: { type: 'string', example: 'Support offline API templates' },
                    body: {
                      type: 'string',
                      example: 'Users should be able to import curated specs with one click.',
                    },
                    labels: { type: 'array', items: { type: 'string', example: 'enhancement' } },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: 'Created issue',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Issue' },
                },
              },
            },
          },
        },
      },
    },
  },
};
