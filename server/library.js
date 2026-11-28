import express from "express";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LIBRARY_BODY_LIMIT, LIBRARY_ID, LIBRARY_PAGE_SIZE, MAX_VIDEO_BYTES, VIDEO_TYPES, libraryPage, parseLibraryCursor,
  parseLibraryUpload,
} from "../site/lib/library.mjs";

const directory = fileURLToPath(new URL("../data/library/", import.meta.url));
const index = join(directory, "index.json");
const library = express.Router();
let pendingWrite = Promise.resolve();

async function readIndex() {
  try {
    return JSON.parse(await readFile(index, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function storeImage(record, bytes) {
  await mkdir(directory, { recursive: true });
  const records = await readIndex();
  const jpeg = join(directory, record.id + ".jpg");
  const stagedIndex = index + ".tmp";
  await writeFile(jpeg, bytes);
  try {
    records.push(record);
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    await writeFile(stagedIndex, JSON.stringify(records));
    await rename(stagedIndex, index);
  } catch (error) {
    await Promise.allSettled([rm(jpeg, { force: true }), rm(stagedIndex, { force: true })]);
    throw error;
  }
}

library.post("/", express.json({ limit: LIBRARY_BODY_LIMIT }), async (req, res) => {
  if (!req.is("application/json")) return res.status(415).json({ error: "Content-Type must be application/json." });
  const upload = parseLibraryUpload(req.body);
  if (!upload.record) return res.status(upload.status).json({ error: upload.error });
  const write = pendingWrite.then(() => storeImage(upload.record, upload.bytes));
  pendingWrite = write.catch(() => {});
  await write;
  res.status(201).json({ id: upload.record.id });
});

library.get("/", async (req, res) => {
  const token = req.query.cursor;
  const cursor = typeof token === "string" ? parseLibraryCursor(token) : null;
  if (token !== undefined && token !== "" && !cursor) return res.status(400).json({ error: "Invalid library cursor." });
  const records = await readIndex();
  const after = cursor ? records.filter(({ createdAt, id }) =>
    createdAt < cursor.createdAt || (createdAt === cursor.createdAt && id < cursor.id)) : records;
  res.set("Cache-Control", "no-store").json(libraryPage(after.slice(0, LIBRARY_PAGE_SIZE + 1)));
});

library.get("/:id.jpg", async (req, res) => {
  if (!LIBRARY_ID.test(req.params.id)) return res.sendStatus(404);
  try {
    const bytes = await readFile(join(directory, req.params.id + ".jpg"));
    res.set("X-Content-Type-Options", "nosniff").type("image/jpeg").end(bytes);
  } catch (error) {
    if (error.code === "ENOENT") return res.sendStatus(404);
    throw error;
  }
});

// A recap's video is attached to its poster record after the poster is saved.
library.put("/:id/video", express.raw({ type: [...VIDEO_TYPES], limit: MAX_VIDEO_BYTES }), async (req, res) => {
  if (!LIBRARY_ID.test(req.params.id)) return res.sendStatus(404);
  const type = req.get("content-type")?.split(";")[0].trim();
  if (!VIDEO_TYPES.has(type)) return res.status(415).json({ error: "Content-Type must be video/webm or video/mp4." });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Video body required." });
  const write = pendingWrite.then(async () => {
    const records = await readIndex();
    const record = records.find(({ id }) => id === req.params.id);
    if (!record || record.kind !== "recap" || record.video) return false;
    await writeFile(join(directory, record.id + ".video"), req.body);
    record.video = type;
    await writeFile(index + ".tmp", JSON.stringify(records));
    await rename(index + ".tmp", index);
    return true;
  });
  pendingWrite = write.catch(() => {});
  if (!await write) return res.status(404).json({ error: "No recap waiting for a video." });
  res.status(201).json({ id: req.params.id });
});

library.get("/:id.video", async (req, res) => {
  if (!LIBRARY_ID.test(req.params.id)) return res.sendStatus(404);
  const record = (await readIndex()).find(({ id }) => id === req.params.id);
  if (!record?.video) return res.sendStatus(404);
  res.set("X-Content-Type-Options", "nosniff").type(record.video).sendFile(join(directory, record.id + ".video"));
});

library.use((error, _req, res, next) => {
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: _req.method === "PUT" ? "Video must be at most 80 MB." : "JPEG must be at most 1 MB." });
  }
  next(error);
});

export default library;
