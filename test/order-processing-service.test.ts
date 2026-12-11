import { describe, test, expect, vi, beforeEach } from "vitest";
import {
  OrderProcessingService,
  defaultOrderOptions,
  FailureReason,
  OrderStatus,
  CustomerTier,
  isSuccess,
  type Customer,
  type OrderLine,
  type PlaceOrderRequest,
  type Order,
  type OrderRepository,
  type InventoryService,
  type PaymentGateway,
  type DiscountEngine,
  type TaxCalculator,
  type NotificationService,
  type UnitOfWork,
  type Clock,
  type Delayer,
  type Logger,
} from "../src/other/order-processing-service";

// ------------------------------------------------------------------
// Задание 2. Юнит-тесты блока 5 (Reserve Inventory) метода placeOrder.
// Все зависимости подменены моками — тесты изолированы и детерминированы.
// ------------------------------------------------------------------

const NOW = new Date(Date.UTC(2026, 9, 14, 12, 0, 0)); // среда, без happy hour

function createMocks() {
  const orders: OrderRepository = {
    getByIdempotencyKey: vi.fn().mockResolvedValue(null),
    save: vi.fn().mockResolvedValue(undefined),
  };
  const inventory: InventoryService = {
    tryReserve: vi.fn().mockResolvedValue(true),
    release: vi.fn().mockResolvedValue(undefined),
  };
  const payments: PaymentGateway = {
    charge: vi.fn().mockResolvedValue({
      success: true,
      isTransientFailure: false,
      transactionId: "tx-1",
      error: null,
    }),
    refund: vi.fn().mockResolvedValue(undefined),
  };
  const discounts: DiscountEngine = {
    getApplicable: vi.fn().mockResolvedValue([]),
  };
  const tax: TaxCalculator = {
    calculate: vi.fn((_: string, amount: number) => Math.round(amount * 0.1 * 100) / 100),
  };
  const notifications: NotificationService = {
    sendConfirmation: vi.fn().mockResolvedValue(undefined),
  };
  const uow: UnitOfWork = {
    execute: vi.fn(<T,>(work: () => Promise<T>): Promise<T> => work()) as UnitOfWork["execute"],
  };
  const clock: Clock = { utcNow: () => NOW };
  const delayer: Delayer = { delay: vi.fn().mockResolvedValue(undefined) };
  const logger: Logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const sut = new OrderProcessingService(
    orders, inventory, payments, discounts, tax,
    notifications, uow, clock, delayer,
    defaultOrderOptions(), logger,
  );

  return { sut, orders, inventory, payments, discounts, tax, notifications, uow, delayer, logger };
}

const customer: Customer = {
  id: crypto.randomUUID(),
  email: "jane@example.com",
  tier: CustomerTier.Standard,
  countryCode: "FI",
};

function request(lines: OrderLine[], key = "key-1"): PlaceOrderRequest {
  return { idempotencyKey: key, customer, lines, paymentToken: "tok" };
}

function expectFailure(
  result: Awaited<ReturnType<OrderProcessingService["placeOrder"]>>,
  reason: FailureReason,
) {
  expect(isSuccess(result)).toBe(false);
  expect(result.failure).toBe(reason);
  expect(result.order).toBeNull();
}

