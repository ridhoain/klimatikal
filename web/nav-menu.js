  // Phone width: the logo toggles the site menu instead of going home.
  (function () {
    const brand = document.getElementById("brand");
    const logo = brand.querySelector(".logo");
    const nav = brand.querySelector(".site-nav");
    const phone = window.matchMedia("(max-width: 600px)");
    nav.id = "site-nav";
    const sync = () => {
      if (phone.matches) {
        logo.setAttribute("aria-expanded", brand.dataset.open === "true" ? "true" : "false");
        logo.setAttribute("aria-controls", "site-nav");
        logo.setAttribute("aria-label", "Klimatikal menu");
      } else {
        logo.removeAttribute("aria-expanded"); logo.removeAttribute("aria-controls");
        logo.setAttribute("aria-label", "Klimatikal home");
      }
    };
    logo.addEventListener("click", (e) => {
      if (!phone.matches) return;           // on wider screens it is the home link
      e.preventDefault();
      brand.dataset.open = brand.dataset.open === "true" ? "false" : "true";
      sync();
    });
    phone.addEventListener("change", sync);
    sync();
  })();
