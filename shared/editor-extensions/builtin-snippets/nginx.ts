/**
 * @file 内置 Nginx 配置只读基线片段包。
 * @implementation 提供生产级反向代理、限流区与 SPA History Fallback 模板，所有 Nginx 内置变量均安全转义 \$var。
 * @updated 2026-12-30T14:25:00+08:00
 */
import type { SnippetPackFile } from '../snippet-schema.js';

export const BUILTIN_NGINX_SNIPPET_PACK: SnippetPackFile = {
  schemaVersion: 2,
  id: 'nginx-snippets',
  name: 'Nginx Proxy & Security Snippets',
  description: 'Production reverse proxy, rate limiting, and SPA fallback blocks for Nginx.',
  previewLanguage: 'nginx',
  languages: ['nginx'],
  tags: ['nginx', 'proxy', 'infra'],
  enabled: true,
  snippets: [
    {
      id: 'nginx.reverse-proxy',
      prefix: ['ngxproxy', 'ngx-proxy'],
      detail: 'Nginx Reverse Proxy Location',
      category: 'Reverse Proxy',
      whenToUse: 'Forward an HTTP/1.1 API path to an upstream with client IP headers.',
      tags: ['nginx', 'proxy', 'upstream'],
      description:
        '生产级 Nginx 反向代理 location 块，显式透传客户端真实 IP、协议头与 HTTP/1.1 连接。',
      notes: [
        '模板中的 \\$host 等 Nginx 变量已做 TextMate 转义，展开后将保留字面量 $host。',
        '如需代理 WebSocket，请额外追加 Upgrade 与 Connection 请求头。',
      ],
      docsUrl: 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html',
      body: [
        'location ${1:/api/} {',
        '    proxy_pass http://${2:127.0.0.1:8080};',
        '    proxy_http_version 1.1;',
        '    proxy_set_header Host \\$host;',
        '    proxy_set_header X-Real-IP \\$remote_addr;',
        '    proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;',
        '    proxy_set_header X-Forwarded-Proto \\$scheme;',
        '    proxy_read_timeout ${3:60s};',
        '    $0',
        '}',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'nginx.rate-limit-zone',
      prefix: ['ngxlimit', 'ngx-limit'],
      detail: 'Nginx limit_req_zone Rate Limit',
      category: 'Security',
      whenToUse: 'Configure token-bucket request rate limiting by client binary IP.',
      tags: ['nginx', 'rate-limit', 'security'],
      description: '基于客户端二进制 IP 定义共享内存限流区，防止突发流量击穿后端服务。',
      notes: ['limit_req_zone 必须声明在 http {} 上下文中，limit_req 写在 server/location 中。'],
      docsUrl: 'https://nginx.org/en/docs/http/ngx_http_limit_req_module.html',
      body: [
        'limit_req_zone \\$binary_remote_addr zone=${1:api_limit}:10m rate=${2:20r/s};',
        '# limit_req zone=${1:api_limit} burst=${3:40} nodelay;$0',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'nginx.spa-fallback',
      prefix: ['ngxspa', 'ngx-spa'],
      detail: 'Nginx SPA History API Fallback',
      category: 'Static Hosting',
      whenToUse: 'Serve a single-page app with client-side routing fallback to index.html.',
      tags: ['nginx', 'spa', 'frontend'],
      description: '静态前端 SPA 路由回退规则，优先命中静态文件，未命中时回退至 /index.html。',
      docsUrl: 'https://nginx.org/en/docs/http/ngx_http_core_module.html#try_files',
      body: [
        'location / {',
        '    root ${1:/var/www/app};',
        '    index index.html;',
        '    try_files \\$uri \\$uri/ /index.html;',
        '    $0',
        '}',
      ],
      source: { origin: 'builtin' },
    },
  ],
};
