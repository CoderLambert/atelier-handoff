---
name: ast-grep
description: AST-aware structural code search, batch rewrite, deletion, and YAML rule testing via Atelier's bundled ast-grep binary. Use for syntax-shaped code queries, codemods, or .atelier/ast-rules/*.yml; use rg for plain text/comments/filenames and lsp_* for types/definitions/references.
argument-hint: '[search|replace|delete|scan|cst|test] <pattern or target>'
---

# AST-Grep Structural Code Tool

Use Atelier's bundled `ast-grep` binary via the helper script `node "$AST_GREP_HELPER"` (or `"$AST_GREP_PATH"` directly). No installation is needed.

## Tool Boundaries

- **Use `ast-grep`**: structural code search, batch refactoring/rewrites, batch deletion of statements/calls, YAML rule scans, and `.atelier/ast-rules/*.yml` authoring/testing.
- **Use `rg` / `Grep`**: literal strings, comments, config text, log messages, or file names.
- **Use `lsp_diagnostics` / `lsp_definition` / `lsp_references`**: type checking, cross-file symbol resolution, scope analysis, and post-refactor verification. Never use `ast-grep` for type inference.

## Three Iron Rules

1. **Not Regex**: Wildcards are `$VAR` (single AST node) and `$$$` / `$$$ARGS` (zero or more nodes). Regex tokens (`.*`, `\w+`, `[a-z]`, `foo|bar`) fail or silently return 0 matches.
2. **Valid Syntax & Exact Language**: Patterns must be parseable code (e.g. `function $NAME($$$) { $$$ }`, not `function $NAME`). Always pass `--lang tsx` for `.tsx` files and `--lang jsx` for `.jsx` files.
3. **Two-Pass Writes Only**: `ast-grep` silently ignores `--update-all` when `--json` is present. Always dry-run first, inspect matches, then pass `--apply`.

## Command Reference (`node "$AST_GREP_HELPER"`)

Wrap patterns in **single quotes** (`'...'`) or pass `--pattern-file` / `--stdin` so Bash/PowerShell never expands `$VAR` or `$$$ARGS`.

### Search (Read)

```bash
node "$AST_GREP_HELPER" search --lang tsx --pattern 'console.debug($$$ARGS)' src/
```

- Defaults to `--limit 50` and truncates long lines to keep output compact. Always scope to a subdirectory (e.g. `src/`) on large repos.
- **0 matches != proven absent**: if unexpected, inspect the AST with `cst` first.

### Rewrite / Insert (Update & Create)

```bash
# Pass 1: dry-run preview (never mutates files)
node "$AST_GREP_HELPER" replace --lang ts --pattern 'oldFn($A, $B)' --rewrite 'newFn($B, $A)' src/
# Pass 2: apply after verifying preview
node "$AST_GREP_HELPER" replace --lang ts --pattern 'oldFn($A, $B)' --rewrite 'newFn($B, $A)' --apply src/
```

- To **insert** code around matches, capture the node in `--pattern` and wrap/append it in `--rewrite` (e.g. `--pattern '$CALL'` → `--rewrite 'guard(); $CALL'`).

### Delete (Strip)

```bash
# Pass 1: dry-run preview
node "$AST_GREP_HELPER" delete --lang tsx --pattern 'console.debug($$$ARGS);' src/
# Pass 2: apply deletion, then run lsp_diagnostics to verify zero syntax/reference regressions
node "$AST_GREP_HELPER" delete --lang tsx --pattern 'console.debug($$$ARGS);' --apply src/
```

### Complex Queries, AST Inspection & Rule Testing

```bash
# Inspect CST/AST node kinds before writing relational rules
node "$AST_GREP_HELPER" cst --lang tsx --pattern 'useEffect(() => { $$$ }, [$$$])'

# Inline relational YAML rule (remember stopBy: end on inside/has/precedes/follows)
node "$AST_GREP_HELPER" scan --inline-rules 'id: q\nlanguage: typescript\nrule:\n  kind: call_expression\n  inside:\n    kind: function_declaration\n    stopBy: end' src/

# Verify project .atelier/ast-rules/*.yml rules and tests
node "$AST_GREP_HELPER" test --config .atelier/ast-rules/sgconfig.yml

# Passthrough any native ast-grep flags
node "$AST_GREP_HELPER" raw -- run --help
```

## Authoring `.atelier/ast-rules/*.yml`

- Cover both `typescript` and `tsx` (multi-document YAML separated by `---`) when targeting TS/React repos.
- Use `fix: ''` to deterministically delete matched code.
- Always include valid + invalid test cases and verify with `node "$AST_GREP_HELPER" test`.

## References (Load Only When Needed)

- Regex vs. AST pitfalls, incomplete patterns, TS/TSX traps: `references/pitfalls.md`
- Relational rules (`inside`/`has`/`constraints`/`transform`/`fix`) & Atelier YAML rule format: `references/yaml-rules.md`
