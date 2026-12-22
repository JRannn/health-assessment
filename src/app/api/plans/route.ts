import { db } from "../../../server/db.ts";
import { api } from "../../../server/http.ts";

export function GET(req: Request) {
  return api(req, async () => {
    const plans = await db.plan.findMany({
      where: { isActive: true },
      select: { code: true, name: true, durationDays: true, priceCents: true, currency: true },
      orderBy: { code: "asc" },
    });
    return Response.json({ plans });
  });
}
