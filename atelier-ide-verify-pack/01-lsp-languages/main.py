from dataclasses import dataclass


@dataclass(frozen=True)
class TaskItem:
    title: str
    done: bool = False


def summarize(items: list[TaskItem]) -> str:
    completed = sum(1 for item in items if item.done)
    return f"{completed}/{len(items)} completed"


if __name__ == "__main__":
    print(summarize([TaskItem("Verify LSP", True), TaskItem("Verify Shiki", False)]))
