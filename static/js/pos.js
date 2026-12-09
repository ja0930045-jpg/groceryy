document.addEventListener("DOMContentLoaded", () => {
  const root = document.querySelector(".pos-page-root");
  if (!root) return;

  const drawerOpen = Boolean(root.dataset.drawerId);
  const canApplyDiscounts = root.dataset.canDiscount === "1";
  const canChangePrice = root.dataset.canChangePrice === "1";
  const form = document.getElementById("scan-form");
  const barcodeInput = document.getElementById("barcode-input");
  const searchInput = document.getElementById("product-search-input");
  const searchResults = document.getElementById("product-search-results");
  const cartList = document.getElementById("cart-list");
  const cartEmpty = document.getElementById("cart-empty");
  const cart = new Map();
  const selectedKeys = new Set();
  const money = (value) => new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(Number(value)) ? Number(value) : 0);
  const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const quantityText = (value) => Number(value).toFixed(3).replace(/\.?0+$/, "");
  const csrfToken = document.querySelector('meta[name="csrf-token"]').content;
  let transactionDiscount = null;
  let coupon = null;
  let searchTimer = null;
  let searchRequest = 0;
  let currentUnknownBarcode = "";
  let discountTarget = null;
  let cameraControls = null;
  let cameraRequest = 0;
  let cameraRun = 0;
  const barcodeQueue = [];
  let processingBarcodes = false;
  let saleInProgress = false;
  let requestToken = newRequestToken();

  function newRequestToken() {
    return window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
  }

  function showMessage(text, isError = false) {
    const message = document.getElementById("pos-message");
    message.textContent = text;
    message.className = `pos-message${text ? (isError ? " error" : " success") : ""}`;
  }

  function showInlineMessage(elementId, text, isError = false) {
    const element = document.getElementById(elementId);
    element.textContent = text;
    element.className = `inline-message${text ? (isError ? " error" : " success") : ""}`;
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.hidden = false;
    const focusable = modal.querySelector("input:not([disabled]), select:not([disabled]), button:not([disabled]), a[href]");
    if (focusable) window.setTimeout(() => focusable.focus(), 0);
  }

  function closeModal(id) {
    if (id === "camera-modal") stopCamera();
    const modal = document.getElementById(id);
    if (modal) modal.hidden = true;
    if (id === "manual-item-modal") focusBarcodeInput();
  }

  function focusBarcodeInput() {
    if (window.matchMedia("(min-width: 760px)").matches) {
      barcodeInput.focus({ preventScroll: true });
    }
  }

  document.querySelectorAll("[data-close-modal]").forEach((button) => {
    button.addEventListener("click", () => closeModal(button.dataset.closeModal));
  });
  document.querySelectorAll(".pos-modal").forEach((modal) => {
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeModal(modal.id);
    });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const open = document.querySelector(".pos-modal:not([hidden])");
    if (open) closeModal(open.id);
  });

  function linePrice(line) {
    return Number(line.unitPrice);
  }

  function lineGross(line) {
    return roundMoney(linePrice(line) * Number(line.quantity));
  }

  function calcDiscount(base, specification) {
    if (!specification || !Number.isFinite(Number(specification.value))) return 0;
    const value = Number(specification.value);
    const discount = specification.type === "percent" ? base * value / 100 : value;
    return Math.min(roundMoney(discount), base);
  }

  function cartTotals() {
    let subtotal = 0;
    let itemDiscounts = 0;
    for (const line of cart.values()) {
      const gross = lineGross(line);
      subtotal += gross;
      itemDiscounts += calcDiscount(gross, line.itemDiscount);
    }
    subtotal = roundMoney(subtotal);
    itemDiscounts = roundMoney(itemDiscounts);
    const transactionAmount = calcDiscount(
      Math.max(0, subtotal - itemDiscounts),
      transactionDiscount
    );
    const couponBase = Math.max(0, subtotal - itemDiscounts - transactionAmount);
    let couponAmount = 0;
    if (coupon && couponBase >= Number(coupon.min_purchase)) {
      couponAmount = calcDiscount(couponBase, {
        type: coupon.discount_type,
        value: coupon.discount_value,
      });
      if (coupon.max_discount !== null) {
        couponAmount = Math.min(couponAmount, Number(coupon.max_discount));
      }
    }
    const discounts = roundMoney(itemDiscounts + transactionAmount);
    const total = Math.max(0, roundMoney(subtotal - discounts - couponAmount));
    return { subtotal, itemDiscounts, transactionAmount, discounts, couponAmount, total };
  }

  function updateSummary() {
    const totals = cartTotals();
    const cashInput = document.getElementById("cash-received");
    const cash = cashInput.value.trim() ? Number(cashInput.value) : 0;
    const change = Number.isFinite(cash) ? Math.max(0, roundMoney(cash - totals.total)) : 0;
    document.getElementById("subtotal").textContent = money(totals.subtotal);
    document.getElementById("discount-total").textContent = `−${money(totals.discounts)}`;
    document.getElementById("coupon-total").textContent = `−${money(totals.couponAmount)}`;
    document.getElementById("total").textContent = money(totals.total);
    document.getElementById("change-due").textContent = money(change);

    const paymentMessage = document.getElementById("payment-message");
    if (!drawerOpen) {
      paymentMessage.textContent = "Open a cash drawer session before completing sales.";
      paymentMessage.className = "payment-message warning";
    } else if (cashInput.value && (!Number.isFinite(cash) || cash < 0)) {
      paymentMessage.textContent = "Enter a valid cash amount.";
      paymentMessage.className = "payment-message warning";
    } else if (cashInput.value && cash < totals.total) {
      paymentMessage.textContent = `Insufficient cash. ${money(totals.total - cash)} more is needed.`;
      paymentMessage.className = "payment-message warning";
    } else {
      paymentMessage.textContent = "";
      paymentMessage.className = "payment-message";
    }
    document.getElementById("complete-sale").disabled =
      saleInProgress || !drawerOpen || cart.size === 0 || !cashInput.value ||
      !Number.isFinite(cash) || cash < totals.total;
  }

  function renderCart() {
    cartList.replaceChildren();
    let quantityCount = 0;
    for (const [key, line] of cart) {
      quantityCount += Number(line.quantity);
      const row = document.createElement("article");
      row.className = "pos-cart-row";
      row.dataset.key = key;

      const selectLabel = document.createElement("div");
      selectLabel.className = "cart-select";
      if (canApplyDiscounts) {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = selectedKeys.has(key);
        checkbox.setAttribute("aria-label", `Select ${line.name} for product discount`);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) selectedKeys.add(key);
          else selectedKeys.delete(key);
        });
        selectLabel.append(checkbox);
      }

      const details = document.createElement("div");
      details.className = "pos-cart-product";
      const icon = document.createElement("span");
      icon.className = "cart-product-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = line.manual ? "＋" : "▣";
      const text = document.createElement("span");
      text.className = "cart-product-text";
      const name = document.createElement("strong");
      name.textContent = line.name;
      const code = document.createElement("small");
      code.textContent = line.manual
        ? `Manual item · ${line.unit}`
        : `${line.barcode || "No barcode"} · ${line.unit}`;
      text.append(name, code);
      details.append(icon, text);

      const quantityControls = document.createElement("div");
      quantityControls.className = "cart-quantity-controls";
      const quantity = document.createElement("input");
      quantity.className = "cart-quantity-input";
      quantity.type = "number";
      quantity.min = "0.001";
      quantity.step = "0.001";
      quantity.inputMode = "decimal";
      quantity.value = quantityText(line.quantity);
      quantity.setAttribute("aria-label", `Quantity of ${line.name}`);
      quantity.addEventListener("change", () => {
        const nextQuantity = Number(quantity.value);
        const available = line.manual ? Infinity : Number(line.stock);
        if (!Number.isFinite(nextQuantity) || nextQuantity < 0.001 || nextQuantity > available) {
          quantity.value = quantityText(line.quantity);
          showMessage(`Enter a quantity from 0.001 to ${quantityText(available)} ${line.unit}.`, true);
          return;
        }
        line.quantity = nextQuantity;
        renderCart();
      });
      const step = /Kilograms|Grams|Liters|Milliliters/i.test(line.unit) ? 0.001 : 1;
      const adjustQuantity = (delta) => {
        const nextQuantity = Number(line.quantity) + delta;
        if (nextQuantity < 0.001) {
          removeLine(key);
          return;
        }
        if (!line.manual && nextQuantity > Number(line.stock)) {
          showMessage(`Only ${quantityText(line.stock)} ${line.unit} of ${line.name} in stock.`, true);
          return;
        }
        line.quantity = Number(nextQuantity.toFixed(3));
        renderCart();
      };
      const decrease = document.createElement("button");
      decrease.type = "button";
      decrease.className = "quantity-step-button";
      decrease.textContent = "−";
      decrease.setAttribute("aria-label", `Decrease quantity of ${line.name}`);
      decrease.addEventListener("click", () => adjustQuantity(-step));
      const increase = document.createElement("button");
      increase.type = "button";
      increase.className = "quantity-step-button";
      increase.textContent = "+";
      increase.setAttribute("aria-label", `Increase quantity of ${line.name}`);
      increase.addEventListener("click", () => adjustQuantity(step));
      quantityControls.append(decrease, quantity, increase);

      const priceWrap = document.createElement(canChangePrice ? "label" : "div");
      priceWrap.className = "cart-price-wrap";
      if (canChangePrice) {
        const priceInput = document.createElement("input");
        priceInput.className = "cart-price-input";
        priceInput.type = "number";
        priceInput.min = "0";
        priceInput.step = "0.01";
        priceInput.inputMode = "decimal";
        priceInput.value = Number(line.unitPrice).toFixed(2);
        priceInput.setAttribute("aria-label", `Unit price for ${line.name}`);
        priceInput.addEventListener("change", () => {
          const nextPrice = Number(priceInput.value);
          if (!Number.isFinite(nextPrice) || nextPrice < 0) {
            priceInput.value = Number(line.unitPrice).toFixed(2);
            showMessage("Selling price must be a non-negative amount.", true);
            return;
          }
          line.unitPrice = roundMoney(nextPrice);
          renderCart();
        });
        priceWrap.append(priceInput);
      } else {
        priceWrap.textContent = money(line.unitPrice);
        priceWrap.setAttribute("aria-label", `Unit price for ${line.name}`);
      }

      const total = document.createElement("strong");
      total.className = "cart-line-total";
      total.textContent = money(lineGross(line) - calcDiscount(lineGross(line), line.itemDiscount));

      const actions = document.createElement("div");
      actions.className = "cart-row-actions";
      const infoButton = document.createElement("button");
      infoButton.className = "cart-action";
      infoButton.type = "button";
      infoButton.textContent = "Info";
      infoButton.setAttribute("aria-label", `View information for ${line.name}`);
      infoButton.addEventListener("click", () => showProductInfo(line));
      const removeButton = document.createElement("button");
      removeButton.className = "remove-cart-item";
      removeButton.type = "button";
      removeButton.textContent = "×";
      removeButton.setAttribute("aria-label", `Remove ${line.name}`);
      removeButton.addEventListener("click", () => removeLine(key));
      actions.append(infoButton);
      if (canApplyDiscounts) {
        const discountButton = document.createElement("button");
        discountButton.className = "cart-action";
        discountButton.type = "button";
        discountButton.textContent = line.itemDiscount ? "Edit discount" : "Discount";
        discountButton.addEventListener("click", () => openItemDiscount(key));
        actions.append(discountButton);
      }
      actions.append(removeButton);

      row.append(selectLabel, details, quantityControls, priceWrap, total, actions);
      cartList.append(row);
    }

    const hasItems = cart.size > 0;
    cartEmpty.hidden = hasItems;
    cartList.hidden = !hasItems;
    document.getElementById("cart-count").textContent = String(cart.size);
    document.getElementById("cart-quantity").textContent = quantityText(quantityCount);
    document.getElementById("clear-cart").disabled = !hasItems;
    if (coupon && cartTotals().couponAmount === 0) {
      showInlineMessage("coupon-message", "Cart changed; reapply the coupon to confirm it still qualifies.", true);
    }
    updateSummary();
  }

  function addProduct(product, quantity = 1) {
    const id = Number(product.id);
    const stock = Number(product.stock);
    if (!Number.isInteger(id) || id < 1 || !Number.isFinite(stock)) {
      showMessage("The selected product has invalid inventory details.", true);
      return false;
    }
    const key = `p:${id}`;
    const existing = cart.get(key);
    const nextQuantity = (existing ? Number(existing.quantity) : 0) + Number(quantity);
    if (stock <= 0 || nextQuantity > stock) {
      showMessage(`${product.name} has ${quantityText(stock)} ${product.unit} available.`, true);
      return false;
    }
    if (existing) {
      existing.quantity = nextQuantity;
    } else {
      cart.set(key, {
        key,
        id,
        name: product.name,
        barcode: product.barcode,
        category: product.category || "",
        description: product.description || "",
        unit: product.unit,
        stock,
        quantity: Number(quantity),
        unitPrice: Number(product.price),
        basePrice: Number(product.price),
        manual: false,
        itemDiscount: null,
      });
    }
    renderCart();
    showMessage(`${product.name} added to the cart.`);
    return true;
  }

  function addManualItem(item) {
    const key = `m:${newRequestToken()}`;
    cart.set(key, {
      key,
      name: item.name,
      barcode: null,
      category: item.category || "",
      description: item.description || "",
      unit: item.unit,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      basePrice: Number(item.unit_price),
      manual: true,
      itemDiscount: null,
    });
    renderCart();
    showMessage(`${item.name} added as a non-inventory item.`);
  }

  function removeLine(key) {
    const line = cart.get(key);
    if (!line) return;
    cart.delete(key);
    selectedKeys.delete(key);
    renderCart();
    showMessage(`${line.name} removed from the cart.`);
  }

  function clearCart() {
    if (!cart.size) return;
    if (!window.confirm("Clear all items and discounts from this cart?")) return;
    cart.clear();
    selectedKeys.clear();
    transactionDiscount = null;
    coupon = null;
    document.getElementById("coupon-code").value = "";
    document.getElementById("apply-coupon").textContent = "Apply";
    document.getElementById("cash-received").value = "";
    showInlineMessage("coupon-message", "");
    showInlineMessage("discount-message", "");
    renderCart();
    showMessage("Cart cleared.");
  }

  async function addBarcode(code) {
    const barcode = String(code || "").trim();
    if (!barcode) return null;
    try {
      const response = await fetch(`/api/products/barcode/${encodeURIComponent(barcode)}`);
      const result = await response.json();
      if (response.ok) {
        addProduct(result);
        return result;
      }
      if (response.status === 404) {
        currentUnknownBarcode = barcode;
        document.getElementById("unknown-barcode-text").textContent =
          `Barcode ${barcode} is not registered. Add a temporary item or register it in the product catalog.`;
        const registerLink = document.getElementById("unknown-register");
        if (registerLink) registerLink.href = `/products/new?barcode=${encodeURIComponent(barcode)}`;
        openModal("unknown-barcode-modal");
        showMessage(`Barcode ${barcode} is not in the product catalog.`, true);
        return null;
      }
      throw new Error(result.error || "Could not look up that barcode.");
    } catch (error) {
      showMessage(error.message || "Could not look up that barcode.", true);
      return null;
    }
  }

  async function processBarcodeQueue() {
    if (processingBarcodes) return;
    processingBarcodes = true;
    try {
      while (barcodeQueue.length) {
        const code = barcodeQueue.shift();
        const result = await addBarcode(code);
        if (!result && !document.getElementById("unknown-barcode-modal").hidden) {
          barcodeQueue.length = 0;
          stopCamera();
          setCameraStatus("Barcode not registered. Choose an option in the dialog.", true);
          break;
        }
        if (result && cameraControls) setCameraStatus(`${result.name} added. Scan another barcode.`);
      }
    } finally {
      processingBarcodes = false;
    }
  }

  function closeSearchResults() {
    searchResults.hidden = true;
    searchResults.replaceChildren();
    searchInput.setAttribute("aria-expanded", "false");
  }

  async function findProducts(term) {
    const requestId = ++searchRequest;
    try {
      const response = await fetch(`/api/products/search?q=${encodeURIComponent(term)}`);
      const products = await response.json();
      if (!response.ok) throw new Error(products.error || "Could not search products.");
      if (requestId !== searchRequest || searchInput.value.trim() !== term) return;
      searchResults.replaceChildren();
      if (!products.length) {
        const empty = document.createElement("p");
        empty.className = "product-search-empty";
        empty.textContent = "No active products match this search.";
        searchResults.append(empty);
      } else {
        products.forEach((product) => {
          const option = document.createElement("button");
          option.type = "button";
          option.className = "product-search-result";
          option.setAttribute("role", "option");
          const left = document.createElement("span");
          const name = document.createElement("strong");
          name.textContent = product.name;
          const meta = document.createElement("small");
          meta.textContent = `${quantityText(product.stock)} ${product.unit} available${product.barcode ? ` · ${product.barcode}` : " · no barcode"}`;
          left.append(name, meta);
          const price = document.createElement("strong");
          price.textContent = money(product.price);
          option.append(left, price);
          option.addEventListener("click", () => {
            addProduct(product);
            searchInput.value = "";
            closeSearchResults();
          });
          searchResults.append(option);
        });
      }
      searchResults.hidden = false;
      searchInput.setAttribute("aria-expanded", "true");
    } catch (error) {
      if (requestId === searchRequest) showMessage(error.message, true);
    }
  }

  function showProductInfo(line) {
    const content = document.getElementById("product-info-content");
    content.replaceChildren();
    const details = [
      ["Name", line.name],
      ["Type", line.manual ? "Temporary non-inventory item" : "Registered inventory product"],
      ["Barcode", line.barcode || "No barcode"],
      ["Category", line.category || "Not specified"],
      ["Unit", line.unit],
      ["Available stock", line.manual ? "Not tracked" : `${quantityText(line.stock)} ${line.unit}`],
      ["Unit price", money(line.unitPrice)],
      ["Description", line.description || "No description"],
    ];
    details.forEach(([label, value]) => {
      const row = document.createElement("div");
      row.className = "product-info-row";
      const title = document.createElement("span");
      title.textContent = label;
      const text = document.createElement("strong");
      text.textContent = value;
      row.append(title, text);
      content.append(row);
    });
    openModal("product-info-modal");
  }

  function openItemDiscount(key) {
    discountTarget = key;
    const line = cart.get(key);
    document.getElementById("modal-discount-type").value = line?.itemDiscount?.type || "percent";
    document.getElementById("modal-discount-value").value = line?.itemDiscount?.value || "";
    openModal("item-discount-modal");
  }

  async function validateCoupon() {
    const code = document.getElementById("coupon-code").value.trim();
    if (!code) {
      showInlineMessage("coupon-message", "Enter a coupon code.", true);
      return;
    }
    const totals = cartTotals();
    const eligibleAmount = Math.max(0, totals.subtotal - totals.itemDiscounts - totals.transactionAmount);
    try {
      const response = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken },
        body: JSON.stringify({ code, eligible_amount: eligibleAmount.toFixed(2) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Coupon could not be validated.");
      coupon = {
        code: result.code,
        discount_type: result.discount_type,
        discount_value: Number(result.discount_value),
        min_purchase: Number(result.min_purchase),
        max_discount: result.max_discount === null ? null : Number(result.max_discount),
      };
      document.getElementById("coupon-code").value = result.code;
      document.getElementById("apply-coupon").textContent = "Remove";
      showInlineMessage("coupon-message", result.message);
      renderCart();
    } catch (error) {
      coupon = null;
      document.getElementById("apply-coupon").textContent = "Apply";
      showInlineMessage("coupon-message", error.message, true);
      renderCart();
    }
  }

  function closeCamera() {
    cameraRequest += 1;
    stopCamera();
    document.getElementById("camera-modal").hidden = true;
    barcodeInput.focus();
  }

  function stopCamera() {
    cameraRun += 1;
    if (cameraControls) {
      cameraControls.stop();
      cameraControls = null;
    }
    document.getElementById("camera-video").srcObject = null;
    document.getElementById("stop-camera").disabled = true;
    document.getElementById("start-camera").disabled = false;
  }

  function setCameraStatus(text, isError = false) {
    const status = document.getElementById("camera-status");
    status.textContent = text;
    status.classList.toggle("error", isError);
  }

  async function startCamera(deviceId) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus("Camera access requires HTTPS, or localhost on this device.", true);
      return;
    }
    if (!window.CartwiseBarcodeCamera) {
      setCameraStatus("The barcode decoder did not load. Check your connection and refresh.", true);
      return;
    }
    stopCamera();
    const runId = cameraRun;
    document.getElementById("start-camera").disabled = true;
    setCameraStatus("Starting camera. Allow access if your browser asks.");
    try {
      const controls = await window.CartwiseBarcodeCamera.start(
        document.getElementById("camera-video"),
        deviceId,
        (barcode) => {
          if (runId !== cameraRun) return;
          barcodeQueue.push(barcode);
          setCameraStatus(`Barcode ${barcode} detected. Looking it up...`);
          processBarcodeQueue();
        },
        (error) => setCameraStatus(error.message || "The camera could not read this barcode.", true)
      );
      if (runId !== cameraRun) {
        controls.stop();
        return;
      }
      cameraControls = controls;
      document.getElementById("stop-camera").disabled = false;
      document.getElementById("start-camera").disabled = true;
      setCameraStatus("Camera running. Center the full barcode inside the frame.");
    } catch (error) {
      setCameraStatus(
        error.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in browser settings and retry."
          : error.name === "NotFoundError"
            ? "No usable camera was found on this device."
            : error.message || "Could not start the selected camera.",
        true
      );
      document.getElementById("start-camera").disabled = false;
    }
  }

  async function openCamera() {
    const modal = document.getElementById("camera-modal");
    modal.hidden = false;
    const requestId = ++cameraRequest;
    const picker = document.getElementById("camera-picker");
    picker.hidden = true;
    document.querySelector(".camera-picker-label").hidden = true;
    setCameraStatus("Choose Start camera to request access.");
    document.getElementById("start-camera").disabled = false;
    try {
      if (window.isSecureContext && navigator.mediaDevices?.getUserMedia &&
          window.CartwiseBarcodeCamera) {
        const cameras = await window.CartwiseBarcodeCamera.listCameras();
        if (requestId !== cameraRequest || modal.hidden) return;
        picker.replaceChildren();
        cameras.forEach((camera, index) => {
          const option = document.createElement("option");
          option.value = camera.deviceId;
          option.textContent = camera.label || `Camera ${index + 1}`;
          picker.append(option);
        });
        if (cameras.length > 1) {
          picker.hidden = false;
          document.querySelector(".camera-picker-label").hidden = false;
          const preferred = cameras.find((camera) => /back|rear|environment|world/i.test(camera.label))
            || cameras[0];
          picker.value = preferred.deviceId;
        }
        setCameraStatus("Camera available. Press Start camera to begin continuous scanning.");
      }
    } catch (error) {
      if (requestId === cameraRequest) {
        setCameraStatus(
          error.name === "NotAllowedError"
            ? "Camera permission was denied. You can still enter barcodes manually."
            : error.message || "Could not list cameras. You can still enter barcodes manually.",
          true
        );
      }
    }
  }

  async function submitSale() {
    if (saleInProgress || !cart.size) return;
    saleInProgress = true;
    const completeButton = document.getElementById("complete-sale");
    completeButton.textContent = "Saving cash sale...";
    updateSummary();
    const payload = {
      items: Array.from(cart.values(), (line) => {
        const item = {
          quantity: Number(line.quantity).toFixed(3),
          item_discount: line.itemDiscount,
        };
        if (line.manual) {
          item.manual = {
            name: line.name,
            category: line.category,
            description: line.description,
            unit: line.unit,
            unit_price: Number(line.unitPrice).toFixed(2),
          };
        } else {
          item.product_id = line.id;
          if (roundMoney(line.unitPrice) !== roundMoney(line.basePrice)) {
            item.unit_price = Number(line.unitPrice).toFixed(2);
          }
        }
        return item;
      }),
      transaction_discount: transactionDiscount,
      coupon_code: coupon?.code || "",
      cash_received: Number(document.getElementById("cash-received").value).toFixed(2),
      request_token: requestToken,
    };
    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "The cash sale could not be saved.");
      }
      document.getElementById("sale-complete-summary").textContent =
        `Transaction #${result.sale_id} · Total ${money(result.total)} · Change ${money(result.change_due)}.`;
      document.getElementById("receipt-link").href = result.receipt_url;
      cart.clear();
      selectedKeys.clear();
      transactionDiscount = null;
      coupon = null;
      requestToken = newRequestToken();
      document.getElementById("coupon-code").value = "";
      document.getElementById("cash-received").value = "";
      renderCart();
      showMessage(`Sale #${result.sale_id} saved successfully.`);
      openModal("sale-complete-modal");
    } catch (error) {
      showMessage(error.message || "The cash sale could not be saved.", true);
    } finally {
      saleInProgress = false;
      completeButton.innerHTML = "<span aria-hidden=\"true\">✓</span> Complete Cash Payment";
      updateSummary();
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = barcodeInput.value.trim();
    barcodeInput.value = "";
    await addBarcode(code);
  });
  document.getElementById("open-camera").addEventListener("click", openCamera);
  document.getElementById("start-camera").addEventListener("click", () => {
    startCamera(document.getElementById("camera-picker").value || undefined);
  });
  document.getElementById("stop-camera").addEventListener("click", () => {
    stopCamera();
    setCameraStatus("Camera stopped. Press Start camera to continue.");
  });
  document.getElementById("camera-picker").addEventListener("change", () => {
    if (cameraControls) startCamera(document.getElementById("camera-picker").value);
  });
  document.querySelector('[data-close-modal="camera-modal"]').addEventListener("click", closeCamera);
  window.addEventListener("pagehide", stopCamera);

  searchInput.addEventListener("input", () => {
    const term = searchInput.value.trim();
    window.clearTimeout(searchTimer);
    if (term.length < 2) {
      searchRequest += 1;
      closeSearchResults();
      return;
    }
    searchTimer = window.setTimeout(() => findProducts(term), 250);
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSearchResults();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".product-search")) closeSearchResults();
  });

  document.getElementById("clear-cart").addEventListener("click", clearCart);
  document.getElementById("cash-received").addEventListener("input", updateSummary);
  document.querySelectorAll("[data-cash-amount]").forEach((button) => {
    button.addEventListener("click", () => {
      document.getElementById("cash-received").value = Number(button.dataset.cashAmount).toFixed(2);
      updateSummary();
    });
  });
  document.getElementById("exact-cash").addEventListener("click", () => {
    document.getElementById("cash-received").value = cartTotals().total.toFixed(2);
    updateSummary();
  });
  document.getElementById("complete-sale").addEventListener("click", () => submitSale());
  document.getElementById("apply-discount").addEventListener("click", () => {
    if (!canApplyDiscounts) return;
    const type = document.getElementById("discount-type").value;
    const value = Number(document.getElementById("discount-value").value);
    if (!Number.isFinite(value) || value <= 0 || (type === "percent" && value > 100)) {
      showInlineMessage("discount-message", "Enter a valid discount greater than zero; percent cannot exceed 100%.", true);
      return;
    }
    const specification = { type, value: roundMoney(value) };
    const scope = document.getElementById("discount-scope").value;
    if (scope === "selected") {
      const selected = Array.from(selectedKeys).filter((key) => cart.has(key));
      if (!selected.length) {
        showInlineMessage("discount-message", "Select one or more cart items first.", true);
        return;
      }
      selected.forEach((key) => {
        cart.get(key).itemDiscount = specification;
      });
      showInlineMessage("discount-message", `Discount applied to ${selected.length} selected item${selected.length === 1 ? "" : "s"}.`);
    } else {
      transactionDiscount = specification;
      showInlineMessage("discount-message", "Transaction discount applied.");
    }
    renderCart();
  });
  document.getElementById("discount-type").addEventListener("change", (event) => {
    const presets = document.getElementById("discount-presets");
    const fixed = event.target.value === "fixed";
    presets.replaceChildren();
    (fixed ? [10, 20, 50] : [5, 10, 15, 20]).forEach((value) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.discountValue = String(value);
      button.textContent = fixed ? `₱${value}` : `${value}%`;
      presets.append(button);
    });
  });
  document.getElementById("discount-presets").addEventListener("click", (event) => {
    const button = event.target.closest("[data-discount-value]");
    if (button) document.getElementById("discount-value").value = button.dataset.discountValue;
  });
  document.getElementById("clear-discounts").addEventListener("click", () => {
    if (!canApplyDiscounts) return;
    transactionDiscount = null;
    for (const line of cart.values()) line.itemDiscount = null;
    showInlineMessage("discount-message", "Manual discounts cleared.");
    renderCart();
  });

  document.getElementById("apply-coupon").addEventListener("click", () => {
    if (coupon) {
      coupon = null;
      document.getElementById("coupon-code").value = "";
      document.getElementById("apply-coupon").textContent = "Apply";
      showInlineMessage("coupon-message", "Coupon removed.");
      renderCart();
      return;
    }
    validateCoupon();
  });

  document.getElementById("manual-item-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const quantity = Number(document.getElementById("manual-quantity").value);
    const price = Number(document.getElementById("manual-price").value);
    const name = document.getElementById("manual-name").value.trim();
    const unit = document.getElementById("manual-unit").value;
    const category = document.getElementById("manual-category").value.trim();
    const description = document.getElementById("manual-description").value.trim();
    if (!name || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0) {
      showMessage("Enter a product name, valid quantity, and non-negative price.", true);
      return;
    }
    const permanentFields = document.getElementById("permanent-product-fields");
    const savePermanent = permanentFields && !permanentFields.hidden;
    if (savePermanent) {
      const stock = Number(document.getElementById("manual-stock").value);
      const cost = Number(document.getElementById("manual-cost").value);
      const reorder = Number(document.getElementById("manual-reorder").value);
      if (!Number.isFinite(stock) || stock < quantity) {
        showMessage("Starting stock must cover the quantity in this sale.", true);
        return;
      }
      const submit = document.getElementById("manual-submit");
      submit.disabled = true;
      try {
        const response = await fetch("/api/products/manual", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken },
          body: JSON.stringify({
            name, category, description, unit, price, cost, stock, reorder_level: reorder,
            barcode: document.getElementById("manual-barcode").value.trim(),
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not register this product.");
        closeModal("manual-item-modal");
        addProduct(result, quantity);
        showMessage(`${result.name} saved to the catalog and added to this sale.`);
      } catch (error) {
        showMessage(error.message, true);
      } finally {
        submit.disabled = false;
      }
      return;
    }
    addManualItem({
      name,
      category,
      description,
      unit,
      quantity,
      unit_price: price,
    });
    closeModal("manual-item-modal");
  });

  const permanentFields = document.getElementById("permanent-product-fields");
  const toggleProductSave = document.getElementById("toggle-save-product");
  if (toggleProductSave && permanentFields) {
    toggleProductSave.addEventListener("click", () => {
      permanentFields.hidden = !permanentFields.hidden;
      document.getElementById("manual-submit").textContent =
        permanentFields.hidden ? "Add temporary item" : "Save product and add";
      toggleProductSave.textContent = permanentFields.hidden
        ? "Save this item in the permanent product catalog"
        : "Use as a temporary item instead";
    });
  }

  document.getElementById("open-manual-item").addEventListener("click", () => {
    document.getElementById("manual-item-form").reset();
    document.getElementById("manual-quantity").value = "1";
    if (permanentFields) {
      permanentFields.hidden = true;
      document.getElementById("manual-submit").textContent = "Add temporary item";
      toggleProductSave.textContent = "Save this item in the permanent product catalog";
    }
    if (currentUnknownBarcode) {
      document.getElementById("unknown-barcode-modal").hidden = true;
      currentUnknownBarcode = "";
    }
    openModal("manual-item-modal");
  });
  document.getElementById("unknown-manual").addEventListener("click", () => {
    document.getElementById("unknown-barcode-modal").hidden = true;
    document.getElementById("open-manual-item").click();
  });
  document.getElementById("open-weighed-item").addEventListener("click", () => {
    document.getElementById("weighed-item-form").reset();
    document.getElementById("weighed-total").textContent = money(0);
    openModal("weighed-item-modal");
  });

  function updateWeighedTotal() {
    const weight = Number(document.getElementById("weighed-quantity").value);
    const price = Number(document.getElementById("weighed-price").value);
    document.getElementById("weighed-total").textContent =
      money(Number.isFinite(weight * price) && weight >= 0 && price >= 0 ? roundMoney(weight * price) : 0);
  }
  document.getElementById("weighed-quantity").addEventListener("input", updateWeighedTotal);
  document.getElementById("weighed-price").addEventListener("input", updateWeighedTotal);
  document.getElementById("weighed-item-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = document.getElementById("weighed-name").value.trim();
    const quantity = Number(document.getElementById("weighed-quantity").value);
    const unit = document.getElementById("weighed-unit").value;
    const price = Number(document.getElementById("weighed-price").value);
    if (!name || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0) {
      showMessage("Enter a name, positive weight, and non-negative price.", true);
      return;
    }
    addManualItem({ name, quantity, unit, unit_price: price, description: "", category: "" });
    closeModal("weighed-item-modal");
  });

  document.getElementById("discount-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!canApplyDiscounts) return;
    if (!discountTarget || !cart.has(discountTarget)) return;
    const type = document.getElementById("modal-discount-type").value;
    const value = Number(document.getElementById("modal-discount-value").value);
    if (!Number.isFinite(value) || value <= 0 || (type === "percent" && value > 100)) {
      showMessage("Enter a valid product discount.", true);
      return;
    }
    cart.get(discountTarget).itemDiscount = { type, value: roundMoney(value) };
    discountTarget = null;
    closeModal("item-discount-modal");
    renderCart();
    showMessage("Product discount applied.");
  });

  document.getElementById("cash-received").addEventListener("input", updateSummary);
  renderCart();
  focusBarcodeInput();
});
