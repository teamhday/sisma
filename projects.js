import legacy from "./project-defaults.js";
import { cleanText, cleanUrl } from "./homepage-settings.js";
import { validateArticleBody } from "./public/admin/article-format.js";

export const PROJECT_STAGES = {
  completed: { path: "/du-an-can-ho", label: "Dự án đã hoàn thành" },
  active: { path: "/du-an-biet-thu", label: "Dự án đang thực hiện" },
  planned: { path: "/du-an-dat-nen", label: "Dự án chuẩn bị triển khai" }
};
const pageStages = new Map([
  ["du-an", null], ...Object.entries(PROJECT_STAGES).map(([stage, item]) => [item.path.slice(1), stage])
]);
const legacyBySlug = new Map(legacy.map((item) => [item.slug, item]));
const legacyByPath = new Map(legacy.map((item) => [item.legacyPath, item]));
const detailPath = /^\/du-an\/([a-z0-9-]{1,120})$/;
const validSlug = /^[a-z0-9-]{1,120}$/;

export function projectListingPage(slug) {
  return pageStages.has(slug);
}

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function projectUrl(slug) {
  return legacyBySlug.get(slug)?.legacyPath || `/du-an/${slug}`;
}

function slugify(value) {
  return String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 120).replace(/^-+|-+$/g, "");
}

function readProject(db, slug) {
  return db.prepare("SELECT slug, stage, visibility, data, revision FROM projects WHERE slug = ?").bind(slug).first();
}

function projectData(row) {
  return { ...JSON.parse(row.data), slug: row.slug, stage: row.stage, visibility: row.visibility,
    revision: row.revision, href: projectUrl(row.slug) };
}

async function summaries(db) {
  const { results } = await db.prepare(`SELECT slug, stage, visibility, json_extract(data, '$.title') AS title,
    json_extract(data, '$.summary') AS summary, json_extract(data, '$.cover') AS cover
    FROM projects ORDER BY updated_at DESC, slug`).all();
  const overridden = new Set(results.map((row) => row.slug));
  const remaining = legacy.filter((row) => !overridden.has(row.slug));
  return [...results, ...remaining].map(({ slug, stage, visibility, title, summary, cover }) =>
    ({ slug, stage, visibility, title, summary, cover, href: projectUrl(slug) }));
}

export async function projectCards(db, pageSlug) {
  const stage = pageStages.get(pageSlug);
  return (await summaries(db))
    .filter((row) => row.visibility === "published" && (!stage || row.stage === stage))
    .map((row) => ({ title: row.title, link: row.href, description: row.summary, image: row.cover }));
}

function normalizeImages(rows, plans) {
  if (!Array.isArray(rows) || rows.length > 60) throw new Error("Mỗi danh sách ảnh có tối đa 60 mục.");
  return rows.map((entry) => {
    const title = cleanText(entry.title, 240);
    const image = cleanUrl(entry.image, true);
    if (!image || (plans && !title)) throw new Error(plans ? "Mỗi mặt bằng cần có tên và ảnh." : "Mỗi mục hình ảnh cần có ảnh.");
    if (plans && !["floor", "unit"].includes(entry.group)) throw new Error("Nhóm mặt bằng không hợp lệ.");
    return plans ? { group: entry.group, title, image } : { title, image };
  });
}

function normalizeProject(payload) {
  if (!Object.hasOwn(PROJECT_STAGES, payload.stage)) throw new Error("Hãy chọn trạng thái dự án.");
  if (!["draft", "published"].includes(payload.visibility)) throw new Error("Trạng thái hiển thị không hợp lệ.");
  const title = cleanText(payload.title, 240);
  if (!title) throw new Error("Hãy nhập tên dự án.");
  const body = {};
  for (const key of ["overview", "location", "galleryNotes", "contact"]) {
    if (typeof payload[key] !== "string" || payload[key].length > 120000) {
      throw new Error("Nội dung một phần của dự án quá dài hoặc không hợp lệ.");
    }
    validateArticleBody(payload[key]);
    body[key] = payload[key];
  }
  return { stage: payload.stage, visibility: payload.visibility, data: {
    title,
    summary: cleanText(payload.summary, 1500),
    cover: cleanUrl(payload.cover, true),
    ...body,
    plans: normalizeImages(payload.plans, true),
    gallery: normalizeImages(payload.gallery, false)
  } };
}

