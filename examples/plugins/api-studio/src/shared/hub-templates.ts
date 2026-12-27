/**
 * @file 提供 API Studio 内置 API Hub 公共模板库目录与筛选工具。
 * @implementation 内置 OpenAI、Anthropic、GitHub、Stripe、Petstore v3 与 JSONPlaceholder 六套标准 OpenAPI 3.0.3 模板，全部支持离线一键导入并复用 autoImportSpec 管线生成文档、多服务切换与代码示例。
 * @updated 2026-12-19T01:25:00-08:00
 */

export type ApiHubCategory = 'all' | 'ai' | 'devtools' | 'payments' | 'demo';

export interface ApiHubTemplate {
  id: string;
  name: string;
  provider: string;
  category: Exclude<ApiHubCategory, 'all'>;
  version: string;
  authSummary: string;
  baseUrl: string;
  endpointCount: number;
  description: {
    zh: string;
    en: string;
  };
  tags: string[];
  /** Verified official full OpenAPI specification URL (fetched safely via worker with local cache). */
  officialSpecUrl?: string;
  /** Human-readable estimate of endpoints in the official full spec (e.g. "1,000+"). */
  officialEndpointEstimate?: string;
  /** Human-readable approximate download size for the official full spec. */
  officialSpecSizeHint?: string;
  openApiSpec: Record<string, unknown>;
}

export const API_HUB_CATEGORIES: readonly ApiHubCategory[] = [
  'all',
  'ai',
  'devtools',
  'payments',
  'demo',
];

