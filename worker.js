import { archive } from "./news-archive.js";
import { COVER_IMAGE_PATH, serveCover, uploadCover } from "./cover-images.js";
import { renderArticleBody, validateArticleBody } from "./public/admin/article-format.js";
import { adminHomepage, publicHomepage } from "./homepage-settings.js";
import { adminSitePages, siteContent } from "./site-pages.js";
import { adminProjects, resolveProject } from "./projects.js";
import { renderProjectPage } from "./project-page.js";

const COOKIE = "sisma_admin";
const SESSION_SECONDS = 60 * 60 * 12;
const ARCHIVE_CATEGORY = "tin-tuc";

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function slugify(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function cookieValue(request) {
  const pair = (request.headers.get("Cookie") || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  return pair ? pair.slice(COOKIE.length + 1) : "";
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

async function isAdmin(request, env) {
  if (!env.ADMIN_SESSION_SECRET) return false;
  const [payload, signature] = cookieValue(request).split(".");
  if (!payload || !signature || await sign(payload, env.ADMIN_SESSION_SECRET) !== signature) return false;
  try {
    const session = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return session.exp > Date.now();
  } catch { return false; }
}

function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return origin === new URL(request.url).origin;
}

async function relatedArticles(db, url) {
  const path = (url.searchParams.get("path") || "").replace(/\/$/, "").replace(/\.html$/, "");
  const legacy = archive.find((article) => article.href === path);
  const cmsPath = /^\/tin-tuc\/([a-z0-9-]+)$/.exec(path);
  const current = cmsPath
    ? await db.prepare(`SELECT a.id, a.category_id, c.slug AS category_slug
        FROM articles a LEFT JOIN categories c ON c.id = a.category_id
        WHERE a.slug = ? AND a.status = 'published'`).bind(cmsPath[1]).first()
    : null;
  if (!legacy && !current) return json([], 404);

  const category = legacy
    ? await db.prepare("SELECT id, slug AS category_slug FROM categories WHERE slug = ?").bind(ARCHIVE_CATEGORY).first()
    : current;
  const categoryId = legacy ? category?.id : current.category_id;
  const currentId = current?.id ?? 0;
  const source = `SELECT id, title, slug, cover_image, published_at, category_id
    FROM articles WHERE status = 'published' AND id != ?`;
  const order = "ORDER BY published_at DESC, id DESC LIMIT 3";
  const newest = db.prepare(`${source} ${order}`).bind(currentId);
  const queries = categoryId
    ? [newest, db.prepare(`${source} AND category_id = ? ${order}`).bind(currentId, categoryId)]
    : [newest];

  // Read the newest few from each group, then rank them together with the archive.
  const batches = await db.batch(queries);
  const cms = new Map();
  for (const batch of batches) {
    for (const row of batch.results) {
      cms.set(row.id, {
        title: row.title,
        href: `/tin-tuc/${row.slug}`,
        cover_image: row.cover_image,
        published_at: row.published_at,
        sameCategory: Boolean(categoryId && row.category_id === categoryId)
      });
    }
  }

  const archived = archive.filter((article) => article.href !== path).map((article) => ({
    ...article,
    sameCategory: Boolean(legacy) || category?.category_slug === ARCHIVE_CATEGORY
  }));
  const related = [...cms.values(), ...archived]
    .sort((a, b) => Number(b.sameCategory) - Number(a.sameCategory) ||
      (b.published_at || "").localeCompare(a.published_at || "") ||
      a.href.localeCompare(b.href))
    .slice(0, 3)
    .map(({ sameCategory, ...article }) => article);
  return Response.json(related, { headers: { "Cache-Control": "public, max-age=120" } });
}

async function api(request, env, url) {
  if (!env.DB) return json({ error: "Chưa kết nối cơ sở dữ liệu D1." }, 503);
  const path = url.pathname;
  if (path === "/api/admin/login" && request.method === "POST") {
    if (!sameOrigin(request)) return json({ error: "Yêu cầu không hợp lệ." }, 403);
    if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) return json({ error: "Trang quản trị chưa được cấu hình trong Cloudflare." }, 503);
    const { password } = await request.json();
    if (typeof password !== "string" || password.length > 500 || password !== env.ADMIN_PASSWORD) return json({ error: "Mật khẩu không đúng." }, 401);
    const payload = base64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + SESSION_SECONDS * 1000 })));
    return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": cookieHeader(`${payload}.${await sign(payload, env.ADMIN_SESSION_SECRET)}`, SESSION_SECONDS) } });
  }
  if (path === "/api/admin/logout" && request.method === "POST") {
    if (!sameOrigin(request)) return json({ error: "Yêu cầu không hợp lệ." }, 403);
    return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json", "Set-Cookie": cookieHeader("", 0), "Cache-Control": "no-store" } });
  }

  const parts = path.split("/").filter(Boolean);
  if (parts[1] === "admin") {
    if (!await isAdmin(request, env)) return json({ error: "Vui lòng đăng nhập." }, 401);
    if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "Yêu cầu không hợp lệ." }, 403);
    if (parts[2] === "articles") return adminArticles(request, env, parts[3]);
    if (parts[2] === "archive" && request.method === "GET") return json(archive);
    if (path === "/api/admin/cover-images" && request.method === "POST") return uploadCover(request, env.DB);
    if (path === "/api/admin/homepage") return adminHomepage(request, env.DB);
    if (parts[2] === "pages" && parts.length <= 4) return adminSitePages(env.DB, request, parts[3]);
    if (parts[2] === "projects" && parts.length <= 4) return adminProjects(env.DB, request, parts[3]);
    if (parts[2] === "categories" && request.method === "GET") {
      const { results } = await env.DB.prepare("SELECT id, name, slug FROM categories ORDER BY name").all();
      return json(results);
    }
    if (parts[2] === "categories" && request.method === "POST") {
      const { name = "" } = await request.json();
      const cleanName = String(name).trim().slice(0, 100);
      const slug = slugify(cleanName);
      if (!cleanName || !slug) return json({ error: "Tên danh mục không hợp lệ." }, 400);
      try {
        const result = await env.DB.prepare("INSERT INTO categories (name, slug) VALUES (?, ?)").bind(cleanName, slug).run();
        return json({ ok: true, id: result.meta.last_row_id, name: cleanName, slug }, 201);
      } catch { return json({ error: "Danh mục này đã tồn tại hoặc không hợp lệ." }, 409); }
    }
    return json({ error: "Không tìm thấy API." }, 404);
  }

  if (path === "/api/related" && request.method === "GET") return relatedArticles(env.DB, url);
  if (path === "/api/homepage" && request.method === "GET") return publicHomepage(env.DB);
  if (path === "/api/site-content" && request.method === "GET") return siteContent(env.DB, url);

  if (parts[1] === "articles" && request.method === "GET" && parts[2]) {
    const row = await env.DB.prepare("SELECT a.title, a.slug, a.summary, a.body, a.cover_image, a.published_at, c.name AS category FROM articles a LEFT JOIN categories c ON c.id = a.category_id WHERE a.slug = ? AND a.status = 'published'").bind(parts[2]).first();
    return row ? json(row, 200) : json({ error: "Không tìm thấy bài viết." }, 404);
  }
  if (parts[1] === "articles" && request.method === "GET") {
    const category = url.searchParams.get("category");
    const query = `SELECT a.title, a.slug, a.summary, a.cover_image, a.published_at, c.name AS category
      FROM articles a LEFT JOIN categories c ON c.id = a.category_id
      WHERE a.status = 'published' ${category ? "AND c.slug = ?" : ""}
      ORDER BY a.published_at DESC LIMIT 100`;
    const statement = env.DB.prepare(query);
    const { results } = category ? await statement.bind(category).all() : await statement.all();
    return json(results, 200);
  }
  return json({ error: "Không tìm thấy API." }, 404);
}

