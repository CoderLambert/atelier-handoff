/**
 * @file 提供 API Hub 的 Stripe Payments API 公共 OpenAPI 3.0.3 模板。
 * @implementation 导出 stripePaymentsTemplate 常量定义。
 * @updated 2026-12-27T05:25:00-06:00
 */
import type { ApiHubTemplate } from './types.js';

export const stripePaymentsTemplate: ApiHubTemplate = {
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
};
