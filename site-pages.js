import defaults from "./site-pages-defaults.js";
import { cleanText, cleanUrl, sharedPartners } from "./homepage-settings.js";
import { renderArticleBody, validateArticleBody } from "./public/admin/article-format.js";
import { projectCards, projectListingPage } from "./projects.js";

function reply(value, status = 200, cache = "no-store") {
  return Response.json(value, { status, headers: { "Cache-Control": cache } });
}

function entry(slug) {
  return typeof slug === "string" && Object.hasOwn(defaults, slug) ? defaults[slug] : null;
}

function readPage(db, slug) {
  return db.prepare("SELECT revision, data FROM site_pages WHERE slug = ?").bind(slug).first();
}

function editableFields(data, original, slug) {
  const title = cleanText(data.title, 240);
  if (!title) throw new Error("Hãy nhập tiêu đề hiển thị.");
  if (typeof data.body !== "string") throw new Error("Nội dung trang không hợp lệ.");
  validateArticleBody(data.body);
  const settings = { title, body: data.body };
  if (original.cards && !projectListingPage(slug)) {
    if (!Array.isArray(data.cards) || data.cards.length > 40) throw new Error("Danh sách tối đa 40 mục.");
    settings.cards = data.cards.map((card) => {
      const row = {
        title: cleanText(card.title, 240),
        link: cleanUrl(card.link),
        image: cleanUrl(card.image, true),
        description: cleanText(card.description, 1500)
      };
      if (!row.title) throw new Error("Mỗi mục trong danh sách cần có tiêu đề.");
      return row;
    });
  }
  return settings;
}

export async function siteContent(db, url) {
  const slug = url.searchParams.get("slug");
  const original = entry(slug);
  const [partners, row, projects] = await Promise.all([
    sharedPartners(db),
    original ? readPage(db, slug) : null,
    projectListingPage(slug) ? projectCards(db, slug) : null
  ]);
  let page = null;
  if (row) {
    const saved = JSON.parse(row.data);
    page = { bodyId: original.bodyId };
    if (saved.title !== original.title) page.title = saved.title;
    if (saved.body !== original.body) page.bodyHtml = renderArticleBody(saved.body);
    if (!projects && original.cards && JSON.stringify(saved.cards) !== JSON.stringify(original.cards)) page.cards = saved.cards;
  }
  if (projects) page = { ...(page || {}), cards: projects };
  return reply({ partners, page }, 200, "public, max-age=15");
}

export async function adminSitePages(db, request, slug) {
  if (!slug && request.method === "GET") {
    return reply(Object.entries(defaults).map(([key, page]) => ({ slug: key, label: page.label })));
  }
  const original = entry(slug);
  if (!original) return reply({ error: "Không tìm thấy trang." }, 404);

  if (request.method === "GET") {
    const saved = await readPage(db, slug);
    return reply({
      revision: saved?.revision ?? 0,
      label: original.label,
      settings: editableFields(saved ? JSON.parse(saved.data) : original, original, slug)
    });
  }
  if (request.method !== "PUT") return reply({ error: "Phương thức không được hỗ trợ." }, 405);
  let settings;
  let revision;
  try {
    const payload = await request.json();
    revision = payload.revision;
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Phiên bản trang không hợp lệ.");
    settings = editableFields(payload.settings, original, slug);
  } catch (error) {
    return reply({ error: error instanceof TypeError ? "Dữ liệu trang không hợp lệ." : error.message }, 400);
  }
  const result = await db.prepare(`INSERT INTO site_pages (slug, revision, data)
    SELECT ?, 1, ? WHERE ? = 0 OR EXISTS (SELECT 1 FROM site_pages WHERE slug = ?)
    ON CONFLICT (slug) DO UPDATE SET revision = site_pages.revision + 1, data = excluded.data
    WHERE site_pages.revision = ?`)
    .bind(slug, JSON.stringify(settings), revision, slug, revision).run();
  return result.meta.changes
    ? reply({ revision: revision + 1, settings })
    : reply({ error: "Trang đã được chỉnh ở nơi khác. Hãy tải lại rồi lưu." }, 409);
}