export const API_HUB_TEMPLATES: readonly ApiHubTemplate[] = [
  {
    id: 'openai-chat',
    name: 'OpenAI Chat & Models API',
    provider: 'OpenAI',
    category: 'ai',
    version: 'v1',
    authSummary: 'Bearer Token',
    baseUrl: 'https://api.openai.com/v1',
    endpointCount: 3,
    officialSpecUrl: 'https://raw.githubusercontent.com/openai/openai-openapi/main/openapi.json',
    officialEndpointEstimate: '100+',
    officialSpecSizeHint: '~4.5 MB',
    description: {
      zh: '对话补全、向量嵌入与模型列表接口，内置官方地址与本地兼容网关双服务切换。',
      en: 'Chat completions, embeddings, and model listing with official and local OpenAI-compatible server presets.',
    },
    tags: ['LLM', 'Chat', 'OpenAI', 'AI', 'Embeddings'],
    openApiSpec: {
      openapi: '3.0.3',
      info: {
        title: 'OpenAI Chat & Models API',
        version: '1.0.0',
        description:
          'OpenAI-compatible REST endpoints for chat completions, embeddings, and model discovery.',
      },
      servers: [
        { url: 'https://api.openai.com/v1', description: 'OpenAI Production' },
        { url: 'http://127.0.0.1:11434/v1', description: 'Local OpenAI-Compatible Gateway' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'API Key',
          },
        },
        schemas: {
          ChatMessage: {
            type: 'object',
            required: ['role', 'content'],
            properties: {
              role: {
                type: 'string',
                enum: ['system', 'user', 'assistant'],
                example: 'user',
              },
              content: {
                type: 'string',
                example: 'Explain REST idempotency in two sentences.',
              },
            },
          },
          ChatCompletionRequest: {
            type: 'object',
            required: ['model', 'messages'],
            properties: {
              model: { type: 'string', example: 'gpt-4o-mini' },
              messages: {
                type: 'array',
                items: { $ref: '#/components/schemas/ChatMessage' },
              },
              temperature: { type: 'number', default: 0.7, example: 0.7 },
              max_tokens: { type: 'integer', example: 512 },
              stream: { type: 'boolean', default: false, example: false },
            },
          },
          ChatCompletionResponse: {
            type: 'object',
            required: ['id', 'model', 'choices'],
            properties: {
              id: { type: 'string', example: 'chatcmpl-9x8y7z' },
              object: { type: 'string', example: 'chat.completion' },
              model: { type: 'string', example: 'gpt-4o-mini' },
              choices: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    index: { type: 'integer', example: 0 },
                    message: { $ref: '#/components/schemas/ChatMessage' },
                    finish_reason: { type: 'string', example: 'stop' },
                  },
                },
              },
              usage: {
                type: 'object',
                properties: {
                  prompt_tokens: { type: 'integer', example: 24 },
                  completion_tokens: { type: 'integer', example: 48 },
                  total_tokens: { type: 'integer', example: 72 },
                },
              },
            },
          },
        },
      },
      security: [{ bearerAuth: [] }],
      paths: {
        '/chat/completions': {
          post: {
            tags: ['Chat'],
            summary: 'Create Chat Completion',
            description: 'Creates a model response for the given chat conversation.',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ChatCompletionRequest' },
                },
              },
            },
            responses: {
              '200': {
                description: 'Successful completion response',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/ChatCompletionResponse' },
                  },
                },
              },
            },
          },
        },
        '/embeddings': {
          post: {
            tags: ['Embeddings'],
            summary: 'Create Embeddings',
            description: 'Creates an embedding vector representing the input text.',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['model', 'input'],
                    properties: {
                      model: { type: 'string', example: 'text-embedding-3-small' },
                      input: { type: 'string', example: 'Semantic search for API documentation' },
                    },
                  },
                },
              },
            },
            responses: {
              '200': {
                description: 'Embedding vector list',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        object: { type: 'string', example: 'list' },
                        model: { type: 'string', example: 'text-embedding-3-small' },
                        data: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              index: { type: 'integer', example: 0 },
                              embedding: {
                                type: 'array',
                                items: { type: 'number', example: 0.0123 },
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
        },
        '/models': {
          get: {
            tags: ['Models'],
            summary: 'List Available Models',
            description: 'Lists the currently available models and their owners.',
            responses: {
              '200': {
                description: 'Model catalog',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        object: { type: 'string', example: 'list' },
                        data: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              id: { type: 'string', example: 'gpt-4o-mini' },
                              owned_by: { type: 'string', example: 'openai' },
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
      },
    },
  },
  {
    id: 'anthropic-messages',
    name: 'Anthropic Messages API',
    provider: 'Anthropic',
    category: 'ai',
    version: '2023-06-01',
    authSummary: 'API Key (x-api-key)',
    baseUrl: 'https://api.anthropic.com/v1',
    endpointCount: 2,
    description: {
      zh: 'Claude Messages 对话与 Token 计数接口，含 x-api-key 鉴权与版本头示例。',
      en: 'Claude Messages generation and token counting endpoints with x-api-key header auth.',
    },
    tags: ['Claude', 'AI', 'LLM', 'Messages'],
    openApiSpec: {
      openapi: '3.0.3',
      info: {
        title: 'Anthropic Messages API',
        version: '2023-06-01',
        description: 'Send structured messages to Claude models and estimate token counts.',
      },
      servers: [{ url: 'https://api.anthropic.com/v1', description: 'Anthropic Production' }],
      components: {
        securitySchemes: {
          apiKeyAuth: {
            type: 'apiKey',
            in: 'header',
            name: 'x-api-key',
          },
        },
      },
      security: [{ apiKeyAuth: [] }],
      paths: {
        '/messages': {
          post: {
            tags: ['Messages'],
            summary: 'Create a Message',
            parameters: [
              {
                name: 'anthropic-version',
                in: 'header',
                required: true,
                schema: { type: 'string', default: '2023-06-01', example: '2023-06-01' },
                description: 'Anthropic API version header',
              },
            ],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['model', 'max_tokens', 'messages'],
                    properties: {
                      model: { type: 'string', example: 'claude-3-5-sonnet-latest' },
                      max_tokens: { type: 'integer', example: 1024 },
                      messages: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['role', 'content'],
                          properties: {
                            role: { type: 'string', example: 'user' },
                            content: { type: 'string', example: 'Summarize OpenAPI 3.1 benefits.' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            responses: {
              '200': {
                description: 'Generated message',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', example: 'msg_01XFDUDYJgAACzvnptvVoYEL' },
                        type: { type: 'string', example: 'message' },
                        role: { type: 'string', example: 'assistant' },
                        content: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              type: { type: 'string', example: 'text' },
                              text: {
                                type: 'string',
                                example: 'OpenAPI 3.1 aligns fully with JSON Schema 2020-12.',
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
        },
        '/messages/count_tokens': {
          post: {
            tags: ['Messages'],
            summary: 'Count Message Tokens',
            parameters: [
              {
                name: 'anthropic-version',
                in: 'header',
                required: true,
                schema: { type: 'string', default: '2023-06-01', example: '2023-06-01' },
              },
            ],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['model', 'messages'],
                    properties: {
                      model: { type: 'string', example: 'claude-3-5-sonnet-latest' },
                      messages: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            role: { type: 'string', example: 'user' },
                            content: { type: 'string', example: 'Hello, Claude!' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            responses: {
              '200': {
                description: 'Input token count',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        input_tokens: { type: 'integer', example: 14 },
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
  {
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
  },
  {
    id: 'stripe-payments',
    name: 'Stripe Payments API',
    provider: 'Stripe',
    category: 'payments',
    version: '2024-06-20',
    authSummary: 'Bearer Token',
    baseUrl: 'https://api.stripe.com/v1',
    endpointCount: 3,
    officialSpecUrl: 'https://raw.githubusercontent.com/stripe/openapi/master/openapi/spec3.json',
    officialEndpointEstimate: '500+',
    officialSpecSizeHint: '~6.5 MB',
    description: {
      zh: 'PaymentIntent 创建、状态查询与退款标准支付链路，含生产/沙盒双环境配置。',
      en: 'PaymentIntent creation, retrieval, and refund workflows with live and sandbox servers.',
    },
    tags: ['Stripe', 'Payments', 'Checkout', 'Billing'],
    openApiSpec: {
      openapi: '3.0.3',
      info: {
        title: 'Stripe Payments API',
        version: '2024-06-20',
        description: 'PaymentIntents and Refunds endpoints for online checkout flows.',
      },
      servers: [
        { url: 'https://api.stripe.com/v1', description: 'Stripe API' },
        { url: 'http://127.0.0.1:12111/v1', description: 'Local stripe-mock' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'Secret Key' },
        },
        schemas: {
          PaymentIntent: {
            type: 'object',
            properties: {
              id: { type: 'string', example: 'pi_3Pq1Ab2eZvKYlo2C0xyz' },
              amount: {
                type: 'integer',
                example: 2000,
                description: 'Amount in smallest currency unit (cents).',
              },
              currency: { type: 'string', example: 'usd' },
              status: { type: 'string', example: 'requires_payment_method' },
            },
          },
        },
      },
      security: [{ bearerAuth: [] }],
      paths: {
        '/payment_intents': {
          post: {
            tags: ['PaymentIntents'],
            summary: 'Create a PaymentIntent',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['amount', 'currency'],
                    properties: {
                      amount: { type: 'integer', example: 2000 },
                      currency: { type: 'string', example: 'usd' },
                      description: { type: 'string', example: 'Pro Plan Monthly Subscription' },
                    },
                  },
                },
              },
            },
            responses: {
              '200': {
                description: 'Created PaymentIntent',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/PaymentIntent' },
                  },
                },
              },
            },
          },
        },
        '/payment_intents/{id}': {
          get: {
            tags: ['PaymentIntents'],
            summary: 'Retrieve a PaymentIntent',
            parameters: [
              {
                name: 'id',
                in: 'path',
                required: true,
                schema: { type: 'string', example: 'pi_3Pq1Ab2eZvKYlo2C0xyz' },
              },
            ],
            responses: {
              '200': {
                description: 'PaymentIntent object',
                content: {
                  'application/json': {
                    schema: { $ref: '#/components/schemas/PaymentIntent' },
                  },
                },
              },
            },
          },
        },
        '/refunds': {
          post: {
            tags: ['Refunds'],
            summary: 'Create a Refund',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['payment_intent'],
                    properties: {
                      payment_intent: { type: 'string', example: 'pi_3Pq1Ab2eZvKYlo2C0xyz' },
                      amount: { type: 'integer', example: 1000 },
                      reason: {
                        type: 'string',
                        enum: ['duplicate', 'fraudulent', 'requested_by_customer'],
                        example: 'requested_by_customer',
                      },
                    },
                  },
                },
              },
            },
            responses: {
              '200': {
                description: 'Refund object',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', example: 're_3Pq1Ab2eZvKYlo2C0abc' },
                        amount: { type: 'integer', example: 1000 },
                        status: { type: 'string', example: 'succeeded' },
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
  {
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
  },
  {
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
        description:
          'Free fake REST API for instant testing and prototyping without authentication.',
      },
      servers: [
        { url: 'https://jsonplaceholder.typicode.com', description: 'Public Live Sandbox' },
      ],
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
  },
];

export function filterHubTemplates(
  templates: readonly ApiHubTemplate[],
  query: string,
  category: ApiHubCategory,
): ApiHubTemplate[] {
  const normalized = query.trim().toLowerCase();
  return templates.filter((tpl) => {
    if (category !== 'all' && tpl.category !== category) {
      return false;
    }
    if (!normalized) return true;
    const haystack = [
      tpl.name,
      tpl.provider,
      tpl.authSummary,
      tpl.baseUrl,
      tpl.description.zh,
      tpl.description.en,
      ...tpl.tags,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function findHubTemplateById(
  templateId: string,
  templates: readonly ApiHubTemplate[] = API_HUB_TEMPLATES,
): ApiHubTemplate | undefined {
  const key = templateId.trim();
  if (!key) return undefined;
  return templates.find((tpl) => tpl.id === key);
}

export function serializeHubTemplateSpec(template: ApiHubTemplate): string {
  return JSON.stringify(template.openApiSpec);
}
