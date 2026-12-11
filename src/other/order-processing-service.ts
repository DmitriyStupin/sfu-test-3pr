// Порт src-csharp/OrderProcessingService.cs.
// Отличия, вытекающие из платформы:
// - decimal -> number; округление — roundAwayFromZero (аналог
//   MidpointRounding.AwayFromZero), см. блок скидок;
// - CancellationToken -> AbortSignal; CancellationToken.None -> undefined;
// - ILogger<T> -> минимальный интерфейс Logger.

// ---------- Models ----------
export enum OrderStatus {
  Confirmed = "Confirmed",
  PendingReview = "PendingReview",
  Failed = "Failed",
}

export enum FailureReason {
  None = "None",
  Validation = "Validation",
  OutOfStock = "OutOfStock",
  PaymentDeclined = "PaymentDeclined",
  PaymentUnavailable = "PaymentUnavailable",
}

export enum CustomerTier {
  Standard = "Standard",
  Gold = "Gold",
  Platinum = "Platinum",
}

export interface Customer {
  id: string;
  email: string;
  tier: CustomerTier;
  countryCode: string;
}

export interface OrderLine {
  sku: string;
  quantity: number;
  unitPrice: number;
}

export interface Discount {
  code: string;
  percent: number;
  stackable: boolean;
}

export interface PlaceOrderRequest {
  idempotencyKey: string;
  customer: Customer;
  lines: OrderLine[];
  paymentToken: string;
}

export interface PaymentRequest {
  customerId: string;
  amount: number;
  token: string;
  idempotencyKey: string;
}

export interface PaymentResult {
  success: boolean;
  isTransientFailure: boolean;
  transactionId: string | null;
  error: string | null;
}

export interface Order {
  id: string;
  idempotencyKey: string;
  customerId: string;
  status: OrderStatus;
  subtotal: number;
  discountTotal: number;
  tax: number;
  total: number;
  transactionId: string | null;
  createdAt: Date;
}

export interface OrderResult {
  order: Order | null;
  failure: FailureReason;
  message: string | null;
}

export const isSuccess = (r: OrderResult): boolean =>
  r.failure === FailureReason.None;

// ---------- Dependencies ----------
export interface OrderRepository {
  getByIdempotencyKey(key: string, signal?: AbortSignal): Promise<Order | null>;
  save(order: Order, signal?: AbortSignal): Promise<void>;
}

export interface InventoryService {
  tryReserve(sku: string, qty: number, signal?: AbortSignal): Promise<boolean>;
  release(sku: string, qty: number, signal?: AbortSignal): Promise<void>;
}

export interface PaymentGateway {
  charge(request: PaymentRequest, signal?: AbortSignal): Promise<PaymentResult>;
  refund(transactionId: string, signal?: AbortSignal): Promise<void>;
}

export interface DiscountEngine {
  getApplicable(
    customer: Customer,
    lines: OrderLine[],
    now: Date,
    signal?: AbortSignal,
  ): Promise<Discount[]>;
}

export interface TaxCalculator {
  calculate(countryCode: string, taxableAmount: number): number;
}

export interface NotificationService {
  sendConfirmation(order: Order, email: string, signal?: AbortSignal): Promise<void>;
}

export interface UnitOfWork {
  execute<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}

export interface Clock {
  utcNow(): Date;
}

export interface Delayer {
  delay(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface Logger {
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

export interface OrderOptions {
  maxLines: number;
  manualReviewThreshold: number;
  maxDiscountPercent: number;
  maxPaymentAttempts: number;
  platinumExtraPercent: number;
}

export const defaultOrderOptions = (): OrderOptions => ({
  maxLines: 50,
  manualReviewThreshold: 10_000,
  maxDiscountPercent: 50,
  maxPaymentAttempts: 3,
  platinumExtraPercent: 5,
});

// Аналог Math.Round(x, 2, MidpointRounding.AwayFromZero).
function roundAwayFromZero(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value) * 100 + Number.EPSILON) / 100;
}

export class AbortError extends Error {
  constructor(message = "The operation was aborted.") {
    super(message);
    this.name = "AbortError";
  }
}

// ---------- Service under test ----------
export class OrderProcessingService {
  constructor(
    private readonly orders: OrderRepository,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentGateway,
    private readonly discounts: DiscountEngine,
    private readonly tax: TaxCalculator,
    private readonly notifications: NotificationService,
    private readonly uow: UnitOfWork,
    private readonly clock: Clock,
    private readonly delayer: Delayer,
    private readonly options: OrderOptions,
    private readonly logger: Logger,
  ) {}

  async placeOrder(
    request: PlaceOrderRequest,
    signal?: AbortSignal,
  ): Promise<OrderResult> {
    // 1. Validation
    if (request === null || request === undefined) {
      throw new TypeError("request must not be null");
    }
    if (!request.idempotencyKey || request.idempotencyKey.trim() === "") {
      return fail(FailureReason.Validation, "Idempotency key is required.");
    }
    if (!request.lines || request.lines.length === 0) {
      return fail(FailureReason.Validation, "Order must contain at least one line.");
    }
    if (request.lines.length > this.options.maxLines) {
      return fail(
        FailureReason.Validation,
        `Order cannot exceed ${this.options.maxLines} lines.`,
      );
    }
    if (request.lines.some((l) => l.quantity <= 0 || l.unitPrice < 0)) {
      return fail(FailureReason.Validation, "Invalid quantity or price.");
    }

    // 2. Idempotency: return the existing order for a repeated request
    const existing = await this.orders.getByIdempotencyKey(
      request.idempotencyKey,
      signal,
    );
    if (existing !== null) {
      this.logger.info(
        `Duplicate request ${request.idempotencyKey}, returning order ${existing.id}`,
      );
      return { order: existing, failure: FailureReason.None, message: "Duplicate request." };
    }

    const now = this.clock.utcNow();
    const subtotal = request.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);