async function adminArticles(request, env, id) {
  if (request.method === "GET") {
    const { results } = await env.DB.prepare(`SELECT a.*, c.name AS category FROM articles a LEFT JOIN categories c ON c.id = a.category_id ORDER BY a.updated_at DESC LIMIT 200`).all();
    return json(results);
  }
  if (request.method === "DELETE" && id) {
    await env.DB.prepare("DELETE FROM articles WHERE id = ?").bind(Number(id)).run();
    return json({ ok: true });
  }
  if (request.method !== "POST" && request.method !== "PUT") return json({ error: "Phương thức không được hỗ trợ." }, 405);
  const data = await request.json();
  const title = String(data.title || "").trim().slice(0, 240);
  const summary = String(data.summary || "").trim().slice(0, 1200);
  const body = String(data.body || "");
  try { validateArticleBody(body); }
  catch { return json({ error: "Nội dung quá dài hoặc có định dạng không hợp lệ." }, 400); }
  const cover = String(data.cover_image || "").trim().slice(0, 2000);
  if (!title) return json({ error: "Vui lòng nhập tiêu đề." }, 400);
  if (cover && !/^https:\/\//i.test(cover) && !cover.startsWith("/Content/Images/") && !COVER_IMAGE_PATH.test(cover)) {
    return json({ error: "Chọn ảnh trên website, tải ảnh lên hoặc nhập URL HTTPS." }, 400);
  }
  const uploaded = COVER_IMAGE_PATH.exec(cover);
  if (uploaded && !await env.DB.prepare("SELECT 1 FROM cms_cover_images WHERE id = ?").bind(uploaded[1]).first()) {
    return json({ error: "Không tìm thấy ảnh bìa đã tải lên. Hãy chọn lại ảnh." }, 400);
  }
  let slug = slugify(data.slug || title);
  if (!slug) return json({ error: "Đường dẫn bài viết không hợp lệ." }, 400);
  if (!id) {
    const exists = await env.DB.prepare("SELECT id FROM articles WHERE slug = ?").bind(slug).first();
    if (exists) slug = `${slug}-${Date.now().toString(36)}`;
  }
  const status = data.status === "published" ? "published" : "draft";
  const categoryId = Number(data.category_id) || null;
  if (request.method === "POST") {
    const result = await env.DB.prepare(`INSERT INTO articles (title, slug, summary, body, cover_image, category_id, status, published_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'published' THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NULL END, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
      .bind(title, slug, summary, body, cover, categoryId, status, status).run();
    return json({ ok: true, id: result.meta.last_row_id, slug }, 201);
  }
  if (!id || !Number.isInteger(Number(id))) return json({ error: "Mã bài viết không hợp lệ." }, 400);
  const existing = await env.DB.prepare("SELECT status, published_at FROM articles WHERE id = ?").bind(Number(id)).first();
  if (!existing) return json({ error: "Không tìm thấy bài viết." }, 404);
  await env.DB.prepare(`UPDATE articles SET title = ?, slug = ?, summary = ?, body = ?, cover_image = ?, category_id = ?, status = ?,
    published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) ELSE NULL END,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`)
    .bind(title, slug, summary, body, cover, categoryId, status, status, Number(id)).run();
  return json({ ok: true, id: Number(id), slug });
}

const ARTICLE_TEMPLATE = "/le-khoi-cong-xay-dung-tue-duc";

function rootRelativeAttribute(name) {
  return {
    element(element) {
      const value = element.getAttribute(name);
      if (value && !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(value)) {
        element.setAttribute(name, `/${value}`);
      }
    }
  };
}

async function articlePage(article, requestUrl, assets) {
  // Use the reference article as the shared layout, including its mobile menu.
  const template = await assets.fetch(new Request(new URL(ARTICLE_TEMPLATE, requestUrl)));
  if (!template.ok) throw new Error(`Không tải được mẫu trang tin: ${template.status}`);

  const title = escapeHtml(article.title);
  const description = escapeHtml(article.summary || article.title);
  const articleUrl = new URL(`/tin-tuc/${article.slug}`, requestUrl).href;
  const coverUrl = article.cover_image ? escapeHtml(new URL(article.cover_image, requestUrl).href) : "";
  const cover = coverUrl ? `<p class="cms-news-cover"><img src="${coverUrl}" alt="${title}"></p>` : "";
  const summary = article.summary ? `<p>${escapeHtml(article.summary)}</p>` : "";
  const response = new Response(template.body, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=120"
    }
  });

  return new HTMLRewriter()
    .on("html", { element(el) { el.setAttribute("lang", "vi"); } })
    .on("[href]", rootRelativeAttribute("href"))
    .on("[src]", rootRelativeAttribute("src"))
    .on('meta[property^="og:"]', { element(el) { el.remove(); } })
    .on("#script-server", { element(el) { el.remove(); } })
    .on("title", { element(el) { el.setInnerContent(`${article.title} | SISMA`); } })
    .on("head", {
      element(el) {
        el.append(`
          <link rel="canonical" href="${escapeHtml(articleUrl)}">
          <meta name="description" content="${description}">
          <meta property="og:type" content="article">
          <meta property="og:url" content="${escapeHtml(articleUrl)}">
          <meta property="og:title" content="${title}">
          <meta property="og:description" content="${description}">
          ${coverUrl ? `<meta property="og:image" content="${coverUrl}">` : ""}
          <style>
            [data-news-body] p { text-align: justify; }
            [data-news-body] .cms-news-cover { text-align: center; }
            [data-news-body] img { max-width: 100%; height: auto; }
          </style>`, { html: true });
      }
    })
    .on("[data-news-title]", {
      element(el) { el.setInnerContent(article.title); }
    })
    .on("[data-news-body]", {
      element(el) { el.setInnerContent(summary + cover + renderArticleBody(article.body), { html: true }); }
    })
    .transform(response);
}

async function fetchRequest(request, env) {
  const url = new URL(request.url);
  const media = COVER_IMAGE_PATH.exec(url.pathname);
  if (media && (request.method === "GET" || request.method === "HEAD")) {
    try { return await serveCover(request, env.DB, media[1], () => isAdmin(request, env)); }
    catch (error) {
      console.error("CMS cover image error", error);
      return new Response(null, { status: 503 });
    }
  }
  if (url.pathname.startsWith("/api/")) {
    try { return await api(request, env, url); }
    catch (error) { console.error("CMS API error", error); return json({ error: "Có lỗi khi xử lý dữ liệu." }, 500); }
  }
  if ((request.method === "GET" || request.method === "HEAD") && /^\/du-an(?:-can-ho|-biet-thu)?\//.test(url.pathname)) {
    try {
      const result = await resolveProject(env.DB, url.pathname);
      if (result?.redirect) return Response.redirect(new URL(result.redirect, url), 301);
      if (result?.missing) return new Response(request.method === "HEAD" ? null : "Không tìm thấy dự án.", { status: 404 });
      if (result?.project) return await renderProjectPage(request, env.ASSETS, result.project, rootRelativeAttribute);
    } catch (error) {
      console.error("CMS project page error", error);
      if (url.pathname.startsWith("/du-an/")) return new Response("Dự án tạm thời không khả dụng.", { status: 503 });
    }
  }
  const articlePath = /^\/tin-tuc\/([a-z0-9-]+)\/?$/.exec(url.pathname);
  if (articlePath && (request.method === "GET" || request.method === "HEAD")) {
    const [, slug] = articlePath;
    try {
      const row = await env.DB.prepare("SELECT a.title, a.slug, a.summary, a.body, a.cover_image, a.published_at, c.name AS category FROM articles a LEFT JOIN categories c ON c.id = a.category_id WHERE a.slug = ? AND a.status = 'published'").bind(slug).first();
      if (row) {
        if (request.method === "GET") return await articlePage(row, url, env.ASSETS);
        return new Response(null, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120" } });
      }
      return new Response(request.method === "HEAD" ? null : "Không tìm thấy bài viết", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    } catch (error) {
      console.error("CMS article error", error);
      return new Response("Tin tức tạm thời không khả dụng.", { status: 503 });
    }
  }
  return env.ASSETS.fetch(request);
}

export default { fetch: fetchRequest };
