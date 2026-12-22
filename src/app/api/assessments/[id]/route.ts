import { z } from "zod";
import { api, parse } from "../../../../server/http.ts";
import { authenticate } from "../../../../server/sessions.ts";
import { detail, owned, save } from "../../../../server/assessments.ts";
import { patchSchema } from "../../../../shared/questionnaire/index.ts";

type Context = {params:Promise<{id:string}>};

async function resource(req: Request, ctx: Context) {
  const {session} = await authenticate(req);
  return {userId:session.userId,id:parse(z.uuid(),(await ctx.params).id)};
}

export function GET(req: Request, ctx: Context) {
  return api(req,async () => {
    const {userId,id} = await resource(req,ctx);
    return Response.json(detail(await owned(userId,id)));
  });
}

export function PATCH(req: Request, ctx: Context) {
  return api(req,async data => {
    const {userId,id} = await resource(req,ctx);
    return Response.json(await save(userId,id,parse(patchSchema,data)));
  });
}
