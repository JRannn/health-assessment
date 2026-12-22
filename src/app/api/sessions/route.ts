import { z } from "zod";
import { api, parse } from "../../../server/http.ts";
import { sessionResponse } from "../../../server/sessions.ts";

export function POST(req: Request) {
  return api(req, async data => {
    parse(z.strictObject({}),data);
    return sessionResponse(req,true);
  });
}
