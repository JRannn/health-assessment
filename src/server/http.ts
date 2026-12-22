import { randomUUID } from "node:crypto";
import { z } from "zod";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ApiError(400,"VALIDATION_ERROR","请求数据未通过校验",
    result.error.issues.map(i => ({field:i.path.join("."),issue:i.code,message:i.message})));
}

export function sidCookie(token: string, seconds: number) {
  const secure = process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE !== "false";
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? "; Secure" : ""}`;
}

async function body(req: Request) {
  const origin = req.headers.get("origin");
  const trusted = process.env.APP_ORIGIN || new URL(req.url).origin;
  if ((origin !== null && origin !== trusted) ||
      (!origin && !req.headers.has("authorization") &&
       (req.headers.has("cookie") || req.headers.get("sec-fetch-site") === "cross-site"))) {
    throw new ApiError(403,"CSRF_ORIGIN_MISMATCH","请求来源不受信任");
  }
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError(415,"UNSUPPORTED_MEDIA_TYPE","请使用 application/json");
  }
  const max = Number(process.env.MAX_BODY_BYTES) || 16384;
  const tooLarge = new ApiError(413,"PAYLOAD_TOO_LARGE","请求体过大");
  if (Number(req.headers.get("content-length")) > max) throw tooLarge;
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw tooLarge;
    }
    chunks.push(value);
  }
  if (!size && req.method === "POST") return {};
  try {
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
  } catch {
    throw new ApiError(400,"INVALID_JSON","请求体不是有效 JSON");
  }
}

export async function api(req: Request, handler: (data: unknown) => Promise<Response>) {
  const requestId = "req_" + randomUUID();
  let response: Response;
  try {
    response = await handler(req.method === "GET" ? undefined : await body(req));
  } catch (e) {
    const error = e instanceof ApiError ? e : new ApiError(500,"INTERNAL_ERROR","服务暂时不可用");
    if (!(e instanceof ApiError)) console.error(requestId, e instanceof Error ? e.name : "unexpected error");
    const {code,message,details,status} = error;
    response = Response.json({error:{code,message,details},requestId},{status});
    if (status === 401 && !req.headers.has("authorization")) {
      response.headers.set("Set-Cookie",sidCookie("",0));
    }
  }
  response.headers.set("X-Request-Id",requestId);
  response.headers.set("Cache-Control","private, no-store");
  return response;
}
