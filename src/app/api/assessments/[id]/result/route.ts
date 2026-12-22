import { z } from "zod";
import { api, parse } from "../../../../../server/http.ts";
import { authenticate } from "../../../../../server/sessions.ts";
import { report } from "../../../../../server/results.ts";

export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return api(req, async () => {
    const { session } = await authenticate(req);
    return Response.json(await report(session.userId, parse(z.uuid(), (await ctx.params).id)));
  });
}
