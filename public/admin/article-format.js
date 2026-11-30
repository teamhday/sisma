const RICH_PREFIX = "sisma-rich-v1:";
export const BODY_LIMIT = 500000;
export const FONT_SIZES = ["", "12px", "14px", "16px", "18px", "22px", "28px", "36px"];
export const ALIGNMENTS = ["left", "center", "right", "justify"];
export const BODY_TAGS = new Set(["p", "div", "span", "h2", "h3", "h4", "strong", "em", "u", "s",
  "blockquote", "ol", "ul", "li", "br", "a", "img"]);

export function escapeBodyText(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

export function safeBodyUrl(value, image = false) {
  if (typeof value !== "string") return "";
  const url = value.trim();
  if (!url || url.length > 2000 || /[\\\u0000-\u0020\u007f]/.test(url)) return "";
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  if (!/^https:\/\//i.test(url) && (image || !/^mailto:/i.test(url))) return "";
  try { return new URL(url).href; } catch { return ""; }
}

export function encodeArticleBody(nodes) {
  return RICH_PREFIX + JSON.stringify(nodes);
}

function renderRich(source) {
  const tree = JSON.parse(source);
  if (!Array.isArray(tree)) throw new Error("Nội dung định dạng không hợp lệ.");
  let remaining = 6000;
  function render(node, depth) {
    if (--remaining < 0 || depth > 24) throw new Error("Nội dung có quá nhiều lớp định dạng.");
    if (typeof node === "string") return escapeBodyText(node);
    if (!Array.isArray(node) || !BODY_TAGS.has(node[0]) || !Array.isArray(node[2])) {
      throw new Error("Nội dung định dạng không hợp lệ.");
    }
    const [tag, options, children] = node;
    const meta = options || {};
    if (tag === "br") return "<br>";
    const styles = [];
    if (ALIGNMENTS.includes(meta.align)) styles.push(`text-align:${meta.align}`);
    if (FONT_SIZES.slice(1).includes(meta.size)) styles.push(`font-size:${meta.size}`);
    const style = styles.length ? ` style="${styles.join(";")}"` : "";
    if (tag === "img") {
      const src = safeBodyUrl(meta.url, true);
      return src ? `<img src="${escapeBodyText(src)}" alt="${escapeBodyText(String(meta.alt || "").slice(0, 300))}"${style}>` : "";
    }
    const inside = children.map((child) => render(child, depth + 1)).join("");
    if (tag === "a") {
      const href = safeBodyUrl(meta.url);
      return href ? `<a href="${escapeBodyText(href)}"${style}>${inside}</a>` : inside;
    }
    return `<${tag}${style}>${inside}</${tag}>`;
  }
  return tree.map((node) => render(node, 0)).join("");
}

function markdownInline(text) {
  const tokens = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let end = 0;
  let html = "";
  for (const match of text.matchAll(tokens)) {
    html += escapeBodyText(text.slice(end, match.index));
    const [source, label, candidate, bold, italic] = match;
    const url = candidate && safeBodyUrl(candidate);
    if (url) html += `<a href="${escapeBodyText(url)}">${escapeBodyText(label)}</a>`;
    else if (bold) html += `<strong>${escapeBodyText(bold)}</strong>`;
    else if (italic) html += `<em>${escapeBodyText(italic)}</em>`;
    else html += escapeBodyText(source);
    end = match.index + source.length;
  }
  return html + escapeBodyText(text.slice(end));
}

function markdown(source) {
  return source.replace(/\r\n/g, "\n").split(/\n{2,}/).map((block) => {
    const trimmed = block.trim();
    if (!trimmed) return "";
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length + 1;
      return `<h${level}>${markdownInline(heading[2])}</h${level}>`;
    }
    const lines = trimmed.split("\n");
    if (lines.every((line) => /^[-*]\s/.test(line))) {
      return "<ul>" + lines.map((line) => `<li>${markdownInline(line.slice(2))}</li>`).join("") + "</ul>";
    }
    return `<p>${lines.map(markdownInline).join("<br>")}</p>`;
  }).join("\n");
}

export function renderArticleBody(source = "") {
  return source.startsWith(RICH_PREFIX) ? renderRich(source.slice(RICH_PREFIX.length)) : markdown(source);
}

export function validateArticleBody(source) {
  if (source.length > BODY_LIMIT) throw new Error("Nội dung bài viết quá dài.");
  if (source.startsWith(RICH_PREFIX)) renderRich(source.slice(RICH_PREFIX.length));
}
