// Порт src-csharp/BinaryMaxHeap/ArrayList.cs — в минимальном объёме,
// необходимом для BinaryMaxHeap (плюс Swap, который в C#-проекте
// добавлен расширением в DataStructures/Common/Helpers.cs).
// Поведение граничных случаев сохранено:
// - отрицательная ёмкость -> RangeError (аналог ArgumentOutOfRangeException);
// - доступ вне [0, count) -> RangeError (аналог IndexOutOfRangeException);
// - first/last на пустом списке -> RangeError("List is empty.").

export class ArrayList<T> {
  private collection: T[];
  private size = 0;

  constructor(capacity = 0) {
    if (capacity < 0) {
      throw new RangeError("capacity must not be negative");
    }
    this.collection = new Array<T>(capacity);
  }

  get count(): number {
    return this.size;
  }

  get capacity(): number {
    return this.collection.length;
  }

  get isEmpty(): boolean {
    return this.size === 0;
  }

  get first(): T {
    if (this.size === 0) {
      throw new RangeError("List is empty.");
    }
    return this.collection[0]!;
  }

  get last(): T {
    if (this.size === 0) {
      throw new RangeError("List is empty.");
    }
    return this.collection[this.size - 1]!;
  }

  get(index: number): T {
    if (index < 0 || index >= this.size) {
      throw new RangeError("Index was out of range.");
    }
    return this.collection[index]!;
  }

  set(index: number, value: T): void {
    if (index < 0 || index >= this.size) {
      throw new RangeError("Index was out of range.");
    }
    this.collection[index] = value;
  }

  add(item: T): void {
    if (this.size === this.collection.length) {
      this.ensureCapacity(this.size + 1);
    }
    this.collection[this.size++] = item;
  }

  insertAt(item: T, index: number): void {
    if (index < 0 || index > this.size) {
      throw new RangeError("Please provide a valid index.");
    }
    if (this.size === this.collection.length) {
      this.ensureCapacity(this.size + 1);
    }
    if (index < this.size) {
      this.collection.copyWithin(index + 1, index, this.size);
    }
    this.collection[index] = item;
    this.size++;
  }

  swap(first: number, second: number): void {
    if (first < 0 || first >= this.size || second < 0 || second >= this.size) {
      throw new RangeError("Index was out of range.");
    }
    const tmp = this.collection[first]!;
    this.collection[first] = this.collection[second]!;
    this.collection[second] = tmp;
  }

  removeAt(index: number): void {
    if (index < 0 || index >= this.size) {
      throw new RangeError("Please pass a valid index.");
    }
    this.size--;
    if (index < this.size) {
      this.collection.copyWithin(index, index + 1, this.size + 1);
    }
    this.collection.length = Math.max(this.collection.length - 1, 0);
    // ячейка this.size больше не считается занятой
  }

  clear(): void {
    if (this.size > 0) {
      this.size = 0;
      this.collection = [];
    }
  }

  toArray(): T[] {
    return this.collection.slice(0, this.size);
  }

  toList(): T[] {
    return this.toArray();
  }

  private ensureCapacity(minCapacity: number): void {
    if (this.collection.length < minCapacity) {
      const newCapacity = Math.max(
        this.collection.length === 0 ? 8 : this.collection.length * 2,
        minCapacity,
      );
      this.collection.length = newCapacity;
    }
  }
}
