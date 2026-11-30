import { prepareImage } from "./cover-picker.js";

export function make(tag, text = "", className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

export function button(text, action, className = "secondary") {
  const element = make("button", text, className);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

export function field(label, value, update, { multiline = false, required = false, maxLength = 2000 } = {}) {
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

export function createSiteImagePicker({ request, onBusy }) {
  const $ = (selector) => document.querySelector(selector);
  const library = $("#homeImageLibrary");
  const search = $("#homeImageSearch");
  const more = $("#homeImageMore");
  const choices = $("#homeImageChoices");

  let imageLibrary;
  let attachImage;
  let limit = 24;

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

      onBusy(true);
      input.disabled = browse.disabled = upload.disabled = true;
      feedback.classList.remove("error");
      feedback.textContent = "Đang nén và tải ảnh…";
      try {
        const image = await prepareImage(selected);
        const result = await request("/api/admin/cover-images", {
          method: "POST", headers: { "Content-Type": image.type }, body: image
        });
        choose(result.url);
        feedback.textContent = "Ảnh đã tải lên. Bấm Lưu để áp dụng.";
      } catch (error) {
        feedback.classList.add("error");
        feedback.textContent = error.message;
      } finally {
        onBusy(false);
        input.disabled = browse.disabled = upload.disabled = false;
      }
    });
    return { element, choose };
  }

  return imageField;
}
