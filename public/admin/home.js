import { button, field, make, createSiteImagePicker } from "./site-image-picker.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#homeForm");
const publish = $("#publishHome");
const status = $("#homeStatus");
const saveStatus = $("#homeSaveStatus");
let settings;
let revision;
let uploading = 0;
let saving = false;
let news = [];

async function request(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(data?.error || "Không xử lý được yêu cầu.");
    error.status = res.status;
    throw error;
  }
  return data;
}

const imageField = createSiteImagePicker({ request, onBusy(busy) {
  uploading += busy ? 1 : -1;
  updateSaveButton();
} });

function updateSaveButton() {
  publish.disabled = saving || uploading > 0;
}

function newsSelector(onSelect) {
  const wrapper = make("label", "Chọn từ tin đã đăng", "field");
  const select = make("select");
  select.append(new Option("Chọn bài hoặc điền thông tin bên dưới", ""));
  news.forEach((item, index) => select.append(new Option(item.title, String(index))));
  select.addEventListener("change", () => {
    if (select.value === "") return;
    onSelect(news[Number(select.value)]);
    select.value = "";
  });
  wrapper.append(select);
  return wrapper;
}

function renderList(type, openRow) {
  const list = $(`[data-list="${type}"]`);
  const rows = settings[type];
  list.replaceChildren();
  rows.forEach((row, index) => {
    const box = make("details", "", "home-item");
    box.open = row === openRow;
    const summary = make("summary", row.title || "Mục mới");
    const title = field(type === "partners" ? "Tên đối tác" : "Tiêu đề", row.title, (value) => {
      row.title = value;
      summary.textContent = value || "Mục mới";
    }, { required: true, maxLength: 240 });
    const link = field("Liên kết", row.link, (value) => { row.link = value; });
    link.input.placeholder = "/du-an hoặc https://…";
    const image = imageField(type === "partners" ? "Logo" : "Ảnh", row.image, (value) => { row.image = value; }, true);
    const description = type === "partners" ? null :
      field("Mô tả", row.description, (value) => { row.description = value; }, { multiline: true, maxLength: 1500 });
    box.append(summary);
    if (type === "slides" && news.length) {
      box.append(newsSelector((article) => {
        row.title = title.input.value = article.title;
        row.link = link.input.value = article.href;
        summary.textContent = article.title;
        row.description = description.input.value = article.summary || "";
        if (article.cover_image) image.choose(article.cover_image);
      }));
    }
    box.append(title.wrapper, link.wrapper);
    if (description) box.append(description.wrapper);
    box.append(image.element);

    const actions = make("div", "", "row-actions");
    function move(delta) {
      if (uploading || saving) return;
      rows.splice(index, 1);
      rows.splice(index + delta, 0, row);
      renderList(type, row);
    }
    const up = button("↑ Lên", () => move(-1));
    const down = button("↓ Xuống", () => move(1));
    up.disabled = index === 0;
    down.disabled = index === rows.length - 1;
    actions.append(up, down, button("Bỏ mục", () => {
      if (uploading || saving) return;
      rows.splice(index, 1);
      renderList(type);
    }, "remove"));
    box.append(actions);
    list.append(box);
  });
  const add = $(`[data-add="${type}"]`);
  add.disabled = rows.length >= 30;
}

function render() {
  $("#homeLogo").replaceChildren(imageField("Logo website", settings.logo, (value) => { settings.logo = value; }, true).element);
  $("#homeHotline").value = settings.hotline;
  $("#footerCompany").value = settings.footer.company;
  $("#footerLines").value = settings.footer.lines;
  for (const type of ["slides", "projects", "partners"]) renderList(type);
}

for (const add of document.querySelectorAll("[data-add]")) {
  add.addEventListener("click", () => {
    if (uploading || saving) return;
    const type = add.dataset.add;
    if (settings[type].length >= 30) return;
    const row = { title: "", link: "", image: "", description: "" };
    settings[type].push(row);
    renderList(type, row);
    $(`[data-list="${type}"] details:last-child input`).focus();
  });
}

form.addEventListener("invalid", (event) => {
  const parent = event.target.closest("details");
  if (parent) parent.open = true;
}, true);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (uploading || saving) return;
  saving = true;
  updateSaveButton();
  saveStatus.classList.remove("error");
  saveStatus.textContent = "Đang lưu…";
  settings.hotline = $("#homeHotline").value;
  settings.footer.company = $("#footerCompany").value;
  settings.footer.lines = $("#footerLines").value;
  try {
    const result = await request("/api/admin/homepage", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision, settings })
    });
    revision = result.revision;
    saveStatus.textContent = "Đã cập nhật trang chủ. Có thể mất vài giây để nội dung mới xuất hiện.";
  } catch (error) {
    saveStatus.classList.add("error");
    saveStatus.textContent = error.message;
  } finally {
    saving = false;
    updateSaveButton();
  }
});

async function init() {
  try {
    const saved = await request("/api/admin/homepage");
    settings = saved.settings;
    revision = saved.revision;
    const [current, archive] = await Promise.all([
      request("/api/articles").catch(() => []),
      request("/api/admin/archive").catch(() => [])
    ]);
    news = [...current.map((item) => ({ ...item, href: "/tin-tuc/" + item.slug })), ...archive];
    render();
    status.hidden = true;
    form.hidden = false;
    if (location.hash === "#partnersSection") $("#partnersSection").scrollIntoView();
  } catch (error) {
    status.textContent = error.message;
    $("#homeLogin").hidden = error.status !== 401;
  }
}

init();
