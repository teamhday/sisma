const COOKIE = "sisma_admin";
const SESSION_SECONDS = 60 * 60 * 12;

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

function markdown(source = "") {
  const escaped = escapeHtml(source);
  return escaped.split(/\n{2,}/).map((block) => {
    const trimmed = block.trim();
    if (!trimmed) return "";
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length + 1;
      return `<h${level}>${inline(heading[2])}</h${level}>`;
    }
    if (/^[-*]\s/m.test(trimmed)) {
      const items = trimmed.split("\n").filter((line) => /^[-*]\s/.test(line)).map((line) => `<li>${inline(line.replace(/^[-*]\s/, ""))}</li>`).join("");
      return `<ul>${items}</ul>`;
    }
    return `<p>${trimmed.split("\n").map(inline).join("<br>")}</p>`;
  }).join("\n");
}

function inline(text) {
  return text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[(.+?)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" rel="nofollow noopener">$1</a>');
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
  const body = String(data.body || "").slice(0, 500000);
  const cover = String(data.cover_image || "").trim().slice(0, 2000);
  if (!title) return json({ error: "Vui lòng nhập tiêu đề." }, 400);
  if (cover && !/^https:\/\//i.test(cover) && !cover.startsWith("/Content/Images/")) return json({ error: "Ảnh cần dùng đường dẫn https hoặc ảnh trong thư mục Content/Images." }, 400);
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

function articlePage(article) {
  const title = escapeHtml(article.title);
  const summary = escapeHtml(article.summary || article.title);
  const cover = article.cover_image ? `<img class="cms-cover" src="${escapeHtml(article.cover_image)}" alt="${title}">` : "";
  const date = new Date(article.published_at || Date.now()).toLocaleDateString("vi-VN");
  const body = markdown(article.body);
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | SISMA</title><meta name="description" content="${summary}"><meta property="og:title" content="${title}"><meta property="og:description" content="${summary}"><link rel="icon" href="/Content/Images/home/logo.png"><link href="/Content/Styles/Utils-min.css" rel="stylesheet"><link href="/Content/Styles/Site4854.css?c=23" rel="stylesheet"><link href="/Content/Styles/Reponsive85a3.css?c=12" rel="stylesheet"><style>.cms-article{max-width:920px;margin:40px auto 70px;padding:0 18px;color:#333;line-height:1.8}.cms-article h1{line-height:1.3;color:#245f90}.cms-article-body{font-size:17px}.cms-article-body h2,.cms-article-body h3{color:#245f90}.cms-article-body img{max-width:100%;height:auto}.cms-cover{width:100%;max-height:480px;object-fit:cover;margin:16px 0}.cms-back{color:#245f90}</style></head><body><div id="headPage"><div class="page-width"><a href="/index.html" id="logo"><img src="/Content/Images/home/logo.png" alt="SISMA"></a><div class="wrap-menu"><h2 style="text-align:center;color:#2a6fa9">CÔNG TY CỔ PHẦN TƯ VẤN SISMA</h2><ul class="main-menu"><li><a href="/index.html">Trang chủ</a></li><li><a href="/gioi-thieu.html">Giới thiệu</a></li><li><a href="/du-an.html">Dự án</a></li><li><a href="/tin-tuc.html">Tin tức</a></li><li><a href="/doi-tac.html">Đối tác</a></li><li><a href="/tuyen-dung.html">Tuyển dụng</a></li><li><a href="/lien-he.html">Liên hệ</a></li></ul></div></div></div><main class="cms-article"><a class="cms-back" href="/tin-tuc.html">← Quay lại tin tức</a><p>${escapeHtml(article.category || "Tin tức")} · ${date}</p><h1>${title}</h1><p>${summary}</p>${cover}<div class="cms-article-body">${body}</div></main></body></html>`;
}

async function fetchRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) {
    try { return await api(request, env, url); }
    catch (error) { console.error("CMS API error", error); return json({ error: "Có lỗi khi xử lý dữ liệu." }, 500); }
  }
  const articlePath = /^\/tin-tuc\/([a-z0-9-]+)\/?$/.exec(url.pathname);
  if (articlePath && (request.method === "GET" || request.method === "HEAD")) {
    const [, slug] = articlePath;
    try {
      const row = await env.DB.prepare("SELECT a.title, a.slug, a.summary, a.body, a.cover_image, a.published_at, c.name AS category FROM articles a LEFT JOIN categories c ON c.id = a.category_id WHERE a.slug = ? AND a.status = 'published'").bind(slug).first();
      if (row) return new Response(request.method === "HEAD" ? null : articlePage(row), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120" } });
      return new Response(request.method === "HEAD" ? null : "Không tìm thấy bài viết", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    } catch (error) {
      console.error("CMS article error", error);
      return new Response("Tin tức tạm thời không khả dụng.", { status: 503 });
    }
  }
  return env.ASSETS.fetch(request);
}

export default { fetch: fetchRequest };
