import { createArticleEditor } from "./article-editor.js";
import { button, field, make, createSiteImagePicker } from "./site-image-picker.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#projectForm");
const publish = $("#saveProject");
const saveStatus = $("#projectSaveStatus");
const editor = createArticleEditor($("#body"));
const sections = { overview: "Tổng quan", location: "Vị trí", galleryNotes: "Mô tả hình ảnh", contact: "Liên hệ" };
const stages = { completed: "Đã hoàn thành", active: "Đang thực hiện", planned: "Chuẩn bị triển khai" };
let list = [];
let project = null;
let activeSection = "overview";
let dirty = false;
let saving = false;
let uploading = 0;
let sequence = 0;

async function request(path, options) {
  const result = await fetch(path, options);
  const payload = await result.json().catch(() => null);
  if (!result.ok) {
    const error = new Error(payload?.error || "Không xử lý được yêu cầu.");
    error.status = result.status;
    throw error;
  }
  return payload;
}

function updateBusy() {
  publish.disabled = saving || uploading > 0;
}

const imageField = createSiteImagePicker({ request, onBusy(busy) {
  uploading += busy ? 1 : -1;
  updateBusy();
} });

function freshProject() {
  return {
    slug: "", revision: 0, href: "", stage: "planned", visibility: "draft",
    title: "", summary: "", cover: "", overview: "", location: "", galleryNotes: "", contact: "", plans: [], gallery: []
  };
}

function showNotice(text, failed = false) {
  saveStatus.textContent = text;
  saveStatus.classList.toggle("error", failed);
}

function renderList() {
  const filter = $("#filterProject").value;
  const visible = list.filter((item) => !filter || item.stage === filter);
  const target = $("#projectList");
  target.replaceChildren();
  if (!visible.length) target.append(make("p", "Chưa có dự án ở trạng thái này.", "hint"));
  for (const item of visible) {
    const open = button(item.title, () => openProject(item.slug), "project-list-item");
    if (item.slug === project?.slug) open.setAttribute("aria-current", "true");
    open.append(make("small", stages[item.stage] + (item.visibility === "draft" ? " · Bản nháp" : "")));
    target.append(open);
  }
}

function setTab(next, keep = true) {
  if (keep) project[activeSection] = editor.value();
  activeSection = next;
  editor.load(project[activeSection]);
  $("#bodyLabel").textContent = sections[activeSection];
  for (const tab of document.querySelectorAll("[data-project-tab]")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.projectTab === activeSection));
  }
}

function rowsFor(group) {
  const all = group === "gallery" ? project.gallery : project.plans;
  return all.map((item, at) => ({ item, at })).filter(({ item }) => group === "gallery" || item.group === group);
}

function renderImages(group, openItem = null) {
  const target = $(`[data-project-list="${group}"]`);
  const all = group === "gallery" ? project.gallery : project.plans;
  const rows = rowsFor(group);
  target.replaceChildren();
  rows.forEach(({ item, at }, position) => {
    const details = make("details", "", "home-item");
    details.open = item === openItem;
    const heading = make("summary", item.title || (group === "gallery" ? `Ảnh ${position + 1}` : "Mặt bằng mới"));
    const title = field(group === "gallery" ? "Chú thích ảnh" : "Tên mặt bằng", item.title, (text) => {
      item.title = text;
      heading.textContent = text || "Mục mới";
    }, { maxLength: 240, required: group !== "gallery" });
    const picture = imageField("Ảnh", item.image, (value) => {
      if (item.image !== value) dirty = true;
      item.image = value;
    }, true);
    const actions = make("div", "", "row-actions");
    function move(delta) {
      if (saving || uploading) return;
      const other = rows[position + delta].at;
      [all[at], all[other]] = [all[other], all[at]];
      dirty = true;
      renderImages(group, item);
    }
    const up = button("↑ Lên", () => move(-1));
    const down = button("↓ Xuống", () => move(1));
    up.disabled = position === 0;
    down.disabled = position === rows.length - 1;
    actions.append(up, down, button("Bỏ mục", () => {
      if (saving || uploading) return;
      all.splice(at, 1);
      dirty = true;
      renderImages(group);
      for (const add of document.querySelectorAll("[data-project-add]")) {
        add.disabled = add.dataset.projectAdd === "gallery" ? project.gallery.length >= 60 : project.plans.length >= 60;
      }
    }, "remove"));
    details.append(heading, title.wrapper, picture.element, actions);
    target.append(details);
  });
  $(`[data-project-add="${group}"]`).disabled = all.length >= 60;
}

