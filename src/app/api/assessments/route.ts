import { z } from "zod";
import { api, parse } from "../../../server/http.ts";
import { authenticate } from "../../../server/sessions.ts";
import { restart } from "../../../server/assessments.ts";

export function POST(req: Request) {
  return api(req, async data => {
    const {session} = await authenticate(req);
    parse(z.strictObject({}),data);
    return Response.json(await restart(session.userId),{status:201});
  });
}
