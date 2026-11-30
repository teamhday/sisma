$(function () {
    AddClassSelectToLink();
    $("#menuProject a").click(function () {
        var data = $(this).attr("data");
        var objData = $("#" + data);
        var pos = getRealPosition($("#" + data));
        var body = $("html, body");
        body.stop().animate({ scrollTop: pos.y }, 500, 'swing');
    })
})


$(window).load(function () {
    $(".project-home-item").each(function (i, e) {
        $("table", e).css("height", $(e).height());
    })
})

;(() => {
    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function linked(url, className, text) {
        const node = element(url ? "a" : "div", className, text);
        if (url) node.href = url;
        return node;
    }

    function picture(src, alt, className) {
        const image = element("img", className);
        image.src = src;
        image.alt = alt;
        image.loading = "lazy";
        return image;
    }

    function partnerLogo(item) {
        const link = linked(item.link, "item");
        if (item.link) {
            link.target = "_blank";
            link.rel = "noopener noreferrer";
        }
        link.append(picture(item.image, item.title, "img"));
        return link;
    }

    function listCard(item, partner) {
        const cell = element("div", "item-3");
        const inner = element("div", "inner-item");
        const card = element("div", partner ? "partner-item" : "intro-home");
        const title = linked(item.link, "name", item.title);
        const description = element("div", "desc sub-4-row", item.description);
        if (partner) {
            const wrap = element("div", "wrapimg");
            const imgLink = linked(item.link, "img site-partner-image");
            imgLink.append(picture(item.image, item.title));
            wrap.append(imgLink);
            card.append(wrap, title, description);
        } else {
            const box = element("div", "img");
            if (item.image) {
                const imgLink = linked(item.link);
                imgLink.append(picture(item.image, item.title));
                box.append(imgLink);
            }
            box.append(description);
            card.append(title, box);
        }
        inner.append(card);
        cell.append(inner);
        return cell;
    }

    function applyPartners(items, slug) {
        const carousel = document.getElementById("slideLogo");
        if (carousel) {
            carousel.replaceChildren(...items.map(partnerLogo));
            if (!items.length) carousel.parentElement.hidden = true;
        }
        if (slug === "doi-tac") {
            const listing = document.querySelector(".datalist-content");
            if (listing) listing.replaceChildren(...items.map((item) => listCard(item, true)));
        }
    }

    function applyPage(page) {
        if (!page) return;
        const heading = document.querySelector(".title-center, .title-page");
        if (heading && page.title) {
            heading.textContent = page.title;
            document.title = page.title + " | SISMA";
        }
        if (typeof page.bodyHtml === "string") {
            let body = page.bodyId ? document.getElementById(page.bodyId) : null;
            if (!body && heading) {
                body = element("div");
                heading.after(body);
            }
            if (body) {
                body.classList.add("site-cms-body");
                // The API renders only the CMS formatter's allowed tags and attributes.
                body.innerHTML = page.bodyHtml;
            }
        }
        if (page.cards) {
            const listing = document.querySelector(".datalist-content");
            if (listing) listing.replaceChildren(...page.cards.map((item) => listCard(item, false)));
        }
    }

    const slug = location.pathname.replace(/^\//, "").replace(/\/$/, "").replace(/\.html$/i, "");
    const endpoint = new URL("/api/site-content", location.origin);
    if (slug && !slug.includes("/")) endpoint.searchParams.set("slug", slug);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2300);
    const content = fetch(endpoint, { signal: controller.signal })
        .then((response) => response.ok ? response.json() : null)
        .catch(() => null)
        .finally(() => clearTimeout(timeout));
    const ready = document.readyState === "loading"
        ? new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }))
        : Promise.resolve();
    window.sismaSiteContentReady = Promise.all([content, ready]).then(([data]) => {
        if (data) {
            if (Array.isArray(data.partners)) applyPartners(data.partners, slug);
            applyPage(data.page);
        }
    }).catch(() => {});
})();
