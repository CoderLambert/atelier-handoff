// Level 3 Shiki Long-Tail: Gleam
import gleam/io

pub type Status {
  Ready
  Running(progress: Int)
}

pub fn main() {
  let state = Running(progress: 100)
  io.debug(state)
}
