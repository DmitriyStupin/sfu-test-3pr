// Порт src-csharp/PrimesAmount/PrimeService.cs и PrimesAmount.cs.
//
// Отличия от оригинала (см. также docs/ANSWER.md):
// 1. В конструкторе C# проверяется поле `border` (в этот момент всегда 0),
//    а не параметр `pborder`, поэтому оригинал всегда бросает ArgumentException.
//    Здесь проверяется параметр.
// 2. Поле `count` в оригинале нигде не заполняется, поэтому геттер `Count`
//    всегда бросал бы исключение. Здесь count выставляется по итогам подсчёта.
// 3. Parallel.For заменён на конкурентный запуск промисов (Promise.all):
//    вызовы checkIsPrime выполняются асинхронно и конкурентно,
//    порядок элементов в результате не гарантирован (как у ConcurrentQueue).

export interface PrimeService {
  checkIsPrime(p: number): Promise<boolean>;
  clearCache(): void | Promise<void>;
}

export class ConcretePrimeService implements PrimeService {
  // Семантика сохранена как в C#: 2 и чётные числа не считаются простыми.
  async checkIsPrime(p: number): Promise<boolean> {
    if (p <= 0) throw new RangeError("Parameter should be positive number");
    if (p > 1 && p % 2 !== 0) {
      const bound = Math.floor(Math.sqrt(p));
      for (let i = 3; i <= bound; i += 2) {
        if (p % i === 0) return false;
      }
      return true;
    }
    return false;
  }

  clearCache(): void {}
}

export class PrimesAmount {
  private readonly border: number;
  private count = 0;

  constructor(pborder: number) {
    if (pborder > 0) {
      this.border = pborder;
    } else {
      throw new RangeError("parameter should be a natural number");
    }
  }

  get countValue(): number {
    if (this.count > 0) return this.count;
    throw new Error("count is not set");
  }

  get borderValue(): number {
    return this.border;
  }

  async countPrimesAmount(pService: PrimeService): Promise<number[]> {
    const primes: number[] = [];

    if (this.border > 1) {
      try {
        // Аналог Parallel.For(2, border, ...): все проверки запускаются
        // конкурентно относительно основного потока.
        await Promise.all(
          Array.from({ length: this.border - 2 }, (_, k) => k + 2).map(
            async (i) => {
              if (await pService.checkIsPrime(i)) {
                primes.push(i);
              }
            },
          ),
        );
        this.count = primes.length;
      } catch {
        primes.length = 0; // primes.Clear() в оригинале
      } finally {
        await pService.clearCache();
      }
    }

    return primes;
  }
}
