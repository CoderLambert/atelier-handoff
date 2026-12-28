# AST-Grep Pitfalls & Quick Fixes

## 1. Regex vs. AST Metavariables

| Mistake          | How ast-grep parses it | Correct AST-grep pattern                         |
| ---------------- | ---------------------- | ------------------------------------------------ |
| `foo\|bar`       | Bitwise OR expression  | Run two searches or use YAML `any:`              |
| `.*foo` / `.+`   | Syntax error           | `$$$` for multiple nodes, or `rg` for plain text |
| `\w+` / `[a-z]+` | Syntax error           | `$IDENT` (single node)                           |
| `^import`        | Syntax error           | `import $$$ from $SRC`                           |

## 2. Incomplete Syntax Patterns

Patterns must parse as valid AST snippets in the target language:

- JS/TS function: use `function $NAME($$$PARAMS) { $$$BODY }`, not `function $NAME`.
- Python def: use `def $NAME($$$PARAMS): $$$BODY`, not `def $NAME($$$):`.
- Arrow function: `($A) => $BODY` or `($$$PARAMS) => { $$$BODY }`.

## 3. Shell Expansion of `$VAR` / `$$$ARGS`

- Never put `$VAR` inside double quotes (`"console.log($A)"`) in Bash/Zsh/PowerShell—the shell expands `$A` to empty string before `ast-grep` sees it.
- Always use single quotes (`'console.log($A)'`) or pass `--pattern-file` / `--rewrite-file` / `--stdin`.

## 4. TypeScript vs. TSX (`--lang`)

- Passing `--lang ts` against `.tsx` files fails to parse JSX syntax. Always use `--lang tsx` for `.tsx` and `--lang jsx` for `.jsx`.

## 5. `--json` + `--update-all` Silent No-Op

- `ast-grep run --json --update-all` prints JSON and **does not edit files**.
- Always use `node "$AST_GREP_HELPER" replace ...` (dry-run) followed by `--apply` (two-pass).

## 6. Relational Rules Missing `stopBy: end`

- `inside`, `has`, `precedes`, and `follows` only inspect immediate neighbors by default.
- Add `stopBy: end` to search all ancestors/descendants/siblings.
