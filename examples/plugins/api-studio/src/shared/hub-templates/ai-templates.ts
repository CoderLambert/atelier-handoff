/**
 * @file 提供 API Hub 的 AI 类公共 OpenAPI 3.0.3 模板（OpenAI 与 Anthropic）。
 * @implementation 导出 openaiChatTemplate 与 anthropicMessagesTemplate 常量定义。
 * @updated 2026-12-27T05:25:00-06:00
 */
import type { ApiHubTemplate } from './types.js';

export const openaiChatTemplate: ApiHubTemplate = {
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
};

export const anthropicMessagesTemplate: ApiHubTemplate = {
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
};
