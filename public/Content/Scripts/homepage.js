(() => {
  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function link(url, className) {
    const element = make(url ? "a" : "div", className);
    if (url) element.href = url;
    return element;
  }

  function image(src, alt, className) {
    const element = make("img", className);
    element.src = src;
    element.alt = alt;
    return element;
  }

  function slide(item) {
    const frame = make("div", "rel banner-item");
    const picture = link(item.link);
    if (item.link) {
      picture.setAttribute("u", "image");
      picture.append(image(item.image, item.title));
      frame.append(picture);
    } else {
      const photo = image(item.image, item.title);
      photo.setAttribute("u", "image");
      frame.append(photo);
    }
    const detail = make("div", "d");
    const description = make("div", "desc");
    if (item.description) description.append(make("p", "", item.description));
    detail.append(make("h2", "", item.title), description);
    frame.append(detail);
    return frame;
  }

  function project(item) {
    const card = make("div", "item-3 item-3-home");
    const inner = make("div", "inner-item-2");
    const itemLink = link(item.link, "project-home-item");
    const table = make("table");
    const cell = table.insertRow().insertCell();
    const hover = make("div", "hover");
    hover.append(make("div", "desc", item.description));
    if (item.link) hover.append(make("span", "more", "Xem dự án"));
    cell.append(make("div", "name", item.title), hover);
    itemLink.append(image(item.image, item.title), table);
    inner.append(itemLink);
    card.append(inner);
    return card;
  }

  function partner(item) {
    const itemLink = link(item.link, "item");
    if (item.link) {
      itemLink.target = "_blank";
      itemLink.rel = "noopener noreferrer";
    }
    itemLink.append(image(item.image, item.title, "img"));
    return itemLink;
  }

  function apply(settings) {
    if (!settings) return;
    if (settings.logo) {
      document.querySelector("#logo img").src = settings.logo;
      document.querySelector('link[rel="icon"]').href = settings.logo;
    }
    if (typeof settings.hotline === "string") {
      const hotline = document.querySelector("#headPage .hotline");
      hotline.hidden = !settings.hotline;
      hotline.textContent = settings.hotline ? "hotline: " + settings.hotline : "";
    }
    if (settings.slides) {
      document.querySelector('#slider2_container [u="slides"]').replaceChildren(...settings.slides.map(slide));
      document.querySelector("#slider2_container").hidden = !settings.slides.length;
    }
    if (settings.projects) {
      document.querySelector("#homeProjects").replaceChildren(...settings.projects.map(project));
      document.querySelector("#homeProjectHeading").hidden = !settings.projects.length;
    }
    if (settings.partners) {
      document.querySelector("#homePartners").hidden = !settings.partners.length;
      document.querySelector("#slideLogo").replaceChildren(...settings.partners.map(partner));
    }
    if (settings.footer) {
      const footer = document.querySelector("#homeFooter");
      footer.replaceChildren();
      if (settings.footer.company) footer.append(make("h1", "", settings.footer.company));
      for (const line of settings.footer.lines.split("\n")) {
        if (line.trim()) footer.append(make("p", "", line.trim()));
      }
    }
  }

  const documentReady = new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2300);
  const settings = fetch("/api/homepage", { signal: controller.signal })
    .then((response) => response.ok ? response.json() : null)
    .catch(() => null)
    .finally(() => clearTimeout(timer));

  window.sismaHomepageReady = Promise.all([documentReady, settings])
    .then(([, data]) => apply(data))
    .catch(() => {});
})();
