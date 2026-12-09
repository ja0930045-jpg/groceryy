(() => {
  document.querySelectorAll("input[data-preview-target]").forEach((input) => {
    const target = document.getElementById(input.dataset.previewTarget);
    if (!target) return;
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file || !/^image\/(png|jpeg)$/.test(file.type) || file.size > 4 * 1024 * 1024) return;
      const reader = new FileReader();
      reader.addEventListener("load", () => { target.innerHTML = `<img src="${reader.result}" alt="Preview">`; });
      reader.readAsDataURL(file);
    });
  });
})();
