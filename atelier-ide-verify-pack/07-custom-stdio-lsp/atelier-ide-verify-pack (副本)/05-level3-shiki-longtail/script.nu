# Level 3 Shiki Long-Tail: Nushell
def list-ts [] {
    ls **/*.ts | where size > 0b | select name size
}
