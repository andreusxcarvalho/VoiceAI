import {
  LIBRARY_BODY_LIMIT, LIBRARY_ID, LIBRARY_PAGE_SIZE, libraryPage, parseLibraryCursor, parseLibraryUpload,
  type LibraryRecord,
} from "../lib/library.mjs";

const noCache = { "Cache-Control": "no-store" };
const columns = "id, created_at AS createdAt, source, kind, label, caption, prompt";

async function readUploadBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let json = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIBRARY_BODY_LIMIT) {
      await reader.cancel();
      return Response.json({ error: "JPEG must be at most 1 MB." }, { status: 413 });
    }
    json += decoder.decode(value, { stream: true });
  }
  return JSON.parse(json + decoder.decode());
}

async function createImage(request: Request, db: D1Database, bucket: R2Bucket) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "Content-Type must be application/json." }, { status: 415 });
  }
  const body = await readUploadBody(request).catch(() => null);
  if (body instanceof Response) return body;
  const upload = parseLibraryUpload(body);
  if (!upload.record) return Response.json({ error: upload.error }, { status: upload.status });

  const { id, createdAt, source, kind, label, caption, prompt } = upload.record;
  await bucket.put(id + ".jpg", upload.bytes, { httpMetadata: { contentType: "image/jpeg" } });
  try {
    await db.prepare("INSERT INTO library (id, created_at, source, kind, label, caption, prompt) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, createdAt, source, kind, label ?? null, caption ?? null, prompt ?? null).run();
  } catch (error) {
    await bucket.delete(id + ".jpg").catch(() => {});
    throw error;
  }
  return Response.json({ id }, { status: 201 });
}

async function listImages(url: URL, db: D1Database) {
  const token = url.searchParams.get("cursor");
  const cursor = parseLibraryCursor(token);
  if (token && !cursor) return Response.json({ error: "Invalid library cursor." }, { status: 400 });
  const order = " ORDER BY created_at DESC, id DESC LIMIT ?";
  const query = cursor
    ? db.prepare("SELECT " + columns + " FROM library WHERE (created_at, id) < (?, ?)" + order)
        .bind(cursor.createdAt, cursor.id, LIBRARY_PAGE_SIZE + 1)
    : db.prepare("SELECT " + columns + " FROM library" + order).bind(LIBRARY_PAGE_SIZE + 1);
  const { results } = await query.all<LibraryRecord>();
  return Response.json(libraryPage(results), { headers: noCache });
}

export async function serveLibrary(request: Request, url: URL, env: Cloudflare.Env) {
  if (!env.DB || !env.BUCKET) {
    return Response.json({ error: "Library storage is unavailable." }, { status: 503 });
  }
  try {
    if (url.pathname === "/library" || url.pathname === "/library/") {
      if (request.method === "POST") return await createImage(request, env.DB, env.BUCKET);
      if (request.method === "GET") return await listImages(url, env.DB);
      return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
    }
    const id = url.pathname.slice("/library/".length, -".jpg".length);
    if (!url.pathname.endsWith(".jpg") || !LIBRARY_ID.test(id)) return new Response(null, { status: 404 });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const key = id + ".jpg";
    const headers = { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" };
    if (request.method === "HEAD") {
      const image = await env.BUCKET.head(key);
      return image ? new Response(null, { headers }) : new Response(null, { status: 404 });
    }
    const image = await env.BUCKET.get(key);
    return image ? new Response(image.body, { headers }) : new Response(null, { status: 404 });
  } catch (error) {
    console.error("Library request failed", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ error: "Library request failed." }, { status: 500 });
  }
}
