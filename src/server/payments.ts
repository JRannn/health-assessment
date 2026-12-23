import { Prisma, type Session } from "@prisma/client";
import { db } from "./db.ts";
import { ApiError } from "./http.ts";
import { subscription } from "./sessions.ts";

const receiptFields = {
  id: true, planCode: true, status: true, startsAt: true, expiresAt: true,
} as const;

export function recordPayment(session: Session, planCode: string, eventId: string) {
  const { userId } = session;
  return db.$transaction(async tx => {
    // Serialize distinct renewals for one user. Each statement sees the last committed expiry.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const now = new Date();
    const live = await tx.session.findFirst({
      where: { id: session.id, userId, tokenHash: session.tokenHash, revokedAt: null, expiresAt: { gt: now } },
    });
    if (!live) throw new ApiError(401, "SESSION_EXPIRED", "会话已失效");
    // The per-user lock serializes retries even after a plan is retired.
    const previous = await tx.paymentEvent.findUnique({ where: { eventId } });
    if (previous) {
      if (previous.userId !== userId || previous.planCode !== planCode) {
        throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "该支付事件与当前购买信息不一致");
      }
      const original = await tx.subscription.findUniqueOrThrow({
        where: { paymentEventId: previous.id }, select: receiptFields,
      });
      return {
        receipt: { eventId, paymentEventId: previous.id, status: previous.status, idempotent: true, subscription: original },
        sessionExpiry: live.expiresAt,
      };
    }
    const plan = await tx.plan.findFirst({ where: { code: planCode, isActive: true } });
    if (!plan) throw new ApiError(404, "PLAN_NOT_FOUND", "套餐不存在或已下架");

    // ON CONFLICT DO NOTHING keeps the transaction usable even across different users.
    const created = await tx.paymentEvent.createMany({
      data: [{ eventId, userId, planCode, amountCents: plan.priceCents, currency: plan.currency }],
      skipDuplicates: true,
    });
    if (!created.count) {
      throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "该支付事件与当前购买信息不一致");
    }
    const event = await tx.paymentEvent.findUniqueOrThrow({ where: { eventId } });
    const receipt = { eventId, paymentEventId: event.id, status: event.status };

    const current = await subscription(userId, now, tx);
    const expiresAt = new Date(+(current.expiresAt ?? now) + plan.durationDays * 86400000);
    const purchased = await tx.subscription.create({
      data: { userId, planCode, paymentEventId: event.id, startsAt: now, expiresAt },
      select: receiptFields,
    });
    const sessionExpiry = new Date(Math.max(+live.expiresAt, +expiresAt));
    await tx.session.update({
      where: { id: live.id, tokenHash: live.tokenHash, revokedAt: null },
      data: { expiresAt: sessionExpiry },
    });
    return { receipt: { ...receipt, idempotent: false, subscription: purchased }, sessionExpiry };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
