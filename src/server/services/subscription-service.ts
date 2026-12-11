import { and, asc, eq, gte, lte } from "drizzle-orm";
import { schema, type Db } from "../db";
import { notFound } from "../errors";
import type { DbSubscription } from "../models/subscription.model";

const SUBSCRIPTION_NOT_FOUND = "Подписка не найдена.";

export interface CreateSubscriptionInput {
  name: string;
  amount: number;
  currency: string;
  billingCycle: "monthly" | "yearly";
  nextBillingDate: string;
  category: string;
  isActive: boolean;
}

export type UpdateSubscriptionInput = Partial<CreateSubscriptionInput>;

export interface ListFilter {
  category?: string | undefined;
  isActive?: boolean | undefined;
}

export function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export class SubscriptionService {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** ФТ-9: создание подписки (поля провалидированы zod-схемой на границе). */
  async create(userId: number, input: CreateSubscriptionInput) {
    const rows = await this.db
      .insert(schema.subscriptions)
      .values({ ...input, userId })
      .returning();
    return rows[0]!;
  }

  /** ФТ-10: список подписок текущего пользователя с фильтрами. */
  async list(userId: number, filter: ListFilter = {}) {
    return this.db
      .select()
      .from(schema.subscriptions)
      .where(
        and(
          eq(schema.subscriptions.userId, userId),
          filter.category !== undefined
            ? eq(schema.subscriptions.category, filter.category)
            : undefined,
          filter.isActive !== undefined
            ? eq(schema.subscriptions.isActive, filter.isActive)
            : undefined,
        ),
      )
      .orderBy(asc(schema.subscriptions.id));
  }

  /**
   * ФТ-11: подписка доступна только владельцу; если её нет или она чужая —
   * одинаковый 404, принадлежность не раскрывается.
   */
  async getById(userId: number, id: number) {
    const rows = await this.db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.id, id))
      .limit(1);
    const sub = rows[0];
    if (!sub || sub.userId !== userId) throw notFound(SUBSCRIPTION_NOT_FOUND);
    return sub;
  }

  /** ФТ-12: частичное обновление своей подписки. */
  async update(userId: number, id: number, patch: UpdateSubscriptionInput) {
    await this.getById(userId, id);
    const rows = await this.db
      .update(schema.subscriptions)
      .set(patch)
      .where(eq(schema.subscriptions.id, id))
      .returning();
    return rows[0]!;
  }

  /** ФТ-13: удаление своей подписки. */
  async remove(userId: number, id: number) {
    await this.getById(userId, id);
    await this.db.delete(schema.subscriptions).where(eq(schema.subscriptions.id, id));
  }

  /** ФТ-14: активные подписки со списанием в ближайшие `days` дней (включая сегодня). */
  async upcoming(userId: number, days: number): Promise<DbSubscription[]> {
    const from = toISODate(this.now());
    const to = toISODate(addDays(this.now(), days));
    return this.db
      .select()
      .from(schema.subscriptions)
      .where(
        and(
          eq(schema.subscriptions.userId, userId),
          eq(schema.subscriptions.isActive, true),
          gte(schema.subscriptions.nextBillingDate, from),
          lte(schema.subscriptions.nextBillingDate, to),
        ),
      )
      .orderBy(asc(schema.subscriptions.nextBillingDate));
  }
}
