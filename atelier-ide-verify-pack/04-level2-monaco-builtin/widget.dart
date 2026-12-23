// Level 2 Monaco Built-in: Dart
class Counter {
  int value = 0;
  void increment() => value += 1;
}

void main() {
  final c = Counter()..increment();
  print('count=${c.value}');
}