function renderProject() {
  $("#projectHeading").textContent = project.slug ? "Chỉnh sửa dự án" : "Dự án mới";
  $("#projectTitle").value = project.title;
  $("#projectSlug").value = project.slug;
  $("#projectSlug").readOnly = Boolean(project.slug);
  $("#projectStage").value = project.stage;
  $("#projectVisibility").value = project.visibility;
  $("#projectSummary").value = project.summary;
  const publicLink = $("#publicProject");
  publicLink.hidden = !project.href || project.visibility !== "published";
  if (project.href) publicLink.href = project.href;
  $("#projectCover").replaceChildren(imageField("Ảnh bìa", project.cover, (value) => {
    if (project.cover !== value) dirty = true;
    project.cover = value;
  }).element);
  setTab("overview", false);
  for (const group of ["floor", "unit", "gallery"]) renderImages(group);
  dirty = false;
  renderList();
  form.hidden = false;
}

async function openProject(slug) {
  if (saving || uploading || (dirty && !window.confirm("Bỏ thay đổi chưa lưu của dự án này?"))) return;
  const ticket = ++sequence;
  form.hidden = true;
  showNotice("");
  const status = $("#projectsStatus");
  status.hidden = false;
  status.textContent = "Đang tải dự án…";
  try {
    const result = slug ? await request("/api/admin/projects/" + encodeURIComponent(slug)) : freshProject();
    if (ticket !== sequence) return;
    project = result;
    renderProject();
    status.hidden = true;
  } catch (error) {
    if (ticket === sequence) status.textContent = error.message;
  }
}

$("#newProject").addEventListener("click", () => openProject(""));
$("#filterProject").addEventListener("change", renderList);
for (const tab of document.querySelectorAll("[data-project-tab]")) {
  tab.addEventListener("click", () => {
    if (saving || tab.dataset.projectTab === activeSection) return;
    try { setTab(tab.dataset.projectTab); }
    catch (error) { showNotice(error.message, true); }
  });
}
for (const add of document.querySelectorAll("[data-project-add]")) {
  add.addEventListener("click", () => {
    if (saving || uploading) return;
    const group = add.dataset.projectAdd;
    const all = group === "gallery" ? project.gallery : project.plans;
    if (all.length >= 60) return;
    const item = { title: "", image: "" };
    if (group !== "gallery") item.group = group;
    all.push(item);
    dirty = true;
    renderImages(group, item);
    $(`[data-project-list="${group}"] details:last-child input`).focus();
  });
}

form.addEventListener("input", () => { dirty = true; });
form.addEventListener("invalid", (event) => {
  const detail = event.target.closest("details");
  if (detail) detail.open = true;
}, true);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saving || uploading) return;
  saving = true;
  updateBusy();
  editor.setBusy(true);
  showNotice("Đang lưu dự án…");
  try {
    project[activeSection] = editor.value();
    const payload = { ...project,
      slug: project.slug || $("#projectSlug").value,
      title: $("#projectTitle").value,
      summary: $("#projectSummary").value,
      stage: $("#projectStage").value,
      visibility: $("#projectVisibility").value
    };
    const endpoint = "/api/admin/projects" + (project.slug ? "/" + encodeURIComponent(project.slug) : "");
    const saved = await request(endpoint, {
      method: project.slug ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    project = { ...payload, ...saved };
    list = await request("/api/admin/projects").catch(() => [
      project, ...list.filter((item) => item.slug !== project.slug)
    ]);
    renderProject();
    showNotice(saved.unchanged ? "Dự án hiện tại không có thay đổi." :
      project.visibility === "published" ? "Đã lưu. Dự án sẽ xuất hiện trong menu đã chọn." : "Đã lưu bản nháp.");
  } catch (error) {
    showNotice(error.message, true);
  } finally {
    saving = false;
    updateBusy();
    editor.setBusy(false);
  }
});

async function init() {
  try {
    list = await request("/api/admin/projects");
    $("#projectsWorkspace").hidden = false;
    renderList();
    const wanted = new URLSearchParams(location.search).get("project");
    await openProject(list.some((row) => row.slug === wanted) ? wanted : "");
  } catch (error) {
    $("#projectsStatus").textContent = error.status === 401 ? "Đăng nhập để quản lý dự án." : error.message;
    $("#projectsLogin").hidden = error.status !== 401;
  }
}
init();
