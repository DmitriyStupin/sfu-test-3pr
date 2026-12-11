// Порт src-csharp/BinaryMaxHeap/BinaryMaxHeap.cs (+ IMaxHeap.cs).
// Отличия, вытекающие из платформы:
// - Comparer<T> -> функция сравнения (a, b) => number (по умолчанию —
//   естественный порядок через операторы </>);
// - индексатор this[i] -> методы getAt(i) / setAt(i, value);
// - Union(ref first, ref second) не может обнулить ссылки вызывающего —
//   вместо этого исходные кучи очищаются (Clear()), что сохраняет
//   семантику «union уничтожает оригиналы»;
// - ToMinHeap() в оригинале закомментирован — не портирован.

import { ArrayList } from "./array-list";

export type Comparer<T> = (a: T, b: T) => number;

export const defaultComparer = <T>(a: T, b: T): number =>
  a < b ? -1 : a > b ? 1 : 0;

export interface MaxHeap<T> {
  readonly count: number;
  readonly isEmpty: boolean;
  initialize(newCollection: T[]): void;
  add(heapKey: T): void;
  peek(): T;
  removeMax(): void;
  extractMax(): T;
  clear(): void;
  rebuildHeap(): void;
  toArray(): T[];
  toList(): T[];
}

export class BinaryMaxHeap<T> implements MaxHeap<T> {
  private collection: ArrayList<T>;
  private heapComparer: Comparer<T>;

  constructor(capacityOrComparer?: number | Comparer<T>, comparer?: Comparer<T>) {
    if (typeof capacityOrComparer === "function") {
      this.collection = new ArrayList<T>(0);
      this.heapComparer = capacityOrComparer;
    } else {
      this.collection = new ArrayList<T>(capacityOrComparer ?? 0);
      this.heapComparer = comparer ?? defaultComparer;
    }
  }

  private buildMaxHeap(): void {
    const lastIndex = this.collection.count - 1;
    const lastNodeWithChildren = Math.floor(lastIndex / 2);

    for (let node = lastNodeWithChildren; node >= 0; node--) {
      this.maxHeapify(node, lastIndex);
    }
  }

  private maxHeapify(nodeIndex: number, lastIndex: number): void {
    const left = nodeIndex * 2 + 1;
    const right = left + 1;
    let largest = nodeIndex;

    // If collection[left] > collection[nodeIndex]
    if (
      left <= lastIndex &&
      this.heapComparer(this.collection.get(left), this.collection.get(nodeIndex)) > 0
    ) {
      largest = left;
    }

    // If collection[right] > collection[largest]
    if (
      right <= lastIndex &&
      this.heapComparer(this.collection.get(right), this.collection.get(largest)) > 0
    ) {
      largest = right;
    }

    // Swap and heapify
    if (largest !== nodeIndex) {
      this.collection.swap(nodeIndex, largest);
      this.maxHeapify(largest, lastIndex);
    }
  }

  get count(): number {
    return this.collection.count;
  }

  get isEmpty(): boolean {
    return this.collection.count === 0;
  }

  getAt(index: number): T {
    if (index < 0 || index > this.count || this.count === 0) {
      throw new RangeError("Index was out of range.");
    }
    return this.collection.get(index);
  }

  setAt(index: number, value: T): void {
    if (index < 0 || index >= this.count) {
      throw new RangeError("Index was out of range.");
    }

    this.collection.set(index, value);

    // greater than or equal to max
    if (this.heapComparer(this.collection.get(index), this.collection.get(0)) >= 0) {
      this.collection.swap(0, index);
      this.buildMaxHeap();
    }
  }

  initialize(newCollection: T[]): void {
    if (newCollection.length > 0) {
      this.collection = new ArrayList<T>(newCollection.length);

      for (let i = 0; i < newCollection.length; ++i) {
        this.collection.insertAt(newCollection[i]!, i);
      }

      this.buildMaxHeap();
    }
  }

  add(heapKey: T): void {
    if (this.isEmpty) {
      this.collection.add(heapKey);
    } else {
      this.collection.add(heapKey);
      this.buildMaxHeap();
    }
  }

  peek(): T {
    if (this.isEmpty) {
      throw new Error("Heap is empty.");
    }
    return this.collection.first;
  }

  removeMax(): void {
    if (this.isEmpty) {
      throw new Error("Heap is empty.");
    }

    const max = 0;
    let last = this.collection.count - 1;
    this.collection.swap(max, last);

    this.collection.removeAt(last);
    last--;

    this.maxHeapify(0, last);
  }

  extractMax(): T {
    const max = this.peek();
    this.removeMax();
    return max;
  }

  clear(): void {
    if (this.isEmpty) {
      throw new Error("Heap is empty.");
    }
    this.collection.clear();
  }

  rebuildHeap(): void {
    this.buildMaxHeap();
  }

  toArray(): T[] {
    return this.collection.toArray();
  }

  toList(): T[] {
    return this.collection.toList();
  }

  // Возвращает новую max-кучу из элементов обеих куч; оригиналы
  // опустошаются (в C# — обнуление ref-ссылок, здесь — извлечение всех
  // элементов, т.к. TypeScript не позволяет обнулить ссылки вызывающего).
  union(
    firstMaxHeap: BinaryMaxHeap<T> | null,
    secondMaxHeap: BinaryMaxHeap<T> | null,
  ): BinaryMaxHeap<T> {
    if (firstMaxHeap === null || secondMaxHeap === null) {
      throw new TypeError("Null heaps are not allowed.");
    }

    const size = firstMaxHeap.count + secondMaxHeap.count;
    const newHeap = new BinaryMaxHeap<T>(size, defaultComparer);

    // Циклы опустошают обе кучи — это и есть «уничтожение» оригиналов.
    while (!firstMaxHeap.isEmpty) newHeap.add(firstMaxHeap.extractMax());
    while (!secondMaxHeap.isEmpty) newHeap.add(secondMaxHeap.extractMax());

    return newHeap;
  }
}
