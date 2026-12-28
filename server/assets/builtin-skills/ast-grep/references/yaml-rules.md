# YAML Rules & `.atelier/ast-rules/*.yml` Guide

## Rule Anatomy

```yaml
id: no-console-debug
language: typescript
severity: warning
message: Remove console.debug() calls from runtime code.
rule:
  pattern: console.debug($$$ARGS)
fix: ''
```

## Multi-Document TS + TSX Rules

In Atelier projects, if a rule applies to both `.ts` and `.tsx` files, define two YAML documents separated by `---`:

```yaml
id: no-console-debug
language: typescript
severity: warning
message: Remove console.debug() calls.
rule:
  pattern: console.debug($$$ARGS)
fix: ''
---
id: no-console-debug-tsx
language: tsx
severity: warning
message: Remove console.debug() calls.
rule:
  pattern: console.debug($$$ARGS)
fix: ''
```

## Relational & Composite Rules

```yaml
id: async-without-try-catch
language: typescript
severity: warning
message: Async function with await should handle errors.
rule:
  kind: function_declaration
  has:
    pattern: await $EXPR
    stopBy: end
  not:
    has:
      kind: try_statement
      stopBy: end
```

## Testing Project Rules

Always pair rules with valid/invalid test cases and verify before finishing:

```bash
node "$AST_GREP_HELPER" test --config .atelier/ast-rules/sgconfig.yml
```
