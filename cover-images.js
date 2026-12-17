const MAX_IMAGE_BYTES = 500 * 1024;
const MAX_LIBRARY_BYTES = 50 * 1024 * 1024;
export const COVER_IMAGE_PATH = /^\/media\/covers\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/;

async function readImage(request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > MAX_IMAGE_BYTES) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_IMAGE_BYTES);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return bytes.subarray(0, length);
    if (length + value.length > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, length);
    length += value.length;
  }
}

function imageType(bytes) {
  const matches = (offset, ...signature) => signature.every((byte, i) => bytes[offset + i] === byte);
  if (matches(0, 255, 216, 255)) return "image/jpeg";
  if (matches(0, 137, 80, 78, 71, 13, 10, 26, 10)) return "image/png";
  if (matches(0, 82, 73, 70, 70) && matches(8, 87, 69, 66, 80)) return "image/webp";
  return "";
}

export async function uploadCover(request, db) {
  const bytes = await readImage(request);
  if (!bytes) return Response.json({ error: "Ảnh tải lên tối đa 500 KB." }, { status: 413 });
  const type = imageType(bytes);
  if (!type || type !== request.headers.get("Content-Type")) {
    return Response.json({ error: "Vui lòng chọn ảnh JPEG, PNG hoặc WebP hợp lệ." }, { status: 415 });
  }

  const id = crypto.randomUUID();
  const result = await db.prepare(`INSERT INTO cms_cover_images (id, content_type, data_base64, byte_length)
    SELECT ?, ?, ?, ? WHERE
    (SELECT COALESCE(SUM(byte_length), 0) FROM cms_cover_images) + ? <= ?`)
    .bind(id, type, bytes.toBase64(), bytes.length, bytes.length, MAX_LIBRARY_BYTES).run();
  if (!result.meta.changes) return Response.json({ error: "Kho ảnh tải lên đã chạm giới hạn 50 MB." }, { status: 409 });

  return Response.json({ url: `/media/covers/${id}` }, {
    status: 201,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function serveCover(request, db, id, verifyAdmin) {
  const path = `/media/covers/${id}`;
  const image = await db.prepare(`SELECT content_type, data_base64, byte_length, EXISTS(
    SELECT 1 FROM articles WHERE cover_image = ? AND status = 'published'
    UNION ALL
    SELECT 1 FROM articles WHERE status = 'published' AND instr(body, '"url":"' || ? || '"') > 0
    UNION ALL
    SELECT 1 FROM homepage_settings, json_tree(homepage_settings.data)
    WHERE json_tree.key IN ('logo', 'image') AND json_tree.value = ?
    UNION ALL
    SELECT 1 FROM site_pages
    WHERE instr(json_extract(data, '$.body'), ?) > 0
      OR EXISTS (SELECT 1 FROM json_tree(site_pages.data, '$.cards') WHERE key = 'image' AND value = ?)
    UNION ALL
    SELECT 1 FROM projects WHERE visibility = 'published' AND instr(data, ?) > 0
  ) AS is_public FROM cms_cover_images WHERE id = ?`).bind(path, path, path, path, path, path, id).first();
  if (!image || (!image.is_public && !await verifyAdmin())) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(request.method === "HEAD" ? null : Uint8Array.fromBase64(image.data_base64), {
    headers: {
      "Content-Type": image.content_type,
      "Content-Length": String(image.byte_length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": image.is_public ? "public, max-age=120" : "private, no-store"
    }
  });
}
