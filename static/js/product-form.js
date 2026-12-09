document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("product-form");
  if (!form) return;

  const categorySelect = document.getElementById("product-category");
  const newCategoryWrap = document.getElementById("new-category-wrap");
  const newCategoryInput = document.getElementById("new-category");
  const barcodeInput = document.getElementById("product-barcode");
  const barcodeFeedback = document.getElementById("barcode-feedback");
  const sellingPrice = document.getElementById("selling-price");
  const unitCost = document.getElementById("unit-cost");
  const profitValue = document.getElementById("profit-value");
  const profitSelling = document.getElementById("profit-selling");
  const profitCost = document.getElementById("profit-cost");
  const saveButton = document.getElementById("save-product");
  const cameraModal = document.getElementById("product-camera-modal");
  const cameraVideo = document.getElementById("product-camera-video");
  const cameraStatus = document.getElementById("product-camera-status");
  const cameraPicker = document.getElementById("product-camera-picker");
  const cameraPickerLabel = document.querySelector(".product-camera-dialog .camera-picker-label");
  const startCameraButton = document.getElementById("start-product-camera");
  const stopCameraButton = document.getElementById("stop-product-camera");
  const helpModal = document.getElementById("product-help-modal");
  const helpTitle = document.getElementById("product-help-title");
  const helpContent = document.getElementById("product-help-content");
  const tourModal = document.getElementById("product-tour-modal");
  const tourProgress = document.getElementById("tour-progress");
  const tourDescription = document.getElementById("tour-description");
  const tourBack = document.getElementById("tour-back");
  const tourNext = document.getElementById("tour-next");
  const tourSkip = document.getElementById("tour-skip");
  const tourFinish = document.getElementById("tour-finish");
  let cameraSession = null;
  let cameraRunId = 0;
  let barcodeCheckId = 0;
  let tourStepIndex = 0;
  let isDirty = false;
  let isSubmitting = false;

  const helpTopics = {
    registration: {
      title: "Product registration guide",
      paragraphs: [
        "Add a clear product name, choose or create a category, and enter the selling price, cost, stock quantity, and stock unit.",
        "Barcode is optional. Products without one can still be found at checkout using product search.",
      ],
    },
    barcode: {
      title: "Barcode scanning guide",
      paragraphs: [
        "1. Select Scan and allow the browser to use a camera. On phones, use the rear camera and hold the full code steady in good light.",
        "2. A registered barcode looks up its product and fills this field. At checkout, scanning a registered barcode adds that product to the sale.",
        "3. If a barcode is not registered, add the product first. Duplicate barcodes are rejected with a clear message.",
        "4. To add a product without a barcode, leave this field empty. At checkout, search for it by name.",
      ],
    },
    prices: {
      title: "Understanding product prices",
      paragraphs: [
        "Selling price is what the customer pays for one selected unit. Unit cost is what your store paid for that same unit.",
        "Estimated profit is selling price minus unit cost. It is an estimate per unit before rent, wages, tax, and other expenses.",
      ],
    },
    stock: {
      title: "Understanding stock quantities",
      paragraphs: [
        "Choose a unit such as Pieces, Packs, Kilograms, or Liters, then enter stock using that unit. Decimal quantities are supported for weighed or measured goods.",
        "The reorder level uses the same unit. A low-stock alert appears when available stock reaches or falls below that amount.",
      ],
    },
  };

  const tutorialSteps = [
    { target: "name", text: "Start with the product name customers recognize. A clear name makes searching and checkout easier." },
    { target: "barcode", text: "Scan the printed barcode or type it manually. Barcode is optional; products without a barcode can be found by name at checkout." },
    { target: "selling-price", text: "Set the price customers pay. Use Philippine pesos; negative prices are not allowed." },
    { target: "unit-cost", text: "Enter what your store paid for one unit. Estimated profit updates automatically from price minus cost." },
    { target: "stock", text: "Enter how much is currently available, then choose the matching unit. Decimal amounts work for kg, g, L, and mL." },
    { target: "reorder", text: "Set the minimum quantity that should trigger a restock alert. Save the product, then use Checkout to scan or search it and complete a sale." },
  ];

  function formatPeso(value) {
    return new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  }

  function updateProfit() {
    const sellingRaw = sellingPrice.value.trim();
    const costRaw = unitCost.value.trim();
    const selling = Number(sellingRaw);
    const cost = Number(costRaw);
    const validSelling = sellingRaw !== "" && Number.isFinite(selling) && selling >= 0;
    const validCost = costRaw !== "" && Number.isFinite(cost) && cost >= 0;

    profitSelling.textContent = validSelling ? formatPeso(selling) : "—";
    profitCost.textContent = validCost ? formatPeso(cost) : "—";
    profitValue.classList.remove("loss");
    if (!validSelling || !validCost) {
      profitValue.textContent = "Enter both prices to calculate";
      return;
    }

    const profit = selling - cost;
    profitValue.textContent = `${formatPeso(profit)} per unit`;
    profitValue.classList.toggle("loss", profit < 0);
  }

  function toggleNewCategory() {
    const selected = categorySelect.value === categorySelect.dataset.newCategoryValue;
    newCategoryWrap.hidden = !selected;
    newCategoryInput.required = selected;
    if (!selected) newCategoryInput.setCustomValidity("");
  }

  async function checkBarcode(showAvailable = false) {
    const sequence = ++barcodeCheckId;
    const barcode = barcodeInput.value.trim();
    barcodeInput.setCustomValidity("");
    if (!barcode) {
      barcodeFeedback.textContent = "Use the code printed on the product. Leave blank if it has no barcode.";
      barcodeFeedback.className = "field-helper";
      return true;
    }

    barcodeFeedback.textContent = "Checking barcode…";
    barcodeFeedback.className = "field-helper";
    try {
      const params = new URLSearchParams({ barcode });
      if (form.dataset.productId) params.set("exclude_id", form.dataset.productId);
      const response = await fetch(`/api/products/barcode-check?${params}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not check this barcode.");
      if (sequence !== barcodeCheckId) return false;
      if (!result.available) {
        const owner = result.existing_name ? ` (currently used by ${result.existing_name})` : "";
        const text = `This barcode is already assigned${owner}.`;
        barcodeInput.setCustomValidity(text);
        barcodeFeedback.textContent = text;
        barcodeFeedback.className = "field-helper error";
        return false;
      }
      if (showAvailable) {
        barcodeFeedback.textContent = "Barcode is available.";
        barcodeFeedback.className = "field-helper success";
      } else {
        barcodeFeedback.textContent = "Use the code printed on the product. Leave blank if it has no barcode.";
        barcodeFeedback.className = "field-helper";
      }
      return true;
    } catch (error) {
      if (sequence === barcodeCheckId) {
        barcodeFeedback.textContent = error.message || "Could not check this barcode.";
        barcodeFeedback.className = "field-helper error";
      }
      return false;
    }
  }

  function setCameraStatus(text, isError = false) {
    cameraStatus.textContent = text;
    cameraStatus.classList.toggle("error", isError);
  }

  function stopProductCamera() {
    cameraRunId += 1;
    if (cameraSession) {
      cameraSession.stop();
      cameraSession = null;
    }
    stopCameraButton.disabled = true;
  }

  function closeProductCamera() {
    stopProductCamera();
    cameraModal.hidden = true;
    barcodeInput.focus();
  }

  async function startSelectedCamera(deviceId) {
    stopProductCamera();
    const runId = cameraRunId;
    startCameraButton.disabled = true;
    setCameraStatus("Starting camera…");
    try {
      const session = await window.CartwiseBarcodeCamera.start(
        cameraVideo,
        deviceId,
        async (barcode) => {
          if (runId !== cameraRunId) return;
          stopProductCamera();
          barcodeInput.value = barcode;
          barcodeInput.dispatchEvent(new Event("input", { bubbles: true }));
          setCameraStatus(`Barcode ${barcode} scanned. Checking for duplicates…`);
          await checkBarcode(true);
          if (!cameraModal.hidden) closeProductCamera();
        },
        (error) => setCameraStatus(error.message || "The camera could not read this barcode.", true)
      );
      if (runId !== cameraRunId) {
        session.stop();
      } else {
        cameraSession = session;
        stopCameraButton.disabled = false;
        setCameraStatus("Camera ready. Hold the full barcode steady inside the frame.");
      }
    } catch (error) {
      if (runId === cameraRunId) {
        stopProductCamera();
        setCameraStatus(error.message || "Could not start the selected camera.", true);
      }
    } finally {
      startCameraButton.disabled = Boolean(cameraSession);
    }
  }

  async function openProductCamera() {
    cameraModal.hidden = false;
    setCameraStatus("Requesting camera permission…");
    startCameraButton.disabled = true;
    if (!window.CartwiseBarcodeCamera) {
      setCameraStatus("The barcode decoder did not load. Check your internet connection and enter the barcode manually.", true);
      startCameraButton.disabled = false;
      return;
    }
    try {
      const cameras = await window.CartwiseBarcodeCamera.listCameras();
      if (cameraModal.hidden) return;
      cameraPicker.replaceChildren();
      cameras.forEach((camera, index) => {
        const option = document.createElement("option");
        option.value = camera.deviceId;
        option.textContent = camera.label || `Camera ${index + 1}`;
        cameraPicker.append(option);
      });
      cameraPicker.hidden = cameras.length < 2;
      cameraPickerLabel.hidden = cameras.length < 2;
      const preferred = cameras.find((camera) => /back|rear|environment|world/i.test(camera.label))
        || cameras[0];
      cameraPicker.value = preferred.deviceId;
      await startSelectedCamera(preferred.deviceId);
    } catch (error) {
      if (cameraModal.hidden) return;
      setCameraStatus(error.message || "Could not access a camera. Enter the barcode manually instead.", true);
      startCameraButton.disabled = false;
    }
  }

  function closeTooltips(except = null) {
    document.querySelectorAll(".info-button[aria-expanded='true']").forEach((button) => {
      if (button === except) return;
      button.setAttribute("aria-expanded", "false");
      button.nextElementSibling.hidden = true;
    });
  }

  function openHelp(topicKey) {
    const topic = helpTopics[topicKey];
    if (!topic) return;
    helpTitle.textContent = topic.title;
    helpContent.replaceChildren();
    topic.paragraphs.forEach((text) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = text;
      helpContent.append(paragraph);
    });
    helpModal.hidden = false;
    helpModal.querySelector("[data-close-help]").focus();
  }

  function clearTourHighlight() {
    document.querySelectorAll(".tour-highlight").forEach((element) => element.classList.remove("tour-highlight"));
  }

  function renderTourStep() {
    const step = tutorialSteps[tourStepIndex];
    clearTourHighlight();
    const target = document.querySelector(`[data-tour="${step.target}"]`);
    if (target) {
      target.classList.add("tour-highlight");
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    tourProgress.textContent = `STEP ${tourStepIndex + 1} OF ${tutorialSteps.length}`;
    tourDescription.textContent = step.text;
    tourBack.disabled = tourStepIndex === 0;
    tourNext.hidden = tourStepIndex === tutorialSteps.length - 1;
    tourFinish.hidden = tourStepIndex !== tutorialSteps.length - 1;
  }

  function startTutorial() {
    document.querySelectorAll(".help-menu[open]").forEach((menu) => { menu.open = false; });
    tourStepIndex = 0;
    tourModal.hidden = false;
    renderTourStep();
    tourNext.focus();
  }

  function closeTutorial() {
    clearTourHighlight();
    tourModal.hidden = true;
  }

  categorySelect.addEventListener("change", toggleNewCategory);
  newCategoryInput.addEventListener("input", () => newCategoryInput.setCustomValidity(""));
  toggleNewCategory();

  [sellingPrice, unitCost].forEach((field) => field.addEventListener("input", updateProfit));
  updateProfit();

  barcodeInput.addEventListener("input", () => {
    isDirty = true;
    barcodeInput.setCustomValidity("");
    if (barcodeInput.value.trim()) {
      window.clearTimeout(barcodeInput.checkTimer);
      barcodeInput.checkTimer = window.setTimeout(() => checkBarcode(), 400);
    } else {
      checkBarcode();
    }
  });
  barcodeInput.addEventListener("blur", () => checkBarcode(true));

  document.querySelectorAll(".info-button").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = button.getAttribute("aria-expanded") !== "true";
      closeTooltips(button);
      button.setAttribute("aria-expanded", String(willOpen));
      button.nextElementSibling.hidden = !willOpen;
    });
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".info-wrap")) closeTooltips();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeTooltips();
      if (!cameraModal.hidden) closeProductCamera();
      if (!helpModal.hidden) helpModal.hidden = true;
      if (!tourModal.hidden) closeTutorial();
    }
  });

  document.querySelectorAll("[data-help-topic]").forEach((button) => {
    button.addEventListener("click", () => {
      openHelp(button.dataset.helpTopic);
      const menu = button.closest(".help-menu");
      if (menu) menu.open = false;
    });
  });
  document.querySelectorAll("[data-start-tutorial]").forEach((button) => {
    button.addEventListener("click", startTutorial);
  });
  document.getElementById("close-product-help").addEventListener("click", () => { helpModal.hidden = true; });
  helpModal.querySelector("[data-close-help]").addEventListener("click", () => { helpModal.hidden = true; });
  helpModal.addEventListener("click", (event) => {
    if (event.target === helpModal) helpModal.hidden = true;
  });

  tourBack.addEventListener("click", () => {
    if (tourStepIndex > 0) {
      tourStepIndex -= 1;
      renderTourStep();
    }
  });
  tourNext.addEventListener("click", () => {
    if (tourStepIndex < tutorialSteps.length - 1) {
      tourStepIndex += 1;
      renderTourStep();
    }
  });
  tourSkip.addEventListener("click", closeTutorial);
  tourFinish.addEventListener("click", closeTutorial);
  document.getElementById("close-product-tour").addEventListener("click", closeTutorial);
  tourModal.addEventListener("click", (event) => {
    if (event.target === tourModal) closeTutorial();
  });

  document.getElementById("scan-product-barcode").addEventListener("click", openProductCamera);
  document.getElementById("close-product-camera").addEventListener("click", closeProductCamera);
  startCameraButton.addEventListener("click", () => {
    if (window.CartwiseBarcodeCamera) startSelectedCamera(cameraPicker.value);
    else openProductCamera();
  });
  stopCameraButton.addEventListener("click", () => {
    stopProductCamera();
    setCameraStatus("Camera stopped. Choose Start camera to continue.");
    startCameraButton.disabled = false;
  });
  cameraPicker.addEventListener("change", () => startSelectedCamera(cameraPicker.value));
  cameraModal.addEventListener("click", (event) => {
    if (event.target === cameraModal) closeProductCamera();
  });
  window.addEventListener("pagehide", stopProductCamera);

  form.addEventListener("input", () => { isDirty = true; });
  form.addEventListener("change", () => { isDirty = true; });
  document.getElementById("cancel-product").addEventListener("click", (event) => {
    if (!isDirty) return;
    if (!window.confirm("Discard your unsaved product changes?")) event.preventDefault();
    else isDirty = false;
  });
  window.addEventListener("beforeunload", (event) => {
    if (isDirty && !isSubmitting) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!form.reportValidity()) return;
    if (categorySelect.value === categorySelect.dataset.newCategoryValue && !newCategoryInput.value.trim()) {
      newCategoryInput.setCustomValidity("Enter a name for the new category.");
      newCategoryInput.reportValidity();
      return;
    }
    newCategoryInput.setCustomValidity("");
    const barcodeAvailable = await checkBarcode(true);
    if (!barcodeAvailable) {
      barcodeInput.reportValidity();
      return;
    }
    isSubmitting = true;
    saveButton.disabled = true;
    saveButton.textContent = "Saving…";
    form.submit();
  });
});
