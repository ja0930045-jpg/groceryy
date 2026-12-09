document.addEventListener("DOMContentLoaded", () => {
  const appShell = document.querySelector(".app-shell");
  if (!appShell) return;

  const contextualHelp = {
    nav_overview: ["Overview", "View a quick summary of today’s sales, active products, stock value, restocking alerts, and recent product movement."],
    nav_checkout: ["Checkout", "Build a customer’s cart, apply allowed discounts or coupons, take physical Philippine Peso cash, and save the sale."],
    nav_products: ["Products", "Manage the product catalog, including names, barcodes, categories, prices, costs, and stock units."],
    nav_inventory: ["Inventory", "Check available quantities and find products at or below their reorder levels so you know what may need restocking."],
    nav_sales: ["Sales & history", "Search completed transactions by details or date, then open a receipt to review or print it."],
    nav_settings: ["Settings", "Owners can update the store name and address shown on receipts, and manage the staff accounts assigned to this store."],
    reports: ["Sales reports", "Choose a date range to review completed cash sales, transaction totals, discounts, and top-selling products."],
    drawer_open: ["Open drawer session", "Start a drawer session before selling. Count the cash already in the till, enter that opening balance, then choose Open drawer session. This starting float is not a sale. Close the session when finished by counting the till and entering the actual cash."],
    opening_balance: ["Opening cash balance", "Enter the physical float in the till before sales begin. For example, if the drawer starts with ₱2,000, enter 2000.00. The system uses it when calculating expected cash at closing."],
    drawer_session: ["Cash drawer session", "A session keeps one period of drawer activity together: its opening cash, cash sales, refunds or adjustments, and closing count. Cartwise requires an open session before a cash sale can be completed."],
    close_drawer: ["Close and reconcile drawer", "At the end of the session, count the physical cash and enter that total. Cartwise compares it with expected cash and records the difference."],
    barcode_input: ["Barcode input", "Scan a registered product with a USB barcode scanner, or type the barcode here and choose Add. A match is placed in the cart; scanning alone does not deduct stock. Tracked inventory changes only after the cash sale is successfully saved."],
    camera_scan: ["Scan with camera", "Choose Start camera, allow browser camera access, and hold the full barcode steady inside the frame in good light. If it will not scan, clean the lens, move closer or farther until the code is sharp, and check camera permission. You can always type the code instead. Camera access needs HTTPS or localhost."],
    barcode_add: ["Add barcode", "Look up the entered barcode in your registered products and add the matching product to this cart. If no product is registered for that code, Cartwise offers a temporary manual item or product registration."],
    product_search: ["Find a registered product", "Search the catalog by product name or category. Choose a result to add one available unit to this cart. The product’s stock and price come from its saved catalog record."],
    manual_item: ["Add Item (No Barcode)", "Use this for an item without a barcode. Enter its name, selling price, and quantity, then add it to the cart. For example: Plastic bag – ₱2.00."],
    manual_temporary: ["Temporary or permanent item", "A temporary item belongs only to this sale and does not change inventory. Owners and Staff can choose to save it to the product catalog with starting stock."],
    weighed_item: ["Weighed item", "For goods sold by weight, enter the quantity, choose kilograms or grams, and enter the price per same selected unit. Cartwise multiplies quantity by price. Example: 0.5 kg × ₱120/kg = ₱60."],
    current_cart: ["Current cart", "Review the products the customer plans to buy. You can change quantities, remove a line, and review product details. Registered stock is checked against availability."],
    clear_cart: ["Clear cart", "Remove every item, manual discount, and coupon from this current cart. Cartwise asks you to confirm first. This does not undo a completed sale."],
    apply_scope: ["Apply to", "Choose Whole transaction to discount the eligible cart total, or Selected cart items to discount only lines whose checkboxes are selected."],
    discount_type: ["Discount type", "Percentage reduces the eligible amount by a share, such as 10%. Fixed amount subtracts a specific peso amount, such as ₱10. A discount cannot reduce its eligible amount below zero."],
    discount_value: ["Custom discount", "Enter a percentage or peso amount according to the selected discount type. The value must be greater than zero, and a percentage cannot exceed 100%."],
    discount_presets: ["Quick discount buttons", "Choose 5%, 10%, 15%, or 20% to fill in that percentage. Then choose Apply to use it."],
    apply_discount: ["Apply discount", "Apply the chosen discount to the transaction or selected cart lines. Check the displayed total afterward."],
    clear_discounts: ["Clear manual discounts", "Remove manually applied discounts from cart lines and the whole transaction. Coupon discounts are separate and must be removed from the coupon field."],
    coupon_code: ["Coupon code", "Enter the promotional code given by the customer. Cartwise checks the code against its saved rules and the current eligible cart amount."],
    apply_coupon: ["Apply coupon", "Check and apply the entered coupon. A code can be rejected if it is inactive, expired, used up, below its minimum purchase, or over its usage limit. Some coupons also cap the maximum discount. When applied, this button changes to Remove."],
    coupon_errors: ["Coupon messages", "Invalid or inactive means the code is not available. Expired means its end date has passed. Maximum uses reached means it has already been used as often as allowed. Minimum purchase not met means the eligible cart amount is too low. Review the message, correct the cart or code, and try again."],
    summary_subtotal: ["Subtotal", "The total for all cart items before manual discounts and coupon savings."],
    summary_discounts: ["Discounts", "The total deducted by manual item and transaction discounts. Coupon savings appear separately."],
    summary_coupon: ["Coupon", "The amount taken off by the currently accepted coupon, after its rules and any maximum discount are checked."],
    summary_due: ["Amount due", "The final peso amount after manual discounts and any accepted coupon. This is the minimum cash the customer must hand over."],
    cash_received: ["Cash received", "Enter the physical Philippine Peso cash handed to you. You can also use a quick amount or Exact. The sale cannot be completed unless the amount covers the amount due."],
    quick_cash: ["Quick cash amounts", "Tap a preset to enter ₱100, ₱200, ₱500, or ₱1,000 as the cash received. Exact enters the amount due. You can still edit the amount."],
    change_due: ["Change to give", "Cartwise subtracts Amount due from Cash received and shows the cash to return. Example: ₱200 received − ₱150 due = ₱50 change."],
    complete_payment: ["Complete Cash Payment", "After confirming the amount and change, complete the physical-cash purchase. Cartwise saves the sale, updates tracked product inventory, and provides a receipt. No card, wallet, QR, or online payments are supported."],
    camera_permission: ["Camera access", "Camera scanning depends on the device, browser permission, and a secure page (HTTPS or localhost). If the camera is unavailable, the barcode field and USB scanner remain usable."],
    drawer_opening_metric: ["Opening cash", "The float counted when this drawer session started. It is the starting point for the expected cash calculation, not money from a sale."],
    drawer_sales_metric: ["Cash sales", "The total physical-cash sales successfully recorded in this open drawer session."],
    drawer_refunds_metric: ["Cash refunds", "Authorized cash returned to customers and recorded for this drawer. A refund lowers expected drawer cash; recording one here does not change product inventory."],
    drawer_expected_metric: ["Expected drawer", "The cash Cartwise expects to be in the till: opening cash plus recorded cash sales and cash-in adjustments, minus refunds and cash-out adjustments."],
    drawer_actual: ["Actual cash counted", "Count the physical notes and coins in the drawer at closing, then enter the total. Cartwise compares it with expected drawer cash."],
    drawer_difference: ["Cash discrepancy", "This is Actual cash counted minus Expected drawer cash. A negative amount means the till is short; a positive amount means it contains more than expected. Check the count and recorded cash activity."],
    drawer_adjustment_type: ["Cash activity type", "Choose Cash refund for an authorized customer refund, or Cash adjustment to record another reason cash entered or left the till. Refunds must be cash out."],
    drawer_direction: ["Cash direction", "Cash in increases the expected drawer total; Cash out reduces it. Refunds must be Cash out. Record adjustments only with a clear business reason."],
    drawer_amount: ["Cash activity amount", "Enter the positive peso amount that moved. Choose the direction separately. For example, a ₱50 cash-out adjustment reduces expected drawer cash by ₱50."],
    drawer_sale_id: ["Related transaction ID", "Optionally enter the sale number connected to this cash activity. For refunds, this lets Cartwise check that the refund does not exceed the remaining transaction amount."],
    drawer_reason: ["Reason", "Write a short note explaining why cash moved, such as “Customer refund” or “Change fund added.” This note is kept with the drawer activity record."],
    manual_name: ["Item name", "Enter a short name that helps you and the customer recognize this item, such as Plastic bag or Extra sauce."],
    manual_price: ["Selling price per unit", "Enter what the customer pays for one selected unit of this item. Cartwise uses this price to calculate the cart line total."],
    manual_quantity: ["Item quantity", "Enter how many units the customer is buying. Decimal amounts are accepted for measured goods."],
    manual_unit: ["Item unit", "Choose how this item is counted, such as Pieces or Kilograms. The chosen unit appears on this sale."],
    manual_category: ["Item category", "Optionally label the item, for example Packaging. This helps identify the item in the cart."],
    manual_description: ["Item description", "Add an optional short note for this sale, such as size or flavor. It does not create a separate product record."],
    manual_save_permanent: ["Save to product catalog", "Save this item as a permanent product with its own price, unit, barcode if available, and starting stock. If you leave it temporary, it exists only in this sale."],
    manual_unit_cost: ["Unit cost", "Enter what the store paid for one unit of this new catalog product. This is saved with the product and is not charged to the customer."],
    manual_starting_stock: ["Starting stock", "Enter the quantity available when this product is added to the catalog. It must cover the quantity being sold now."],
    manual_reorder: ["Reorder level", "Set the minimum quantity that should trigger a low-stock alert. Use the same unit as the product stock."],
    manual_barcode: ["Barcode", "Enter a barcode if this product has one. Leave it empty for a product without a barcode."],
    weighed_name: ["Product name", "Enter the name the customer recognizes, such as Apples or Tomatoes."],
    weighed_quantity: ["Weight", "Enter the amount being sold, such as 0.5. Choose the matching unit next."],
    weighed_unit: ["Weight unit", "Choose kilograms or grams. Enter the price per this same selected unit so the total is calculated consistently."],
    weighed_price: ["Price per selected unit", "Enter the price for one kilogram or one gram, matching the unit you selected. The line total updates as you enter the amount and price."],
    product_search_catalog: ["Search products", "Search product names, barcodes, or categories to narrow the catalog. Inventory view keeps the low-stock filter when you search."],
    product_add: ["Add product", "Create a product record with its name, price, stock quantity, and unit. Add a barcode when it has one; it is optional."],
    product_scan: ["Scan product barcode", "Use a camera on this device to read the product’s printed barcode into the form. If camera access or barcode decoding is unavailable, type the barcode or leave it blank."],
    product_save: ["Save product", "Check the required product details and save them to the catalog. Saved product stock and barcode can then be used by checkout and inventory."],
    product_cancel: ["Cancel product entry", "Return to the product list. If you have unsaved changes, Cartwise asks before discarding them."],
    product_stock: ["Stock status", "In stock means current quantity is above the reorder level. Restock means it is at or below that level and may need attention."],
    product_archive: ["Archive product", "Hide this product from new checkout searches while keeping its details in past sales. Archiving does not erase historical transactions."],
    dashboard_sales: ["Sales today", "Cash totals and transaction counts for completed sales recorded today."],
    dashboard_stock: ["Stock value", "An estimate based on each product’s unit cost multiplied by its current stock."],
    dashboard_best_sellers: ["Best sellers", "Products ranked by units sold during the last 30 days. Quantities are shown with their own units."],
    dashboard_quiet_movers: ["Quiet movers", "Products with the fewest units sold in the last 30 days. A low number is a prompt to review, not proof that the product is a problem."],
    sales_filter: ["Search transactions", "Search completed sales by transaction ID, store account, or item. Use From and To to narrow the dates, then choose Search."],
    sales_dates: ["Transaction date range", "Choose a From and To date to limit completed transactions. Leave either date blank when you do not need that end of the range."],
    product_actions: ["Product actions", "Edit a product or archive it. Archiving hides it from new checkout searches but preserves its past sales."],
    sales_receipt: ["Receipt", "Open the saved transaction receipt to review its items, totals, cash received, and change, or print a copy."],
    report_dates: ["Report dates", "Choose a start and end date, then Apply dates to summarize completed cash sales for that period."],
    coupon_admin_code: ["Coupon code", "Create a short code customers can enter at checkout. Codes must be unique; share the exact code with customers."],
    coupon_admin_rules: ["Coupon rules", "Set whether the coupon is a percentage or fixed-peso saving, its minimum purchase, optional maximum discount, maximum number of uses, and optional expiry."],
    coupon_admin_type: ["Coupon discount type", "Choose Percentage to take off a share of the eligible total, or Fixed amount to subtract a set peso amount."],
    coupon_admin_value: ["Coupon discount value", "Enter a positive percentage or peso amount according to the selected discount type. Percentage discounts cannot exceed 100%."],
    coupon_admin_minimum: ["Minimum purchase", "Set the eligible cart amount that must be reached before this coupon can be used. Enter 0 if there is no minimum."],
    coupon_admin_maximum: ["Maximum discount", "Optionally cap the peso savings for a coupon. Leave this blank when no maximum is needed."],
    coupon_admin_uses: ["Maximum uses", "Set how many times the coupon can be successfully used. After it reaches this limit, checkout will reject it."],
    coupon_admin_expiry: ["Expiry date", "Optionally choose the date and time after which the coupon can no longer be used."],
    coupon_toggle: ["Activate or deactivate", "An active coupon can be checked at checkout while it meets its rules. Deactivating makes it unavailable without deleting its use history."],
    store_profile: ["Store profile", "The store name and optional address are printed on receipts. Keep them accurate so customers can identify the shop."],
    store_name: ["Store name", "Enter the name customers should see on printed receipts."],
    store_address: ["Store address", "Optionally add the store address to printed receipts."],
    user_role: ["Store roles", "Each Owner has a private store. Owners may create Staff accounts for product work and Cashier accounts for checkout and drawer work. Staff accounts are assigned to one store and cannot change their store."],
    user_active: ["Account active", "Only the Owner can activate or deactivate this store's Staff and Cashier accounts. An inactive account cannot sign in."],
    save_settings: ["Save settings", "Save the store name and address currently shown on this page."],
    report_cash_sales: ["Cash sales", "The total for completed cash payments during the selected report dates."],
    report_transactions: ["Transactions", "The number of successful checkouts during the selected report dates."],
    report_subtotal: ["Subtotal before discounts", "The total item value before manual discounts and coupon savings."],
    report_discounts: ["Discounts", "The combined amount deducted through manual and coupon discounts in this report period."],
    report_top_items: ["Top-selling items", "Items are ranked by quantity sold during the chosen period. Quantities are grouped by their stock unit."]
  };

  const articles = [
    { id: "getting-started", title: "Getting Started", category: "Basics", steps: ["Add your products in Products, including a selling price, stock quantity, and unit.", "Open a drawer session and count its starting cash before checkout.", "At checkout, scan or search for items, review the cart, and collect physical cash.", "Check Overview and Sales & history to follow stock and completed transactions."] },
    { id: "checkout", title: "Understanding the Checkout Page", category: "Checkout", steps: ["Add registered products by barcode or catalog search, or add a temporary manual or weighed item.", "Review quantities and prices in Current cart. Add a discount or coupon only when it applies.", "Check Amount due, enter the physical cash received, and confirm the change.", "Choose Complete Cash Payment. Tracked stock changes only after the sale is saved."] },
    { id: "barcodes", title: "How to Scan Barcodes", category: "Checkout", steps: ["Click the Barcode field and scan with a USB scanner, or choose Scan with camera.", "For camera scanning, allow access, place the full code in the frame, and keep it steady in good light.", "A registered code adds its product to the current cart. A barcode scan alone does not reduce inventory.", "If a code is not registered, add a temporary item or register a product first. If camera scanning fails, type the barcode manually."] },
    { id: "no-barcode", title: "Adding Products Without Barcodes", category: "Products & stock", steps: ["At checkout, choose Add Item (No Barcode).", "Enter the item name, selling price, quantity, and unit.", "Add it as a temporary item for this sale only, or save a permanent product record with starting stock.", "For recurring items, save them in the catalog so they can be searched and their stock can be tracked."] },
    { id: "weighed", title: "Processing Weighed Products", category: "Checkout", steps: ["Choose Weighed Item and enter a product name.", "Enter the weight and choose kilograms or grams.", "Enter the price per same selected unit. For example, 0.5 kg at ₱120 per kg totals ₱60.", "Review the estimated line total and add the item to the cart."] },
    { id: "cart", title: "Managing Shopping Carts", category: "Checkout", steps: ["Scan or search to add catalog products; use manual or weighed entry when appropriate.", "Change a line quantity with its controls, and review the line price and total.", "Use product selection boxes for a discount limited to selected lines.", "Remove one line with its remove control, or choose Clear cart and confirm to discard the entire unfinished cart."] },
    { id: "discounts", title: "Applying Discounts", category: "Checkout", steps: ["Choose whether a discount applies to the whole transaction or selected cart items.", "Choose Percentage or Fixed amount, then enter a valid value. Quick buttons fill in common percentages.", "Apply the discount and check the summary. Manual discounts are separate from coupons."] },
    { id: "coupons", title: "Using Coupon Codes", category: "Checkout", steps: ["Enter the code the customer provides and choose Apply.", "Cartwise checks whether it is active, unexpired, unused within its limit, and meets the minimum purchase.", "A valid coupon appears in the summary. Its maximum discount limit, when set, is respected.", "If rejected, read the message and check the code, dates, usage limit, and eligible cart total."] },
    { id: "cash-payment", title: "Processing Cash Payments", category: "Checkout", steps: ["Make sure a cash drawer session is open and the cart is correct.", "Review Amount due and enter the physical Philippine Peso notes and coins received.", "Cartwise enables payment only when cash received covers the amount due.", "Choose Complete Cash Payment to save the transaction, update tracked stock, and create its receipt. Cartwise does not accept digital payments."] },
    { id: "change", title: "Understanding Customer Change", category: "Checkout", steps: ["Check the Amount due after discounts and coupon savings.", "Enter the cash the customer actually handed over.", "Change to return is cash received minus amount due. For example, ₱200 received − ₱150 due = ₱50 change.", "Return the displayed change before completing the sale."] },
    { id: "inventory", title: "Managing Inventory", category: "Products & stock", steps: ["Register products with their current stock and a matching unit.", "Use Inventory to find products at or below their reorder level.", "Record a sale through checkout to reduce tracked product stock.", "Update product stock details when you restock; temporary checkout items do not change inventory."] },
    { id: "drawers", title: "Managing Cash Drawers", category: "Cash drawer", steps: ["At session start, count the till and enter the opening cash balance.", "Complete cash sales through Checkout; they are included in expected cash.", "Record refunds and justified cash adjustments. Refunds must be cash out.", "At close, count actual cash and compare it with expected cash. The difference is recorded for reconciliation."] },
    { id: "reports", title: "Understanding Sales Reports", category: "Reports", steps: ["Open Reports and choose a date range.", "Cash sales show completed cash payments; transactions show the number of successful checkouts.", "Subtotal is before savings, while Discounts includes manual and coupon discounts.", "Top-selling items are ranked by quantity within the selected period, grouped by unit. Use Sales & history for individual receipts."] }
  ];

  const tourSteps = [
    { path: "/dashboard", title: "Your Cartwise dashboard", target: "[data-tour-target='overview-metrics']", text: "The Overview brings together today’s cash sales, active products, stock value, restocking alerts, and recent product movement. Sales today counts completed sales; stock value is estimated from unit cost and current stock." },
    { path: "/dashboard", title: "Read product movement", target: "[data-tour-target='overview-insights']", text: "Best sellers lists the most units sold in the last 30 days. Quiet movers lists the fewest. Stock to check shows products at or below their reorder level; select one to review its stock." },
    { path: "/dashboard", title: "Move around Cartwise", target: "[data-tour-target='sidebar-nav']", text: "Use the sidebar to move between Overview, Checkout, Products, Inventory, Sales & history, and Settings. Use the small i buttons beside a page for explanations of its controls." },
    { path: "/pos", title: "Open the cash drawer", target: "[data-tour-target='drawer-status']", text: "Checkout needs an open drawer session. If the drawer is closed, choose this link, count the physical cash already in the till, and enter it as opening cash. This starting float is not a sale." },
    { path: "/pos", title: "Scan a registered product", target: "#barcode-input", text: "Click the Barcode field and scan with a USB reader, or type the barcode. A match is added to the cart; scanning alone does not deduct stock. Inventory is updated only after the sale is completed." },
    { path: "/pos", title: "Add an item without a barcode", target: "#open-manual-item", text: "Choose Add Item (No Barcode) for a bag or other item without a code. Enter its name, price, and quantity. Keep it temporary for this sale, or save it as a product if your role allows." },
    { path: "/pos", title: "Add a weighed product", target: "#open-weighed-item", text: "Choose Weighed Item, enter the quantity, select kilograms or grams, and enter the price per that same unit. For example, 0.5 kg × ₱120 per kg = ₱60." },
    { path: "/pos", title: "Review the shopping cart", target: "[data-tour-target='current-cart']", text: "Check every product, quantity, and line total before payment. Change a quantity or remove a line here. Clear cart removes the unfinished cart only; it does not undo a completed sale." },
    ...(appShell.dataset.userRole === "Owner" ? [
      { path: "/pos", title: "Apply a discount", target: "[data-tour-target='discount-options']", text: "Choose whether the discount applies to the whole transaction or selected cart items. Select a percentage or fixed amount, enter the value, then choose Apply and review the new total." }
    ] : []),
    { path: "/pos", title: "Check a coupon", target: "[data-tour-target='coupon-options']", text: "Enter the customer’s coupon code and choose Apply. Cartwise checks whether it is active, within its dates and usage limit, and whether the cart meets its minimum purchase." },
    { path: "/pos", title: "Enter physical cash", target: "#cash-received", text: "Enter the Philippine Peso cash the customer actually hands you. The amount must cover the total due before Complete Cash Payment can be used." },
    { path: "/pos", title: "Give the right change", target: ".change-line", text: "Check the change shown here before handing money back. Cartwise calculates cash received minus amount due. For example, ₱200 received − ₱150 due = ₱50 change." },
    { path: "/pos", title: "Complete the sale", target: "#complete-sale", text: "After checking the total and change, choose Complete Cash Payment. Cartwise saves the transaction, updates tracked product stock, and provides a receipt." },
    { path: "/products", title: "Choose a product category", target: "[data-tour-target='product-categories']", text: "Select a category card to show only its products. All Products shows your whole store catalog. Each card displays the category name and number of products." },
    { path: "/products", title: "Search and organize the product list", target: "[data-tour-target='product-filters']", text: "Search by product name, barcode, or category. Choose a sort order and page size; use the page controls below the table to move through results without loading the entire catalog." },
    ...(appShell.dataset.userRole === "Owner" || appShell.dataset.userRole === "Staff" ? [
      { path: "/products", title: "Add and manage products", target: "[data-tour-target='product-actions']", text: "Choose Add product to enter the name, category, barcode, selling price, cost, stock, and reorder level. Owners can also choose Manage categories. Editing updates a product; archiving hides it from new checkout while keeping past sales." }
    ] : []),
    { path: "/products", query: { low_stock: "1" }, title: "Use Inventory to find stock to replenish", target: "[data-tour-target='inventory-status']", text: "Inventory shows products at or below their reorder level. Check the quantity and unit, physically count the stock, then open the product to enter the corrected quantity after restocking." },
    { path: "/sales", title: "Find a transaction", target: "[data-tour-target='sales-filters']", text: "Search by transaction ID, store account, or item. Set From and To dates to narrow the results, then choose Search. Choose Clear to remove the search and dates." },
    { path: "/sales", title: "Open and print a receipt", target: "[data-tour-target='sales-results']", text: "Each completed sale appears in the results below. Choose its Receipt button to review the saved items, discounts, cash received, and change, or print a copy." },
    ...(appShell.dataset.userRole === "Owner" ? [
      { path: "/settings", title: "Update your store profile", target: "[data-tour-target='settings-profile']", text: "Set the store name and optional address customers should see on receipts. Enter the details and choose Save settings to keep your changes." },
      { path: "/settings", title: "Manage store accounts", target: "[data-tour-target='settings-actions']", text: "Choose Staff accounts to add or manage accounts assigned to this store. Staff access is limited to this store and to the permissions for their role." }
    ] : [])
  ];

  const helpModal = document.getElementById("help-center-modal");
  const helpSearch = document.getElementById("help-center-search");
  const helpList = document.getElementById("help-topic-list");
  const helpArticle = document.getElementById("help-article-content");
  const tourModal = document.getElementById("guided-tour-modal");
  const tourSpotlight = document.getElementById("guided-tour-spotlight");
  const tourArrow = document.getElementById("guided-tour-arrow");
  const tourDialog = tourModal.querySelector(".guided-tour-dialog");
  const tourProgress = document.getElementById("guided-tour-progress");
  const tourProgressBar = document.getElementById("guided-tour-progress-bar");
  const tourTitle = document.getElementById("guided-tour-title");
  const tourDescription = document.getElementById("guided-tour-description");
  const tourBack = document.getElementById("guided-tour-back");
  const tourNext = document.getElementById("guided-tour-next");
  const tourSkip = document.getElementById("guided-tour-skip");
  const tourFinish = document.getElementById("guided-tour-finish");
  let activePopover = null;
  let lastModalTrigger = null;
  let tourStepIndex = 0;
  let popoverId = 0;
  document.querySelectorAll("[data-help-key]").forEach((button) => {
    button.setAttribute("aria-expanded", "false");
  });

  function closePopover() {
    if (!activePopover) return;
    activePopover.button.setAttribute("aria-expanded", "false");
    activePopover.button.removeAttribute("aria-describedby");
    activePopover.element.remove();
    activePopover = null;
  }

  function positionPopover(button, popover) {
    const gap = 9;
    const margin = 12;
    const rect = button.getBoundingClientRect();
    const bounds = popover.getBoundingClientRect();
    const width = Math.min(bounds.width, window.innerWidth - margin * 2);
    const left = Math.max(margin, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - margin));
    const below = rect.bottom + gap;
    const top = below + bounds.height <= window.innerHeight - margin
      ? below
      : Math.max(margin, rect.top - bounds.height - gap);
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function openPopover(button) {
    const entry = contextualHelp[button.dataset.helpKey];
    if (!entry) return;
    closePopover();
    const popover = document.createElement("div");
    popover.className = "context-help-popover";
    popover.id = `context-help-${++popoverId}`;
    popover.setAttribute("role", "tooltip");
    const title = document.createElement("strong");
    title.textContent = entry[0];
    const copy = document.createElement("p");
    copy.textContent = entry[1];
    popover.append(title, copy);
    document.body.append(popover);
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-describedby", popover.id);
    activePopover = { button, element: popover };
    positionPopover(button, popover);
  }

  function renderHelpList(query = "") {
    const term = query.trim().toLocaleLowerCase();
    const matches = articles.filter((article) =>
      `${article.title} ${article.category} ${article.steps.join(" ")}`.toLocaleLowerCase().includes(term)
    );
    helpList.replaceChildren();
    matches.forEach((article) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "help-topic-button";
      button.dataset.articleId = article.id;
      button.setAttribute("aria-current", helpArticle.dataset.articleId === article.id ? "true" : "false");
      const title = document.createElement("strong");
      title.textContent = article.title;
      const category = document.createElement("small");
      category.textContent = article.category;
      button.append(title, category);
      helpList.append(button);
    });
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.className = "help-no-results";
      empty.textContent = "No matching guide. Try a different word.";
      helpList.append(empty);
      helpArticle.replaceChildren();
      helpArticle.dataset.articleId = "";
      return;
    }
    if (!matches.some((article) => article.id === helpArticle.dataset.articleId)) {
      renderHelpArticle(matches[0]);
    }
  }

  function renderHelpArticle(article) {
    helpArticle.replaceChildren();
    helpArticle.dataset.articleId = article.id;
    const category = document.createElement("div");
    category.className = "eyebrow";
    category.textContent = article.category;
    const title = document.createElement("h3");
    title.textContent = article.title;
    const steps = document.createElement("ol");
    article.steps.forEach((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      steps.append(item);
    });
    helpArticle.append(category, title, steps);
    helpList.querySelectorAll("[data-article-id]").forEach((button) => {
      button.setAttribute("aria-current", button.dataset.articleId === article.id ? "true" : "false");
    });
  }

  function openHelpCenter(trigger) {
    closePopover();
    lastModalTrigger = trigger;
    helpSearch.value = "";
    helpArticle.dataset.articleId = "";
    renderHelpList();
    helpModal.hidden = false;
    helpSearch.focus();
  }

  function closeHelpCenter() {
    helpModal.hidden = true;
    if (lastModalTrigger && document.contains(lastModalTrigger)) lastModalTrigger.focus();
  }

  function trapModalFocus(event, modal) {
    if (event.key !== "Tab") return;
    const focusable = Array.from(modal.querySelectorAll(
      "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])"
    )).filter((element) => element.getClientRects().length > 0);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function clampTourPosition(value, min, max) {
    return Math.min(Math.max(value, min), Math.max(min, max));
  }

  function positionTourStep(target) {
    const margin = 16;
    const gap = 18;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const dialogBounds = tourDialog.getBoundingClientRect();
    const cardWidth = dialogBounds.width;
    const cardHeight = dialogBounds.height;
    const maxLeft = viewportWidth - cardWidth - margin;
    const maxTop = viewportHeight - cardHeight - margin;

    if (!target || !target.getClientRects().length) {
      tourModal.classList.add("guided-tour-no-target");
      tourSpotlight.hidden = true;
      tourArrow.hidden = true;
      tourDialog.dataset.placement = "center";
      tourDialog.style.left = `${clampTourPosition((viewportWidth - cardWidth) / 2, margin, maxLeft)}px`;
      tourDialog.style.top = `${clampTourPosition((viewportHeight - cardHeight) / 2, margin, maxTop)}px`;
      return;
    }

    tourModal.classList.remove("guided-tour-no-target");
    tourSpotlight.hidden = false;
    tourArrow.hidden = false;
    const targetBounds = target.getBoundingClientRect();
    const targetStyle = window.getComputedStyle(target);
    const spotlightPadding = 7;
    const spotlightLeft = clampTourPosition(targetBounds.left - spotlightPadding, 0, viewportWidth);
    const spotlightTop = clampTourPosition(targetBounds.top - spotlightPadding, 0, viewportHeight);
    tourSpotlight.style.left = `${spotlightLeft}px`;
    tourSpotlight.style.top = `${spotlightTop}px`;
    tourSpotlight.style.width = `${Math.min(targetBounds.width + spotlightPadding * 2, viewportWidth - spotlightLeft)}px`;
    tourSpotlight.style.height = `${Math.min(targetBounds.height + spotlightPadding * 2, viewportHeight - spotlightTop)}px`;
    tourSpotlight.style.borderRadius = targetStyle.borderRadius === "0px" ? "10px" : targetStyle.borderRadius;

    let placement;
    let left;
    let top;
    if (targetBounds.right + gap + cardWidth <= viewportWidth - margin) {
      placement = "right";
      left = targetBounds.right + gap;
      top = clampTourPosition(targetBounds.top + targetBounds.height / 2 - cardHeight / 2, margin, maxTop);
    } else if (targetBounds.left - gap - cardWidth >= margin) {
      placement = "left";
      left = targetBounds.left - gap - cardWidth;
      top = clampTourPosition(targetBounds.top + targetBounds.height / 2 - cardHeight / 2, margin, maxTop);
    } else if (targetBounds.bottom + gap + cardHeight <= viewportHeight - margin) {
      placement = "bottom";
      left = clampTourPosition(targetBounds.left + targetBounds.width / 2 - cardWidth / 2, margin, maxLeft);
      top = targetBounds.bottom + gap;
    } else if (targetBounds.top - gap - cardHeight >= margin) {
      placement = "top";
      left = clampTourPosition(targetBounds.left + targetBounds.width / 2 - cardWidth / 2, margin, maxLeft);
      top = targetBounds.top - gap - cardHeight;
    } else if (targetBounds.top + targetBounds.height / 2 < viewportHeight / 2) {
      placement = "bottom";
      left = clampTourPosition(targetBounds.left + targetBounds.width / 2 - cardWidth / 2, margin, maxLeft);
      top = clampTourPosition(targetBounds.bottom + gap, margin, maxTop);
    } else {
      placement = "top";
      left = clampTourPosition(targetBounds.left + targetBounds.width / 2 - cardWidth / 2, margin, maxLeft);
      top = clampTourPosition(targetBounds.top - gap - cardHeight, margin, maxTop);
    }

    tourDialog.dataset.placement = placement;
    tourDialog.style.left = `${left}px`;
    tourDialog.style.top = `${top}px`;
    const arrowOffset = placement === "left" || placement === "right"
      ? targetBounds.top + targetBounds.height / 2 - top
      : targetBounds.left + targetBounds.width / 2 - left;
    const arrowLimit = placement === "left" || placement === "right" ? cardHeight : cardWidth;
    const pointerOffset = clampTourPosition(arrowOffset, 26, arrowLimit - 26);
    const pointerSize = 11;
    tourArrow.dataset.placement = placement;
    if (placement === "right") {
      tourArrow.style.left = `${left - pointerSize * 2 + 2}px`;
      tourArrow.style.top = `${top + pointerOffset - pointerSize}px`;
    } else if (placement === "left") {
      tourArrow.style.left = `${left + cardWidth - 2}px`;
      tourArrow.style.top = `${top + pointerOffset - pointerSize}px`;
    } else if (placement === "bottom") {
      tourArrow.style.left = `${left + pointerOffset - pointerSize}px`;
      tourArrow.style.top = `${top - pointerSize * 2 + 2}px`;
    } else {
      tourArrow.style.left = `${left + pointerOffset - pointerSize}px`;
      tourArrow.style.top = `${top + cardHeight - 2}px`;
    }
  }

  function repositionTourStep() {
    if (!tourModal.hidden) positionTourStep(document.querySelector(tourSteps[tourStepIndex].target));
  }

  function renderTourStep() {
    const step = tourSteps[tourStepIndex];
    const target = document.querySelector(step.target);
    tourProgress.textContent = `STEP ${tourStepIndex + 1} OF ${tourSteps.length}`;
    tourProgressBar.style.width = `${((tourStepIndex + 1) / tourSteps.length) * 100}%`;
    tourTitle.textContent = step.title;
    tourDescription.textContent = step.text;
    tourBack.disabled = tourStepIndex === 0;
    tourNext.hidden = tourStepIndex === tourSteps.length - 1;
    tourFinish.hidden = tourStepIndex !== tourSteps.length - 1;
    if (target) target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    positionTourStep(target);
  }

  function tourUrlFor(index) {
    const step = tourSteps[index];
    const params = new URLSearchParams(step.query || {});
    params.set("guided_tour", "1");
    params.set("step", String(index));
    return `${step.path}?${params.toString()}`;
  }

  function isTourPage(index) {
    const step = tourSteps[index];
    if (window.location.pathname !== step.path) return false;
    const params = new URLSearchParams(window.location.search);
    if (step.query) {
      return Object.entries(step.query).every(([key, value]) => params.get(key) === value);
    }
    return !(step.path === "/products" && params.get("low_stock") === "1");
  }

  function goToTourStep(index) {
    const url = tourUrlFor(index);
    if (!isTourPage(index)) {
      window.location.assign(url);
      return;
    }
    tourStepIndex = index;
    window.history.replaceState(null, "", url);
    renderTourStep();
  }

  function saveTourCompletion() {
    try {
      localStorage.setItem(`cartwise-guided-tour-completed-${appShell.dataset.userId}`, "true");
    } catch (error) {
      if (error.name !== "SecurityError" && error.name !== "QuotaExceededError") throw error;
    }
  }

  function closeTour(completed = false) {
    tourSpotlight.hidden = true;
    tourArrow.hidden = true;
    tourModal.classList.remove("guided-tour-no-target");
    tourModal.hidden = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (completed) saveTourCompletion();
    if (lastModalTrigger && document.contains(lastModalTrigger)) lastModalTrigger.focus();
  }

  function startTour(trigger) {
    lastModalTrigger = trigger;
    tourModal.hidden = false;
    goToTourStep(0);
    if (!tourModal.hidden) tourNext.focus();
  }

  function advanceTour(nextIndex) {
    if (nextIndex < 0 || nextIndex >= tourSteps.length) return;
    goToTourStep(nextIndex);
  }

  document.addEventListener("click", (event) => {
    const helpButton = event.target.closest("[data-help-key]");
    if (helpButton) {
      event.preventDefault();
      event.stopPropagation();
      if (activePopover && activePopover.button === helpButton) closePopover();
      else openPopover(helpButton);
      return;
    }
    if (activePopover && !event.target.closest(".context-help-popover")) closePopover();
    const openCenterButton = event.target.closest("[data-open-help-center]");
    if (openCenterButton) {
      event.preventDefault();
      openHelpCenter(openCenterButton);
      return;
    }
    const startTourButton = event.target.closest("[data-start-guided-tour]");
    if (startTourButton) {
      event.preventDefault();
      startTour(startTourButton);
    }
  });

  document.addEventListener("pointerdown", (event) => {
    if (activePopover && !event.target.closest("[data-help-key], .context-help-popover")) closePopover();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (activePopover) {
        const button = activePopover.button;
        closePopover();
        button.focus();
      } else if (!helpModal.hidden) closeHelpCenter();
      else if (!tourModal.hidden) closeTour(false);
    } else if (!helpModal.hidden) {
      trapModalFocus(event, helpModal);
    } else if (!tourModal.hidden) {
      trapModalFocus(event, tourModal);
    }
  });
  window.addEventListener("resize", () => {
    closePopover();
    repositionTourStep();
  });
  window.addEventListener("scroll", () => {
    closePopover();
    repositionTourStep();
  }, true);

  helpSearch.addEventListener("input", () => renderHelpList(helpSearch.value));
  helpList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-article-id]");
    if (!button) return;
    const article = articles.find((item) => item.id === button.dataset.articleId);
    if (article) renderHelpArticle(article);
  });
  helpModal.addEventListener("click", (event) => {
    if (event.target === helpModal || event.target.closest("[data-close-help-center]")) closeHelpCenter();
  });
  tourModal.addEventListener("click", (event) => {
    if (event.target === tourModal || event.target.closest("[data-close-guided-tour]")) closeTour(false);
  });
  tourBack.addEventListener("click", () => advanceTour(tourStepIndex - 1));
  tourNext.addEventListener("click", () => advanceTour(tourStepIndex + 1));
  tourSkip.addEventListener("click", () => closeTour(false));
  tourFinish.addEventListener("click", () => closeTour(true));

  const params = new URLSearchParams(window.location.search);
  if (params.get("guided_tour") === "1") {
    const requestedStep = Number(params.get("step") || 0);
    if (Number.isInteger(requestedStep) && requestedStep >= 0 && requestedStep < tourSteps.length) {
      lastModalTrigger = document.querySelector(".topbar [data-start-guided-tour]")
        || document.querySelector("[data-start-guided-tour]");
      if (!isTourPage(requestedStep)) {
        window.location.replace(tourUrlFor(requestedStep));
      } else {
        tourStepIndex = requestedStep;
        tourModal.hidden = false;
        renderTourStep();
        tourNext.focus();
      }
    }
  }
});
