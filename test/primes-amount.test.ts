import { describe, test, expect, vi } from "vitest";
import {
  PrimesAmount,
  ConcretePrimeService,
  type PrimeService,
} from "../src/other/primes-amount";

// Задание 1. Юнит-тесты метода countPrimesAmount.
// Метод выполняет проверки конкурентно (аналог Parallel.For из C#),
// поэтому тесты дополнительно верифицируют асинхронное поведение:
// конкурентность вызовов, освобождение кэша в finally, сброс результата
// при исключении.

/** Сервис-заглушка с управляемой задержкой и подсчётом конкурентности. */
function createAsyncPrimeService(options?: {
  delayMs?: number;
  isPrime?: (n: number) => boolean;
  throwOn?: (n: number) => boolean;
}) {
  const isPrime = options?.isPrime ?? ((n: number) => n % 2 !== 0);
  const delayMs = options?.delayMs ?? 5;

  let active = 0;
  let maxConcurrent = 0;
  const clearCache = vi.fn();

  const service: PrimeService = {
    async checkIsPrime(p: number) {
      active++;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      active--;
      if (options?.throwOn?.(p)) throw new Error(`boom at ${p}`);
      return isPrime(p);
    },
    clearCache,
  };

  return { service, clearCache, stats: () => ({ maxConcurrent }) };
}

describe("PrimesAmount: конструктор", () => {
  test.each([1, 2, 10, 1000])("border=%i — валидная граница", (border) => {
    const sut = new PrimesAmount(border);
    expect(sut.borderValue).toBe(border);
  });

  test.each([0, -1, -100])("border=%i — ошибка", (border) => {
    expect(() => new PrimesAmount(border)).toThrow(RangeError);
  });

  test("countValue до подсчёта бросает исключение", () => {
    expect(() => new PrimesAmount(10).countValue).toThrow("count is not set");
  });
});

describe("PrimesAmount.countPrimesAmount", () => {
  test("находит простые числа в диапазоне [2, border)", async () => {
    const sut = new PrimesAmount(10);
    const { service } = createAsyncPrimeService({
      isPrime: (n) => [2, 3, 5, 7].includes(n),
    });

    const primes = await sut.countPrimesAmount(service);

    // Порядок не гарантирован (как у ConcurrentQueue в C#) — сравниваем отсортированное
    expect([...primes].sort((a, b) => a - b)).toEqual([2, 3, 5, 7]);
    expect(sut.countValue).toBe(4);
  });

  test("вызывает checkIsPrime конкурентно, а не последовательно", async () => {
    const sut = new PrimesAmount(20);
    const { service, stats } = createAsyncPrimeService({ delayMs: 10 });

    await sut.countPrimesAmount(service);

    // При последовательном выполнении maxConcurrent был бы 1
    expect(stats().maxConcurrent).toBeGreaterThan(1);
  });

  test("вызывает clearCache после успешного подсчёта (finally)", async () => {
    const sut = new PrimesAmount(10);
    const { service, clearCache } = createAsyncPrimeService();

    await sut.countPrimesAmount(service);

    expect(clearCache).toHaveBeenCalledTimes(1);
  });

  test("при исключении в сервисе очищает результат и всё равно вызывает clearCache", async () => {
    const sut = new PrimesAmount(20);
    const { service, clearCache } = createAsyncPrimeService({
      isPrime: () => true,
      throwOn: (n) => n === 7,
    });

    const primes = await sut.countPrimesAmount(service);

    expect(primes).toEqual([]); // primes.Clear() в catch
    expect(clearCache).toHaveBeenCalledTimes(1); // finally
  });

  test.each([1, 0 + 1])("border=%i — сервис не вызывается, результат пуст", async (border) => {
    const sut = new PrimesAmount(border);
    const { service, clearCache } = createAsyncPrimeService();
    const spy = vi.spyOn(service, "checkIsPrime");

    const primes = await sut.countPrimesAmount(service);

    expect(primes).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();
  });

  test("граница border не включается в проверку (Parallel.For(2, border))", async () => {
    const sut = new PrimesAmount(5);
    const checked: number[] = [];
    const { service } = createAsyncPrimeService({ isPrime: () => true });
    const spy = vi
      .spyOn(service, "checkIsPrime")
      .mockImplementation(async (p: number) => {
        checked.push(p);
        return true;
      });

    await sut.countPrimesAmount(service);

    expect([...checked].sort((a, b) => a - b)).toEqual([2, 3, 4]);
    expect(spy).toHaveBeenCalledTimes(3);
  });
});

describe("ConcretePrimeService (порт оригинальной реализации)", () => {
  const service = new ConcretePrimeService();

  // Семантика сохранена как в C#: 2 и чётные числа — «не простые»
  test.each([
    [2, false],
    [3, true],
    [4, false],
    [5, true],
    [7, true],
    [9, false],
    [11, true],
    [25, false],
    [97, true],
  ])("checkIsPrime(%i) -> %s", async (n, expected) => {
    await expect(service.checkIsPrime(n)).resolves.toBe(expected);
  });

  test.each([0, -3])("checkIsPrime(%i) — исключение", async (n) => {
    await expect(service.checkIsPrime(n)).rejects.toThrow(RangeError);
  });

  test("интеграционно: countPrimesAmount(10) -> [3, 5, 7]", async () => {
    const sut = new PrimesAmount(10);
    const primes = await sut.countPrimesAmount(service);
    expect([...primes].sort((a, b) => a - b)).toEqual([3, 5, 7]);
  });
});
