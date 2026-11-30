import { createArticleEditor } from "./article-editor.js";
import { button, field, make, createSiteImagePicker } from "./site-image-picker.js";

const $ = (selector) => document.querySelector(selector);
const chooser = $("#selectPage");
const form = $("#pageForm");
const publish = $("#savePage");
const status = $("#pageStatus");
const saveStatus = $("#pageSaveStatus");
const editor = createArticleEditor($("#body"));
editor.load();

let slug = "";
let revision;
let settings;
let dirty = false;
let saving = false;
let uploading = 0;
let loadSequence = 0;
let loadedSlug = "";

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || "Không xử lý được yêu cầu.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function changeBusy() {
  chooser.disabled = publish.disabled = saving || uploading > 0;
}

const imageField = createSiteImagePicker({ request, onBusy(busy) {
  uploading += busy ? 1 : -1;
  changeBusy();
} });

function currentApi() {
  return "/api/admin/pages/" + encodeURIComponent(slug);
}

function updateCards(openCard) {
  const holder = $("#pageCards");
  holder.replaceChildren();
  if (!settings.cards) return;
  const rows = settings.cards;
  rows.forEach((row, index) => {
    const box = make("details", "", "home-item");
    box.open = openCard === row;
    const summary = make("summary", row.title || "Mục mới");
    const name = field("Tiêu đề", row.title, (value) => {
      row.title = value;
      summary.textContent = value || "Mục mới";
    }, { maxLength: 240, required: true });
    const link = field("Liên kết", row.link, (value) => { row.link = value; });
    link.input.placeholder = "/du-an hoặc https://…";
    const desc = field("Mô tả", row.description, (value) => { row.description = value; }, { maxLength: 1500, multiline: true });
    const image = imageField("Ảnh", row.image, (value) => {
      if (row.image !== value) dirty = true;
      row.image = value;
    });
    function move(delta) {
      if (saving || uploading) return;
      rows.splice(index, 1);
      rows.splice(index + delta, 0, row);
      dirty = true;
      updateCards(row);
    }
    const up = button("↑ Lên", () => move(-1));
    const down = button("↓ Xuống", () => move(1));
    up.disabled = index === 0;
    down.disabled = index === rows.length - 1;
    const actions = make("div", "", "row-actions");
    actions.append(up, down, button("Bỏ mục", () => {
      if (saving || uploading) return;
      rows.splice(index, 1);
      dirty = true;
      updateCards();
    }, "remove"));
    box.append(summary, name.wrapper, link.wrapper, desc.wrapper, image.element, actions);
    holder.append(box);
  });
  $("#addPageCard").disabled = rows.length >= 40;
}

function setHelp() {
  const help = $("#pageHelp");
  help.replaceChildren();
  if (slug === "doi-tac") {
    const link = make("a", "Chỉnh danh sách đối tác dùng chung");
    link.href = "/admin/home#partnersSection";
    help.append("Phần dưới chỉnh tiêu đề và lời giới thiệu trang Đối tác. ", link);
  } else if (slug === "tin-tuc") {
    const link = make("a", "Quản lý bài viết");
    link.href = "/admin/";
    help.append("Phần dưới chỉnh tiêu đề và lời giới thiệu trang Tin tức. ", link);
  } else if (["du-an", "du-an-can-ho", "du-an-biet-thu", "du-an-dat-nen"].includes(slug)) {
    const link = make("a", "Quản lý hồ sơ dự án");
    link.href = "/admin/projects";
    help.append("Danh sách lấy tự động từ hồ sơ và menu con đã chọn. ", link);
  } else if (slug === "lien-he") {
    help.textContent = "Chỉnh phần thông tin liên hệ hiển thị bên trái.";
  } else {
    help.textContent = settings.cards ? "Đổi nội dung và sắp xếp các mục hiển thị trên trang này." : "";
  }
}

async function loadPage(next) {
  const sequence = ++loadSequence;
  chooser.value = next;
  slug = next;
  status.hidden = false;
  status.textContent = "Đang tải nội dung…";
  form.hidden = true;
  saveStatus.textContent = "";
  try {
    const data = await request(currentApi());
    if (sequence !== loadSequence) return;
    settings = data.settings;
    revision = data.revision;
    $("#visitPage").href = "/" + encodeURIComponent(slug);
    $("#pageTitle").value = settings.title;
    $("#cardsSection").hidden = !settings.cards;
    editor.load(settings.body);
    updateCards();
    setHelp();
    dirty = false;
    loadedSlug = next;
    status.hidden = true;
    form.hidden = false;
  } catch (error) {
    if (sequence === loadSequence) status.textContent = error.message;
  }
}

chooser.addEventListener("change", () => {
  if (dirty && !window.confirm("Bỏ thay đổi chưa lưu ở trang này?")) {
    chooser.value = loadedSlug;
    return;
  }
  loadPage(chooser.value);
});

form.addEventListener("input", () => { dirty = true; });
form.addEventListener("invalid", (event) => {
  const details = event.target.closest("details");
  if (details) details.open = true;
}, true);

$("#addPageCard").addEventListener("click", () => {
  if (saving || uploading || settings.cards.length >= 40) return;
  const card = { title: "", link: "", image: "", description: "" };
  settings.cards.push(card);
  dirty = true;
  updateCards(card);
  $("#pageCards details:last-child input").focus();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saving || uploading) return;
  saving = true;
  changeBusy();
  editor.setBusy(true);
  saveStatus.classList.remove("error");
  saveStatus.textContent = "Đang lưu…";
  try {
    settings.title = $("#pageTitle").value;
    settings.body = editor.value();
    const result = await request(currentApi(), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision, settings })
    });
    revision = result.revision;
    dirty = false;
    saveStatus.textContent = "Đã cập nhật trang.";
  } catch (error) {
    saveStatus.classList.add("error");
    saveStatus.textContent = error.message;
  } finally {
    saving = false;
    changeBusy();
    editor.setBusy(false);
  }
});

async function init() {
  try {
    const pages = await request("/api/admin/pages");
    chooser.replaceChildren(...pages.map((page) => new Option(page.label, page.slug)));
    $("#pagePicker").hidden = false;
    const preferred = new URLSearchParams(location.search).get("page");
    await loadPage(pages.some((item) => item.slug === preferred) ? preferred : pages[0].slug);
  } catch (error) {
    status.textContent = error.status === 401 ? "Đăng nhập để chỉnh nội dung các trang." : error.message;
    $("#pageLogin").hidden = error.status !== 401;
  }
}

init();
