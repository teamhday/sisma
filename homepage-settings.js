import defaults from "./homepage-defaults.js";
import { COVER_IMAGE_PATH } from "./cover-images.js";

export function cleanText(value, max) {
  if (typeof value !== "string" || value.length > max) throw new Error("Có mục nội dung vượt quá độ dài cho phép.");
  return value.trim();
}

export function cleanUrl(value, image = false) {
  const url = cleanText(value, 2000);
  if (!url) return "";
  if (url.startsWith("/") && !url.startsWith("//") && !/[\\\s]/.test(url)) {
    if (!image || url.startsWith("/Content/Images/") || COVER_IMAGE_PATH.test(url)) return url;
  }
  if (!/[\\\s]/.test(url) && /^https?:\/\//i.test(url)) {
    const parsed = new URL(url);
    if (!image || parsed.protocol === "https:") return parsed.href;
  }
  throw new Error(image ? "Ảnh cần dùng ảnh trên website hoặc URL HTTPS." : "Liên kết cần bắt đầu bằng /, https:// hoặc http://.");
}

export function cleanList(rows, type) {
  if (!Array.isArray(rows) || rows.length > 30) throw new Error("Mỗi danh sách có thể chứa tối đa 30 mục.");
  return rows.map((row) => {
    const item = {
      title: cleanText(row.title, 240),
      link: cleanUrl(row.link),
      image: cleanUrl(row.image, true)
    };
    if (!item.title || !item.image) throw new Error("Mỗi mục cần có tên và ảnh.");
    if (type !== "partners") item.description = cleanText(row.description, 1500);
    return item;
  });
}

function normalize(data) {
  const logo = cleanUrl(data.logo, true);
  if (!logo) throw new Error("Hãy chọn logo cho trang chủ.");
  return {
    logo,
    hotline: cleanText(data.hotline, 80),
    slides: cleanList(data.slides, "slides"),
    projects: cleanList(data.projects, "projects"),
    partners: cleanList(data.partners, "partners"),
    footer: {
      company: cleanText(data.footer.company, 240),
      lines: cleanText(data.footer.lines, 5000)
    }
  };
}

function response(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function currentSettings(db) {
  return db.prepare("SELECT revision, data FROM homepage_settings WHERE id = 1").first();
}

const PARTNER_NAMES = {
  "trungnguyenlegend.com": "Trung Nguyên Legend",
  "fenicank.vn": "Fenica",
  "phuocthanh.vn": "Công ty Cổ phần Xây dựng Phước Thành",
  "ccconsjsc.com": "CCCONS",
  "anphong.vn": "Công ty Cổ phần Xây dựng An Phong",
  "vietcombank.com.vn": "Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)",
  "hoangnamgroup.bravesites.com": "Hoàng Nam Group",
  "hbarchitects.vn": "Công ty TNHH Tư vấn Thiết kế Hòa Bình",
  "mikgroup.vn": "Công ty Cổ phần Tập đoàn MIKGroup Việt Nam",
  "vnuhcm.edu.vn": "Đại học Quốc gia Thành phố Hồ Chí Minh",
  "hbcg.vn": "Công ty Cổ phần Tập đoàn Xây dựng Hòa Bình",
  "bidv.com.vn": "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam (BIDV)",
  "acb.com.vn": "Ngân hàng TMCP Á Châu (ACB)",
  "tienphatcorp.com": "Công ty Cổ phần Đầu tư Địa ốc Tiến Phát"
};

function displayPartners(partners) {
  return partners.map((item) => ({
    ...item,
    title: Object.hasOwn(PARTNER_NAMES, item.title) ? PARTNER_NAMES[item.title] : item.title
  }));
}

export async function sharedPartners(db) {
  const saved = await db.prepare("SELECT json_extract(data, '$.partners') AS partners FROM homepage_settings WHERE id = 1").first();
  return displayPartners(saved?.partners ? JSON.parse(saved.partners) : defaults.partners);
}

export async function publicHomepage(db) {
  const saved = await currentSettings(db);
  const settings = saved ? JSON.parse(saved.data) : {};
  const initial = normalize(defaults);
  const changes = Object.fromEntries(Object.entries(settings)
    .filter(([key, value]) => key !== "partners" && JSON.stringify(value) !== JSON.stringify(initial[key])));
  return Response.json(changes, {
    headers: { "Cache-Control": "public, max-age=15" }
  });
}

export async function adminHomepage(request, db) {
  if (request.method === "GET") {
    const saved = await currentSettings(db);
    const settings = saved ? JSON.parse(saved.data) : defaults;
    return response({ revision: saved?.revision ?? 0, settings: { ...settings, partners: displayPartners(settings.partners) } });
  }
  if (request.method !== "PUT") return response({ error: "Phương thức không được hỗ trợ." }, 405);

  let settings;
  let revision;
  try {
    const payload = await request.json();
    revision = payload.revision;
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Phiên bản trang chủ không hợp lệ.");
    settings = normalize(payload.settings);
  } catch (error) {
    return response({ error: error instanceof TypeError ? "Dữ liệu trang chủ không hợp lệ." : error.message }, 400);
  }

  const result = await db.prepare(`INSERT INTO homepage_settings (id, revision, data)
    SELECT 1, 1, ? WHERE ? = 0 OR EXISTS (SELECT 1 FROM homepage_settings WHERE id = 1)
    ON CONFLICT (id) DO UPDATE SET revision = homepage_settings.revision + 1, data = excluded.data
    WHERE homepage_settings.revision = ?`)
    .bind(JSON.stringify(settings), revision, revision).run();
  if (!result.meta.changes) {
    return response({ error: "Trang chủ đã được cập nhật ở nơi khác. Hãy tải lại trước khi lưu." }, 409);
  }
  return response({ revision: revision + 1, settings });
}
