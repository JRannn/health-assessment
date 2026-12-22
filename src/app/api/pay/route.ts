import { z } from "zod";
import { api, ApiError, parse, sidCookie } from "../../../server/http.ts";
import { authenticate } from "../../../server/sessions.ts";
import { recordPayment } from "../../../server/payments.ts";

const key = z.string().regex(/^[A-Za-z0-9_:-]{8,64}$/);
const purchase = z.strictObject({ planCode: z.string().min(1).max(32), eventId: key.optional() });

export function POST(req: Request) {
  return api(req, async body => {
    if (process.env.ALLOW_MOCK_PAY !== "true") {
      throw new ApiError(403, "MOCK_PAY_DISABLED", "模拟支付未开启");
    }
    const { session, token } = await authenticate(req);
    const data = parse(purchase, body);
    const eventId = parse(key, req.headers.get("Idempotency-Key") ?? data.eventId);
    if (data.eventId !== undefined && eventId !== data.eventId) {
      throw new ApiError(400, "VALIDATION_ERROR", "支付事件编号不一致");
    }
    const { receipt, sessionExpiry } = await recordPayment(session, data.planCode, eventId);
    const res = Response.json(receipt, { status: receipt.idempotent ? 200 : 201 });
    if (!req.headers.has("authorization")) {
      res.headers.set("Set-Cookie", sidCookie(token, Math.ceil((+sessionExpiry - Date.now()) / 1000)));
    }
    return res;
  });
}
