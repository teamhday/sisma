import { ALIGNMENTS, BODY_LIMIT, BODY_TAGS, FONT_SIZES, encodeArticleBody, escapeBodyText, renderArticleBody, safeBodyUrl } from "./article-format.js";

const TAG_ALIASES = { b: "strong", i: "em", strike: "s", font: "span", h1: "h2", h5: "h4", h6: "h4" };
const SIZE_KEYWORDS = ["", "x-small", "small", "medium", "large", "x-large", "xx-large", "xxx-large"];

function serializeEditor(editor) {
  function serialize(node, depth = 0) {
    if (depth > 24) throw new Error("Nội dung có quá nhiều lớp định dạng.");
    if (node.nodeType === Node.TEXT_NODE) return [node.data];
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const name = node.localName;
    const tag = TAG_ALIASES[name] || name;
    const children = [...node.childNodes].flatMap((child) => serialize(child, depth + 1));
    if (!BODY_TAGS.has(tag)) return children;
    const options = {};
    const align = node.style.textAlign || node.getAttribute("align");
    if (ALIGNMENTS.includes(align)) options.align = align;
    const cssSize = node.style.fontSize;
    const size = FONT_SIZES.includes(cssSize) && cssSize ||
      FONT_SIZES[SIZE_KEYWORDS.indexOf(cssSize)] ||
      (name === "font" && FONT_SIZES[Number(node.getAttribute("size"))]);
    if (size) options.size = size;
    if (tag === "a" || tag === "img") {
      options.url = safeBodyUrl(node.getAttribute(tag === "a" ? "href" : "src"), tag === "img");
      if (!options.url) return children;
      if (tag === "img") options.alt = node.getAttribute("alt") || "";
    }
    return [[tag, Object.keys(options).length ? options : null, children]];
  }
  return [...editor.childNodes].flatMap((node) => serialize(node));
}

export function createArticleEditor(editor) {
  const tools = document.getElementById("bodyTools");
  const align = document.getElementById("bodyAlignment");
  const dialog = document.getElementById("bodyInsert");
  const insertForm = document.getElementById("bodyInsertForm");
  const insertUrl = document.getElementById("bodyInsertUrl");
  const description = document.getElementById("bodyInsertDescription");
  const error = document.getElementById("bodyInsertError");
  const toggles = ["bold", "italic", "underline"];
  let lastRange = null;
  let insertRange = null;
  let insertKind = "";
  let original = "";
  let initialHtml = "";

  function inside(range) {
    return range && editor.contains(range.commonAncestorContainer);
  }

  function capture() {
    const selection = window.getSelection();
    if (selection.rangeCount && inside(selection.getRangeAt(0))) {
      lastRange = selection.getRangeAt(0).cloneRange();
      for (const command of toggles) {
        tools.querySelector(`[data-command="${command}"]`)
          .setAttribute("aria-pressed", String(document.queryCommandState(command)));
      }
    }
  }

  function focusRange(range = lastRange) {
    editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!inside(range)) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    selection.removeAllRanges();
    selection.addRange(range);
    return selection;
  }

  function command(name, value = null, range = lastRange) {
    focusRange(range);
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand(name, false, value);
    capture();
  }

  document.addEventListener("selectionchange", capture);
  editor.addEventListener("input", capture);
  editor.addEventListener("paste", (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData("text/plain");
    if (text) command("insertText", text);
  });
  editor.addEventListener("drop", (event) => event.preventDefault());
  editor.addEventListener("click", (event) => {
    if (event.target.closest("a")) event.preventDefault();
  });

  for (const button of tools.querySelectorAll("button")) {
    button.addEventListener("pointerdown", (event) => { capture(); event.preventDefault(); });
    button.addEventListener("click", () => {
      if (button.dataset.command) {
        command(button.dataset.command);
      } else {
        insertKind = button.dataset.insert;
        insertRange = lastRange?.cloneRange() || null;
        insertForm.reset();
        error.textContent = "";
        description.hidden = insertKind !== "image";
        document.getElementById("bodyInsertTitle").textContent = insertKind === "image" ? "Chèn ảnh vào bài" : "Chèn liên kết";
        dialog.showModal();
        insertUrl.focus();
      }
    });
  }
  for (const select of tools.querySelectorAll("select")) {
    select.addEventListener("pointerdown", capture);
    select.addEventListener("change", () => {
      if (!select.value) return;
      if (select === align) command(select.value);
      else command(select.dataset.command, select.value);
      select.selectedIndex = 0;
    });
  }

  document.getElementById("bodyInsertCancel").addEventListener("click", () => dialog.close());
  insertForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const image = insertKind === "image";
    const url = safeBodyUrl(insertUrl.value, image);
    if (!url) {
      error.textContent = "Nhập URL HTTPS hoặc đường dẫn bắt đầu bằng /.";
      return;
    }
    const range = insertRange;
    const label = escapeBodyText(url);
    dialog.close();
    if (image) {
      const alt = escapeBodyText(document.getElementById("bodyInsertAlt").value);
      command("insertHTML", `<img src="${label}" alt="${alt}">`, range);
    } else if (inside(range) && !range.collapsed) {
      command("createLink", url, range);
    } else {
      command("insertHTML", `<a href="${label}">${label}</a>`, range);
    }
  });

  return {
    load(source = "") {
      original = source;
      editor.innerHTML = renderArticleBody(source);
      initialHtml = editor.innerHTML;
      lastRange = null;
      for (const command of toggles) {
        tools.querySelector(`[data-command="${command}"]`).setAttribute("aria-pressed", "false");
      }
    },
    value() {
      if (editor.innerHTML === initialHtml) return original;
      if (!editor.innerText.trim() && !editor.querySelector("img")) return "";
      const body = encodeArticleBody(serializeEditor(editor));
      if (body.length > BODY_LIMIT) throw new Error("Nội dung bài viết quá dài.");
      return body;
    },
    setBusy(busy) {
      editor.contentEditable = String(!busy);
      for (const control of tools.querySelectorAll("button, select")) control.disabled = busy;
    }
  };
}
