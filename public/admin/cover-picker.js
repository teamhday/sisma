const RAW_FILE_LIMIT = 20 * 1024 * 1024;
const UPLOAD_LIMIT = 500 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PAGE_SIZE = 24;

export async function prepareImage(file) {
  if (!IMAGE_TYPES.has(file.type) && !/\.(?:jpe?g|png|webp)$/i.test(file.name)) {
    throw new Error("Hãy chọn tệp JPEG, PNG hoặc WebP.");
  }
  if (file.size > RAW_FILE_LIMIT) throw new Error("Hãy chọn ảnh gốc dưới 20 MB.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Không đọc được ảnh. Hãy chọn tệp JPEG, PNG hoặc WebP khác.");
  }
  try {
    const largestSide = Math.max(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    for (const edge of [1600, 1280, 960, 640]) {
      const scale = Math.min(edge / largestSide, 1);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.72, 0.58]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
        if (blob?.size && blob.size <= UPLOAD_LIMIT) return blob;
      }
    }
    throw new Error("Không thể nén ảnh xuống dưới 500 KB. Hãy chọn ảnh nhỏ hơn.");
  } finally {
    bitmap.close();
  }
}

export function createCoverPicker(field, upload) {
  const get = (id) => document.getElementById(id);
  const fileInput = get("coverFile");
  const preview = get("coverPreview");
  const status = get("coverStatus");
  const browse = get("browseCover");
  const uploadButton = get("uploadCover");
  const remove = get("removeCover");
  const dialog = get("coverLibrary");
  const search = get("coverSearch");
  const choices = get("coverChoices");
  const results = get("coverResults");
  const more = get("moreCovers");
  let pendingFile = null;
  let localPreview = null;
  let images = null;
  let visibleCount = PAGE_SIZE;

  function message(text = "", error = false) {
    status.textContent = text;
    status.hidden = !text;
    status.classList.toggle("error", error);
  }

  function showPreview(src) {
    preview.hidden = !src;
    if (src) preview.src = src;
    else preview.removeAttribute("src");
    remove.hidden = !src && !field.value;
  }

  function setUrl(value) {
    if (localPreview) URL.revokeObjectURL(localPreview);
    localPreview = null;
    pendingFile = null;
    fileInput.value = "";
    field.value = value || "";
    const url = field.value.trim();
    showPreview(/^(?:https:\/\/|\/Content\/Images\/|\/media\/covers\/)/i.test(url) ? url : "");
    message();
  }

  function renderChoices() {
    const keyword = search.value.trim().toLocaleLowerCase("vi");
    const filtered = images.filter((image) => image.searchText.includes(keyword));
    const visible = filtered.slice(0, visibleCount);
    results.textContent = filtered.length ? `${visible.length} / ${filtered.length} ảnh` : "Không tìm thấy ảnh.";
    choices.replaceChildren(...visible.map((image) => {
      const button = document.createElement("button");
      button.type = "button";
      button.title = image.path;
      const thumbnail = document.createElement("img");
      thumbnail.src = image.url;
      thumbnail.alt = "";
      thumbnail.loading = "lazy";
      button.append(thumbnail, image.name);
      button.addEventListener("click", () => {
        setUrl(image.url);
        dialog.close();
      });
      return button;
    }));
    more.hidden = visible.length >= filtered.length;
  }

  browse.addEventListener("click", async () => {
    dialog.showModal();
    search.value = "";
    search.focus();
    visibleCount = PAGE_SIZE;
    if (!images) {
      results.textContent = "Đang tải ảnh…";
      try {
        const response = await fetch("/admin/site-images.json");
        if (!response.ok) throw new Error();
        images = (await response.json()).map((image) => {
          const path = decodeURIComponent(image.url);
          return { ...image, path, searchText: path.toLocaleLowerCase("vi") };
        });
      } catch {
        results.textContent = "Chưa tải được thư mục ảnh. Hãy thử lại.";
        return;
      }
    }
    renderChoices();
  });

  search.addEventListener("input", () => {
    visibleCount = PAGE_SIZE;
    if (images) renderChoices();
  });
  more.addEventListener("click", () => {
    visibleCount += PAGE_SIZE;
    renderChoices();
  });
  uploadButton.addEventListener("click", () => fileInput.click());
  remove.addEventListener("click", () => setUrl(""));
  field.addEventListener("input", () => setUrl(field.value));
  preview.addEventListener("error", () => {
    preview.hidden = true;
    message("Không xem trước được ảnh. Kiểm tra tệp hoặc đường dẫn.", true);
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.value = "";
    if (!IMAGE_TYPES.has(file.type) && !/\.(?:jpe?g|png|webp)$/i.test(file.name)) {
      message("Hãy chọn tệp JPEG, PNG hoặc WebP.", true);
      return;
    }
    if (file.size > RAW_FILE_LIMIT) {
      message("Hãy chọn ảnh gốc dưới 20 MB.", true);
      return;
    }
    setUrl("");
    pendingFile = file;
    localPreview = URL.createObjectURL(file);
    showPreview(localPreview);
    message(`${file.name} sẽ được tải lên khi bấm Lưu bài.`);
  });

  return {
    setUrl,
    setBusy(busy) {
      for (const control of [browse, uploadButton, remove, field]) control.disabled = busy;
    },
    async save() {
      if (!pendingFile) return field.value;
      message("Đang chuẩn bị và tải ảnh…");
      try {
        const image = await prepareImage(pendingFile);
        const result = await upload(image);
        setUrl(result.url);
        return result.url;
      } catch (error) {
        message(error.message, true);
        throw error;
      }
    }
  };
}
