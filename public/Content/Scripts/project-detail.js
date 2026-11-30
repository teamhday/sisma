(() => {
  const project = document.querySelector(".managed-project");
  const dialog = document.querySelector("#projectLightbox");
  if (!project || !dialog) return;

  project.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-plan-src]");
    if (choice) {
      const group = choice.closest(".project-plan-group");
      const link = group.querySelector(".project-zoom");
      const image = link.querySelector("img");
      group.querySelectorAll("[data-plan-src]").forEach((button) =>
        button.setAttribute("aria-pressed", String(button === choice)));
      const name = choice.textContent;
      link.href = image.src = choice.dataset.planSrc;
      image.alt = group.querySelector("figcaption").textContent = name;
      return;
    }
    const link = event.target.closest("a.project-zoom");
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const image = dialog.querySelector("img");
    image.src = link.href;
    image.alt = link.querySelector("img").alt;
    dialog.showModal();
  });
})();
