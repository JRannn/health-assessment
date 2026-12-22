import { api } from "../../../../server/http.ts";
import { sessionResponse } from "../../../../server/sessions.ts";

export function GET(req: Request) {
  return api(req, () => sessionResponse(req,false));
}
