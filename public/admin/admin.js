import { createCoverPicker } from "./cover-picker.js";
import { createArticleEditor } from "./article-editor.js";

const $ = (selector) => document.querySelector(selector);
const loginPanel = $("#loginPanel");
const workspace = $("#workspace");
const form = $("#articleForm");
const fields = { id: $("#articleId"), title: $("#title"), slug: $("#slug"), summary: $("#summary"), cover: $("#cover"), body: $("#body"), status: $("#status"), category: $("#category") };
const uploadImage = (image) => api("admin/cover-images", {
  method: "POST", body: image, headers: { "Content-Type": image.type }
});
const coverPicker = createCoverPicker(fields.cover, uploadImage);
const articleEditor = createArticleEditor(fields.body, { uploadImage });
articleEditor.load();
let saving = false;

async function api(path, options = {}) {
  const response = await fetch(`/api/${path}`, { credentials: "same-origin", ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Lỗi ${response.status}`);
  return result;
}

function showLoggedIn() {
  loginPanel.classList.add("hidden");
  workspace.classList.remove("hidden");
  $("#logout").classList.remove("hidden");
  loadWorkspace();
  loadArchive();
}

async function loadArchive() {
  const list = $("#archiveList");
  try {
    const articles = await api("admin/archive");
    const entries = articles.map((article) => {
      const entry = document.createElement("div");
      entry.className = "entry";
      const link = document.createElement("a");
      link.href = article.href;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = article.title;
      entry.append(link);
      if (article.published_at) {
        const date = document.createElement("small");
        date.textContent = article.published_at.split("-").reverse().join("/");
        entry.append(document.createElement("br"), date);
      }
      return entry;
    });
    list.replaceChildren(...entries);
  } catch {
    list.textContent = "Chưa tải được danh sách tin lưu trữ.";
  }
}

async function loadWorkspace() {
  try {
    const [categories, articles] = await Promise.all([api("admin/categories"), api("admin/articles")]);
    fields.category.innerHTML = `<option value="">Chưa phân loại</option>` + categories.map((item) => `<option value="${item.id}">${escapeText(item.name)}</option>`).join("");
    $("#articleList").innerHTML = articles.length ? articles.map((item) => `<div class="entry" data-id="${item.id}"><strong>${escapeText(item.title)}</strong><br><small>${item.status === "published" ? "Đã đăng" : "Bản nháp"} · ${escapeText(item.category || "Chưa phân loại")}</small></div>`).join("") : `<p class="muted">Chưa có bài viết. Hãy tạo bài đầu tiên.</p>`;
    $("#articleList").querySelectorAll(".entry").forEach((entry) => entry.addEventListener("click", () => editArticle(articles.find((item) => item.id === Number(entry.dataset.id)))));
  } catch (error) {
    if (/đăng nhập/i.test(error.message)) return showLogin();
    $("#formError").textContent = error.message;
  }
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function editArticle(article) {
  if (saving) return;
  fields.id.value = article.id;
  fields.title.value = article.title;
  fields.slug.value = article.slug;
  fields.summary.value = article.summary || "";
  coverPicker.setUrl(article.cover_image);
  articleEditor.load(article.body || "");
  fields.status.value = article.status;
  fields.category.value = article.category_id || "";
  $("#formHeading").textContent = "Chỉnh sửa bài viết";
  $("#deleteArticle").classList.remove("hidden");
  $("#formError").textContent = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function clearForm() {
  form.reset();
  coverPicker.setUrl("");
  articleEditor.load();
  fields.id.value = "";
  $("#formHeading").textContent = "Bài viết mới";
  $("#deleteArticle").classList.add("hidden");
  $("#formError").textContent = "";
}

function showLogin() {
  workspace.classList.add("hidden");
  loginPanel.classList.remove("hidden");
  $("#logout").classList.add("hidden");
}

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#loginError").textContent = "";
  try {
    await api("admin/login", { method: "POST", body: JSON.stringify({ password: $("#password").value }) });
    $("#password").value = "";
    showLoggedIn();
  } catch (error) { $("#loginError").textContent = error.message; }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (saving) return;
  saving = true;
  $("#saveArticle").disabled = true;
  coverPicker.setBusy(true);
  articleEditor.setBusy(true);
  $("#formError").textContent = "";
  const data = {
    title: fields.title.value,
    slug: fields.slug.value,
    summary: fields.summary.value,
    status: fields.status.value,
    category_id: fields.category.value
  };
  try {
    data.body = articleEditor.value();
    const endpoint = fields.id.value ? `admin/articles/${fields.id.value}` : "admin/articles";
    data.cover_image = await coverPicker.save();
    await api(endpoint, { method: fields.id.value ? "PUT" : "POST", body: JSON.stringify(data) });
    clearForm();
    await loadWorkspace();
  } catch (error) {
    $("#formError").textContent = error.message;
  } finally {
    saving = false;
    $("#saveArticle").disabled = false;
    coverPicker.setBusy(false);
    articleEditor.setBusy(false);
  }
});

$("#deleteArticle").addEventListener("click", async () => {
  if (saving || !fields.id.value || !window.confirm("Xóa bài viết này?")) return;
  try { await api(`admin/articles/${fields.id.value}`, { method: "DELETE" }); clearForm(); await loadWorkspace(); }
  catch (error) { $("#formError").textContent = error.message; }
});

for (const button of [$("#newArticle"), $("#clearForm")]) {
  button.addEventListener("click", () => { if (!saving) clearForm(); });
}
$("#newCategory").addEventListener("click", async () => {
  const name = window.prompt("Tên danh mục mới:");
  if (!name?.trim()) return;
  try { await api("admin/categories", { method: "POST", body: JSON.stringify({ name }) }); await loadWorkspace(); }
  catch (error) { window.alert(error.message); }
});
$("#logout").addEventListener("click", async () => { await api("admin/logout", { method: "POST", body: "{}" }).catch(() => {}); showLogin(); });

api("admin/categories").then(() => showLoggedIn()).catch(() => showLogin());
