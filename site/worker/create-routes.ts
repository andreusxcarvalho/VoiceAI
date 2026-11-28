import { CREATE_JSON_LIMIT, createRoute } from "../lib/create.mjs";
import ownerPrompt from "./create-system-prompt";

const invalidRequest = () => Response.json({ error: "Invalid request" }, { status: 400 });
const tooLarge = () => Response.json({ error: "JPEG must be at most 5 MB" }, { status: 413 });

export async function serveCreate(request: Request, pathname: string, env: Cloudflare.Env) {
  const route = createRoute(request.method, pathname.slice("/api/create".length));
  if (!route) return Response.json({ error: "Not found" }, { status: 404 });
  if (request.method !== "POST") {
    const response = await route(undefined, env, ownerPrompt);
    return request.method === "HEAD" ? new Response(null, response) : response;
  }
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" || !request.body) return route(undefined, env, ownerPrompt);
  if (Number(request.headers.get("Content-Length")) > CREATE_JSON_LIMIT) return tooLarge();

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let json = "";
  let body: unknown;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > CREATE_JSON_LIMIT) {
        await reader.cancel().catch(() => {});
        return tooLarge();
      }
      json += decoder.decode(chunk.value, { stream: true });
    }
    if (size) {
      body = JSON.parse(json + decoder.decode());
      if (!body || typeof body !== "object") return invalidRequest();
    }
  } catch {
    return invalidRequest();
  } finally {
    reader.releaseLock();
  }
  return route(body, env, ownerPrompt);
}
