(* Level 3 Shiki Long-Tail: OCaml *)
type token =
  | Ident of string
  | Number of int

let describe = function
  | Ident s -> "ident:" ^ s
  | Number n -> "num:" ^ string_of_int n
