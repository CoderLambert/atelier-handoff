// Level 2 Monaco Built-in: Scala
final case class Task(id: String, done: Boolean)

object Engine:
  def pending(tasks: List[Task]): List[Task] =
    tasks.filterNot(_.done)
