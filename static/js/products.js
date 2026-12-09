(() => {
  const catalog = document.getElementById("product-catalog");
  const status = document.getElementById("product-catalog-status");
  if (!catalog || !status) return;

  let latestRequest = 0;

  function showError(message) {
    status.textContent = message;
    status.hidden = false;
  }

  async function loadCatalog(url, updateHistory) {
    const requestId = ++latestRequest;
    catalog.setAttribute("aria-busy", "true");
    try {
      const response = await fetch(url, {
        headers: { "X-Requested-With": "XMLHttpRequest" },
      });
      if (new URL(response.url).pathname !== "/products") {
        window.location.assign(response.url);
        return;
      }
      if (!response.ok) {
        throw new Error(`The product list could not be updated (HTTP ${response.status}).`);
      }
      const html = await response.text();
      if (requestId !== latestRequest) return;
      catalog.innerHTML = html;
      status.hidden = true;
      if (updateHistory) {
        window.history.pushState({}, "", `${url.pathname}${url.search}`);
      }
    } catch (error) {
      if (requestId === latestRequest) {
        showError(error.message || "The product list could not be updated. Please try again.");
      }
    } finally {
      if (requestId === latestRequest) catalog.removeAttribute("aria-busy");
    }
  }

  function submitFilters(form) {
    const url = new URL(form.action, window.location.href);
    for (const [key, value] of new FormData(form).entries()) {
      if (String(value).trim()) url.searchParams.set(key, value);
    }
    url.searchParams.delete("page");
    loadCatalog(url, true);
  }

  catalog.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-catalog-form]");
    if (!form) return;
    event.preventDefault();
    submitFilters(form);
  });

  catalog.addEventListener("change", (event) => {
    if (!event.target.matches("[data-catalog-form] select")) return;
    submitFilters(event.target.form);
  });

  catalog.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-catalog-link]");
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    loadCatalog(new URL(link.href), true);
  });

  window.addEventListener("popstate", () => {
    loadCatalog(new URL(window.location.href), false);
  });
})();
