import { PROJECT_STAGES } from "./projects.js";
import { escapeBodyText, renderArticleBody } from "./public/admin/article-format.js";

const templatePath = "/le-khoi-cong-xay-dung-tue-duc";
const escape = escapeBodyText;

function photo(src, alt, extra = "") {
  return `<img src="${escape(src)}" alt="${escape(alt)}"${extra}>`;
}

function planGroup(items, label) {
  if (!items.length) return "";
  const first = items[0];
  return `<div class="project-plan-group">
    <h3>${label}</h3>
    <div class="project-plan-options">${items.map((item, index) =>
      `<button type="button" aria-pressed="${index === 0}" data-plan-src="${escape(item.image)}">${escape(item.title)}</button>`).join("")}</div>
    <figure>
      <a class="project-zoom" href="${escape(first.image)}">${photo(first.image, first.title, ' loading="lazy"')}</a>
      <figcaption>${escape(first.title)}</figcaption>
    </figure>
  </div>`;
}

function section(id, title, body) {
  return { id, title, body };
}

function markup(project) {
  const stage = PROJECT_STAGES[project.stage];
  const plans = planGroup(project.plans.filter((item) => item.group === "floor"), "Mặt bằng các tầng") +
    planGroup(project.plans.filter((item) => item.group === "unit"), "Mặt bằng căn hộ");
  const gallery = project.gallery.length ? `<div class="project-gallery">${project.gallery.map((item) =>
    `<figure><a class="project-zoom" href="${escape(item.image)}">${photo(item.image, item.title || project.title, ' loading="lazy"')}</a>${item.title ? `<figcaption>${escape(item.title)}</figcaption>` : ""}</figure>`).join("")}</div>` : "";
  const overview = renderArticleBody(project.overview) || (project.summary ? `<p>${escape(project.summary)}</p>` : "");
  const summary = project.cover || overview
    ? `<div class="project-overview${project.cover ? " with-cover" : ""}">
        <div class="site-cms-body">${overview}</div>
        ${project.cover ? `<a class="project-zoom project-hero" href="${escape(project.cover)}">${photo(project.cover, project.title)}</a>` : ""}
      </div>` : "";
  const sections = [
    section("tongquan", "Tổng quan", summary),
    section("vitri", "Vị trí", renderArticleBody(project.location)),
    section("matbang", "Mặt bằng", plans),
    section("media", "Hình ảnh", renderArticleBody(project.galleryNotes || "") + gallery),
    section("contact", "Liên hệ", renderArticleBody(project.contact))
  ].filter((item) => item.body.trim());
  return `
    <div class="wrapBreadcrumb"><div class="page-width"><ul class="breadcrumb">
      <li><a href="/">Trang chủ</a></li><li><span>/</span></li>
      <li><a href="/du-an">Dự án</a></li><li><span>/</span></li>
      <li><a href="${stage.path}">${stage.label}</a></li>
    </ul></div></div>
    <main class="page-width managed-project">
      ${sections.length ? `<nav class="managed-project-nav" aria-label="Các phần của dự án">${sections.map((item) => `<a href="#${item.id}">${item.title}</a>`).join("")}</nav>` : ""}
      <h1 class="title-page">${escape(project.title)}</h1>
      ${sections.map((item) => `<section class="managed-project-section site-cms-body" id="${item.id}">
        <h2 class="title-large">${item.title}</h2>${item.body}
      </section>`).join("")}
    </main>
    <dialog id="projectLightbox" aria-label="Xem ảnh dự án"><form method="dialog"><button>Đóng</button></form><img alt=""></dialog>`;
}

export async function renderProjectPage(request, assets, project, rootRelativeAttribute) {
  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=30" };
  if (request.method === "HEAD") return new Response(null, { headers });
  const template = await assets.fetch(new Request(new URL(templatePath, request.url)));
  if (!template.ok) throw new Error(`Không tải được mẫu dự án: ${template.status}`);
  const canonical = new URL(project.href, request.url).href;
  const title = escape(project.title);
  const description = escape(project.summary || project.title);
  return new HTMLRewriter()
    .on("html", { element(el) { el.setAttribute("lang", "vi"); } })
    .on("[href]", rootRelativeAttribute("href"))
    .on("[src]", rootRelativeAttribute("src"))
    .on('meta[property^="og:"]', { element(el) { el.remove(); } })
    .on('script[src="/Content/Scripts/related-news.js"]', { element(el) { el.remove(); } })
    .on("#script-server", { element(el) { el.remove(); } })
    .on("title", { element(el) { el.setInnerContent(project.title + " | SISMA"); } })
    .on("head", { element(el) {
      el.append(`<link rel="canonical" href="${escape(canonical)}">
        <meta name="description" content="${description}">
        <meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
        <link rel="stylesheet" href="/Content/Styles/project-detail.css">
        <script src="/Content/Scripts/project-detail.js" defer></script>`, { html: true });
    } })
    .on("#Window1_RD620", { element(el) { el.setInnerContent(markup(project), { html: true }); } })
    .transform(new Response(template.body, { headers }));
}
