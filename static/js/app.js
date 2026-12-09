document.addEventListener("DOMContentLoaded", () => {
  const themeToggle = document.getElementById("theme-toggle");
  if (themeToggle) {
    const themeIcon = document.getElementById("theme-icon");
    const themeLabel = document.getElementById("theme-label");

    function updateThemeControl() {
      const isDark = document.documentElement.dataset.theme === "dark";
      const nextTheme = isDark ? "light" : "dark";
      themeToggle.setAttribute("aria-pressed", String(isDark));
      themeToggle.setAttribute("aria-label", `Switch to ${nextTheme} theme`);
      themeToggle.title = `Switch to ${nextTheme} theme`;
      themeIcon.textContent = isDark ? "☀" : "☾";
      themeLabel.textContent = isDark ? "Light" : "Dark";
    }

    updateThemeControl();
    themeToggle.addEventListener("click", () => {
      const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = nextTheme;
      try {
        localStorage.setItem("cartwise-theme", nextTheme);
      } catch (error) {
        if (error.name !== "SecurityError" && error.name !== "QuotaExceededError") throw error;
      }
      updateThemeControl();
    });
  }

  const loginThemeToggle = document.getElementById("login-theme-toggle");
  if (loginThemeToggle) {
    function updateLoginThemeControl() {
      const isDark = document.documentElement.dataset.theme === "dark";
      const nextTheme = isDark ? "light" : "dark";
      loginThemeToggle.setAttribute("aria-pressed", String(isDark));
      loginThemeToggle.setAttribute("aria-label", `Switch to ${nextTheme} theme`);
      loginThemeToggle.title = `Switch to ${nextTheme} theme`;
    }

    updateLoginThemeControl();
    loginThemeToggle.addEventListener("click", () => {
      const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = nextTheme;
      try {
        localStorage.setItem("cartwise-theme", nextTheme);
      } catch (error) {
        if (error.name !== "SecurityError" && error.name !== "QuotaExceededError") throw error;
      }
      updateLoginThemeControl();
    });
  }

  const passwordVisibility = document.getElementById("password-visibility");
  const loginPassword = document.getElementById("login-password");
  if (passwordVisibility && loginPassword) {
    passwordVisibility.addEventListener("click", () => {
      const isVisible = loginPassword.type === "text";
      loginPassword.type = isVisible ? "password" : "text";
      passwordVisibility.setAttribute("aria-pressed", String(!isVisible));
      passwordVisibility.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
    });
  }

  const loginHero = document.querySelector(".login-hero");
  const storeParallax = document.querySelector(".store-parallax");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(pointer: fine) and (min-width: 900px)").matches;
  if (loginHero && storeParallax && finePointer && !reducedMotion) {
    loginHero.addEventListener("pointermove", (event) => {
      const bounds = loginHero.getBoundingClientRect();
      const horizontal = (event.clientX - bounds.left) / bounds.width - 0.5;
      const vertical = (event.clientY - bounds.top) / bounds.height - 0.5;
      storeParallax.style.setProperty("--parallax-x", `${horizontal * 8}px`);
      storeParallax.style.setProperty("--parallax-y", `${vertical * 6}px`);
    });
    loginHero.addEventListener("pointerleave", () => {
      storeParallax.style.setProperty("--parallax-x", "0px");
      storeParallax.style.setProperty("--parallax-y", "0px");
    });
  }

  document.querySelectorAll("form[data-confirm]").forEach((form) => {
    form.addEventListener("submit", (event) => {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    });
  });

  document.querySelectorAll(".flash").forEach((flash) => {
    window.setTimeout(() => {
      flash.classList.add("flash-hidden");
      window.setTimeout(() => flash.remove(), 350);
    }, 5000);
  });
});