    // 3. Discounts (capped, stackable rules, tier bonus, happy-hour bonus)
    const discountPercent = await this.calculateDiscountPercent(request, now, signal);
    const discountTotal = roundAwayFromZero((subtotal * discountPercent) / 100);
    const taxable = subtotal - discountTotal;
    const tax = this.tax.calculate(request.customer.countryCode, taxable);
    const total = taxable + tax;

    const order: Order = {
      id: crypto.randomUUID(),
      idempotencyKey: request.idempotencyKey,
      customerId: request.customer.id,
      status: OrderStatus.Failed,
      subtotal,
      discountTotal,
      tax,
      total,
      transactionId: null,
      createdAt: now,
    };

    // 4. High-value orders skip payment and go to manual review
    if (total >= this.options.manualReviewThreshold) {
      order.status = OrderStatus.PendingReview;
      await this.uow.execute(async () => {
        await this.orders.save(order, signal);
        return true;
      }, signal);
      return { order, failure: FailureReason.None, message: "Order requires manual review." };
    }

    // 5. Reserve inventory; roll back partial reservations on failure
    const reserved: OrderLine[] = [];
    for (const line of request.lines) {
      if (!(await this.inventory.tryReserve(line.sku, line.quantity, signal))) {
        await this.releaseAll(reserved);
        return fail(FailureReason.OutOfStock, `SKU ${line.sku} is out of stock.`);
      }
      reserved.push(line);
    }

    // 6. Charge with retry on transient errors (linear backoff)
    let payment: PaymentResult | null = null;
    for (let attempt = 1; attempt <= this.options.maxPaymentAttempts; attempt++) {
      payment = await this.payments.charge(
        {
          customerId: request.customer.id,
          amount: total,
          token: request.paymentToken,
          idempotencyKey: request.idempotencyKey,
        },
        signal,
      );

      if (payment.success || !payment.isTransientFailure) break;

      if (attempt < this.options.maxPaymentAttempts) {
        await this.delayer.delay(200 * attempt, signal);
      }
    }

    if (payment === null || !payment.success) {
      await this.releaseAll(reserved);
      return payment?.isTransientFailure
        ? fail(FailureReason.PaymentUnavailable, "Payment provider unavailable.")
        : fail(FailureReason.PaymentDeclined, payment?.error ?? "Payment declined.");
    }

    order.transactionId = payment.transactionId;
    order.status = OrderStatus.Confirmed;

    // 7. Persist; compensate (refund + release) if saving fails after charging
    try {
      await this.uow.execute(async () => {
        await this.orders.save(order, signal);
        return true;
      }, signal);
    } catch (ex) {
      this.logger.error(`Failed to save order ${order.id}; compensating`, ex);
      await this.payments.refund(payment.transactionId!);
      await this.releaseAll(reserved);
      throw ex;
    }

    // 8. Best-effort notification: must never fail the order
    try {
      await this.notifications.sendConfirmation(order, request.customer.email, signal);
    } catch (ex) {
      if (ex instanceof AbortError) throw ex;
      this.logger.warn(`Confirmation email failed for order ${order.id}`, ex);
    }

    return { order, failure: FailureReason.None, message: null };
  }

  private async calculateDiscountPercent(
    request: PlaceOrderRequest,
    now: Date,
    signal?: AbortSignal,
  ): Promise<number> {
    const discounts = await this.discounts.getApplicable(
      request.customer,
      request.lines,
      now,
      signal,
    );

    const nonStackable = discounts
      .filter((d) => !d.stackable)
      .map((d) => d.percent)
      .reduce((max, p) => Math.max(max, p), 0);
    const stackable = discounts
      .filter((d) => d.stackable)
      .reduce((sum, d) => sum + d.percent, 0);
    let percent = Math.max(nonStackable, stackable);

    if (request.customer.tier === CustomerTier.Platinum) {
      percent += this.options.platinumExtraPercent;
    }

    // Weekend happy hour: extra 2% between 17:00 and 19:59 UTC
    const day = now.getUTCDay();
    const hour = now.getUTCHours();
    if ((day === 6 || day === 0) && hour >= 17 && hour < 20) {
      percent += 2;
    }

    return Math.min(percent, this.options.maxDiscountPercent);
  }

  private async releaseAll(lines: OrderLine[]): Promise<void> {
    for (const line of lines) {
      try {
        await this.inventory.release(line.sku, line.quantity);
      } catch (ex) {
        this.logger.error(`Failed to release ${line.sku}`, ex);
      }
    }
  }
}

function fail(reason: FailureReason, message: string): OrderResult {
  return { order: null, failure: reason, message };
}
