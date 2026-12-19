---
name: api-client-security-audit
description: Audits HTTP API clients, OpenAPI/Swagger/Postman importers, code-sample generators, and response viewers for secret redaction, SSRF defenses, and spec parsing edge cases. Use whenever building, reviewing, or hardening API testing tools, request builders, spec importers/exporters, or proxy-based HTTP runners.
---
# API Client Security and Parity Audit

Audit HTTP clients, API spec importers, and code-sample exporters against a concrete security and protocol edge-case checklist before shipping.

## When to Use

- Building or reviewing an API client, Try-It drawer, HTTP proxy runner, or request history log.
- Implementing or modifying OpenAPI, Swagger, Postman, or cURL importers and exporters.
- Generating copyable code snippets (cURL, JavaScript, Python, Go) or diagnostic prompts from live HTTP requests.

## Steps

### 1. Enforce Multi-Surface Secret Redaction

Verify that credentials and tokens are redacted consistently across every output surface, not just request headers:

- Redact sensitive headers (`Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, and any custom token or secret header matching case-insensitive patterns).
- Redact credentials embedded in URLs: `user:pass@host` userinfo, sensitive query parameters (`api_key`, `token`, `access_token`, `secret`, `password`, `sig`, `signature`), and sensitive URL `#fragment` parameters (such as OAuth implicit flow tokens).
- Redact sensitive keys inside request and response bodies, covering valid JSON, malformed or truncated raw JSON strings, and `application/x-www-form-urlencoded` key-value rows.
- Apply the same redaction pipeline to generated code snippets (cURL, fetch, Python, Go), saved request history, exported collections, and AI diagnostic prompts.

### 2. Verify SSRF and Redirect Protections

If requests are executed through a backend proxy or local runtime, verify network boundary enforcement:

- Block cloud metadata endpoints (such as `169.254.169.254` and `fd00:ec2::254`), link-local ranges (`169.254.0.0/16`, `fe80::/10`), and private network ranges according to the deployment threat model.
- Normalize and inspect IPv4-mapped IPv6 addresses (such as `::ffff:169.254.169.254` and `::ffff:127.0.0.1`) and alternate numeric IP encodings before comparing against allowlists or blocklists.
- Resolve hostnames before connecting and validate the resolved IP (mitigating DNS rebinding), and re-validate every `3xx` redirect target instead of blindly following redirects.
- If local development targets (`127.0.0.1`, `localhost`, `::1`) are intentionally permitted, gate them with an explicit opt-in flag or policy rather than weakening private-IP checks globally.

### 3. Check Spec Import, URL Assembly, and Cookie Parsing Edge Cases

Test importers, exporters, and response parsers against malformed or complex real-world specs:

- Guard `$ref` resolution with a visited-set cycle detector to prevent infinite recursion on circular schemas.
- Preserve sibling metadata (`description`, `example`, `deprecated`, `default`, `nullable`) alongside `$ref` in OpenAPI 3.1 schemas.
- Assemble URLs so query parameters are always inserted before any `#fragment`, and normalize multi-server base URLs cleanly when replacing relative `/` paths.
- Parse multiple `Set-Cookie` headers without naively splitting on `,`, because `Expires=Wed, 21 Oct 2015 07:28:00 GMT` contains a comma inside the date value.

### 4. Write Targeted Regression Tests

Add unit and integration tests covering:

- Secret redaction across headers, URL userinfo, query params, fragments, malformed JSON bodies, form rows, and generated code snippets.
- SSRF blocks on metadata IPs, IPv4-mapped IPv6 addresses, and `3xx` redirects to blocked hosts.
- Circular `$ref` schemas, `$ref` sibling fields, and `Set-Cookie` headers containing `Expires` dates.

## Gotchas

- Redacting only parsed JSON objects misses secrets in malformed or partially typed JSON request bodies. Always include a fallback regex/string sanitizer for raw text bodies.
- Standard `URLSearchParams` serialization can silently lose `#fragment` ordering if appended via string concatenation. Use structured `URL` manipulation or split on `#` before appending query parameters.
- Testing SSRF rules only against literal IPv4 strings misses `::ffff:` IPv6-mapped bypasses and redirect-chain bypasses. Always test both direct and redirected requests.