export async function adminProjects(db, request, slug) {
  if (slug && !validSlug.test(slug)) return reply({ error: "Đường dẫn dự án không hợp lệ." }, 400);
  if (request.method === "GET") {
    if (!slug) return reply(await summaries(db));
    const row = await readProject(db, slug);
    if (row) return reply(projectData(row));
    const original = legacyBySlug.get(slug);
    return original
      ? reply({ ...original, revision: 0, href: original.legacyPath })
      : reply({ error: "Không tìm thấy dự án." }, 404);
  }

  const creating = request.method === "POST" && !slug;
  const editing = request.method === "PUT" && slug;
  if (!creating && !editing) return reply({ error: "Phương thức không được hỗ trợ." }, 405);
  let payload, normalized;
  try {
    payload = await request.json();
    normalized = normalizeProject(payload);
    if (editing && (!Number.isSafeInteger(payload.revision) || payload.revision < 0)) {
      throw new Error("Phiên bản dự án không hợp lệ.");
    }
  } catch (error) {
    return reply({ error: error instanceof TypeError ? "Dữ liệu dự án không hợp lệ." : error.message }, 400);
  }

  const { stage, visibility, data } = normalized;
  const encoded = JSON.stringify(data);
  if (creating) {
    const generated = slugify(payload.slug || data.title);
    if (!generated) return reply({ error: "Hãy nhập đường dẫn hợp lệ cho dự án." }, 400);
    if (legacyBySlug.has(generated)) return reply({ error: "Đường dẫn đã được dùng. Hãy chọn đường dẫn khác." }, 409);
    const saved = await db.prepare(`INSERT INTO projects (slug, stage, visibility, data, revision)
      VALUES (?, ?, ?, ?, 1) ON CONFLICT (slug) DO NOTHING`).bind(generated, stage, visibility, encoded).run();
    if (!saved.meta.changes) return reply({ error: "Đường dẫn đã được dùng. Hãy chọn đường dẫn khác." }, 409);
    return reply({ slug: generated, revision: 1, href: projectUrl(generated) }, 201);
  }

  const canImport = payload.revision === 0 && legacyBySlug.has(slug);
  if (canImport) {
    const initial = normalizeProject(legacyBySlug.get(slug));
    if (initial.stage === stage && initial.visibility === visibility && JSON.stringify(initial.data) === encoded) {
      if (await readProject(db, slug)) return reply({ error: "Dự án đã được chỉnh ở nơi khác. Hãy tải lại rồi lưu." }, 409);
      return reply({ slug, revision: 0, href: projectUrl(slug), unchanged: true });
    }
  }
  const saved = await db.prepare(`INSERT INTO projects (slug, stage, visibility, data, revision)
    SELECT ?, ?, ?, ?, 1 WHERE ? OR EXISTS (SELECT 1 FROM projects WHERE slug = ?)
    ON CONFLICT (slug) DO UPDATE SET
      stage = excluded.stage, visibility = excluded.visibility, data = excluded.data,
      revision = projects.revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE projects.revision = ?`).bind(slug, stage, visibility, encoded, Number(canImport), slug, payload.revision).run();
  if (!saved.meta.changes) return reply({ error: "Dự án đã được chỉnh ở nơi khác. Hãy tải lại rồi lưu." }, 409);
  return reply({ slug, revision: payload.revision + 1, href: projectUrl(slug) });
}

export async function resolveProject(db, pathname) {
  const canonical = pathname.replace(/\/$/, "").replace(/\.html$/i, "");
  const existing = legacyByPath.get(canonical);
  const match = detailPath.exec(canonical);
  if (!existing && !match) return null;
  const slug = existing?.slug || match[1];
  if (!existing && legacyBySlug.has(slug)) return { redirect: projectUrl(slug) };
  const row = await readProject(db, slug);
  if (!row && existing) return null;
  if (!row || row.visibility !== "published") return { missing: true };
  if (canonical !== pathname) return { redirect: projectUrl(slug) };
  return { project: projectData(row) };
}
