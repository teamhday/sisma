(() => {
  const grid = document.querySelector("[data-related-cards]");
  const heading = document.querySelector("[data-related-heading]");
  if (!grid || !heading) return;

  const dateFormat = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Asia/Bangkok"
  });

  function element(tag, className, parent) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (parent) parent.append(node);
    return node;
  }

  function newsCard(article) {
    const card = element("div", "item-3");
    const inner = element("div", "inner-item", card);
    const content = element("div", "intro-home", inner);
    const title = element("a", "name", content);
    title.href = article.href;
    title.textContent = article.title;

    const details = element("div", "img", content);
    const cover = element("a", article.cover_image ? "" : "news-cover-placeholder", details);
    cover.setAttribute("aria-label", article.title);
    cover.href = article.href;
    const image = element("img", "", cover);
    image.alt = "";
    image.loading = "lazy";
    image.src = article.cover_image || "/Content/Images/home/logo.png";

    const date = element("div", "date", details);
    if (article.published_at) {
      const time = element("time", "", date);
      time.dateTime = article.published_at;
      time.textContent = dateFormat.format(new Date(article.published_at));
    }
    return card;
  }

  const endpoint = new URL("/api/related", location.origin);
  endpoint.searchParams.set("path", location.pathname);
  fetch(endpoint).then((response) => response.ok ? response.json() : []).then((articles) => {
    if (!articles.length) return;
    grid.replaceChildren(...articles.map(newsCard));
    heading.hidden = false;
  }).catch(() => {
    // Keep the link to the full news list available if recommendations fail.
  });
})();
