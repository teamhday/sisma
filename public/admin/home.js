import { prepareImage } from "./cover-picker.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#homeForm");
const publish = $("#publishHome");
const status = $("#homeStatus");
const saveStatus = $("#homeSaveStatus");
const library = $("#homeImageLibrary");
const search = $("#homeImageSearch");
const more = $("#homeImageMore");
const choices = $("#homeImageChoices");
let settings;
let revision;
let uploading = 0;
let saving = false;
let news = [];
let imageLibrary;
let attachImage;
let limit = 24;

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

function make(tag, text = "", className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

function button(text, action, className = "secondary") {
  const element = make("button", text, className);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

function field(label, value, update, { multiline = false, required = false, maxLength = 2000 } = {}) {
  const wrapper = make("label", label, "field");
  const input = make(multiline ? "textarea" : "input");
  input.value = value || "";
  input.required = required;
  input.maxLength = maxLength;
  if (multiline) input.rows = 3;
  input.addEventListener("input", () => update(input.value));
  wrapper.append(input);
  return { wrapper, input };
}

function updateSaveButton() {
  publish.disabled = saving || uploading > 0;
}

function showChoices() {
  const query = search.value.trim().toLocaleLowerCase("vi");
  const matches = imageLibrary.filter((image) => image.path.toLocaleLowerCase("vi").includes(query));
  $("#homeImageCount").textContent = matches.length ? `${Math.min(matches.length, limit)} / ${matches.length} ảnh` : "Không tìm thấy ảnh.";
  more.hidden = matches.length <= limit;
  choices.replaceChildren(...matches.slice(0, limit).map((image) => {
    const start = button(image.name, () => {
      attachImage(image.url);
      library.close();
    });
    start.title = image.path;
    const thumbnail = make("img");
    thumbnail.src = image.url;
    thumbnail.alt = "";
    thumbnail.loading = "lazy";
    start.prepend(thumbnail);
    return start;
  }));
}

async function openLibrary(onChoose) {
  attachImage = onChoose;
  search.value = "";
  limit = 24;
  library.showModal();
  if (!imageLibrary) {
    $("#homeImageCount").textContent = "Đang tải ảnh…";
    try {
      imageLibrary = (await request("/admin/site-images.json")).map((item) => ({
        ...item, path: decodeURIComponent(item.url)
      }));
    } catch {
      $("#homeImageCount").textContent = "Chưa tải được kho ảnh.";
      return;
    }
  }
  showChoices();
}

search.addEventListener("input", () => {
  limit = 24;
  if (imageLibrary) showChoices();
});
more.addEventListener("click", () => { limit += 24; showChoices(); });

function imageField(label, value, onChange, required = false) {
  const element = make("div");
  const preview = make("img", "", "image-preview");
  preview.alt = "Xem trước ảnh";
  preview.loading = "lazy";
  const feedback = make("p", "", "image-status");
  feedback.setAttribute("role", "status");
  const file = make("input");
  file.type = "file";
  file.accept = "image/jpeg,image/png,image/webp";
  file.hidden = true;

  function apply(url) {
    onChange(url);
    const path = url.trim();
    preview.hidden = !/^(https:\/\/|\/Content\/Images\/|\/media\/covers\/)/i.test(path);
    if (preview.hidden) preview.removeAttribute("src");
    else preview.src = path;
  }

  const { wrapper, input } = field(label, value, apply, { required });
  function choose(url) {
    input.value = url;
    apply(url);
  }
  choose(value || "");
  const actions = make("div", "", "row-actions");
  const browse = button("Chọn ảnh trên website", () => openLibrary(choose));
  const upload = button("Tải từ máy", () => file.click());
  actions.append(browse, upload);
  element.append(wrapper, actions, file, preview, feedback);

  file.addEventListener("change", async () => {
    const selected = file.files[0];
    file.value = "";
    if (!selected) return;
    if (!/\.(?:jpe?g|png|webp)$/i.test(selected.name) || selected.size > 20 * 1024 * 1024) {
      feedback.textContent = "Chọn ảnh JPEG, PNG hoặc WebP dưới 20 MB.";
      feedback.classList.add("error");
      return;
    }

    uploading++;
    input.disabled = browse.disabled = upload.disabled = true;
    feedback.classList.remove("error");
    feedback.textContent = "Đang nén và tải ảnh…";
    updateSaveButton();
    try {
      const image = await prepareImage(selected);
      const result = await request("/api/admin/cover-images", {
        method: "POST", headers: { "Content-Type": image.type }, body: image
      });
      choose(result.url);
      feedback.textContent = "Ảnh đã tải lên. Bấm Lưu để cập nhật trang chủ.";
    } catch (error) {
      feedback.classList.add("error");
      feedback.textContent = error.message;
    } finally {
      uploading--;
      input.disabled = browse.disabled = upload.disabled = false;
      updateSaveButton();
    }
  });
  return { element, choose };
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
  } catch (error) {
    status.textContent = error.message;
    $("#homeLogin").hidden = error.status !== 401;
  }
}

init();
