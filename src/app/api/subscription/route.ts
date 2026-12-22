import { api } from "../../../server/http.ts";
import { authenticate, subscription } from "../../../server/sessions.ts";

export function GET(req: Request) {
  return api(req, async () => {
    const { session } = await authenticate(req);
    return Response.json(await subscription(session.userId));
  });
}