describe("PlaceOrderAsync, блок 5: резервирование инвентаря", () => {
  let mocks: ReturnType<typeof createMocks>;
  beforeEach(() => {
    mocks = createMocks();
  });

  test("первая позиция отсутствует на складе: отказ OutOfStock, ничего не освобождается", async () => {
    const { sut, inventory, payments, orders } = mocks;
    vi.mocked(inventory.tryReserve).mockResolvedValue(false);

    const result = await sut.placeOrder(request([{ sku: "SKU-1", quantity: 2, unitPrice: 50 }]));

    expectFailure(result, FailureReason.OutOfStock);
    expect(result.message).toContain("SKU-1");
    expect(inventory.release).not.toHaveBeenCalled();
    expect(payments.charge).not.toHaveBeenCalled();
    expect(orders.save).not.toHaveBeenCalled();
    expect(mocks.notifications.sendConfirmation).not.toHaveBeenCalled();
  });

  test("поздняя позиция отсутствует: освобождаются только уже зарезервированные позиции, резервирование прекращается", async () => {
    const { sut, inventory, payments } = mocks;
    const lines: OrderLine[] = [
      { sku: "A", quantity: 1, unitPrice: 10 },
      { sku: "B", quantity: 2, unitPrice: 10 },
      { sku: "C", quantity: 3, unitPrice: 10 },
      { sku: "D", quantity: 4, unitPrice: 10 },
    ];
    vi.mocked(inventory.tryReserve).mockImplementation(async (sku) => sku !== "C");

    const result = await sut.placeOrder(request(lines));

    expectFailure(result, FailureReason.OutOfStock);
    expect(result.message).toContain("C");
    // освобождены ровно те позиции, что были зарезервированы (A и B), с их количествами
    expect(inventory.release).toHaveBeenCalledTimes(2);
    expect(inventory.release).toHaveBeenCalledWith("A", 1);
    expect(inventory.release).toHaveBeenCalledWith("B", 2);
    // неудачная позиция и следующая за ней не резервировались повторно/не освобождались
    expect(inventory.release).not.toHaveBeenCalledWith("C", expect.anything());
    expect(vi.mocked(inventory.tryReserve).mock.calls.filter(([sku]) => sku === "D")).toHaveLength(0);
    expect(payments.charge).not.toHaveBeenCalled();
  });

  test("резервирование выполняется последовательно в порядке позиций заказа", async () => {
    const { sut, inventory } = mocks;
    const reserved: string[] = [];
    vi.mocked(inventory.tryReserve).mockImplementation(async (sku) => {
      reserved.push(sku);
      return true;
    });

    await sut.placeOrder(
      request([
        { sku: "A", quantity: 1, unitPrice: 10 },
        { sku: "B", quantity: 2, unitPrice: 10 },
        { sku: "C", quantity: 3, unitPrice: 10 },
      ]),
    );

    expect(reserved).toEqual(["A", "B", "C"]);
    expect(inventory.tryReserve).toHaveBeenCalledTimes(3);
  });

  test("если release бросает при откате: остальные позиции всё равно освобождаются, ошибка логируется, результат — OutOfStock", async () => {
    const { sut, inventory, logger } = mocks;
    const lines: OrderLine[] = [
      { sku: "A", quantity: 1, unitPrice: 10 },
      { sku: "B", quantity: 1, unitPrice: 10 },
      { sku: "C", quantity: 1, unitPrice: 10 },
    ];
    vi.mocked(inventory.tryReserve).mockImplementation(async (sku) => sku !== "C");
    vi.mocked(inventory.release).mockImplementation(async (sku) => {
      if (sku === "A") throw new Error("inventory down");
    });

    const result = await sut.placeOrder(request(lines));

    expectFailure(result, FailureReason.OutOfStock);
    expect(inventory.release).toHaveBeenCalledWith("B", 1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logger.error).mock.calls[0]![0]).toContain("A");
  });

  test("откат при нехватке товара выполняется без токена отмены вызывающего", async () => {
    const { sut, inventory } = mocks;
    vi.mocked(inventory.tryReserve).mockImplementation(async (sku) => sku !== "B");

    await sut.placeOrder(
      request([
        { sku: "A", quantity: 1, unitPrice: 10 },
        { sku: "B", quantity: 1, unitPrice: 10 },
      ]),
    );

    // release вызывается с (sku, qty) и без AbortSignal — компенсация не отменяется
    expect(inventory.release).toHaveBeenCalledWith("A", 1);
    expect(vi.mocked(inventory.release).mock.calls[0]).toHaveLength(2);
  });

  test("успешное резервирование всех позиций: заказ переходит к оплате, ничего не освобождается", async () => {
    const { sut, inventory, payments } = mocks;
    const lines: OrderLine[] = [
      { sku: "A", quantity: 1, unitPrice: 50 },
      { sku: "B", quantity: 2, unitPrice: 25 },
    ];

    const result = await sut.placeOrder(request(lines));

    expect(isSuccess(result)).toBe(true);
    expect(result.order!.status).toBe(OrderStatus.Confirmed);
    expect(inventory.tryReserve).toHaveBeenCalledTimes(2);
    expect(inventory.tryReserve).toHaveBeenCalledWith("A", 1, undefined);
    expect(inventory.tryReserve).toHaveBeenCalledWith("B", 2, undefined);
    expect(inventory.release).not.toHaveBeenCalled();
    expect(payments.charge).toHaveBeenCalledTimes(1);
  });

  test("резервирование не выполняется для заказа на ручной проверке (блок 4 раньше блока 5)", async () => {
    const { sut, inventory } = mocks;

    const result = await sut.placeOrder(
      request([{ sku: "BIG", quantity: 1, unitPrice: 10_000 }]),
    );

    expect(result.order!.status).toBe(OrderStatus.PendingReview);
    expect(inventory.tryReserve).not.toHaveBeenCalled();
  });
});
