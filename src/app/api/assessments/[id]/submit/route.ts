import { z } from "zod";
import { api, parse } from "../../../../../server/http.ts";
import { authenticate } from "../../../../../server/sessions.ts";
import { submit } from "../../../../../server/submit.ts";
import { submitSchema } from "../../../../../shared/questionnaire/index.ts";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return api(req, async body => {
    const { session } = await authenticate(req);
    const id = parse(z.uuid(), (await ctx.params).id);
    const { version } = parse(submitSchema, body);
    return Response.json(await submit(session.userId, id, version));
  });
}
