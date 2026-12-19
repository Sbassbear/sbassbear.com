// Video clips for poll options, kept in Workers KV.
//
// A clip is stored in pieces so that players can jump to any part of it (Safari won't
// play video without that) without the Worker loading the whole file. The name holds
// the size, e.g. "x7Yz-1048576.mp4", so playing one needs no database call.

import { randomId } from "./crypto.js";
import { HttpError } from "./errors.js";

const PIECE = 4 * 1024 * 1024;
const MAX_SIZE = 25 * 1024 * 1024; // also in polls/admin/admin.js
const TYPES = { mp4: "video/mp4", webm: "video/webm" };

const parse = (name) => {
  const m = name.match(/^[\w-]+-(\d{1,8})\.(mp4|webm)$/);
  return m && { size: Number(m[1]), type: TYPES[m[2]] };
};
const keysOf = (name) => Array.from({ length: Math.ceil(parse(name).size / PIECE) }, (_, i) => `${name}/${i}`);

export async function saveClip(env, request) {
  const ext = Object.keys(TYPES).find((k) => TYPES[k] === request.headers.get("Content-Type"));
  if (!ext) throw new HttpError(400, "clip_type");
  if (Number(request.headers.get("Content-Length")) > MAX_SIZE) throw new HttpError(413, "clip_size");
  const file = await request.arrayBuffer();
  if (file.byteLength > MAX_SIZE) throw new HttpError(413, "clip_size");
  if (!file.byteLength) throw new HttpError(400, "clip_type");

  const name = `${randomId(9)}-${file.byteLength}.${ext}`;
  try {
    await Promise.all(keysOf(name).map((key, i) => env.CLIPS.put(key, file.slice(i * PIECE, (i + 1) * PIECE))));
  } catch (err) {
    console.error(`saving a clip failed: ${err.message}`); // e.g. the free plan's space or daily limit
    await deleteClip(env, name).catch(() => {});
    throw new HttpError(507, "clip_storage");
  }
  return name;
}

export const deleteClip = (env, name) => Promise.all(keysOf(name).map((key) => env.CLIPS.delete(key)));

export async function serveClip(request, env, name) {
  const clip = parse(name);
  if (!clip?.size || clip.size > MAX_SIZE) return new Response("Not found", { status: 404 });
  const { size, type } = clip;

  let start = 0;
  let end = size - 1; // inclusive, like the Range header
  const range = (request.headers.get("Range") ?? "").match(/^bytes=(\d*)-(\d*)$/);
  const partial = !!range && !!(range[1] || range[2]);
  if (partial) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), end);
    } else start = Math.max(0, size - Number(range[2]));
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }

  const get = (i, as) => env.CLIPS.get(`${name}/${i}`, { type: as, cacheTtl: 3600 });
  // The part of piece i that was asked for. Whole pieces stream straight through.
  const read = async (i) => {
    const from = Math.max(start - i * PIECE, 0);
    const to = Math.min(end + 1, size, (i + 1) * PIECE) - i * PIECE;
    if (from === 0 && to === Math.min(PIECE, size - i * PIECE)) return { stream: await get(i, "stream") };
    const bytes = await get(i, "arrayBuffer");
    return { bytes: bytes && new Uint8Array(bytes, from, to - from) };
  };

  const first = Math.floor(start / PIECE);
  const last = Math.floor(end / PIECE);
  let piece = await read(first);
  if (!piece.stream && !piece.bytes) return new Response("Not found", { status: 404 });

  const { readable, writable } = new FixedLengthStream(end - start + 1);
  const send = async () => {
    for (let i = first; i <= last; i++) {
      if (i > first) piece = await read(i);
      if (piece.stream) await piece.stream.pipeTo(writable, { preventClose: true });
      else if (piece.bytes) {
        const writer = writable.getWriter();
        await writer.write(piece.bytes);
        writer.releaseLock();
      } else throw new Error(`piece ${i} of ${name} is missing`);
    }
    await writable.close();
  };
  // Players hang up whenever they have enough, which lands here too.
  send().catch((err) => writable.abort(err).catch(() => {}));

  return new Response(readable, {
    status: partial ? 206 : 200,
    headers: {
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, immutable", // a changed clip gets a new name
      "X-Content-Type-Options": "nosniff",
      ...(partial && { "Content-Range": `bytes ${start}-${end}/${size}` }),
    },
  });
}
