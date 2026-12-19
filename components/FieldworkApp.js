import { useCallback, useEffect, useMemo, useState } from "react";
import { signOut } from "next-auth/react";

const navByRole = {
  ADMIN: [["Overview", "◫"], ["Signups", "♙"], ["Orders", "▤"], ["Kitchen lists", "☆"], ["Vegetable requests", "♧"], ["Product catalog", "🥬"], ["Categories", "♧"], ["Vendor products", "▦"], ["Pricing", "$"], ["Vendor routing", "↗"], ["Restaurants & vendors", "♙"]],
  RESTAURANT: [["Overview", "◫"], ["New order", "+"], ["Kitchen list", "☆"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen intelligence", "✳"]],
  RESTAURANT_OWNER: [["Overview", "◫"], ["New order", "+"], ["Kitchen list", "☆"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen intelligence", "✳"], ["Branches", "⌂"], ["Kitchens", "♧"]],
  BRANCH_MANAGER: [["Overview", "◫"], ["New order", "+"], ["Kitchen list", "☆"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchens", "♧"]],
  KITCHEN_MANAGER: [["Overview", "◫"], ["New order", "+"], ["Kitchen list", "☆"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen intelligence", "✳"]],
  VENDOR: [["Overview", "◫"], ["Orders", "▤"], ["Products & prices", "$"]]
};

const roleLabels = { ADMIN: "Platform admin", RESTAURANT: "Restaurant account", RESTAURANT_OWNER: "Restaurant owner", BRANCH_MANAGER: "Branch manager", KITCHEN_MANAGER: "Kitchen manager", VENDOR: "Vendor account" };
const statusLabels = {
  PENDING_ASSIGNMENT: "Awaiting admin assignment",
  PENDING_APPROVAL: "Awaiting restaurant approval",
  ASSIGNED: "Assigned",
  DISPATCHED: "Dispatched by vendor",
  RECEIVED: "Received by restaurant",
  AVAILABILITY_REPORTED: "Availability reported",
  PARTIALLY_AVAILABLE: "Partially available",
  REASSIGNED: "Reassigned",
  CLOSED: "Closed",
  CANCELLED: "Cancelled"
};
const statusTone = {
  PENDING_ASSIGNMENT: "amber",
  PENDING_APPROVAL: "amber",
  DISPATCHED: "amber",
  AVAILABILITY_REPORTED: "red",
  PARTIALLY_AVAILABLE: "red",
  CLOSED: "gray",
  CANCELLED: "gray"
};

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "The request could not be completed.");
  return body;
}

function Badge({ status }) {
  return <span className={`badge ${statusTone[status] || ""}`}>{statusLabels[status] || status}</span>;
}

function Panel({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head"><div><h2>{title}</h2>{subtitle && <small>{subtitle}</small>}</div>{action}</div>
      {children}
    </section>
  );
}

function CatalogImage({ imageUrl, emoji, label, className = "" }) {
  return <span className={`catalog-image ${className}`} aria-label={label} role="img">
    {imageUrl
      ? <img src={imageUrl} alt="" loading="lazy" />
      : emoji
        ? <span className="catalog-image-emoji" aria-hidden="true">{emoji}</span>
        : <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.5" /><path d="m5 17 4-4 3 3 3-4 4 5" /></svg>}
  </span>;
}

function QuantityControl({ label, value, disabled, onChange, className = "", min }) {
  const parsedValue = Number(value);
  const numericValue = Number.isFinite(parsedValue) ? parsedValue : 0;
  function adjustQuantity(amount) {
    onChange(Math.max(0, Number((numericValue + amount).toFixed(2))), "step");
  }

  return <div className={`quantity-control ${className}`}>
    <button type="button" className="quantity-step-button" disabled={disabled || numericValue <= 0} onClick={event => { event.stopPropagation(); adjustQuantity(-1); }} aria-label={`Decrease ${label} quantity`}>−</button>
    <input className="qty-input" type="number" {...(min !== undefined ? { min } : {})} step="0.1" disabled={disabled} value={value} onChange={event => onChange(event.target.value, "manual")} aria-label={`${label} quantity`} />
    <button type="button" className="quantity-step-button" disabled={disabled} onClick={event => { event.stopPropagation(); adjustQuantity(1); }} aria-label={`Increase ${label} quantity`}>+</button>
  </div>;
}

function Stat({ title, value, note, icon }) {
  return <div className="stat-card"><div className="stat-top">{title}<span className="stat-icon">{icon}</span></div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></div>;
}

function when(value) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function quantityText(item) {
  return `${item.product.name} ${item.quantity} ${item.product.unit}`;
}

function routingSelectionKey(routeForm, categoryId) {
  return JSON.stringify([
    routeForm.restaurantId,
    routeForm.branchId || null,
    routeForm.kitchenId || null,
    categoryId
  ]);
}

export default function FieldworkApp({ user }) {
  const [page, setPage] = useState("Overview");
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [kitchenListItems, setKitchenListItems] = useState([]);
  const [productRequests, setProductRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [restaurantKitchens, setRestaurantKitchens] = useState([]);
  const [directory, setDirectory] = useState({ restaurants: [], vendors: [], users: [] });
  const [partnerSearch, setPartnerSearch] = useState({ restaurants: "", vendors: "", users: "" });
  const [collapsedPartnerTables, setCollapsedPartnerTables] = useState({ restaurants: false, vendors: false, users: false });
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [history, setHistory] = useState(null);
  const [historyReference, setHistoryReference] = useState("");
  const [dispatchStatusOrder, setDispatchStatusOrder] = useState(null);
  const [dispatchVendorSelections, setDispatchVendorSelections] = useState({});
  const [quoteReview, setQuoteReview] = useState(null);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [orderFilter, setOrderFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [categoryVendorSelections, setCategoryVendorSelections] = useState({});
  const [categoryVendorAdditions, setCategoryVendorAdditions] = useState({});
  const [categoryVisibility, setCategoryVisibility] = useState([]);
  const [categoryVisibilitySelections, setCategoryVisibilitySelections] = useState({});
  const [orderReview, setOrderReview] = useState(null);
  const [productSearch, setProductSearch] = useState("");
  const [orderCategoryId, setOrderCategoryId] = useState("");
  const [kitchenId, setKitchenId] = useState("");
  const [selected, setSelected] = useState({});
  const [cartOpen, setCartOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null);
  const [routeForm, setRouteForm] = useState({ restaurantId: "", branchId: "", kitchenId: "", productIds: [], vendorId: "" });
  const [routeProductSearch, setRouteProductSearch] = useState("");
  const [directoryForm, setDirectoryForm] = useState({ type: "restaurant", name: "", phone: "", address: "", city: "", pincode: "", branchName: "", kitchens: "" });
  const [partnerEditForm, setPartnerEditForm] = useState(null);
  const [userForm, setUserForm] = useState({ role: "RESTAURANT", name: "", email: "", password: "", organizationId: "" });
  const [catalogForm, setCatalogForm] = useState({ name: "", unit: "kg", emoji: "🥬", imageUrl: "", season: "Year-round", categoryId: "" });
  const [editingProductId, setEditingProductId] = useState("");
  const [imageUploading, setImageUploading] = useState("");
  const [requestForm, setRequestForm] = useState({ name: "", unit: "kg", note: "" });
  const [signupRequests, setSignupRequests] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchCount, setBranchCount] = useState(0);
  const [priceData, setPriceData] = useState({ branches: [], categories: [], products: [], restaurants: [], vendors: [], rules: [], margins: [] });
  const [vendorOffers, setVendorOffers] = useState([]);
  const [vendorOfferSearch, setVendorOfferSearch] = useState("");
  const [vendorOfferVendorId, setVendorOfferVendorId] = useState("");
  const [vendorOfferCategoryId, setVendorOfferCategoryId] = useState("");
  const [vendorOfferStatus, setVendorOfferStatus] = useState("ACTIVE");
  const [kitchenListRestaurantFilter, setKitchenListRestaurantFilter] = useState("");
  const [kitchenListBranchFilter, setKitchenListBranchFilter] = useState("");
  const [kitchenListSearch, setKitchenListSearch] = useState("");
  const [kitchenListProductId, setKitchenListProductId] = useState("");
  const [kitchenListForm, setKitchenListForm] = useState({ productName: "", categoryName: "", unit: "", sourceVendorName: "", sourceVendorPhone: "" });
  const [editingKitchenListId, setEditingKitchenListId] = useState("");
  const [kitchenListCategoryId, setKitchenListCategoryId] = useState("all");
  const [vendorProducts, setVendorProducts] = useState([]);
  const [categoryForm, setCategoryForm] = useState({ id: "", name: "", emoji: "", imageUrl: "" });
  const [marginForm, setMarginForm] = useState({ vendorId: "", scope: "default", scopeId: "", marginType: "FIXED", marginValue: "0" });
  const [discountForm, setDiscountForm] = useState({ restaurantId: "", level: "branch", branchId: "", scope: "default", scopeId: "", discountType: "FIXED", discountValue: "0" });
  const [vendorProductForm, setVendorProductForm] = useState({ productId: "", name: "", unit: "kg", emoji: "🥬", price: "" });
  const [branchForm, setBranchForm] = useState({ name: "", location: "", managerName: "", username: "", managerPhone: "", temporaryPassword: "" });
  const [branchManagerForm, setBranchManagerForm] = useState({ branchId: "", managerName: "", username: "", managerPhone: "", temporaryPassword: "" });
  const [kitchenForm, setKitchenForm] = useState({ branchId: "", name: "", managerName: "", username: "", managerPhone: "", temporaryPassword: "" });

  const reload = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const ordersPromise = request("/api/orders");
      const productsPromise = request("/api/products");
      const kitchensPromise = ["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(user.role) ? request("/api/kitchens") : Promise.resolve(null);
      const branchesPromise = ["RESTAURANT_OWNER", "BRANCH_MANAGER"].includes(user.role) ? request("/api/branches") : Promise.resolve(null);
      const directoryPromise = user.role === "ADMIN" ? request("/api/admin/directory") : Promise.resolve(null);
      const routingPromise = user.role === "ADMIN" ? request("/api/admin/routing") : Promise.resolve(null);
      const catalogPromise = user.role === "ADMIN" ? request("/api/admin/products") : Promise.resolve(null);
      const signupPromise = user.role === "ADMIN" ? request("/api/admin/signups") : Promise.resolve(null);
      const pricePromise = user.role === "ADMIN" ? request("/api/admin/pricing") : Promise.resolve(null);
      const vendorOffersPromise = user.role === "ADMIN" ? request("/api/admin/vendor-offers") : Promise.resolve(null);
      const kitchenListPromise = user.role === "ADMIN"
        ? request("/api/admin/kitchen-list")
        : ["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(user.role)
          ? request("/api/kitchen-list")
          : Promise.resolve(null);
      const vendorProductsPromise = user.role === "VENDOR" ? request("/api/vendor/products") : Promise.resolve(null);
      const requestsPromise = user.role === "VENDOR" ? Promise.resolve(null) : request("/api/product-requests");
      const notificationsPromise = request("/api/notifications");
      const [orderData, productData, kitchenData, branchesData, directoryData, routingData, catalogData, signupData, priceDataResponse, vendorOffersData, kitchenListData, vendorProductsData, requestData, notificationData] = await Promise.all([ordersPromise, productsPromise, kitchensPromise, branchesPromise, directoryPromise, routingPromise, catalogPromise, signupPromise, pricePromise, vendorOffersPromise, kitchenListPromise, vendorProductsPromise, requestsPromise, notificationsPromise]);
      setOrders(orderData.orders);
      setProducts(productData.products);
      if (kitchenData) {
        setRestaurantKitchens(kitchenData.kitchens);
        setKitchenId(current => kitchenData.kitchens.some(kitchen => kitchen.id === current)
          ? current
          : kitchenData.kitchens[0]?.id || "");
      }
      if (branchesData) {
        setBranches(branchesData.branches);
        setBranchCount(branchesData.totalBranches);
        if (branchesData.branches[0]) setKitchenForm(value => ({ ...value, branchId: value.branchId || branchesData.branches[0].id }));
      }
      if (directoryData) {
        setDirectory(directoryData);
        if (directoryData.restaurants[0]) setRouteForm(value => ({ ...value, restaurantId: value.restaurantId || directoryData.restaurants[0].id }));
        setUserForm(value => {
          const list = value.role === "VENDOR" ? directoryData.vendors : directoryData.restaurants;
          return { ...value, organizationId: value.organizationId || list[0]?.id || "" };
        });
      }
      if (routingData) {
        setAssignments(routingData.assignments);
        setCategoryVisibility(routingData.visibility || []);
      }
      if (catalogData) setCatalog(catalogData.products);
      if (signupData) setSignupRequests(signupData.requests);
      if (priceDataResponse) {
        setPriceData(priceDataResponse);
        setMarginForm(value => ({ ...value, vendorId: value.vendorId || priceDataResponse.vendors[0]?.id || "" }));
        setDiscountForm(value => {
          const restaurantId = value.restaurantId || priceDataResponse.restaurants[0]?.id || "";
          const branchId = value.branchId || priceDataResponse.branches.find(branch => branch.restaurantId === restaurantId)?.id || "";
          return { ...value, restaurantId, branchId };
        });
      }
      if (vendorOffersData) setVendorOffers(vendorOffersData.offers);
      if (kitchenListData) setKitchenListItems(kitchenListData.items);
      if (vendorProductsData) setVendorProducts(vendorProductsData.products);
      if (requestData) setProductRequests(requestData.requests);
      setNotifications(notificationData.notifications);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [user.role]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (!["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(user.role)) return undefined;
    let active = true;
    const url = kitchenId ? `/api/products?kitchenId=${encodeURIComponent(kitchenId)}` : "/api/products";
    request(url).then(result => {
      if (active) setProducts(result.products);
    }).catch(productError => {
      if (active) setError(productError.message);
    });
    return () => { active = false; };
  }, [user.role, kitchenId]);
  useEffect(() => {
    if (user.mustChangePassword) setShowPasswordForm(true);
  }, [user.mustChangePassword]);
  useEffect(() => {
    if (!cartOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function closeOnEscape(event) {
      if (event.key === "Escape") setCartOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [cartOpen]);
  useEffect(() => {
    if (!mobileNav) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function closeOnEscape(event) {
      if (event.key === "Escape") setMobileNav(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileNav]);
  useEffect(() => {
    async function refreshNotifications() {
      try {
        const result = await request("/api/notifications");
        setNotifications(result.notifications);
      } catch (notificationError) {
        setError(notificationError.message);
      }
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refreshNotifications();
    }
    const interval = setInterval(refreshWhenVisible, 30000);
    window.addEventListener("focus", refreshWhenVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
    };
  }, []);
  useEffect(() => {
    async function refreshOrders() {
      try {
        const result = await request("/api/orders");
        setOrders(result.orders);
      } catch (orderError) {
        setError(orderError.message);
      }
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refreshOrders();
    }
    const interval = setInterval(refreshWhenVisible, 15000);
    window.addEventListener("focus", refreshWhenVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
    };
  }, []);
  useEffect(() => {
    if (user.role !== "ADMIN" || page !== "Signups") return undefined;
    async function refreshSignupRequests() {
      try {
        const result = await request("/api/admin/signups");
        setSignupRequests(result.requests);
      } catch (signupError) {
        setError(signupError.message);
      }
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refreshSignupRequests();
    }
    refreshSignupRequests();
    const interval = setInterval(refreshWhenVisible, 15000);
    window.addEventListener("focus", refreshWhenVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
    };
  }, [page, user.role]);
  useEffect(() => {
    if (toast) {
      const timeout = setTimeout(() => setToast(""), 3200);
      return () => clearTimeout(timeout);
    }
  }, [toast]);

  const restaurant = directory.restaurants.find(item => item.id === routeForm.restaurantId);
  const kitchens = user.role === "ADMIN"
    ? (restaurant?.kitchens || []).filter(kitchen => !routeForm.branchId || kitchen.branchId === routeForm.branchId)
    : [];
  const activeOrders = orders.filter(order => !["CLOSED", "CANCELLED"].includes(order.status));
  const filteredOrders = useMemo(() => orders.filter(order => {
    const filterMatch = orderFilter === "ALL" || order.status === orderFilter;
    const text = `${order.reference} ${order.kitchen || ""} ${order.restaurant?.name || ""} ${order.items.map(quantityText).join(" ")}`.toLowerCase();
    return filterMatch && (!search || text.includes(search.toLowerCase()));
  }), [orders, orderFilter, search]);

  async function perform(action, success) {
    setError("");
    setBusy(true);
    try {
      const result = await action();
      await reload();
      setToast(result?.notificationWarning ? `${success} The order was saved, but its in-app notification could not be created.` : success);
      return true;
    } catch (actionError) {
      setError(actionError.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function heading(title, subtitle, action) {
    return <div className="page-heading"><div><p className="eyebrow">{user.role === "ADMIN" ? "Operations" : user.organizationName}</p><h1>{title}</h1><p className="subtitle">{subtitle}</p></div>{action}</div>;
  }

  function updateItem(productId, patch) {
    setSelected(current => ({ ...current, [productId]: { ...current[productId], ...patch } }));
  }

  function updateQuantity(productId, quantity, source) {
    const numericQuantity = Number(quantity);
    const hasNumericValue = quantity !== "" && Number.isFinite(numericQuantity);
    updateItem(productId, {
      quantity,
      ...(source === "step" || hasNumericValue ? { checked: numericQuantity > 0 } : {})
    });
  }

  function previousItems(forKitchenId) {
    const prior = orders.find(order => order.kitchenId === forKitchenId && !["CANCELLED"].includes(order.status));
    return Object.fromEntries((prior?.items || []).map(item => [item.productId, item]));
  }

  function submitOrder(event) {
    event.preventDefault();
    const items = Object.entries(selected).filter(([, item]) => item.checked).map(([productId, item]) => ({
      productId,
      quantity: Number(item.quantity),
      note: item.note || ""
    }));
    if (!editingOrder && !restaurantKitchens.some(kitchen => kitchen.id === kitchenId)) {
      return setError("Select an available kitchen before submitting the order.");
    }
    if (!items.length) return setError("Select at least one vegetable.");
    if (items.some(item => !Number.isFinite(item.quantity) || item.quantity <= 0)) return setError("Enter a quantity greater than zero for every selected vegetable.");
    perform(async () => {
      const body = editingOrder
        ? await request(`/api/orders/${editingOrder.id}`, { method: "PATCH", body: JSON.stringify({ items }) })
        : await request("/api/orders", { method: "POST", body: JSON.stringify({ kitchenId, items }) });
      setSelected({});
      setEditingOrder(null);
      setCartOpen(false);
      setPage("Order history");
      return body;
    }, editingOrder ? "Order updated." : "Kitchen order submitted.");
  }

  function startEdit(order) {
    setEditingOrder(order);
    const initial = Object.fromEntries(order.items.map(item => [item.productId, { checked: true, quantity: item.quantity, note: item.note }]));
    setSelected(initial);
    setKitchenId(order.kitchenId);
    setPage("New order");
  }

  async function cancelOrder(order) {
    if (!window.confirm(`Cancel order ${order.reference}?`)) return;
    await perform(() => request(`/api/orders/${order.id}/cancel`, { method: "POST", body: "{}" }), "Order cancelled.");
  }

  function openOrderReview(order) {
    setOrderReview({
      order,
      vendorByItemId: Object.fromEntries(order.items.map(item => [item.id, item.vendorId || ""]))
    });
  }

  async function saveOrderReview(event) {
    event.preventDefault();
    if (!orderReview) return;
    const items = orderReview.order.items.map(item => ({
      itemId: item.id,
      vendorId: orderReview.vendorByItemId[item.id]
    }));
    if (items.some(item => !item.vendorId)) {
      setError("Choose a supplier for every vegetable before continuing.");
      return;
    }
    const saved = await perform(
      () => request(`/api/orders/${orderReview.order.id}/assignment`, {
        method: "POST",
        body: JSON.stringify({ items })
      }),
      "Supplier assignments saved. The restaurant can review the quote before vendors receive the order."
    );
    if (saved) setOrderReview(null);
  }

  async function approveSuggestedVendors(order) {
    const items = order.items.map(item => ({ itemId: item.id, vendorId: item.vendorId || "" }));
    if (items.some(item => !item.vendorId)) return;
    await perform(
      () => request(`/api/orders/${order.id}/assignment`, {
        method: "POST",
        body: JSON.stringify({ items })
      }),
      "Category-priority suppliers saved. The restaurant can review the quote before vendors receive the order."
    );
  }

  async function vendorAvailability(order, item, available, note = "") {
    await perform(() => request(`/api/orders/${order.id}/availability`, {
      method: "POST",
      body: JSON.stringify({ itemId: item.id, available, note })
    }), available ? "Availability updated." : "Unavailable item reported to the admin.");
  }

  async function vendorMarkRemainingAvailable(order) {
    await perform(() => request(`/api/orders/${order.id}/availability`, {
      method: "POST",
      body: JSON.stringify({ remainingAvailable: true })
    }), "Remaining vegetables marked available.");
  }

  async function markOrderDispatched(order) {
    await perform(() => request(`/api/orders/${order.id}/dispatch`, { method: "POST", body: "{}" }), "Order marked as dispatched.");
  }

  async function markOrderReceived(order) {
    await perform(() => request(`/api/orders/${order.id}/receive`, { method: "POST", body: "{}" }), "Order receipt confirmed. The admin can now close it.");
  }

  async function resolveUnavailableItem(order, item, decision) {
    const body = decision === "CONTINUE_ITEM"
      ? { decision, itemId: item.id }
      : { decision, itemId: item.id, vendorId: dispatchVendorSelections[item.id] };
    if (decision === "CONTINUE_ITEM" && !window.confirm(`Continue without replacing ${item.product.name}? The restaurant will need to source it separately.`)) return;
    const saved = await perform(
      () => request(`/api/orders/${order.id}/review`, { method: "POST", body: JSON.stringify(body) }),
      decision === "CONTINUE_ITEM"
        ? `${item.product.name} will be sourced separately by the restaurant.`
        : `${item.product.name} was reassigned.`
    );
    if (saved) {
      setDispatchVendorSelections(current => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      setDispatchStatusOrder(null);
    }
  }

  async function closeOrder(order) {
    if (!window.confirm(`Close order ${order.reference}? The restaurant has confirmed receipt.`)) return;
    await perform(() => request(`/api/orders/${order.id}/close`, { method: "POST", body: "{}" }), "Order closed.");
  }

  async function showOrderHistory(order) {
    setError("");
    try {
      const data = await request(`/api/orders/${order.id}/history`);
      setHistory(data);
      setHistoryReference(order.reference);
    } catch (historyError) {
      setError(historyError.message);
    }
  }

  async function refreshOrdersNow() {
    setError("");
    try {
      const result = await request("/api/orders");
      setOrders(result.orders);
      setToast("Orders refreshed.");
    } catch (orderError) {
      setError(orderError.message);
    }
  }

  async function saveAssignment(event) {
    event.preventDefault();
    const payload = {
      restaurantId: routeForm.restaurantId,
      branchId: routeForm.branchId || null,
      kitchenId: routeForm.kitchenId || null,
      categoryId: null,
      productIds: routeForm.productIds,
      vendorId: routeForm.vendorId
    };
    const saved = await perform(() => request("/api/admin/routing", { method: "POST", body: JSON.stringify(payload) }), "Product-specific supplier override saved.");
    if (saved) setRouteForm(value => ({ ...value, productIds: [] }));
  }

  async function saveCategoryAssignment(categoryId, vendorIds, enabled) {
    if (!routeForm.restaurantId) return;
    const selectionKey = routingSelectionKey(routeForm, categoryId);
    const saved = await perform(() => request("/api/admin/routing", {
      method: "POST",
      body: JSON.stringify({
        restaurantId: routeForm.restaurantId,
        branchId: routeForm.branchId || null,
        kitchenId: routeForm.kitchenId || null,
        categoryId,
        vendorIds,
        enabled
      })
    }), "Category visibility and vendor priority saved.");
    if (saved) {
      setCategoryVendorSelections(current => {
        const next = { ...current };
        delete next[selectionKey];
        return next;
      });
      setCategoryVendorAdditions(current => {
        const next = { ...current };
        delete next[selectionKey];
        return next;
      });
      setCategoryVisibilitySelections(current => {
        const next = { ...current };
        delete next[selectionKey];
        return next;
      });
    }
  }

  async function removeAssignment(id) {
    await perform(() => request("/api/admin/routing", { method: "DELETE", body: JSON.stringify({ id }) }), "Routing rule removed.");
  }

  async function saveDirectory(event) {
    event.preventDefault();
    const payload = directoryForm.type === "restaurant"
      ? {
        type: "restaurant",
        name: directoryForm.name,
        phone: directoryForm.phone,
        location: directoryForm.address,
        city: directoryForm.city,
        pincode: directoryForm.pincode,
        branchName: directoryForm.branchName,
        kitchens: directoryForm.kitchens.split(",").map(item => item.trim()).filter(Boolean)
      }
      : {
        type: "vendor",
        name: directoryForm.name,
        phone: directoryForm.phone,
        location: directoryForm.address,
        city: directoryForm.city,
        pincode: directoryForm.pincode
      };
    await perform(() => request("/api/admin/directory", { method: "POST", body: JSON.stringify(payload) }), `${directoryForm.type === "restaurant" ? "Restaurant" : "Vendor"} added.`);
    setDirectoryForm(value => ({ ...value, name: "", phone: "", address: "", city: "", pincode: "", branchName: "", kitchens: "" }));
  }

  function editPartner(type, partner) {
    setPartnerEditForm({
      type,
      id: partner.id,
      name: partner.name,
      phone: partner.phone || "",
      address: partner.location || "",
      city: partner.city || "",
      pincode: partner.pincode || ""
    });
  }

  async function savePartnerDetails(event) {
    event.preventDefault();
    if (!partnerEditForm) return;
    const { type, id, name, phone, address, city, pincode } = partnerEditForm;
    const saved = await perform(() => request("/api/admin/directory", {
      method: "PATCH",
      body: JSON.stringify({ type, id, name, phone, location: address, city, pincode })
    }), `${type === "restaurant" ? "Restaurant" : "Vendor"} details updated.`);
    if (saved) setPartnerEditForm(null);
  }

  async function uploadMedia(event, assetType, updateForm) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Choose a JPG, PNG, or WebP image.");
      }
      if (file.size > 5 * 1024 * 1024) throw new Error("Images must be 5 MB or smaller.");

      setError("");
      setImageUploading(assetType);
      const signedUpload = await request("/api/admin/media/sign-upload", {
        method: "POST",
        body: JSON.stringify({ assetType })
      });
      const formData = new FormData();
      formData.append("file", file);
      formData.append("api_key", signedUpload.apiKey);
      formData.append("timestamp", String(signedUpload.timestamp));
      formData.append("folder", signedUpload.folder);
      formData.append("signature", signedUpload.signature);

      const response = await fetch(`https://api.cloudinary.com/v1_1/${signedUpload.cloudName}/image/upload`, {
        method: "POST",
        body: formData
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error?.message || "The image could not be uploaded.");
      if (!result.secure_url) throw new Error("Image upload succeeded without a secure image URL.");

      updateForm(current => ({ ...current, imageUrl: result.secure_url }));
      setToast("Image uploaded. Save the form to apply it.");
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setImageUploading("");
      input.value = "";
    }
  }

  async function saveProduct(event) {
    event.preventDefault();
    const updating = Boolean(editingProductId);
    const payload = {
      ...(updating ? { id: editingProductId } : {}),
      ...catalogForm,
      imageUrl: catalogForm.imageUrl || null,
      categoryId: catalogForm.categoryId || null
    };
    const saved = await perform(
      () => request("/api/admin/products", {
        method: updating ? "PATCH" : "POST",
        body: JSON.stringify(payload)
      }),
      updating ? "Product updated." : "Product added to the catalog."
    );
    if (saved) {
      setCatalogForm({ name: "", unit: "kg", emoji: "🥬", imageUrl: "", season: "Year-round", categoryId: "" });
      setEditingProductId("");
    }
  }

  async function toggleProduct(product) {
    await perform(
      () => request("/api/admin/products", {
        method: "PATCH",
        body: JSON.stringify({ id: product.id, active: !product.active })
      }),
      product.active ? "Vegetable removed from new orders." : "Vegetable made available for new orders."
    );
  }

  function editProduct(product) {
    setEditingProductId(product.id);
    setCatalogForm({ name: product.name, unit: product.unit, emoji: product.emoji, imageUrl: product.imageUrl || "", season: product.season, categoryId: product.categoryId || "" });
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editCategory(category) {
    setCategoryForm({ id: category.id, name: category.name, emoji: category.emoji || "", imageUrl: category.imageUrl || "" });
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function resetCategoryForm() {
    setCategoryForm({ id: "", name: "", emoji: "", imageUrl: "" });
  }

  async function saveUser(event) {
    event.preventDefault();
    const payload = userForm.role === "RESTAURANT"
      ? { ...userForm, restaurantId: userForm.organizationId }
      : { ...userForm, vendorId: userForm.organizationId };
    delete payload.organizationId;
    await perform(() => request("/api/admin/users", { method: "POST", body: JSON.stringify(payload) }), "Account created.");
    setUserForm(value => ({ ...value, name: "", email: "", password: "" }));
  }

  async function changePassword(event) {
    event.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    const updated = await perform(() => request("/api/account/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword })
    }), "Password changed.");
    if (!updated) return;
    setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    setShowPasswordForm(false);
  }

  async function submitProductRequest(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/product-requests", {
      method: "POST",
      body: JSON.stringify(requestForm)
    }), "Vegetable request sent to the admin for review.");
    if (saved) setRequestForm({ name: "", unit: "kg", note: "" });
  }

  async function addKitchenListProduct(event) {
    event.preventDefault();
    if (!kitchenId || !kitchenListProductId) return;
    const saved = await perform(() => request("/api/kitchen-list", {
      method: "POST",
      body: JSON.stringify({ kitchenId, productId: kitchenListProductId })
    }), "Product added to this kitchen's list.");
    if (saved) setKitchenListProductId("");
  }

  async function saveKitchenListCustomItem(event) {
    event.preventDefault();
    if (!kitchenId) return;
    const payload = {
      productName: kitchenListForm.productName,
      categoryName: kitchenListForm.categoryName,
      unit: kitchenListForm.unit,
      sourceVendorName: kitchenListForm.sourceVendorName,
      sourceVendorPhone: kitchenListForm.sourceVendorPhone
    };
    const saved = await perform(() => request("/api/kitchen-list", {
      method: editingKitchenListId ? "PATCH" : "POST",
      body: JSON.stringify(editingKitchenListId
        ? { id: editingKitchenListId, ...payload }
        : { kitchenId, ...payload })
    }), editingKitchenListId ? "Kitchen-list item updated." : "Custom item added to the kitchen list.");
    if (saved) {
      setEditingKitchenListId("");
      setKitchenListForm({ productName: "", categoryName: "", unit: "", sourceVendorName: "", sourceVendorPhone: "" });
    }
  }

  async function removeKitchenListItem(item) {
    if (!window.confirm(`Remove ${item.productName} from this kitchen list?`)) return;
    const saved = await perform(() => request("/api/kitchen-list", {
      method: "DELETE",
      body: JSON.stringify({ id: item.id })
    }), "Item removed from the kitchen list.");
    if (saved && editingKitchenListId === item.id) {
      setEditingKitchenListId("");
      setKitchenListForm({ productName: "", categoryName: "", unit: "", sourceVendorName: "", sourceVendorPhone: "" });
    }
  }

  function editKitchenListItem(item) {
    setEditingKitchenListId(item.id);
    setKitchenListForm({
      productName: item.productName,
      categoryName: item.categoryName,
      unit: item.unit || "",
      sourceVendorName: item.sourceVendorName || "",
      sourceVendorPhone: item.sourceVendorPhone || ""
    });
  }

  async function toggleKitchenListProduct(product) {
    if (!kitchenId) return;
    const productCategoryName = product.category?.name || "Uncategorized";
    const existing = kitchenListItems.find(item =>
      item.kitchenId === kitchenId
      && (item.productId === product.id || (
        !item.productId
        && item.productName.toLowerCase() === product.name.toLowerCase()
        && item.categoryName.toLowerCase() === productCategoryName.toLowerCase()
      ))
    );
    if (existing) {
      await perform(() => request("/api/kitchen-list", {
        method: "DELETE",
        body: JSON.stringify({ id: existing.id })
      }), "Product removed from the kitchen list.");
      return;
    }
    await perform(() => request("/api/kitchen-list", {
      method: "POST",
      body: JSON.stringify({ kitchenId, productId: product.id })
    }), "Product saved to the kitchen list.");
  }

  async function reviewSignup(id, decision) {
    await perform(() => request("/api/admin/signups", {
      method: "POST",
      body: JSON.stringify({ id, decision })
    }), `Signup ${decision === "APPROVE" ? "approved" : "rejected"}.`);
  }

  async function saveCategory(event) {
    event.preventDefault();
    const updating = Boolean(categoryForm.id);
    const { id, ...fields } = categoryForm;
    const saved = await perform(() => request("/api/admin/categories", {
      method: updating ? "PATCH" : "POST",
      body: JSON.stringify({ ...(updating ? { id } : {}), ...fields, imageUrl: fields.imageUrl || null })
    }), updating ? "Product category updated." : "Product category created.");
    if (saved) resetCategoryForm();
  }

  async function saveVendorMargin(event) {
    event.preventDefault();
    const payload = {
      type: "vendorMargin",
      vendorId: marginForm.vendorId,
      categoryId: marginForm.scope === "category" ? marginForm.scopeId : null,
      productId: marginForm.scope === "product" ? marginForm.scopeId : null,
      marginType: marginForm.marginType,
      marginValue: Number(marginForm.marginValue)
    };
    await perform(() => request("/api/admin/pricing", {
      method: "POST",
      body: JSON.stringify(payload)
    }), "Vendor margin saved.");
  }

  async function saveDiscountRule(event) {
    event.preventDefault();
    const payload = {
      type: "discount",
      restaurantId: discountForm.restaurantId,
      branchId: discountForm.level === "branch" ? discountForm.branchId : null,
      categoryId: discountForm.scope === "category" ? discountForm.scopeId : null,
      productId: discountForm.scope === "product" ? discountForm.scopeId : null,
      discountType: discountForm.discountType,
      discountValue: Number(discountForm.discountValue)
    };
    await perform(() => request("/api/admin/pricing", {
      method: "POST",
      body: JSON.stringify(payload)
    }), "Restaurant discount saved.");
  }

  async function saveVendorProduct(event) {
    event.preventDefault();
    const payload = {
      ...(vendorProductForm.productId
        ? { productId: vendorProductForm.productId }
        : { name: vendorProductForm.name, unit: vendorProductForm.unit, emoji: vendorProductForm.emoji }),
      price: Number(vendorProductForm.price),
      active: true
    };
    const saved = await perform(() => request("/api/vendor/products", {
      method: "POST",
      body: JSON.stringify(payload)
    }), "Vendor product price saved.");
    if (saved) setVendorProductForm({ productId: "", name: "", unit: "kg", emoji: "🥬", price: "" });
  }

  async function toggleVendorOffer(product) {
    if (!product.offer) return;
    await perform(() => request("/api/vendor/products", {
      method: "PATCH",
      body: JSON.stringify({ productId: product.id, price: Number(product.offer.price), active: !product.offer.active })
    }), product.offer.active ? "Product offer disabled." : "Product offer enabled.");
  }

  async function createBranch(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/branches", {
      method: "POST",
      body: JSON.stringify(branchForm)
    }), "Branch and manager account created.");
    if (saved) setBranchForm({ name: "", location: "", managerName: "", username: "", managerPhone: "", temporaryPassword: "" });
  }

  async function createBranchManager(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/branches/manager", {
      method: "POST",
      body: JSON.stringify(branchManagerForm)
    }), "Branch manager account created.");
    if (saved) setBranchManagerForm(value => ({ ...value, managerName: "", username: "", managerPhone: "", temporaryPassword: "" }));
  }

  async function createKitchen(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/kitchens", {
      method: "POST",
      body: JSON.stringify(kitchenForm)
    }), "Kitchen and manager account created.");
    if (saved) setKitchenForm(value => ({ ...value, name: "", managerName: "", username: "", managerPhone: "", temporaryPassword: "" }));
  }

  async function approveOrder(order) {
    const approved = await perform(() => request(`/api/orders/${order.id}/approve`, {
      method: "POST",
      body: "{}"
    }), "Order approved and sent to the vendor.");
    if (approved) setQuoteReview(null);
  }

  function canApproveRestaurantOrder() {
    return user.role === "RESTAURANT_OWNER" || user.role === "BRANCH_MANAGER";
  }

  function openQuoteReview(order) {
    setQuoteReview({
      ...order,
      canApprove: canApproveRestaurantOrder(),
      approvalHint: ""
    });
  }

  async function approveProductRequest(productRequest) {
    await perform(() => request(`/api/admin/product-requests/${productRequest.id}/approve`, {
      method: "POST",
      body: "{}"
    }), `${productRequest.name} approved, added to the catalog, and requester notified.`);
  }

  async function openNotifications() {
    setError("");
    try {
      const result = await request("/api/notifications");
      setNotifications(result.notifications);
      setShowNotifications(true);
      if (result.unreadCount) {
        await request("/api/notifications", { method: "PATCH", body: JSON.stringify({ all: true }) });
        const readAt = new Date().toISOString();
        setNotifications(current => current.map(item => item.readAt ? item : { ...item, readAt }));
      }
    } catch (notificationError) {
      setError(notificationError.message);
    }
  }

  function signupManagement() {
    return <>
      {heading("Signup requests", "Review restaurant and vendor applications before enabling their accounts.", <button className="button button-secondary button-small" onClick={async () => {
        try {
          const result = await request("/api/admin/signups");
          setSignupRequests(result.requests);
          setError("");
        } catch (signupError) {
          setError(signupError.message);
        }
      }}>Refresh requests</button>)}
      <Panel title={`Pending applications · ${signupRequests.filter(item => item.status === "PENDING").length}`}>
        <div className="table-wrap"><table><thead><tr><th>Business</th><th>Type</th><th>Contact</th><th>Location</th><th>Requested</th><th>Action</th></tr></thead><tbody>
          {signupRequests.filter(item => item.status === "PENDING").map(item => <tr key={item.id}>
            <td><strong>{item.businessName}</strong><span className="table-sub">{item.name}</span></td><td>{item.kind}</td><td>{item.phone}<span className="table-sub">{item.email || "No email provided"}</span></td><td>{item.location}</td><td>{when(item.createdAt)}</td>
            <td><div className="table-actions"><button className="button button-primary button-small" disabled={busy} onClick={() => reviewSignup(item.id, "APPROVE")}>Approve</button><button className="button button-danger button-small" disabled={busy} onClick={() => reviewSignup(item.id, "REJECT")}>Reject</button></div></td>
          </tr>)}
        </tbody></table>{!signupRequests.some(item => item.status === "PENDING") && <div className="empty-state">No signup requests are waiting for review.</div>}</div>
      </Panel>
    </>;
  }

  function categoryManagement() {
    return <>
      {heading("Categories", "Organize products into shared categories for vendor routing and pricing.")}
      <div className="grid partner-grid">
        <Panel title={categoryForm.id ? "Edit product category" : "Create a product category"}>
          <form className="panel-body form-stack" onSubmit={saveCategory}>
            <label className="field">Category name<input required minLength="2" maxLength="80" value={categoryForm.name} onChange={event => setCategoryForm(value => ({ ...value, name: event.target.value }))} /></label>
            <label className="field">Emoji (optional)<input maxLength="8" value={categoryForm.emoji} onChange={event => setCategoryForm(value => ({ ...value, emoji: event.target.value }))} placeholder="Leave blank to show an empty icon" /></label>
            <div className="media-upload-row">
              <CatalogImage imageUrl={categoryForm.imageUrl} emoji={categoryForm.emoji} label={categoryForm.name || "Category icon"} className="media-preview" />
              <label className={`button button-secondary ${imageUploading === "category" ? "is-disabled" : ""}`}>{imageUploading === "category" ? "Uploading…" : categoryForm.imageUrl ? "Replace photo" : "Upload photo"}<input className="media-file-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || Boolean(imageUploading)} onChange={event => uploadMedia(event, "category", setCategoryForm)} /></label>
              {categoryForm.imageUrl && <button type="button" className="button button-secondary" onClick={() => setCategoryForm(value => ({ ...value, imageUrl: "" }))}>Remove photo</button>}
            </div>
            <small className="media-help">JPG, PNG, or WebP up to 5 MB. A photo takes precedence over the emoji.</small>
            <div className="catalog-form-actions"><button className="button button-primary" disabled={busy || Boolean(imageUploading)}>{categoryForm.id ? "Save category" : "Create category"}</button>{categoryForm.id && <button type="button" className="button button-secondary" onClick={resetCategoryForm}>Cancel edit</button>}</div>
          </form>
          <div className="panel-body category-admin-list">{priceData.categories.map(category => <div className="category-admin-row" key={category.id}>
            <CatalogImage imageUrl={category.imageUrl} emoji={category.emoji} label={category.name} />
            <div><strong>{category.name}</strong><small>{category._count?.products ?? priceData.products.filter(product => product.categoryId === category.id).length} products</small></div>
            <button type="button" className="button button-secondary button-small" onClick={() => editCategory(category)}>Edit</button>
          </div>)}</div>
        </Panel>
        <Panel title="Categorize products">
          <div className="table-wrap"><table><thead><tr><th>Product</th><th>Current category</th><th>Set category</th></tr></thead><tbody>{priceData.products.map(product => <tr key={product.id}><td>{product.name}</td><td>{product.category?.name || "Uncategorized"}</td><td><select className="inline-select" value={product.categoryId || ""} onChange={event => event.target.value && perform(() => request("/api/admin/categories", { method: "PATCH", body: JSON.stringify({ productId: product.id, categoryId: event.target.value }) }), "Product category updated.")}><option value="">Uncategorized</option>{priceData.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></td></tr>)}</tbody></table></div>
        </Panel>
      </div>
    </>;
  }

  function pricingManagement() {
    const marginScopeOptions = marginForm.scope === "category" ? priceData.categories : priceData.products;
    const discountScopeOptions = discountForm.scope === "category" ? priceData.categories : priceData.products;
    const discountBranches = priceData.branches.filter(branch => branch.restaurantId === discountForm.restaurantId);
    const scopeName = rule => rule.product?.name || rule.category?.name || "Default";
    return <>
      {heading("Pricing", "Set each vendor’s margin and configure restaurant or branch discounts. No kitchen-level pricing is used.")}
      <div className="grid partner-grid">
        <Panel title="Set vendor margin" subtitle="Margins belong to a vendor and can be overridden by category or product.">
          <form className="panel-body form-stack" onSubmit={saveVendorMargin}>
            <label className="field">Vendor<select required value={marginForm.vendorId} onChange={event => setMarginForm(value => ({ ...value, vendorId: event.target.value }))}><option value="">Choose vendor…</option>{priceData.vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select></label>
            <label className="field">Margin scope<select value={marginForm.scope} onChange={event => setMarginForm(value => ({ ...value, scope: event.target.value, scopeId: "" }))}><option value="default">Vendor default</option><option value="category">Category</option><option value="product">Product</option></select></label>
            {marginForm.scope !== "default" && <label className="field">{marginForm.scope === "category" ? "Category" : "Product"}<select required value={marginForm.scopeId} onChange={event => setMarginForm(value => ({ ...value, scopeId: event.target.value }))}><option value="">Choose…</option>{marginScopeOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
            <div className="form-row">
              <label className="field">Margin type<select value={marginForm.marginType} onChange={event => setMarginForm(value => ({ ...value, marginType: event.target.value }))}><option value="FIXED">Fixed per unit</option><option value="PERCENTAGE">Percent of vendor price</option></select></label>
              <label className="field">Margin value<input type="number" min="0" step="0.01" required value={marginForm.marginValue} onChange={event => setMarginForm(value => ({ ...value, marginValue: event.target.value }))} /></label>
            </div>
            <button className="button button-primary" disabled={busy || !marginForm.vendorId || (marginForm.scope !== "default" && !marginForm.scopeId)}>Save vendor margin</button>
          </form>
        </Panel>
        <Panel title="Set restaurant or branch discount" subtitle="A branch rule overrides its restaurant-wide discount. Category and product rules are available at either level.">
          <form className="panel-body form-stack" onSubmit={saveDiscountRule}>
            <label className="field">Restaurant<select required value={discountForm.restaurantId} onChange={event => setDiscountForm(value => {
              const restaurantId = event.target.value;
              return { ...value, restaurantId, branchId: priceData.branches.find(branch => branch.restaurantId === restaurantId)?.id || "" };
            })}><option value="">Choose restaurant…</option>{priceData.restaurants.map(restaurant => <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>)}</select></label>
            <label className="field">Discount applies to<select value={discountForm.level} onChange={event => setDiscountForm(value => ({ ...value, level: event.target.value }))}><option value="branch">Selected branch</option><option value="restaurant">Restaurant-wide default</option></select></label>
            {discountForm.level === "branch" && <label className="field">Branch<select required value={discountForm.branchId} onChange={event => setDiscountForm(value => ({ ...value, branchId: event.target.value }))}><option value="">Choose branch…</option>{discountBranches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
            <label className="field">Discount scope<select value={discountForm.scope} onChange={event => setDiscountForm(value => ({ ...value, scope: event.target.value, scopeId: "" }))}><option value="default">Default discount</option><option value="category">Category</option><option value="product">Product</option></select></label>
            {discountForm.scope !== "default" && <label className="field">{discountForm.scope === "category" ? "Category" : "Product"}<select required value={discountForm.scopeId} onChange={event => setDiscountForm(value => ({ ...value, scopeId: event.target.value }))}><option value="">Choose…</option>{discountScopeOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
            <div className="form-row">
              <label className="field">Discount type<select value={discountForm.discountType} onChange={event => setDiscountForm(value => ({ ...value, discountType: event.target.value }))}><option value="FIXED">Fixed per unit</option><option value="PERCENTAGE">Percent of vendor price</option></select></label>
              <label className="field">Discount value<input type="number" min="0" step="0.01" required value={discountForm.discountValue} onChange={event => setDiscountForm(value => ({ ...value, discountValue: event.target.value }))} /></label>
            </div>
            <button className="button button-primary" disabled={busy || !discountForm.restaurantId || (discountForm.level === "branch" && !discountForm.branchId) || (discountForm.scope !== "default" && !discountForm.scopeId)}>Save discount</button>
          </form>
        </Panel>
      </div>
      <Panel className="spaced-panel" title="Saved vendor margins">
        <div className="table-wrap"><table><thead><tr><th>Vendor</th><th>Scope</th><th>Margin</th></tr></thead><tbody>{priceData.margins.map(rule => <tr key={rule.id}><td>{rule.vendor.name}</td><td>{scopeName(rule)}</td><td>{rule.marginValue} {rule.marginType === "PERCENTAGE" ? "%" : "per unit"}</td></tr>)}</tbody></table>{!priceData.margins.length && <div className="empty-state">No vendor margins configured.</div>}</div>
      </Panel>
      <Panel className="spaced-panel" title="Saved restaurant and branch discounts">
        <div className="table-wrap"><table><thead><tr><th>Restaurant</th><th>Level</th><th>Scope</th><th>Discount</th></tr></thead><tbody>{priceData.rules.map(rule => <tr key={rule.id}><td>{rule.restaurant?.name || "Unknown restaurant"}</td><td>{rule.branch?.name || "Restaurant-wide"}</td><td>{scopeName(rule)}</td><td>{rule.discountValue} {rule.discountType === "PERCENTAGE" ? "%" : "per unit"}</td></tr>)}</tbody></table>{!priceData.rules.length && <div className="empty-state">No restaurant discounts configured.</div>}</div>
      </Panel>
    </>;
  }

  function vendorOfferManagement() {
    const query = vendorOfferSearch.trim().toLowerCase();
    const filteredOffers = vendorOffers.filter(offer => {
      const matchesSearch = !query || [
        offer.vendorName,
        offer.productName,
        offer.categoryName,
        offer.unit
      ].some(value => value.toLowerCase().includes(query));
      const matchesVendor = !vendorOfferVendorId || offer.vendorId === vendorOfferVendorId;
      const matchesCategory = !vendorOfferCategoryId
        || (vendorOfferCategoryId === "uncategorized" ? !offer.categoryId : offer.categoryId === vendorOfferCategoryId);
      const isAvailable = offer.offerActive && offer.productActive;
      const matchesStatus = vendorOfferStatus === "ALL"
        || (vendorOfferStatus === "ACTIVE" && isAvailable)
        || (vendorOfferStatus === "INACTIVE" && !isAvailable);
      return matchesSearch && matchesVendor && matchesCategory && matchesStatus;
    });
    const activeOffers = vendorOffers.filter(offer => offer.offerActive && offer.productActive);
    const activeVendorCount = new Set(activeOffers.map(offer => offer.vendorId)).size;
    const activeCategoryCount = new Set(activeOffers.map(offer => offer.categoryId || "uncategorized")).size;

    return <>
      {heading("Vendor products", "See which products each vendor offers and the category they belong to.", <button className="button button-secondary button-small" onClick={reload}>Refresh offers</button>)}
      <div className="grid stats-grid vendor-offer-stats">
        <Stat title="Active offers" value={String(activeOffers.length).padStart(2, "0")} note="Products available from vendors" icon="▦" />
        <Stat title="Vendors selling" value={String(activeVendorCount).padStart(2, "0")} note="With at least one active offer" icon="♙" />
        <Stat title="Categories covered" value={String(activeCategoryCount).padStart(2, "0")} note="Across active vendor offers" icon="♧" />
      </div>
      <Panel title={`Vendor product offers · ${filteredOffers.length}`} subtitle="Each row shows a vendor's product, its catalog category, and current offer price." action={<div className="toolbar vendor-offer-toolbar">
        <input className="search-input" aria-label="Search vendor offers" value={vendorOfferSearch} onChange={event => setVendorOfferSearch(event.target.value)} placeholder="Search vendor or product" />
        <select className="select-input" aria-label="Filter by vendor" value={vendorOfferVendorId} onChange={event => setVendorOfferVendorId(event.target.value)}><option value="">All vendors</option>{directory.vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select>
        <select className="select-input" aria-label="Filter by category" value={vendorOfferCategoryId} onChange={event => setVendorOfferCategoryId(event.target.value)}><option value="">All categories</option><option value="uncategorized">Uncategorized</option>{priceData.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select>
        <select className="select-input" aria-label="Filter offer status" value={vendorOfferStatus} onChange={event => setVendorOfferStatus(event.target.value)}><option value="ACTIVE">Currently selling</option><option value="INACTIVE">Not currently selling</option><option value="ALL">All offers</option></select>
      </div>}>
        <div className="table-wrap">
          <table className="vendor-offer-table"><thead><tr><th>Vendor</th><th>Product</th><th>Category</th><th>Unit</th><th>Vendor offering price</th><th>Offer status</th></tr></thead>
            <tbody>{filteredOffers.map(offer => {
              const isAvailable = offer.offerActive && offer.productActive;
              return <tr key={offer.id}>
                <td><strong>{offer.vendorName}</strong></td>
                <td><strong>{offer.productName}</strong>{!offer.productActive && <span className="table-sub">Catalog product inactive</span>}</td>
                <td><span className={`vendor-category-chip ${offer.categoryId ? "" : "uncategorized"}`}>{offer.categoryName}</span></td>
                <td>{offer.unit}</td>
                <td><strong className="vendor-offer-price">₹{offer.price.toFixed(2)} <span>per {offer.unit}</span></strong></td>
                <td><span className={`vendor-offer-status ${isAvailable ? "active" : "inactive"}`}>{isAvailable ? "Currently selling" : offer.offerActive ? "Product inactive" : "Offer paused"}</span></td>
              </tr>;
            })}</tbody>
          </table>
          {!filteredOffers.length && <div className="empty-state">{vendorOffers.length ? "No vendor offers match these filters." : "No vendor product offers have been added yet."}</div>}
        </div>
      </Panel>
    </>;
  }

  function vendorProductManagement() {
    return <>
      {heading("Products & prices", "Set the products your business can supply and keep your current per-unit prices up to date.")}
      <Panel title="Add or update a product price" subtitle="New products are placed in Others until the admin categorizes them.">
        <form className="panel-body form-stack" onSubmit={saveVendorProduct}>
          <label className="field">Select a catalog product<select value={vendorProductForm.productId} onChange={event => setVendorProductForm(value => ({ ...value, productId: event.target.value }))}><option value="">Add a product not in the catalog</option>{vendorProducts.map(product => <option key={product.id} value={product.id}>{product.category?.name || "Uncategorized"} · {product.name}{product.offer ? " (listed)" : ""}</option>)}</select></label>
          {!vendorProductForm.productId && <div className="form-row"><label className="field">New product name<input required minLength="2" maxLength="80" value={vendorProductForm.name} onChange={event => setVendorProductForm(value => ({ ...value, name: event.target.value }))} /></label><label className="field">Unit<input required maxLength="24" value={vendorProductForm.unit} onChange={event => setVendorProductForm(value => ({ ...value, unit: event.target.value }))} /></label></div>}
          <label className="field">Price per unit<input type="number" required min="0" step="0.01" value={vendorProductForm.price} onChange={event => setVendorProductForm(value => ({ ...value, price: event.target.value }))} /></label>
          <button className="button button-primary" disabled={busy}>Save product price</button>
        </form>
      </Panel>
      <Panel className="spaced-panel" title="Catalog and your offer prices">
        <div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Unit</th><th>Your price</th><th>Status</th><th>Action</th></tr></thead><tbody>{vendorProducts.map(product => <tr key={product.id}><td>{product.name}</td><td>{product.category?.name || "Uncategorized"}</td><td>{product.unit}</td><td>{product.offer ? Number(product.offer.price).toFixed(2) : "—"}</td><td>{product.offer?.active ? "Offered" : "Not offered"}</td><td>{product.offer && <button className={`button ${product.offer.active ? "button-danger" : "button-secondary"} button-small`} disabled={busy} onClick={() => toggleVendorOffer(product)}>{product.offer.active ? "Disable" : "Enable"}</button>}</td></tr>)}</tbody></table></div>
      </Panel>
    </>;
  }

  function kitchenListManagement() {
    if (user.role === "ADMIN") {
      const selectedBranches = priceData.branches.filter(branch =>
        !kitchenListRestaurantFilter || branch.restaurantId === kitchenListRestaurantFilter
      );
      const query = kitchenListSearch.trim().toLowerCase();
      const filteredItems = kitchenListItems.filter(item => {
        const matchesRestaurant = !kitchenListRestaurantFilter || item.restaurantId === kitchenListRestaurantFilter;
        const matchesBranch = !kitchenListBranchFilter || item.branchId === kitchenListBranchFilter;
        const matchesSearch = !query || [
          item.restaurant?.name,
          item.branch?.name,
          item.kitchen?.name,
          item.productName,
          item.categoryName,
          item.createdBy?.name,
          item.sourceVendorName,
          item.sourceVendorPhone
        ].filter(Boolean).join(" ").toLowerCase().includes(query);
        return matchesRestaurant && matchesBranch && matchesSearch;
      });
      const customItems = kitchenListItems.filter(item => !item.productId).length;
      const restaurantCount = new Set(kitchenListItems.map(item => item.restaurantId)).size;
      return <>
        {heading("Kitchen lists", "Review restaurant-team wishlists by restaurant, branch, and kitchen.")}
        <div className="notice">Wishlist entries are separate from the shared catalog. Custom products and category names are not added to the master list unless you create them explicitly in Product catalog and Categories.</div>
        <div className="grid stats-grid kitchen-list-stats">
          <Stat title="Wishlist items" value={String(kitchenListItems.length).padStart(2, "0")} note="Across all restaurant kitchens" icon="☆" />
          <Stat title="Custom product requests" value={String(customItems).padStart(2, "0")} note="Not linked to a catalog product" icon="＋" />
          <Stat title="Restaurants with lists" value={String(restaurantCount).padStart(2, "0")} note="Restaurant partners represented" icon="♧" />
        </div>
        <Panel title={`Restaurant kitchen-list items · ${filteredItems.length}`} subtitle="Review custom items and contact their listed suppliers about joining Earthyuja." action={<div className="toolbar kitchen-list-admin-filters">
          <input className="search-input" aria-label="Search kitchen lists" placeholder="Search product, category, or kitchen" value={kitchenListSearch} onChange={event => setKitchenListSearch(event.target.value)} />
          <select className="select-input" aria-label="Filter by restaurant" value={kitchenListRestaurantFilter} onChange={event => { setKitchenListRestaurantFilter(event.target.value); setKitchenListBranchFilter(""); }}><option value="">All restaurants</option>{directory.restaurants.map(restaurant => <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>)}</select>
          <select className="select-input" aria-label="Filter by branch" value={kitchenListBranchFilter} onChange={event => setKitchenListBranchFilter(event.target.value)}><option value="">All branches</option>{selectedBranches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
        </div>}>
          <div className="table-wrap">
            <table className="kitchen-list-admin-table"><thead><tr><th>Restaurant</th><th>Branch / kitchen</th><th>Product</th><th>Requested category</th><th>Unit</th><th>External vendor</th><th>Added by</th><th>Type</th></tr></thead>
              <tbody>{filteredItems.map(item => <tr key={item.id}>
                <td><strong>{item.restaurant?.name || "Restaurant"}</strong></td>
                <td><strong>{item.branch?.name || "—"}</strong><span className="table-sub">{item.kitchen?.name || "Kitchen"}</span></td>
                <td><strong>{item.productName}</strong></td>
                <td><span className="vendor-category-chip">{item.categoryName}</span></td>
                <td>{item.unit || "—"}</td>
                <td>{item.sourceVendorName && <strong>{item.sourceVendorName}</strong>}{item.sourceVendorPhone && <a className="kitchen-list-vendor-phone" href={`tel:${item.sourceVendorPhone.replace(/[^\d+]/g, "")}`}>{item.sourceVendorPhone}</a>}{!item.sourceVendorName && !item.sourceVendorPhone && "—"}</td>
                <td>{item.createdBy?.name || "Former user"}</td>
                <td><span className={`vendor-offer-status ${item.productId ? "active" : "inactive"}`}>{item.productId ? "Catalog product" : "Custom wishlist item"}</span></td>
              </tr>)}</tbody>
            </table>
            {!filteredItems.length && <div className="empty-state">{kitchenListItems.length ? "No kitchen-list items match these filters." : "Restaurant kitchens have not added any wishlist items yet."}</div>}
          </div>
        </Panel>
      </>;
    }

    const currentItems = kitchenListItems.filter(item => item.kitchenId === kitchenId);
    const groupedItems = currentItems.reduce((groups, item) => {
      const categoryName = item.categoryName || "Uncategorized";
      if (!groups[categoryName]) groups[categoryName] = [];
      groups[categoryName].push(item);
      return groups;
    }, {});
    return <>
      {heading("Kitchen list", "Save regular needs and request products that are not available in your order catalog.")}
      <div className="notice kitchen-list-notice">Each kitchen has its own shared list. Items you type here stay as wishlist requests; they do not create products or categories in the shared catalog.</div>
      <Panel title="Choose a kitchen" subtitle="Owners can manage any kitchen; branch and kitchen managers are limited to their assigned scope.">
        <div className="panel-body kitchen-list-kitchen-picker">
        <label className="field">Kitchen<select value={kitchenId} onChange={event => { setKitchenId(event.target.value); setSelected({}); setKitchenListCategoryId("all"); }} required>{restaurantKitchens.map(item => <option key={item.id} value={item.id}>{item.branch?.name ? `${item.branch.name} · ` : ""}{item.name}</option>)}</select></label>
          <span className="kitchen-list-count">{currentItems.length} {currentItems.length === 1 ? "saved item" : "saved items"}</span>
        </div>
      </Panel>
      <div className="grid kitchen-list-forms spaced-panel">
        <Panel title="Add from the order catalog" subtitle="Save an item currently available to this kitchen for quicker repeat ordering.">
          <form className="panel-body form-stack" onSubmit={addKitchenListProduct}>
            <label className="field">Available product<select required value={kitchenListProductId} onChange={event => setKitchenListProductId(event.target.value)}><option value="">Choose a product…</option>{products.filter(product => !currentItems.some(item =>
              item.productId === product.id || (
                !item.productId
                && item.productName.toLowerCase() === product.name.toLowerCase()
                && item.categoryName.toLowerCase() === (product.category?.name || "Uncategorized").toLowerCase()
              )
            )).map(product => <option key={product.id} value={product.id}>{product.category?.name || "Uncategorized"} · {product.name}</option>)}</select></label>
            <button type="submit" className="button button-primary" disabled={busy || !kitchenId || !kitchenListProductId}>Add to kitchen list</button>
          </form>
        </Panel>
        <Panel title={editingKitchenListId ? "Edit wishlist item" : "Request an unavailable product"} subtitle="Enter the product details and, if known, its separate vendor.">
          <form className="panel-body form-stack" onSubmit={saveKitchenListCustomItem}>
            <label className="field">Product name<input required minLength="2" maxLength="80" placeholder="e.g. Purple cabbage" value={kitchenListForm.productName} onChange={event => setKitchenListForm(value => ({ ...value, productName: event.target.value }))} /></label>
            <label className="field">Category<input required minLength="2" maxLength="80" placeholder="e.g. Vegetables, Fruits" value={kitchenListForm.categoryName} onChange={event => setKitchenListForm(value => ({ ...value, categoryName: event.target.value }))} /></label>
            <label className="field">Preferred unit (optional)<input maxLength="24" placeholder="kg, bunch, piece" value={kitchenListForm.unit} onChange={event => setKitchenListForm(value => ({ ...value, unit: event.target.value }))} /></label>
            <label className="field">Vendor name (optional)<input maxLength="120" placeholder="e.g. Green Valley Produce" value={kitchenListForm.sourceVendorName} onChange={event => setKitchenListForm(value => ({ ...value, sourceVendorName: event.target.value }))} /></label>
            <label className="field">Vendor phone (optional)<input type="tel" maxLength="32" placeholder="Phone number" value={kitchenListForm.sourceVendorPhone} onChange={event => setKitchenListForm(value => ({ ...value, sourceVendorPhone: event.target.value }))} /></label>
            <p className="kitchen-list-vendor-help">The restaurant team and admin can see these details. Admins can contact the vendor about joining Earthyuja.</p>
            <div className="catalog-form-actions"><button type="submit" className="button button-primary" disabled={busy || !kitchenId}>{editingKitchenListId ? "Save changes" : "Add wishlist item"}</button>{editingKitchenListId && <button type="button" className="button button-secondary" onClick={() => { setEditingKitchenListId(""); setKitchenListForm({ productName: "", categoryName: "", unit: "", sourceVendorName: "", sourceVendorPhone: "" }); }}>Cancel edit</button>}</div>
          </form>
        </Panel>
      </div>
      <Panel className="spaced-panel" title={`Saved items · ${currentItems.length}`} subtitle="Catalog products can also be added to an order from the Kitchen list category.">
        {Object.keys(groupedItems).length ? <div className="kitchen-list-groups">{Object.entries(groupedItems).sort(([left], [right]) => left.localeCompare(right)).map(([categoryName, items]) => <section className="kitchen-list-group" key={categoryName}>
          <div className="kitchen-list-group-heading"><h3>{categoryName}</h3><span>{items.length}</span></div>
          <div className="kitchen-list-rows">{items.map(item => {
            const availableProduct = products.some(product =>
              product.id === item.productId || (
                product.name.toLowerCase() === item.productName.toLowerCase()
                && (product.category?.name || "Uncategorized").toLowerCase() === item.categoryName.toLowerCase()
              )
            );
            return <article className="kitchen-list-row" key={item.id}>
              <span className="kitchen-list-item-icon">{availableProduct ? "✓" : "＋"}</span>
              <div className="kitchen-list-item-main"><strong>{item.productName}</strong><small>{item.unit || "Unit to be confirmed"} · {availableProduct ? "Available to order" : "Wishlist request · not added to catalog"}</small></div>
              <div className="table-actions">{!item.productId && <button type="button" className="button button-secondary button-small" onClick={() => editKitchenListItem(item)}>Edit</button>}<button type="button" className="button button-danger button-small" disabled={busy} onClick={() => removeKitchenListItem(item)}>Remove</button></div>
            </article>;
          })}</div>
        </section>)}</div> : <div className="empty-state">This kitchen list is empty. Add a product from the order catalog or request an unavailable item above.</div>}
      </Panel>
    </>;
  }

  function branchManagement() {
    return <>
      {heading("Branches", "Manage restaurant locations and branch manager accounts.")}
      {user.role === "RESTAURANT_OWNER" && <Panel title="Create a branch" subtitle="Each branch starts with a Meal kitchen. Provide a unique username and temporary password for its manager.">
        <form className="panel-body form-stack" onSubmit={createBranch}>
          <div className="form-row"><label className="field">Branch name<input required minLength="2" value={branchForm.name} onChange={event => setBranchForm(value => ({ ...value, name: event.target.value }))} /></label><label className="field">Location<input value={branchForm.location} onChange={event => setBranchForm(value => ({ ...value, location: event.target.value }))} /></label></div>
          <div className="form-row"><label className="field">Manager name<input required minLength="2" value={branchForm.managerName} onChange={event => setBranchForm(value => ({ ...value, managerName: event.target.value }))} /></label><label className="field">Username<input required minLength="3" value={branchForm.username} onChange={event => setBranchForm(value => ({ ...value, username: event.target.value }))} /></label><label className="field">Phone number<input required type="tel" minLength="8" maxLength="20" value={branchForm.managerPhone} onChange={event => setBranchForm(value => ({ ...value, managerPhone: event.target.value }))} /></label><label className="field">Temporary password<input required type="password" minLength="12" value={branchForm.temporaryPassword} onChange={event => setBranchForm(value => ({ ...value, temporaryPassword: event.target.value }))} /></label></div>
          <button className="button button-primary" disabled={busy}>Create branch</button>
        </form>
      </Panel>}
      {user.role === "RESTAURANT_OWNER" && <Panel className="spaced-panel" title="Add a manager to an existing branch" subtitle="Use this for the default branch or a branch created without its manager account.">
        <form className="panel-body form-stack" onSubmit={createBranchManager}>
          <label className="field">Branch<select required value={branchManagerForm.branchId} onChange={event => setBranchManagerForm(value => ({ ...value, branchId: event.target.value }))}><option value="">Select a branch</option>{branches.filter(branch => !branch.users?.some(account => account.role === "BRANCH_MANAGER")).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <div className="form-row"><label className="field">Manager name<input required minLength="2" value={branchManagerForm.managerName} onChange={event => setBranchManagerForm(value => ({ ...value, managerName: event.target.value }))} /></label><label className="field">Username<input required minLength="3" value={branchManagerForm.username} onChange={event => setBranchManagerForm(value => ({ ...value, username: event.target.value }))} /></label><label className="field">Phone number<input required type="tel" minLength="8" maxLength="20" value={branchManagerForm.managerPhone} onChange={event => setBranchManagerForm(value => ({ ...value, managerPhone: event.target.value }))} /></label><label className="field">Temporary password<input required type="password" minLength="12" value={branchManagerForm.temporaryPassword} onChange={event => setBranchManagerForm(value => ({ ...value, temporaryPassword: event.target.value }))} /></label></div>
          <button className="button button-primary" disabled={busy || !branchManagerForm.branchId}>Create branch manager</button>
        </form>
      </Panel>}
      <Panel className="spaced-panel" title="Your branches">
        <div className="panel-body activity-list">{branches.map(branch => { const manager = branch.users?.find(account => account.role === "BRANCH_MANAGER"); return <div className="activity" key={branch.id}><span className="avatar">{branch.name.slice(0, 2).toUpperCase()}</span><div><strong>{branch.name}{branch.isDefault ? " · Default" : ""}</strong><small>{branch.location || "No location"} · {manager ? `${manager.name}${manager.phone ? ` · ${manager.phone}` : ""}` : "No branch manager assigned"}</small></div></div>; })}{!branches.length && <div className="empty-state">No branches found.</div>}</div>
      </Panel>
    </>;
  }

  function kitchenManagement() {
    const canCreateKitchen = ["RESTAURANT_OWNER", "BRANCH_MANAGER"].includes(user.role);
    return <>
      {heading("Kitchens", "Manage kitchens and create kitchen manager accounts.")}
      {canCreateKitchen && <Panel title="Create a kitchen and kitchen manager" subtitle="Choose the branch this kitchen belongs to.">
        <form className="panel-body form-stack" onSubmit={createKitchen}>
          <div className="form-row"><label className="field">Branch<select required value={kitchenForm.branchId} disabled={user.role === "BRANCH_MANAGER"} onChange={event => setKitchenForm(value => ({ ...value, branchId: event.target.value }))}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label className="field">Kitchen name<input required minLength="2" value={kitchenForm.name} onChange={event => setKitchenForm(value => ({ ...value, name: event.target.value }))} /></label><label className="field">Manager name<input required minLength="2" value={kitchenForm.managerName} onChange={event => setKitchenForm(value => ({ ...value, managerName: event.target.value }))} /></label><label className="field">Username<input required minLength="3" value={kitchenForm.username} onChange={event => setKitchenForm(value => ({ ...value, username: event.target.value }))} /></label><label className="field">Phone number<input required type="tel" minLength="8" maxLength="20" value={kitchenForm.managerPhone} onChange={event => setKitchenForm(value => ({ ...value, managerPhone: event.target.value }))} /></label><label className="field">Temporary password<input required type="password" minLength="12" value={kitchenForm.temporaryPassword} onChange={event => setKitchenForm(value => ({ ...value, temporaryPassword: event.target.value }))} /></label></div>
          <button className="button button-primary" disabled={busy || !kitchenForm.branchId}>Create kitchen</button>
        </form>
      </Panel>}
      <Panel className="spaced-panel" title="Your kitchens">
        <div className="panel-body activity-list">{branches.flatMap(branch => (branch.kitchens || []).map(kitchen => ({ ...kitchen, branchName: branch.name }))).map(kitchen => <div className="activity" key={kitchen.id}><span className="avatar">{kitchen.name.slice(0, 2).toUpperCase()}</span><div><strong>{kitchen.name}</strong><small>{kitchen.branchName}</small></div></div>)}{!branches.some(branch => branch.kitchens?.length) && <div className="empty-state">No kitchens found.</div>}</div>
      </Panel>
    </>;
  }

  function dashboard() {
    if (user.role === "ADMIN") {
      const needsAttention = orders.filter(order => ["PENDING_ASSIGNMENT", "PENDING_APPROVAL", "AVAILABILITY_REPORTED", "DISPATCHED", "RECEIVED"].includes(order.status));
      return <div className="role-dashboard admin-dashboard">
        {heading("Good morning", "A clear view of today's supply network.", <button className="button button-primary" onClick={() => setPage("Orders")}>Review orders</button>)}
        <div className="grid stats-grid">
          <Stat title="Active orders" value={String(activeOrders.length).padStart(2, "0")} note="Across all kitchens" icon="▤" />
          <Stat title="Needs attention" value={String(needsAttention.length).padStart(2, "0")} note="Assignment or availability" icon="!" />
          <Stat title="Restaurant kitchens" value={String(directory.restaurants.reduce((sum, item) => sum + item.kitchens.length, 0)).padStart(2, "0")} note={`${directory.restaurants.length} restaurant partners`} icon="♧" />
          <Stat title="Active vendors" value={String(directory.vendors.length).padStart(2, "0")} note="Supply partners" icon="✳" />
        </div>
        <div className="grid dashboard-grid">
          <Panel title="Recent orders" subtitle="Latest activity from restaurant kitchens" action={<button className="link-button" onClick={() => setPage("Orders")}>View all →</button>}>
            <div className="order-list">{orders.slice(0, 5).map(order => <OrderRow key={order.id} order={order} role={user.role} />)}</div>
          </Panel>
          <Panel title="Needs a closer look" subtitle="Exceptions and first-time orders">
            <div className="panel-body activity-list">{needsAttention.slice(0, 5).map(order => <div className="activity" key={order.id}><span className="activity-icon warning">!</span><div><strong>{order.reference} · {statusLabels[order.status]}</strong><small>{order.restaurant.name} · {order.kitchen.name}</small><button className="link-button" onClick={() => setPage("Orders")}>Review order →</button></div></div>)}{!needsAttention.length && <p className="empty-state">All caught up.</p>}</div>
          </Panel>
          <Panel title="Supply network" subtitle="Current partner directory" action={<button className="link-button" onClick={() => setPage("Restaurants & vendors")}>Manage →</button>}>
            <div className="panel-body activity-list">{directory.vendors.slice(0, 5).map(vendor => <div className="activity" key={vendor.id}><span className="avatar">{vendor.name.slice(0, 2).toUpperCase()}</span><div><strong>{vendor.name}</strong><small>{activeOrders.filter(order => order.items.some(item => item.vendorId === vendor.id)).length} active orders</small></div></div>)}</div>
          </Panel>
          <Panel title="Seasonal picks" subtitle="Suggestions only — no automatic orders">
            <div className="panel-body"><div className="insight-card"><span className="insight-label">✳ Kitchen intelligence</span><h3>Fresh this season</h3><p>{products.filter(item => item.season === "In season").slice(0, 3).map(item => item.name).join(", ") || "Add seasonal products to your catalog."} are currently listed as in season.</p></div></div>
          </Panel>
        </div>
      </div>;
    }
    if (user.role === "VENDOR") {
      const pending = orders.filter(order => order.items.some(item => item.availability === "UNREVIEWED"));
      return <div className="role-dashboard vendor-dashboard">
        {heading("Your order board", "Review assigned kitchen orders and keep availability up to date.", <button className="button button-primary" onClick={() => setPage("Orders")}>Open order board</button>)}
        <div className="notice">Restaurant and kitchen identities are hidden. Report unavailable items so the admin can coordinate next steps.</div>
        <div className="grid stats-grid">
          <Stat title="Active orders" value={String(activeOrders.length).padStart(2, "0")} note="Assigned to your team" icon="▤" />
          <Stat title="Needs review" value={String(pending.length).padStart(2, "0")} note="Items awaiting availability" icon="◷" />
          <Stat title="Reported items" value={String(orders.filter(order => order.status === "AVAILABILITY_REPORTED").length).padStart(2, "0")} note="Awaiting admin review" icon="!" />
          <Stat title="Completed" value={String(orders.filter(order => order.status === "CLOSED").length).padStart(2, "0")} note="Orders marked closed" icon="✓" />
        </div>
        <Panel title="Latest orders" subtitle="Only items routed to your vendor account are shown" action={<button className="link-button" onClick={() => setPage("Orders")}>Open board →</button>}>
          <div className="order-list">{orders.slice(0, 5).map(order => <OrderRow key={order.id} order={order} role={user.role} />)}</div>
        </Panel>
      </div>;
    }
    const last = orders[0];
    const mayConfirmReceipt = (user.role === "RESTAURANT_OWNER" && branchCount <= 1)
      || (user.role === "BRANCH_MANAGER" && branchCount > 1);
    const dispatchedOrders = orders.filter(order => order.status === "DISPATCHED");
    return <div className="role-dashboard restaurant-dashboard">
      {heading("Good morning", "Fresh orders, kitchen by kitchen.", <button className="button button-primary" onClick={() => { setSelected({}); setEditingOrder(null); setKitchenId(restaurantKitchens[0]?.id || ""); setPage("New order"); }}>＋ Create an order</button>)}
      <div className="grid stats-grid">
        <Stat title="Open orders" value={String(activeOrders.length).padStart(2, "0")} note="Across your kitchens" icon="▤" />
        <Stat title="Your kitchens" value={String(restaurantKitchens.length).padStart(2, "0")} note="Order independently" icon="♧" />
        <Stat title="Last order" value={last ? when(last.createdAt) : "—"} note={last?.kitchen || "No orders yet"} icon="◷" />
        <Stat title="Seasonal picks" value={String(products.filter(item => item.season === "In season").length).padStart(2, "0")} note="Fresh suggestions today" icon="✳" />
      </div>
      <div className="grid dashboard-grid">
        <Panel title="Recent orders" subtitle="Your kitchens' latest requests" action={<button className="link-button" onClick={() => setPage("Order history")}>Full history →</button>}>
          <div className="order-list">{orders.slice(0, 5).map(order => <OrderRow key={order.id} order={order} role={user.role} />)}</div>
        </Panel>
        <Panel title="Kitchen intelligence" subtitle="Suggestions from your history and season">
          <div className="panel-body"><div className="insight-card"><span className="insight-label">✳ Seasonal suggestion</span><h3>A little greener this week</h3><p>{products.filter(item => item.season === "In season").slice(0, 3).map(item => item.name).join(", ") || "Seasonal vegetables"} may be worth considering. Suggestions never place orders automatically.</p><button className="link-button" onClick={() => setPage("Kitchen intelligence")}>Explore insights →</button></div></div>
        </Panel>
      </div>
      {mayConfirmReceipt && dispatchedOrders.length > 0 && <Panel className="spaced-panel" title={`Dispatched orders · ${dispatchedOrders.length}`} subtitle="Confirm receipt after the delivery arrives.">
        <div className="panel-body activity-list">{dispatchedOrders.map(order => <div className="activity" key={order.id}>
          <span className="activity-icon">✓</span>
          <div><strong>{order.reference} · {order.branch?.name ? `${order.branch.name} · ` : ""}{order.kitchen}</strong><small>{order.items.map(quantityText).join(", ")}</small></div>
          <button className="button button-primary button-small" onClick={() => markOrderReceived(order)} disabled={busy}>Confirm received</button>
        </div>)}</div>
      </Panel>}
    </div>;
  }

  function orderHistory() {
    if (user.role === "ADMIN") return orderManagement();
    if (user.role === "VENDOR") return vendorOrders();
    const mayConfirmReceipt = (user.role === "RESTAURANT_OWNER" && branchCount <= 1)
      || (user.role === "BRANCH_MANAGER" && branchCount > 1);
    const renderOrder = order => <div className="history-row" key={order.id}>
      <div className="order-main"><strong>{order.reference} · {order.branch?.name ? `${order.branch.name} · ` : ""}{order.kitchen}</strong><small>{order.items.map(quantityText).join(", ")}{order.items.some(item => item.availability === "UNAVAILABLE") ? ` · Unavailable: ${order.items.filter(item => item.availability === "UNAVAILABLE").map(item => `${item.product.name}${item.unavailableNote ? ` (${item.unavailableNote})` : ""}`).join(", ")}` : ""}</small></div>
      <div className="order-qty">{when(order.createdAt)}</div><button type="button" className="status-detail-trigger" onClick={() => setDispatchStatusOrder(order)} aria-label={`View dispatch details for order ${order.reference}`}><Badge status={order.status} /><span>View dispatch</span></button>
      <div className="table-actions"><button className="button button-secondary button-small" onClick={() => showOrderHistory(order)}>History</button>{order.status === "PENDING_APPROVAL" && order.items.some(item => item.availability === "UNAVAILABLE" && item.vendorId) && <span className="table-sub">Waiting for admin to resolve unavailable products</span>}{order.status === "PENDING_APPROVAL" && !order.items.some(item => item.availability === "UNAVAILABLE" && item.vendorId) && ["RESTAURANT_OWNER", "BRANCH_MANAGER"].includes(user.role) && <button className="button button-primary button-small" onClick={() => openQuoteReview(order)} disabled={busy}>Review quote</button>}{order.status === "DISPATCHED" && mayConfirmReceipt && <button className="button button-primary button-small" onClick={() => markOrderReceived(order)} disabled={busy}>Confirm received</button>}{!["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status) && <><button className="button button-secondary button-small" onClick={() => startEdit(order)}>Edit</button><button className="button button-danger button-small" onClick={() => cancelOrder(order)} disabled={busy}>Cancel</button></>}</div>
    </div>;
    const branchOrderGroups = user.role === "RESTAURANT_OWNER"
      ? [...orders.reduce((groups, order) => {
        const branchName = order.branch?.name || "Other / no branch";
        if (!groups.has(branchName)) groups.set(branchName, []);
        groups.get(branchName).push(order);
        return groups;
      }, new Map())].sort(([left], [right]) => left.localeCompare(right))
      : null;
    return <>
      {heading("Order history", "Track order status and update active requests.")}
      {branchOrderGroups
        ? orders.length
          ? branchOrderGroups.map(([branchName, branchOrders]) => <Panel key={branchName} className="spaced-panel" title={`${branchName} · ${branchOrders.length} ${branchOrders.length === 1 ? "order" : "orders"}`} subtitle="Previous quantities are remembered by kitchen."><div className="order-list">{branchOrders.map(renderOrder)}</div></Panel>)
          : <Panel title="Order history"><div className="empty-state">No orders yet. Create your first kitchen order.</div></Panel>
        : <Panel title="All kitchen orders" subtitle="Previous quantities are remembered by kitchen.">{orders.length ? <div className="order-list">{orders.map(renderOrder)}</div> : <div className="empty-state">No orders yet. Create your first kitchen order.</div>}</Panel>}
    </>;
  }

  function dispatchStatusModal(order, showVendors) {
    const groups = order.items.reduce((result, item) => {
      const groupName = showVendors
        ? item.vendorId ? item.vendorName || "Vendor" : "Not assigned"
        : "Order products";
      if (!result.has(groupName)) result.set(groupName, []);
      result.get(groupName).push(item);
      return result;
    }, new Map());
    const dispatchedCount = order.items.filter(item => item.dispatchedAt).length;
    const pendingCount = order.items.filter(item => !item.dispatchedAt && item.availability !== "UNAVAILABLE").length;
    const unavailableCount = order.items.filter(item => item.availability === "UNAVAILABLE").length;
    return <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget) setDispatchStatusOrder(null); }}><section className="modal dispatch-status-modal" role="dialog" aria-modal="true" aria-labelledby="dispatch-status-title">
      <div className="modal-head"><div><h2 id="dispatch-status-title">Dispatch status</h2><small>{order.reference} · {order.branch?.name ? `${order.branch.name} · ` : ""}{typeof order.kitchen === "string" ? order.kitchen : order.kitchen?.name || "Kitchen"}</small></div><button type="button" className="modal-close" onClick={() => setDispatchStatusOrder(null)} aria-label="Close dispatch details">×</button></div>
      <div className="dispatch-status-groups">{[...groups.entries()].map(([groupName, items]) => <section className="dispatch-vendor-group" key={groupName}>
        <h3>{showVendors ? groupName : "Order products"}</h3>
        <div className="dispatch-item-list">{items.map(item => {
          let state = "Not yet dispatched";
          if (item.dispatchedAt) state = "Dispatched";
          else if (item.availability === "UNAVAILABLE") {
            state = !showVendors && item.sourceSeparately
              ? "Unavailable — source separately"
              : showVendors && !item.vendorId
                ? "Restaurant sourcing separately"
                : "Unavailable — admin action required";
          }
          else if (order.status === "PENDING_ASSIGNMENT") state = "Awaiting admin assignment";
          else if (order.status === "PENDING_APPROVAL") state = "Awaiting restaurant approval";
          else if (showVendors && !item.vendorId) state = "Not assigned";
          else if (item.availability === "UNREVIEWED") state = "Awaiting vendor update";
          const eligibleVendors = showVendors && item.availability === "UNAVAILABLE" && item.vendorId
            ? directory.vendors.filter(vendor =>
              vendor.id !== item.vendorId
              && vendor.products?.some(offer => offer.productId === item.productId)
            )
            : [];
          return <div className="dispatch-item-row" key={item.id}>
            <div className="dispatch-item-product"><strong>{item.product.name}</strong><small>{item.quantity} {item.product.unit}{item.note ? ` · ${item.note}` : ""}{item.unavailableNote ? ` · ${item.unavailableNote}` : ""}</small></div>
            <div className={`dispatch-item-state ${item.dispatchedAt ? "complete" : item.availability === "UNAVAILABLE" ? "unavailable" : ""}`}><span>{state}</span>{item.dispatchedAt && <small>{new Date(item.dispatchedAt).toLocaleString()}</small>}
              {showVendors && item.availability === "UNAVAILABLE" && item.vendorId && <div className="dispatch-admin-actions">
                <select className="inline-select" aria-label={`Replacement vendor for ${item.product.name}`} value={dispatchVendorSelections[item.id] || ""} onChange={event => setDispatchVendorSelections(current => ({ ...current, [item.id]: event.target.value }))}>
                  <option value="">Reassign to vendor…</option>{eligibleVendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
                </select>
                <button type="button" className="button button-primary button-small" disabled={busy || !dispatchVendorSelections[item.id]} onClick={() => resolveUnavailableItem(order, item, "REASSIGN_ITEM")}>Reassign product</button>
                <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => resolveUnavailableItem(order, item, "CONTINUE_ITEM")}>Continue without vendor</button>
                {!eligibleVendors.length && <small>No other vendor currently offers this product.</small>}
              </div>}
            </div>
          </div>;
        })}</div>
      </section>)}</div>
      <div className="dispatch-status-footer"><span>{dispatchedCount} dispatched</span><span>{pendingCount} not yet dispatched</span><span>{unavailableCount} unavailable</span></div>
    </section></div>;
  }

  function orderManagement() {
    const needsReview = filteredOrders.filter(order =>
      order.items.some(item => item.availability === "UNAVAILABLE" && item.vendorId)
    );
    return <>
      {heading("Order management", "Review requests, assign suppliers, and resolve unavailable items.", <button className="button button-secondary button-small" onClick={refreshOrdersNow}>Refresh orders</button>)}
      <Panel title={`All orders · ${filteredOrders.length}`} action={<div className="toolbar"><input className="search-input" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search orders" /><select className="select-input" value={orderFilter} onChange={event => setOrderFilter(event.target.value)}><option value="ALL">All statuses</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>}>
        <div className="table-wrap"><table><thead><tr><th>Order</th><th>Restaurant / kitchen</th><th>Items</th><th>Supplier</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {filteredOrders.map(order => {
            const supplierNames = [...new Set(order.items.map(item => item.vendorName).filter(name => name && name !== "Unassigned"))];
            const proposedAssignmentReady = order.items.every(item => item.vendorId);
            const needsAdminAction = order.items.some(item => item.availability === "UNAVAILABLE" && item.vendorId);
            return <tr key={order.id} className={needsAdminAction ? "admin-order-needs-action" : ""}>
            <td><strong>{order.reference}</strong><span className="table-sub">{when(order.createdAt)}</span></td>
            <td><strong>{order.restaurant.name}</strong><span className="table-sub">{order.kitchen.name}</span></td>
            <td>{order.items.length} items<span className="table-sub">{order.items.map(quantityText).join(", ")}</span></td>
            <td>{supplierNames.length ? supplierNames.join(", ") : "Needs assignment"}<span className="table-sub">{order.items.filter(item => !item.vendorId).length ? `${order.items.filter(item => !item.vendorId).length} item(s) need a supplier` : `${supplierNames.length} supplier(s) suggested`}</span></td><td><button type="button" className="status-detail-trigger" onClick={() => setDispatchStatusOrder(order)} aria-label={`View dispatch details for order ${order.reference}`}><Badge status={order.status} /><span>View item details</span></button></td>
            <td><div className="table-actions">
              <button className="button button-secondary button-small" onClick={() => showOrderHistory(order)}>History</button>
              {["PENDING_ASSIGNMENT", "PENDING_APPROVAL"].includes(order.status) && <>
                <button className="button button-secondary button-small" onClick={() => openOrderReview(order)}>Change suppliers</button>
                {order.status === "PENDING_ASSIGNMENT" && <button className="button button-primary button-small" disabled={busy || !proposedAssignmentReady} onClick={() => approveSuggestedVendors(order)}>Use category priority</button>}
              </>}
              {order.status === "RECEIVED" && <button className="button button-secondary button-small" onClick={() => closeOrder(order)} disabled={busy}>Close order</button>}
              {order.status === "DISPATCHED" && <small className="table-sub">Waiting for restaurant to confirm receipt.</small>}
            </div></td>
          </tr>;
          })}
        </tbody></table>{!filteredOrders.length && <div className="empty-state">No matching orders.</div>}</div>
      </Panel>
      {needsReview.length > 0 && <Panel className="spaced-panel admin-action-panel" title={`Admin action required · ${needsReview.length}`} subtitle="Resolve each unavailable product before any vendor can dispatch.">
        <div className="order-list">{needsReview.map(order => <div className="order-row admin-action-row" key={order.id}><div className="order-main"><strong>{order.reference} · {order.restaurant.name}</strong><small>{order.items.filter(item => item.availability === "UNAVAILABLE" && item.vendorId).map(item => `${item.product.name}: ${item.unavailableNote || "Unavailable"}`).join("; ")}</small></div><button type="button" className="button button-primary button-small" onClick={() => setDispatchStatusOrder(order)}>Review unavailable products</button></div>)}</div>
      </Panel>}
    </>;
  }

  function vendorOrders() {
    return <>
      {heading("Kitchen orders", "Review each vegetable and report availability to the admin.")}
      <div className="notice">Restaurant and kitchen identities are not included in your orders. You only see vegetables routed to your vendor account.</div>
      {orders.map(order => {
        const unreviewedItems = order.items.filter(item => item.availability === "UNREVIEWED");
        const canReviewAvailability = ["ASSIGNED", "REASSIGNED", "PARTIALLY_AVAILABLE", "AVAILABILITY_REPORTED"].includes(order.status);
        const hasUnavailableItems = order.items.some(item => item.availability === "UNAVAILABLE");
        const adminDecisionPending = order.availabilityDecisionPending
          || order.status === "AVAILABILITY_REPORTED"
          || order.items.some(item => item.availability === "UNAVAILABLE" && item.vendorId);
        const pendingDispatch = order.items.filter(item => item.availability !== "UNAVAILABLE" && !item.dispatchedAt);
        const dispatchComplete = pendingDispatch.length === 0;
        return <Panel key={order.id} title={`Kitchen order ${order.reference}`} subtitle={`${when(order.createdAt)} · ${order.items.length} items assigned to you`} action={<div className="table-actions"><Badge status={order.status} />{canReviewAvailability && unreviewedItems.length > 0 && <button className="button button-primary button-small" onClick={() => vendorMarkRemainingAvailable(order)} disabled={busy}>{hasUnavailableItems ? "Rest all available" : "All available"}</button>}{canReviewAvailability && unreviewedItems.length === 0 && adminDecisionPending && <span className="vendor-dispatch-waiting">Waiting for admin decision on unavailable items</span>}{canReviewAvailability && unreviewedItems.length === 0 && !adminDecisionPending && !dispatchComplete && <button className="button button-primary button-small" onClick={() => markOrderDispatched(order)} disabled={busy}>Mark my items dispatched</button>}{canReviewAvailability && unreviewedItems.length === 0 && !adminDecisionPending && dispatchComplete && <span className="table-sub">{order.items.some(item => item.dispatchedAt) ? "Your items dispatched" : "No available items to dispatch"}</span>}</div>}>
        <div className="table-wrap"><table><thead><tr><th>Vegetable</th><th>Quantity</th><th>Preparation notes</th><th>Availability</th><th>Update</th></tr></thead><tbody>
          {order.items.map(item => <tr key={item.id}><td><strong>{item.product.emoji} {item.product.name}</strong></td><td>{item.quantity} {item.product.unit}</td><td>{item.note || "—"}{item.unavailableNote && <span className="table-sub">{item.unavailableNote}</span>}</td><td>{item.availability === "AVAILABLE" ? <span className="badge">Available</span> : item.availability === "UNAVAILABLE" ? <span className="badge red">Unavailable</span> : <span className="badge amber">Not reviewed</span>}</td>
            <td>{canReviewAvailability && item.availability === "UNREVIEWED" ? <div className="availability-actions"><input className="note-input" id={`availability-${item.id}`} placeholder="Optional note" /><button className="button button-danger button-small" onClick={() => vendorAvailability(order, item, false, document.getElementById(`availability-${item.id}`).value)}>Unavailable</button></div> : <span className="table-sub">No action needed</span>}</td>
          </tr>)}
        </tbody></table></div>
      </Panel>;
      })}
      {!orders.length && <Panel title="Your order board"><div className="empty-state">No approved orders are currently routed to your vendor account. Orders with a price quote appear here after the restaurant owner or branch manager approves them.</div></Panel>}
    </>;
  }

  function newOrder() {
    const kitchen = restaurantKitchens.find(item => item.id === kitchenId);
    const previous = previousItems(kitchen?.id);
    const cart = Object.entries(selected).filter(([, item]) => item.checked);
    const currentKitchenItems = kitchenListItems.filter(item => item.kitchenId === kitchenId);
    const kitchenListProducts = currentKitchenItems.map(entry => {
      const availableProduct = entry.productId
        ? products.find(product => product.id === entry.productId)
        : products.find(product =>
          product.name.toLowerCase() === entry.productName.toLowerCase()
          && (product.category?.name || "Uncategorized").toLowerCase() === entry.categoryName.toLowerCase()
        );
      const categoryName = availableProduct?.category?.name || entry.categoryName || "Uncategorized";
      const categoryKey = categoryName.toLowerCase();
      const catalogCategory = availableProduct?.category || products.find(product =>
        (product.category?.name || "Uncategorized").toLowerCase() === categoryKey
      )?.category;
      return {
        ...(availableProduct || {}),
        id: availableProduct?.id || `kitchen-list-${entry.id}`,
        name: availableProduct?.name || entry.productName,
        unit: availableProduct?.unit || entry.unit || "",
        emoji: availableProduct?.emoji || "",
        imageUrl: availableProduct?.imageUrl || "",
        season: availableProduct?.season || "Wishlist request",
        category: catalogCategory || { id: `kitchen-list-${categoryKey}`, name: categoryName },
        kitchenListAvailable: Boolean(availableProduct),
        kitchenListEntryId: entry.id
      };
    });
    const categoryMap = new Map();
    products.forEach(product => {
      const id = product.category?.id || "uncategorized";
      if (!categoryMap.has(id)) {
        categoryMap.set(id, {
          id,
          name: product.category?.name || "Uncategorized",
          emoji: product.category?.emoji || "",
          imageUrl: product.category?.imageUrl || "",
          count: 0
        });
      }
      categoryMap.get(id).count += 1;
    });
    const categories = [
      ...(products.length ? [{ id: "all", name: "All products", emoji: "▦", imageUrl: "", count: products.length }] : []),
      ...[...categoryMap.values()].sort((left, right) => left.name.localeCompare(right.name)),
      { id: "kitchen-list", name: "Kitchen list", emoji: "☆", imageUrl: "", count: currentKitchenItems.length }
    ];
    const activeCategory = categories.find(category => category.id === orderCategoryId);
    const showCategoryGrid = !orderCategoryId && !productSearch.trim();
    const kitchenListCategoryMap = new Map();
    kitchenListProducts.forEach(product => {
      const id = product.category?.id || "uncategorized";
      if (!kitchenListCategoryMap.has(id)) {
        kitchenListCategoryMap.set(id, {
          id,
          name: product.category?.name || "Uncategorized",
          emoji: product.category?.emoji || "",
          imageUrl: product.category?.imageUrl || "",
          count: 0
        });
      }
      kitchenListCategoryMap.get(id).count += 1;
    });
    const kitchenListCategories = [...kitchenListCategoryMap.values()].sort((left, right) => left.name.localeCompare(right.name));
    const sourceProducts = orderCategoryId === "kitchen-list"
      ? kitchenListProducts.filter(product => kitchenListCategoryId === "all" || product.category?.id === kitchenListCategoryId)
      : products;
    const visibleProducts = sourceProducts.filter(product => {
      const categoryId = product.category?.id || "uncategorized";
      const inCategory = orderCategoryId === "kitchen-list"
        || !orderCategoryId
        || orderCategoryId === "all"
        || categoryId === orderCategoryId;
      const searchText = `${product.name} ${product.category?.name || "Uncategorized"} ${product.unit} ${product.season}`.toLowerCase();
      return inCategory && searchText.includes(productSearch.trim().toLowerCase());
    });
    return <>
      {heading(
        editingOrder ? `Edit ${editingOrder.reference}` : "Build a kitchen order",
        "Choose vegetables, quantities, and any preparation notes.",
        <button type="button" className="button button-secondary order-cart-button" onClick={() => setCartOpen(true)} aria-haspopup="dialog" aria-expanded={cartOpen}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.4a2 2 0 0 0 1.9-1.4L21 9H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>
          <span>Cart</span><span className="order-cart-count">{cart.length}</span>
        </button>
      )}
      <form onSubmit={submitOrder} className="grid order-create-grid">
        <Panel className="order-catalog-panel" title={showCategoryGrid ? "Shop by category" : activeCategory?.name || "Search results"} subtitle="Previous quantities are suggestions—adjust as needed." action={<button type="button" className="link-button" onClick={() => setSelected(current => Object.fromEntries(Object.entries(current).map(([id, item]) => [id, { ...item, quantity: 0 }]))) }>Reset quantities to zero</button>}>
          <div className="order-toolbar">
            <label className="field">Ordering kitchen<select value={kitchenId} onChange={event => { setKitchenId(event.target.value); setSelected({}); setKitchenListCategoryId("all"); }} required>{restaurantKitchens.map(item => <option key={item.id} value={item.id}>{item.branch?.name ? `${item.branch.name} · ` : ""}{item.name}</option>)}</select></label>
            <label className="field order-search-field">Search products<input value={productSearch} onChange={event => setProductSearch(event.target.value)} placeholder="Search products or categories" /></label>
            <div className="order-last-ordered"><strong>Previous order</strong><span>{orders.find(order => order.kitchenId === kitchen?.id) ? `Last ordered ${when(orders.find(order => order.kitchenId === kitchen?.id).createdAt)}` : "No previous order for this kitchen yet."}</span></div>
          </div>
          {showCategoryGrid ? <div className="shop-category-grid">
              {categories.map(category => <button type="button" className={`shop-category-card ${category.id === "kitchen-list" ? "kitchen-list-category-card" : ""}`} key={category.id} onClick={() => {
                setOrderCategoryId(category.id);
                if (category.id === "kitchen-list") setKitchenListCategoryId("all");
              }}>
              <CatalogImage imageUrl={category.imageUrl} emoji={category.emoji} label={category.name} className="shop-category-image" />
              <strong>{category.name}</strong><small>{category.count} {category.count === 1 ? "product" : "products"}</small>
            </button>)}
          </div> : <>
            <div className="order-category-bar">
              <button type="button" className="button button-secondary button-small" onClick={() => { setOrderCategoryId(""); setProductSearch(""); }}>All categories</button>
              <div className="order-category-tabs" role="tablist" aria-label="Product categories">
                {categories.map(category => <button type="button" role="tab" aria-selected={orderCategoryId === category.id} className={`order-category-tab ${orderCategoryId === category.id ? "active" : ""}`} key={category.id} onClick={() => {
                  setOrderCategoryId(category.id);
                  if (category.id === "kitchen-list") setKitchenListCategoryId("all");
                }}>
                  <CatalogImage imageUrl={category.imageUrl} emoji={category.emoji} label={category.name} className="order-category-image" /><span>{category.name}</span>
                </button>)}
              </div>
            </div>
            {orderCategoryId === "kitchen-list" && <div className="kitchen-list-order-categories" aria-label="Kitchen list categories">
              <button type="button" className={`kitchen-list-subcategory ${kitchenListCategoryId === "all" ? "active" : ""}`} onClick={() => setKitchenListCategoryId("all")}>All saved items <span>{kitchenListProducts.length}</span></button>
              {kitchenListCategories.map(category => <button type="button" className={`kitchen-list-subcategory ${kitchenListCategoryId === category.id ? "active" : ""}`} key={category.id} onClick={() => setKitchenListCategoryId(category.id)}>{category.name}<span>{category.count}</span></button>)}
              <button type="button" className="kitchen-list-manage-link" onClick={() => setPage("Kitchen list")}>Manage list →</button>
            </div>}
            <div className="shop-product-list">
              {visibleProducts.map(product => {
            const item = selected[product.id] || {};
                const wasOrdered = Boolean(previous[product.id]);
                const isOnKitchenList = currentKitchenItems.some(entry =>
                  entry.productId === product.id || (
                    !entry.productId
                    && entry.productName.toLowerCase() === product.name.toLowerCase()
                    && entry.categoryName.toLowerCase() === (product.category?.name || "Uncategorized").toLowerCase()
                  )
                );
                const isWishlistUnavailable = product.kitchenListAvailable === false;
                return <article className={`shop-product-card ${item.checked ? "selected" : ""} ${isWishlistUnavailable ? "wishlist-unavailable" : ""}`} key={product.id}>
                  <CatalogImage imageUrl={product.imageUrl} emoji={product.emoji} label={product.name} className="shop-product-image" />
                  <div className="shop-product-details">
                    <strong>{product.name}</strong>
                    <span>{product.unit} · {product.season}</span>
                    <small>{wasOrdered ? `Last ordered: ${previous[product.id].quantity} ${product.unit}` : "Not ordered before"}</small>
                  </div>
                  {isWishlistUnavailable
                    ? <div className="shop-quantity-field wishlist-unavailable-note"><strong>Not available to order</strong><span>Saved for the admin to review.</span></div>
                    : <div className="shop-quantity-field"><span>Quantity ({product.unit})</span><QuantityControl label={product.name} value={item.quantity ?? previous[product.id]?.quantity ?? 0} min={item.checked ? 0.1 : undefined} onChange={(quantity, source) => updateQuantity(product.id, quantity, source)} /></div>}
                  {!isWishlistUnavailable && <label className="shop-note-field">Preparation notes<input className="note-input" maxLength="500" disabled={!item.checked} value={item.note || ""} placeholder="e.g. peeled" onChange={event => updateItem(product.id, { note: event.target.value })} aria-label={`${product.name} preparation notes`} /></label>}
                  {!isWishlistUnavailable && <button type="button" role="checkbox" aria-checked={!!item.checked} className="shop-add-control" onClick={event => {
                    event.stopPropagation();
                    updateItem(product.id, {
                      checked: !item.checked,
                      quantity: Number(item.quantity) > 0 ? item.quantity : previous[product.id]?.quantity || 1,
                      note: item.note || ""
                    });
                  }} aria-label={`${item.checked ? "Remove" : "Add"} ${product.name} ${item.checked ? "from" : "to"} order`}>
                    <span className="shop-add-indicator" aria-hidden="true">{item.checked ? "✓" : ""}</span><span>{item.checked ? "Added" : "Add"}</span>
                  </button>}
                  {orderCategoryId !== "kitchen-list" && <button type="button" className={`wishlist-toggle ${isOnKitchenList ? "saved" : ""}`} disabled={busy || isWishlistUnavailable} onClick={() => toggleKitchenListProduct(product)}>{isOnKitchenList ? "★ Saved to kitchen list" : "☆ Add to kitchen list"}</button>}
                </article>;
              })}
              {!visibleProducts.length && <div className="empty-state">{orderCategoryId === "kitchen-list" && !currentKitchenItems.length ? "This kitchen list is empty. Add products with the star button or use Kitchen list to request an unavailable item." : "No products match this category or search."}</div>}
            </div>
          </>}
          <div className="form-hint">Vendor details are private to the restaurant. You'll be notified when an item cannot be supplied.</div>
        </Panel>
        {cartOpen && <div className="cart-drawer-backdrop" onClick={() => setCartOpen(false)}>
          <aside className="cart-drawer" role="dialog" aria-modal="true" aria-labelledby="cart-drawer-title" onClick={event => event.stopPropagation()}>
            <header className="cart-drawer-header">
              <div><h2 id="cart-drawer-title">Your cart</h2><small>{kitchen?.name || "Select a kitchen"} · {cart.length} {cart.length === 1 ? "item" : "items"}</small></div>
              <button type="button" className="cart-drawer-close" onClick={() => setCartOpen(false)} aria-label="Close cart">×</button>
            </header>
            <div className="cart-drawer-items">
              {cart.map(([id, item]) => {
                const product = products.find(entry => entry.id === id);
                if (!product) return null;
                return <div className="cart-drawer-item" key={id}>
                  <CatalogImage imageUrl={product.imageUrl} emoji={product.emoji} label={product.name} className="cart-drawer-image" />
                  <div className="cart-drawer-product"><strong>{product.name}</strong><small>{item.note || "No preparation notes"}</small></div>
                  <div className="cart-drawer-quantity-area"><QuantityControl label={product.name} value={item.quantity} min={0.1} onChange={(quantity, source) => updateQuantity(id, quantity, source)} className="cart-drawer-quantity" /><small>{product.unit}</small></div>
                </div>;
              })}
              {!cart.length && <div className="empty-state cart-empty-state">Your cart is empty. Add products to start an order.</div>}
            </div>
            <footer className="cart-drawer-footer">
              <div className="cart-summary"><span>Selected products</span><strong>{cart.length}</strong></div>
              <button type="submit" className="button button-primary full-width" disabled={busy || !cart.length}>{editingOrder ? "Save changes" : "Submit kitchen order"}</button>
              <button type="button" className="button button-secondary full-width" onClick={() => setCartOpen(false)}>Continue shopping</button>
            </footer>
          </aside>
        </div>}
      </form>
    </>;
  }

  function routing() {
    const routeProductQuery = routeProductSearch.trim().toLocaleLowerCase();
    const filteredRouteProducts = products.filter(item =>
      `${item.name} ${item.category?.name || ""}`.toLocaleLowerCase().includes(routeProductQuery)
    );
    const productOverrides = assignments.filter(item =>
      item.restaurantId === routeForm.restaurantId
      && item.productId
      && (!routeForm.branchId || item.branchId === null || item.branchId === routeForm.branchId)
      && (!routeForm.kitchenId || item.kitchenId === null || item.kitchenId === routeForm.kitchenId)
    );
    const assignedProductOverrides = new Map(
      assignments
        .filter(item => item.restaurantId === routeForm.restaurantId && item.productId)
        .map(item => [item.productId, item])
    );
    const eligibleOverrideVendors = directory.vendors.filter(vendor =>
      routeForm.productIds.length > 0
      && routeForm.productIds.every(productId => vendor.products?.some(offer => offer.productId === productId))
    );
    const routingBranches = priceData.branches.filter(branch => branch.restaurantId === routeForm.restaurantId);
    const scopeAssignments = assignments.filter(item =>
      item.restaurantId === routeForm.restaurantId
      && (item.branchId === null || item.branchId === (routeForm.branchId || null))
      && (item.kitchenId === null || item.kitchenId === (routeForm.kitchenId || null))
      && !item.productId
    );
    const sortSpecificity = (left, right) =>
      Number(Boolean(right.kitchenId)) - Number(Boolean(left.kitchenId)) ||
      Number(Boolean(right.branchId)) - Number(Boolean(left.branchId));
    const categoryAssignments = categoryId => {
      const routes = scopeAssignments
        .filter(item => item.categoryId === categoryId)
        .sort((left, right) =>
          sortSpecificity(left, right) ||
          (left.priority || 0) - (right.priority || 0) ||
          String(left.createdAt).localeCompare(String(right.createdAt))
        );
      if (!routes.length) return [];
      const first = routes[0];
      return routes.filter(item => item.branchId === first.branchId && item.kitchenId === first.kitchenId);
    };
    const categoryVisibilityRule = categoryId => categoryVisibility
      .filter(item =>
        item.restaurantId === routeForm.restaurantId
        && item.categoryId === categoryId
        && (item.branchId === null || item.branchId === (routeForm.branchId || null))
        && (item.kitchenId === null || item.kitchenId === (routeForm.kitchenId || null))
      )
      .sort(sortSpecificity)[0];
    const categoryEnabled = (categoryId, routes) => {
      const selected = categoryVisibilitySelections[routingSelectionKey(routeForm, categoryId)];
      if (selected !== undefined) return selected;
      const rule = categoryVisibilityRule(categoryId);
      return rule ? rule.enabled : routes.some(item => !item.inherited);
    };
    const categoryVendor = category => {
      const key = routingSelectionKey(routeForm, category.id);
      return categoryVendorSelections[key] ?? categoryAssignments(category.id).map(item => item.vendorId);
    };
    return <>
      {heading("Vendor routing", "Set supplier defaults by branch, kitchen, category, or vegetable.")}
      <div className="notice">Choose which categories restaurants can order. Category suppliers follow priority order, while a product-specific override sends that product directly to its selected supplier. The category must still be visible to the restaurant.</div>
      <Panel title="Choose restaurant and kitchen scope" subtitle="Category assignments below apply to this restaurant, branch, and kitchen.">
        <div className="form-row routing-form">
          <label className="field">Restaurant<select required value={routeForm.restaurantId} onChange={event => setRouteForm(value => ({ ...value, restaurantId: event.target.value, branchId: "", kitchenId: "", productIds: [], vendorId: "" }))}><option value="">Choose…</option>{directory.restaurants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">Branch<select value={routeForm.branchId} onChange={event => setRouteForm(value => ({ ...value, branchId: event.target.value, kitchenId: "", productIds: [], vendorId: "" }))}><option value="">All branches</option>{routingBranches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">Kitchen<select value={routeForm.kitchenId} onChange={event => setRouteForm(value => ({ ...value, kitchenId: event.target.value, productIds: [], vendorId: "" }))}><option value="">All kitchens</option>{kitchens.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div>
      </Panel>
      <Panel className="spaced-panel" title={`Categories and supplier priority · ${priceData.categories.length}`}>
        <div className="table-wrap"><table><thead><tr><th>Category</th><th>Visible to restaurant</th><th>Supplier order</th><th /></tr></thead><tbody>{priceData.categories.map(category => {
          const selectionKey = routingSelectionKey(routeForm, category.id);
          const assigned = categoryAssignments(category.id);
          const vendorIds = categoryVendor(category);
          const enabled = categoryEnabled(category.id, assigned);
          const selectedAddition = categoryVendorAdditions[selectionKey] || "";
          const eligibleVendors = directory.vendors.filter(vendor =>
            priceData.products.some(product =>
              product.active
              && product.categoryId === category.id
              && vendor.products?.some(offer => offer.productId === product.id)
            )
          );
          const hasChanges = JSON.stringify(vendorIds) !== JSON.stringify(assigned.map(item => item.vendorId))
            || enabled !== (categoryVisibilityRule(category.id)?.enabled ?? assigned.some(item => !item.inherited));
          return <tr key={category.id}>
            <td><strong>{category.name}</strong>{assigned.some(item => item.inherited) && <span className="table-sub">Inherited supplier defaults</span>}</td>
            <td><label className="route-category-toggle"><input type="checkbox" checked={enabled} onChange={event => setCategoryVisibilitySelections(current => ({ ...current, [selectionKey]: event.target.checked }))} /><span>{enabled ? "Shown" : "Hidden"}</span></label></td>
            <td><div className="route-vendor-editor">
              <div className="route-vendor-add"><select className="inline-select" aria-label={`Add supplier to ${category.name}`} value={selectedAddition} onChange={event => setCategoryVendorAdditions(current => ({ ...current, [selectionKey]: event.target.value }))}>
                <option value="">Add supplier…</option>{eligibleVendors.filter(vendor => !vendorIds.includes(vendor.id)).map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
              </select><button type="button" className="button button-secondary button-small" disabled={!selectedAddition} onClick={() => {
                setCategoryVendorSelections(current => ({ ...current, [selectionKey]: [...vendorIds, selectedAddition] }));
                setCategoryVendorAdditions(current => ({ ...current, [selectionKey]: "" }));
              }}>Add</button></div>
              {vendorIds.length > 0 && <ol className="route-vendor-list">{vendorIds.map((vendorId, index) => {
                const vendor = directory.vendors.find(item => item.id === vendorId);
                return <li key={`${vendorId}-${index}`}><span className="route-vendor-rank">{index + 1}</span><strong>{vendor?.name || "Unavailable supplier"}</strong><div className="route-vendor-actions">
                  <button type="button" className="route-order-button" aria-label={`Move ${vendor?.name || "supplier"} up`} disabled={index === 0} onClick={() => setCategoryVendorSelections(current => {
                    const next = [...vendorIds];
                    [next[index - 1], next[index]] = [next[index], next[index - 1]];
                    return { ...current, [selectionKey]: next };
                  })}>↑</button>
                  <button type="button" className="route-order-button" aria-label={`Move ${vendor?.name || "supplier"} down`} disabled={index === vendorIds.length - 1} onClick={() => setCategoryVendorSelections(current => {
                    const next = [...vendorIds];
                    [next[index], next[index + 1]] = [next[index + 1], next[index]];
                    return { ...current, [selectionKey]: next };
                  })}>↓</button>
                  <button type="button" className="route-order-button remove" aria-label={`Remove ${vendor?.name || "supplier"}`} onClick={() => setCategoryVendorSelections(current => ({ ...current, [selectionKey]: vendorIds.filter(id => id !== vendorId) }))}>×</button>
                </div></li>;
              })}</ol>}
              {!eligibleVendors.length && <span className="table-sub">No vendor currently offers an active product in this category.</span>}
            </div></td>
            <td><button className="button button-primary button-small" disabled={busy || !hasChanges} onClick={() => saveCategoryAssignment(category.id, vendorIds, enabled)}>Save category</button></td>
          </tr>;
        })}</tbody></table>{!priceData.categories.length && <div className="empty-state">Create a category first to assign its vendor.</div>}</div>
      </Panel>
      <Panel className="spaced-panel" title="Optional product-specific overrides" subtitle="Overrides bypass the category vendor sequence for the selected products.">
        <form className="form-row routing-form" onSubmit={saveAssignment}>
          <div className="field route-products-field"><span>Products</span><input type="search" aria-label="Search products" placeholder="Search products or categories" value={routeProductSearch} onChange={event => setRouteProductSearch(event.target.value)} /><div className="route-product-picker">{filteredRouteProducts.map(item => {
            const existingOverride = assignedProductOverrides.get(item.id);
            return <label className={`route-product-option${existingOverride ? " assigned" : ""}`} key={item.id}><input type="checkbox" checked={routeForm.productIds.includes(item.id)} disabled={Boolean(existingOverride)} onChange={event => setRouteForm(value => ({
            ...value,
            productIds: event.target.checked
              ? [...value.productIds, item.id]
              : value.productIds.filter(productId => productId !== item.id),
            vendorId: ""
          }))} /><span>{item.name}{existingOverride && <small className="route-product-assigned">Already assigned to {existingOverride.vendor.name}</small>}</span></label>;
          })}{!filteredRouteProducts.length && <span className="route-product-empty">No products match your search.</span>}</div><small>Select one or more unassigned products. Remove an existing override below before assigning that product to a different vendor.</small></div>
          <label className="field">Override vendor<select required value={routeForm.vendorId} onChange={event => setRouteForm(value => ({ ...value, vendorId: event.target.value }))}><option value="">{routeForm.productIds.length ? "Choose eligible vendor…" : "Select products first"}</option>{eligibleOverrideVendors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <button className="button button-primary align-end" disabled={busy || !routeForm.productIds.length || !routeForm.vendorId}>Save overrides</button>
        </form>
      </Panel>
      <Panel className="spaced-panel" title={`Product-specific assignments · ${productOverrides.length}`} subtitle="These suppliers take precedence over category priority for their listed products.">
        <div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Assigned vendor</th><th>Branch / kitchen</th><th>Actions</th></tr></thead><tbody>{productOverrides.map(item => {
          const product = products.find(candidate => candidate.id === item.productId);
          return <tr key={item.id}>
            <td><strong>{item.product?.name || product?.name || "Inactive product"}</strong></td>
            <td>{product?.category?.name || "—"}</td>
            <td><strong>{item.vendor.name}</strong></td>
            <td>{item.branch?.name || "All branches"}<span className="table-sub">{item.kitchen?.name || "All kitchens"}</span></td>
            <td><button className="button button-danger button-small" disabled={busy} onClick={() => removeAssignment(item.id)}>Remove</button></td>
          </tr>;
        })}</tbody></table>{!productOverrides.length && <div className="empty-state">No product-specific assignments for this restaurant and scope.</div>}</div>
      </Panel>
      <Panel className="spaced-panel" title={`Assignment rules · ${assignments.length}`}>
        <div className="table-wrap"><table><thead><tr><th>Restaurant</th><th>Branch</th><th>Kitchen</th><th>Category</th><th>Vegetable</th><th>Vendor</th><th>Scope</th><th /></tr></thead><tbody>{assignments.map(item => <tr key={item.id}><td>{item.restaurant.name}</td><td>{item.branch?.name || "All branches"}</td><td>{item.kitchen?.name || "All kitchens"}</td><td>{item.category?.name || "All categories"}</td><td>{item.product?.name || "All vegetables"}</td><td>{item.vendor.name}</td><td><span className="badge">{item.product ? "Product" : item.category ? "Category" : item.kitchen ? "Kitchen" : item.branch ? "Branch" : "Restaurant"}</span>{item.inherited && <span className="table-sub">Inherited</span>}</td><td><button className="button button-danger button-small" onClick={() => removeAssignment(item.id)}>Remove</button></td></tr>)}</tbody></table>{!assignments.length && <div className="empty-state">No routing rules yet.</div>}</div>
      </Panel>
    </>;
  }

  function partners() {
    const queryMatches = (values, query) => values.join(" ").toLowerCase().includes(query.trim().toLowerCase());
    const restaurants = directory.restaurants.filter(item => queryMatches([
      item.name,
      item.phone,
      item.location,
      item.city,
      item.pincode,
      ...item.kitchens.map(kitchen => kitchen.name)
    ], partnerSearch.restaurants));
    const vendors = directory.vendors.filter(item => queryMatches([
      item.name,
      item.phone,
      item.location,
      item.city,
      item.pincode
    ], partnerSearch.vendors));
    const accounts = directory.users.filter(account => {
      const organization = account.role === "VENDOR"
        ? directory.vendors.find(item => item.id === account.vendorId)?.name
        : directory.restaurants.find(item => item.id === account.restaurantId)?.name;
      return queryMatches([account.name, account.email, account.phone, account.role, organization], partnerSearch.users);
    });
    const tableAction = (key, placeholder) => <div className="toolbar">
      <input
        className="search-input"
        aria-label={placeholder}
        placeholder={placeholder}
        value={partnerSearch[key]}
        onChange={event => setPartnerSearch(value => ({ ...value, [key]: event.target.value }))}
      />
      <button
        type="button"
        className="button button-secondary button-small"
        aria-expanded={!collapsedPartnerTables[key]}
        onClick={() => setCollapsedPartnerTables(value => ({ ...value, [key]: !value[key] }))}
      >{collapsedPartnerTables[key] ? "Expand" : "Collapse"}</button>
    </div>;
    return <>
      {heading("Restaurants & vendors", "Manage partners, kitchen locations, and their sign-in accounts.")}
      <div className="grid partner-grid">
        <Panel title="Add a partner" subtitle="Add a restaurant with kitchens or a vendor.">
          <form className="panel-body form-stack" onSubmit={saveDirectory}>
            <label className="field">Partner type<select value={directoryForm.type} onChange={event => setDirectoryForm(value => ({ ...value, type: event.target.value }))}><option value="restaurant">Restaurant</option><option value="vendor">Vendor</option></select></label>
            <label className="field">Organization name<input required minLength="2" maxLength="120" value={directoryForm.name} onChange={event => setDirectoryForm(value => ({ ...value, name: event.target.value }))} /></label>
            <label className="field">Phone number<input type="tel" maxLength="32" value={directoryForm.phone} onChange={event => setDirectoryForm(value => ({ ...value, phone: event.target.value }))} /></label>
            <label className="field">Address<input maxLength="300" autoComplete="street-address" value={directoryForm.address} onChange={event => setDirectoryForm(value => ({ ...value, address: event.target.value }))} /></label>
            <label className="field">City<input maxLength="120" autoComplete="address-level2" value={directoryForm.city} onChange={event => setDirectoryForm(value => ({ ...value, city: event.target.value }))} /></label>
            <label className="field">Pincode<input maxLength="16" inputMode="numeric" autoComplete="postal-code" value={directoryForm.pincode} onChange={event => setDirectoryForm(value => ({ ...value, pincode: event.target.value }))} /></label>
            {directoryForm.type === "restaurant" && <>
              <label className="field">Branch name<input required minLength="2" maxLength="80" placeholder="e.g. Main branch" value={directoryForm.branchName} onChange={event => setDirectoryForm(value => ({ ...value, branchName: event.target.value }))} /></label>
              <label className="field">Kitchen names<input required placeholder="Breakfast kitchen, Lunch kitchen, Dinner kitchen" value={directoryForm.kitchens} onChange={event => setDirectoryForm(value => ({ ...value, kitchens: event.target.value }))} /><small>Separate kitchen names with commas. They will be created under this branch.</small></label>
            </>}
            <button className="button button-primary" disabled={busy}>Add organization</button>
          </form>
        </Panel>
        <Panel title="Create a login" subtitle="Share the temporary password securely with the account owner.">
          <form className="panel-body form-stack" onSubmit={saveUser}>
            <label className="field">Account type<select value={userForm.role} onChange={event => { const role = event.target.value; const list = role === "RESTAURANT" ? directory.restaurants : directory.vendors; setUserForm(value => ({ ...value, role, organizationId: list[0]?.id || "" })); }}><option value="RESTAURANT">Restaurant</option><option value="VENDOR">Vendor</option></select></label>
            <label className="field">Organization<select required value={userForm.organizationId} onChange={event => setUserForm(value => ({ ...value, organizationId: event.target.value }))}>{(userForm.role === "RESTAURANT" ? directory.restaurants : directory.vendors).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className="field">Full name<input required minLength="2" value={userForm.name} onChange={event => setUserForm(value => ({ ...value, name: event.target.value }))} /></label>
            <label className="field">Email<input type="email" required value={userForm.email} onChange={event => setUserForm(value => ({ ...value, email: event.target.value }))} /></label>
            <label className="field">Temporary password<input type="password" required minLength="12" maxLength="128" value={userForm.password} onChange={event => setUserForm(value => ({ ...value, password: event.target.value }))} /><small>At least 12 characters. Send it privately; never use a shared demo password in production.</small></label>
            <button className="button button-primary" disabled={busy || !userForm.organizationId}>Create account</button>
          </form>
        </Panel>
      </div>
      <div className="grid dashboard-grid spaced-panel">
        <Panel title="Restaurant partners" subtitle={`${restaurants.length} of ${directory.restaurants.length} organizations`} action={tableAction("restaurants", "Search restaurants")}>
          {!collapsedPartnerTables.restaurants && <div className="table-wrap"><table><thead><tr><th>Restaurant</th><th>Phone</th><th>Address</th><th>Kitchens</th><th>Accounts</th></tr></thead><tbody>{restaurants.map(item => <tr key={item.id}><td><button type="button" className="partner-edit-button" onClick={() => editPartner("restaurant", item)} title={`Edit ${item.name}`}>{item.name}</button></td><td>{item.phone || "—"}</td><td>{item.location || "—"}{(item.city || item.pincode) && <span className="table-sub">{[item.city, item.pincode].filter(Boolean).join(" · ")}</span>}</td><td>{item.kitchens.map(kitchen => <span className="table-sub" key={kitchen.id}>{kitchen.name}</span>)}</td><td>{item.users.length}</td></tr>)}</tbody></table>{!restaurants.length && <div className="empty-state">No matching restaurants.</div>}</div>}
        </Panel>
        <Panel title="Vendor partners" subtitle={`${vendors.length} of ${directory.vendors.length} organizations`} action={tableAction("vendors", "Search vendors")}>
          {!collapsedPartnerTables.vendors && <div className="table-wrap"><table><thead><tr><th>Vendor</th><th>Phone</th><th>Address</th><th>Accounts</th><th>Active rules</th></tr></thead><tbody>{vendors.map(item => <tr key={item.id}><td><button type="button" className="partner-edit-button" onClick={() => editPartner("vendor", item)} title={`Edit ${item.name}`}>{item.name}</button></td><td>{item.phone || "—"}</td><td>{item.location || "—"}{(item.city || item.pincode) && <span className="table-sub">{[item.city, item.pincode].filter(Boolean).join(" · ")}</span>}</td><td>{item.users.length}</td><td>{assignments.filter(rule => rule.vendorId === item.id).length}</td></tr>)}</tbody></table>{!vendors.length && <div className="empty-state">No matching vendors.</div>}</div>}
        </Panel>
      </div>
      <Panel className="spaced-panel" title="User accounts" subtitle={`${accounts.length} of ${directory.users.length} accounts · scoped to a restaurant or vendor`} action={tableAction("users", "Search user accounts")}>
        {!collapsedPartnerTables.users && <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Organization</th></tr></thead><tbody>{accounts.map(account => <tr key={account.id}><td>{account.name}</td><td>{account.email}</td><td>{account.phone || "—"}</td><td>{account.role}</td><td>{account.role === "VENDOR" ? directory.vendors.find(item => item.id === account.vendorId)?.name : directory.restaurants.find(item => item.id === account.restaurantId)?.name}</td></tr>)}</tbody></table>{!accounts.length && <div className="empty-state">No matching user accounts.</div>}</div>}
      </Panel>
    </>;
  }

  function productCatalog() {
    return <>
      {heading("Product catalog", "Add products that kitchens can order, and manage their category, units, and seasonal labels.")}
      <div className="notice">Add products here so they appear in restaurant order forms. Products already used in orders cannot be deleted; deactivate them to prevent new orders while keeping order history intact.</div>
      <Panel title={editingProductId ? "Edit product" : "Add a product"} subtitle="Product names must be unique. Add a photo, emoji, or leave the icon blank.">
        <form className="form-row catalog-form" onSubmit={saveProduct}>
          <label className="field">Product name<input required minLength="2" maxLength="80" placeholder="e.g. Zucchini" value={catalogForm.name} onChange={event => setCatalogForm(value => ({ ...value, name: event.target.value }))} /></label>
          <label className="field">Order unit<input required maxLength="24" placeholder="kg, bunch, piece" value={catalogForm.unit} onChange={event => setCatalogForm(value => ({ ...value, unit: event.target.value }))} /></label>
          <label className="field">Category<select value={catalogForm.categoryId} onChange={event => setCatalogForm(value => ({ ...value, categoryId: event.target.value }))}><option value="">Uncategorized</option>{priceData.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label className="field">Emoji (optional)<input maxLength="8" value={catalogForm.emoji} onChange={event => setCatalogForm(value => ({ ...value, emoji: event.target.value }))} placeholder="Leave blank for an empty icon" /></label>
          <label className="field">Season<input required maxLength="40" placeholder="Year-round or In season" value={catalogForm.season} onChange={event => setCatalogForm(value => ({ ...value, season: event.target.value }))} /></label>
          <div className="media-editor">
            <CatalogImage imageUrl={catalogForm.imageUrl} emoji={catalogForm.emoji} label={catalogForm.name || "Product icon"} className="media-preview" />
            <div className="media-editor-actions">
              <label className={`button button-secondary ${imageUploading === "product" ? "is-disabled" : ""}`}>{imageUploading === "product" ? "Uploading…" : catalogForm.imageUrl ? "Replace photo" : "Upload photo"}<input className="media-file-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || Boolean(imageUploading)} onChange={event => uploadMedia(event, "product", setCatalogForm)} /></label>
              {catalogForm.imageUrl && <button type="button" className="button button-secondary" onClick={() => setCatalogForm(value => ({ ...value, imageUrl: "" }))}>Remove photo</button>}
              <small className="media-help">JPG, PNG, or WebP up to 5 MB. A photo takes precedence over the emoji.</small>
            </div>
          </div>
          <div className="catalog-form-actions"><button type="submit" className="button button-primary" disabled={busy || Boolean(imageUploading)}>{editingProductId ? "Save changes" : "Add product"}</button>{editingProductId && <button type="button" className="button button-secondary" onClick={() => { setEditingProductId(""); setCatalogForm({ name: "", unit: "kg", emoji: "🥬", imageUrl: "", season: "Year-round", categoryId: "" }); }}>Cancel edit</button>}</div>
        </form>
      </Panel>
      <Panel className="spaced-panel" title={`Catalog · ${catalog.filter(product => product.active).length} active`} subtitle="Inactive products stay in previous order history but cannot be added to new orders.">
        <div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Order unit</th><th>Season</th><th>Orders</th><th>Product-specific rules</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {catalog.map(product => <tr key={product.id}>
            <td><div className="catalog-table-product"><CatalogImage imageUrl={product.imageUrl} emoji={product.emoji} label={product.name} /><strong>{product.name}</strong></div></td>
            <td>{product.category?.name || "Uncategorized"}</td>
            <td>{product.unit}</td>
            <td>{product.season}</td>
            <td>{product._count.orderItems}</td>
            <td>{product._count.assignments}</td>
            <td><span className={`badge ${product.active ? "" : "gray"}`}>{product.active ? "Active" : "Inactive"}</span></td>
            <td><div className="table-actions"><button className="button button-secondary button-small" onClick={() => editProduct(product)}>Edit</button><button className={`button ${product.active ? "button-danger" : "button-secondary"} button-small`} disabled={busy} onClick={() => toggleProduct(product)}>{product.active ? "Deactivate" : "Activate"}</button></div></td>
          </tr>)}
        </tbody></table>{!catalog.length && <div className="empty-state">No vegetables in the catalog yet.</div>}</div>
      </Panel>
    </>;
  }

  function vegetableRequests() {
    if (["RESTAURANT", "RESTAURANT_OWNER", "BRANCH_MANAGER", "KITCHEN_MANAGER"].includes(user.role)) {
      return <>
        {heading("Vegetable requests", "Ask the admin to add a vegetable that is missing from your order catalog.")}
        <div className="notice">Requests stay pending until the admin approves them. Approval adds the vegetable to the shared catalog and sends you an in-app notification. We do not send a notification if the request is still pending.</div>
        <Panel title="Request a vegetable" subtitle="Please check the order catalog first to avoid duplicate requests.">
          <form className="form-row catalog-form" onSubmit={submitProductRequest}>
            <label className="field">Vegetable name<input required minLength="2" maxLength="80" placeholder="e.g. Zucchini" value={requestForm.name} onChange={event => setRequestForm(value => ({ ...value, name: event.target.value }))} /></label>
            <label className="field">Preferred order unit<input required maxLength="24" placeholder="kg, bunch, piece" value={requestForm.unit} onChange={event => setRequestForm(value => ({ ...value, unit: event.target.value }))} /></label>
            <label className="field request-note-field">Optional note<input maxLength="500" placeholder="Any details for the admin" value={requestForm.note} onChange={event => setRequestForm(value => ({ ...value, note: event.target.value }))} /></label>
            <div className="catalog-form-actions"><button type="submit" className="button button-primary" disabled={busy}>Send request</button></div>
          </form>
        </Panel>
        <Panel className="spaced-panel" title="Your requests" subtitle={`${productRequests.filter(item => item.status === "PENDING").length} pending`}>
          <div className="table-wrap"><table><thead><tr><th>Vegetable</th><th>Requested unit</th><th>Note</th><th>Requested</th><th>Status</th></tr></thead><tbody>
            {productRequests.map(item => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.unit}</td><td>{item.note || "—"}</td><td>{when(item.createdAt)}</td><td><span className={`badge ${item.status === "PENDING" ? "amber" : ""}`}>{item.status === "PENDING" ? "Pending admin review" : "Approved"}</span></td></tr>)}
          </tbody></table>{!productRequests.length && <div className="empty-state">You have not requested any vegetables.</div>}</div>
        </Panel>
      </>;
    }

    const pendingRequests = productRequests.filter(item => item.status === "PENDING");
    return <>
      {heading("Vegetable requests", "Review restaurant requests. Only approval changes the catalog or notifies the restaurant.")}
      <div className="notice">Requests remain pending until approved. Approval creates or reactivates a catalog vegetable, then sends a persistent in-app notification to the restaurant user who submitted the request. There is no reject action.</div>
      <Panel title={`Pending requests · ${pendingRequests.length}`} subtitle="Review requested names, units, and any restaurant notes.">
        <div className="table-wrap"><table><thead><tr><th>Vegetable</th><th>Restaurant</th><th>Requested by</th><th>Unit</th><th>Restaurant note</th><th>Requested</th><th>Action</th></tr></thead><tbody>
          {pendingRequests.map(item => <tr key={item.id}>
            <td><strong>{item.name}</strong></td><td>{item.restaurant.name}</td><td>{item.createdBy.name}</td><td>{item.unit}</td><td>{item.note || "—"}</td><td>{when(item.createdAt)}</td>
            <td><button className="button button-primary button-small" disabled={busy} onClick={() => approveProductRequest(item)}>Approve &amp; add</button></td>
          </tr>)}
        </tbody></table>{!pendingRequests.length && <div className="empty-state">No requests are waiting for approval.</div>}</div>
      </Panel>
      <Panel className="spaced-panel" title="Request history" subtitle="Previously approved vegetable requests.">
        <div className="table-wrap"><table><thead><tr><th>Vegetable</th><th>Restaurant</th><th>Unit</th><th>Status</th><th>Catalog item</th><th>Reviewed</th></tr></thead><tbody>
          {productRequests.filter(item => item.status === "APPROVED").map(item => <tr key={item.id}><td>{item.name}</td><td>{item.restaurant.name}</td><td>{item.unit}</td><td><span className="badge">Approved</span></td><td>{item.product?.name || item.name}</td><td>{item.reviewedBy?.name || "Admin"} · {when(item.reviewedAt)}</td></tr>)}
        </tbody></table>{!productRequests.some(item => item.status === "APPROVED") && <div className="empty-state">No requests have been approved yet.</div>}</div>
      </Panel>
    </>;
  }

  function intelligence() {
    const byKitchen = restaurantKitchens.map(kitchen => {
      const history = orders.filter(order => order.kitchenId === kitchen.id && order.status !== "CANCELLED")
        .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
      const latest = history[0];
      const intervals = history.slice(0, 4).slice(1).map((order, index) =>
        (new Date(history[index].createdAt) - new Date(order.createdAt)) / 86400000
      );
      const averageInterval = intervals.length ? intervals.reduce((sum, days) => sum + days, 0) / intervals.length : null;
      const daysSinceOrder = latest ? Math.floor((Date.now() - new Date(latest.createdAt).getTime()) / 86400000) : null;
      return { kitchen, latest, averageInterval, daysSinceOrder };
    });
    return <>
      {heading("Kitchen intelligence", "Suggestions from previous orders and the seasonal product list.")}
      <div className="notice">These are informational suggestions. The app never creates orders automatically.</div>
      <div className="grid dashboard-grid">
        <Panel title="Seasonal vegetables" subtitle="Season labels are maintained in the product catalog.">
          <div className="panel-body activity-list">{products.filter(item => item.season === "In season").map(item => <div className="activity" key={item.id}><span className="produce-icon">{item.emoji}</span><div><strong>{item.name}</strong><small>{item.unit} · currently marked in season</small></div></div>)}</div>
        </Panel>
        <Panel title="Kitchen ordering rhythm" subtitle="Latest order in each kitchen">
          <div className="panel-body activity-list">{byKitchen.map(({ kitchen, latest, averageInterval, daysSinceOrder }) => <div className="activity" key={kitchen.id}><span className={`activity-icon ${averageInterval && daysSinceOrder >= averageInterval ? "warning" : ""}`}>◷</span><div><strong>{kitchen.branch?.name ? `${kitchen.branch.name} · ` : ""}{kitchen.name}</strong><small>{!latest ? "No previous order yet" : averageInterval && daysSinceOrder >= averageInterval ? `Usually orders every ${Math.round(averageInterval)} days · last order ${daysSinceOrder} days ago — may be due` : `Last ordered ${when(latest.createdAt)} · ${latest.items.map(item => item.product.name).join(", ")}`}</small></div></div>)}</div>
        </Panel>
      </div>
    </>;
  }

  const title = page === "Overview" ? (user.role === "ADMIN" ? "Overview" : page) : page;
  return (
    <div className="shell">
      {mobileNav && <button type="button" className="sidebar-backdrop" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <div className="sidebar-header">
          <div className="brand"><span className="brand-mark">✳</span> Earthyuja</div>
          <button type="button" className="sidebar-close" onClick={() => setMobileNav(false)} aria-label="Close navigation">×</button>
        </div>
        <div><p className="side-label">Workspace</p><nav className="nav-list" id="primary-navigation">{navByRole[user.role].map(([name, icon]) => {
          const count = name === "Orders" && user.role === "ADMIN"
            ? orders.filter(order => ["PENDING_ASSIGNMENT", "PENDING_APPROVAL", "DISPATCHED", "RECEIVED"].includes(order.status)).length
            : name === "Signups" && user.role === "ADMIN"
              ? signupRequests.filter(item => item.status === "PENDING").length
            : name === "Vegetable requests" && user.role === "ADMIN"
              ? productRequests.filter(item => item.status === "PENDING").length
              : 0;
          return <button key={name} className={`nav-item ${page === name ? "active" : ""}`} onClick={() => {
            setPage(name);
            setMobileNav(false);
            if (name === "New order" && !restaurantKitchens.some(kitchen => kitchen.id === kitchenId)) {
              setKitchenId(restaurantKitchens[0]?.id || "");
            }
            if (name === "Orders") refreshOrdersNow();
            if (["Product catalog", "Categories", "Vendor products", "Kitchen list", "Kitchen lists", "Pricing", "Vendor routing", "Branches", "Kitchens"].includes(name)) reload();
          }}><span className="nav-icon">{icon}</span>{name}{count > 0 && <span className="nav-count">{count}</span>}</button>;
        })}</nav></div>
        <div className="sidebar-bottom"><div className="help-card"><strong>Fresh ideas, close at hand</strong><p>Use kitchen history and seasonal picks to make repeat ordering easier.</p></div><div className="user-mini"><span className="avatar">{user.name.split(/\s+/).map(word => word[0]).slice(0, 2).join("").toUpperCase()}</span><div className="user-details"><strong>{user.organizationName}</strong><small>{roleLabels[user.role]}</small></div></div></div>
      </aside>
      <main className="main">
        <header className="topbar"><button className="mobile-menu" onClick={() => setMobileNav(value => !value)} aria-label={mobileNav ? "Close navigation" : "Open navigation"} aria-expanded={mobileNav} aria-controls="primary-navigation">{mobileNav ? "×" : "☰"}</button><div className="crumb">Workspace <span>/</span> <strong>{title}</strong></div><div className="top-actions"><span className="top-user">{user.name}</span><button className="icon-button notification-button" onClick={openNotifications} aria-label={`Notifications${notifications.some(item => !item.readAt) ? ", unread" : ""}`}>♧{notifications.some(item => !item.readAt) && <span className="notification-dot" />}</button><button className="button button-secondary button-small" onClick={() => setShowPasswordForm(true)}>Change password</button><button className="button button-secondary button-small" onClick={() => signOut({ callbackUrl: "/login" })}>Sign out</button></div></header>
        <section className="content">
          {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
          {loading ? <div className="loading-state">Loading your workspace…</div> : page === "Overview" ? dashboard()
                : page === "Orders" || page === "Order history" ? orderHistory()
                : page === "New order" ? newOrder()
                : page === "Kitchen list" || page === "Kitchen lists" ? kitchenListManagement()
                : page === "Vegetable requests" ? vegetableRequests()
                : page === "Product catalog" ? productCatalog()
                : page === "Signups" ? signupManagement()
                  : page === "Categories" ? categoryManagement()
                    : page === "Vendor products" ? vendorOfferManagement()
                    : page === "Pricing" ? pricingManagement()
                    : page === "Products & prices" ? vendorProductManagement()
                      : page === "Branches" ? branchManagement()
                        : page === "Kitchens" || page === "Kitchen management" ? kitchenManagement()
                : page === "Vendor routing" ? routing()
                  : page === "Restaurants & vendors" ? partners()
                    : intelligence()}
        </section>
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
      {dispatchStatusOrder && dispatchStatusModal(dispatchStatusOrder, user.role === "ADMIN")}
      {quoteReview && <div className="modal-backdrop quote-review-backdrop" onClick={event => { if (event.target === event.currentTarget && !busy) setQuoteReview(null); }}><section className="modal quote-review-modal" role="dialog" aria-modal="true" aria-labelledby="quote-review-title">
        <div className="quote-review-heading">
          <div><span className="quote-review-eyebrow">Order quote</span><h2 id="quote-review-title">Review prices before approval</h2><p>{quoteReview.reference} · {quoteReview.branch?.name ? `${quoteReview.branch.name} · ` : ""}{quoteReview.kitchen}</p></div>
          <button type="button" className="modal-close" onClick={() => setQuoteReview(null)} disabled={busy} aria-label="Close quote">×</button>
        </div>
        <div className="quote-review-note">Check each quantity, unit price, and line total. Supplier identities are kept private.</div>
        {quoteReview.approvalHint && <div className="quote-price-warning">{quoteReview.approvalHint}</div>}
        <div className="quote-items">
          <div className="quote-column-head"><span>Vegetable</span><span>Quantity</span><span>Price per unit</span><span>Line total</span></div>
          {quoteReview.items.map(item => (
            <div className="quote-item-row" key={item.id}>
              <div className="quote-product"><strong>{item.product.emoji} {item.product.name}</strong>{item.note && <small>{item.note}</small>}</div>
              <div className="quote-cell"><span className="quote-cell-label">Quantity</span><strong>{item.quantity} {item.product.unit}</strong></div>
              <div className="quote-cell"><span className="quote-cell-label">Price per unit</span><strong>{item.unitPrice !== null && item.unitPrice !== undefined ? `₹${item.unitPrice.toFixed(2)}` : "Not available"}{item.unitPrice !== null && item.unitPrice !== undefined && <small> / {item.product.unit}</small>}</strong></div>
              <div className="quote-cell quote-line-total"><span className="quote-cell-label">Line total</span><strong>{item.lineTotal !== null && item.lineTotal !== undefined ? `₹${item.lineTotal.toFixed(2)}` : "Not available"}</strong></div>
            </div>
          ))}
        </div>
        <div className="quote-total-card"><div><span>Order total</span><small>{quoteReview.items.length} {quoteReview.items.length === 1 ? "item" : "items"} · No vendor details shown</small></div><strong>{quoteReview.total !== null && quoteReview.total !== undefined ? `₹${quoteReview.total.toFixed(2)}` : "Not available"}</strong></div>
        {(quoteReview.total === null || quoteReview.total === undefined) && <div className="quote-price-warning">A complete total is not available for this order. Please contact the admin before approving.</div>}
        <div className="quote-review-actions"><button type="button" className="button button-secondary" onClick={() => setQuoteReview(null)} disabled={busy}>Close</button>{quoteReview.canApprove && <button type="button" className="button button-primary quote-approve-button" onClick={() => approveOrder(quoteReview)} disabled={busy}>Approve quote &amp; send to vendors</button>}</div>
      </section></div>}
      {partnerEditForm && <div className="modal-backdrop partner-edit-backdrop" onClick={event => { if (event.target === event.currentTarget && !busy) setPartnerEditForm(null); }}>
        <form className="modal partner-edit-modal" onSubmit={savePartnerDetails} aria-labelledby="partner-edit-title">
          <div className="modal-head"><div><h2 id="partner-edit-title">Edit {partnerEditForm.type === "restaurant" ? "restaurant" : "vendor"}</h2><small>Update the organization details. Branches, kitchens, and login accounts are unchanged.</small></div><button type="button" className="modal-close" onClick={() => setPartnerEditForm(null)} disabled={busy} aria-label="Close partner editor">×</button></div>
          <label className="field">{partnerEditForm.type === "restaurant" ? "Restaurant name" : "Vendor name"}<input required minLength="2" maxLength="120" value={partnerEditForm.name} onChange={event => setPartnerEditForm(value => ({ ...value, name: event.target.value }))} /></label>
          <label className="field">Phone number<input type="tel" maxLength="32" value={partnerEditForm.phone} onChange={event => setPartnerEditForm(value => ({ ...value, phone: event.target.value }))} /></label>
          <label className="field">Address<input maxLength="300" autoComplete="street-address" value={partnerEditForm.address} onChange={event => setPartnerEditForm(value => ({ ...value, address: event.target.value }))} /></label>
          <label className="field">City<input maxLength="120" autoComplete="address-level2" value={partnerEditForm.city} onChange={event => setPartnerEditForm(value => ({ ...value, city: event.target.value }))} /></label>
          <label className="field">Pincode<input maxLength="16" inputMode="numeric" autoComplete="postal-code" value={partnerEditForm.pincode} onChange={event => setPartnerEditForm(value => ({ ...value, pincode: event.target.value }))} /></label>
          <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setPartnerEditForm(null)} disabled={busy}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>Save changes</button></div>
        </form>
      </div>}
      {showNotifications && <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget) setShowNotifications(false); }}><section className="modal">
        <div className="modal-head"><div><h2>Notifications</h2><small>Recent updates for your account</small></div><button type="button" className="modal-close" onClick={() => setShowNotifications(false)} aria-label="Close">×</button></div>
        <div className="history-events">{notifications.map(item => <div className={`notification-item ${item.readAt ? "" : "unread"}`} key={item.id}><strong>{item.title}</strong><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString()}</small></div>)}</div>
        {!notifications.length && <div className="empty-state">No notifications yet.</div>}
      </section></div>}
      {history && <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget) setHistory(null); }}><section className="modal">
        <div className="modal-head"><div><h2>Order history · {historyReference}</h2><small>Recorded changes and previous order versions</small></div><button type="button" className="modal-close" onClick={() => setHistory(null)} aria-label="Close">×</button></div>
        <div className="history-events">{history.auditEvents.map(event => <div className="activity" key={event.id}><span className="activity-icon">✓</span><div><strong>{event.action.replaceAll("_", " ").toLowerCase()}</strong><small>{event.actorName} · {new Date(event.createdAt).toLocaleString()}</small></div></div>)}</div>
        {history.revisions.map(revision => <div className="revision-card" key={revision.id}><strong>Previous version · {revision.snapshot.status.replaceAll("_", " ")}</strong><small>{revision.actor?.name || "User"} · {new Date(revision.createdAt).toLocaleString()}</small><p>{revision.snapshot.items.map(item => `${item.productName || products.find(product => product.id === item.productId)?.name || item.productId} ${item.quantity}${item.productUnit ? ` ${item.productUnit}` : ""}${item.note ? ` (${item.note})` : ""}`).join(", ")}</p></div>)}
        {!history.auditEvents.length && !history.revisions.length && <div className="empty-state">No changes have been recorded yet.</div>}
      </section></div>}
      {orderReview && <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget) setOrderReview(null); }}><form className="modal order-assignment-modal" onSubmit={saveOrderReview}>
        <div className="modal-head"><div><h2>Review supplier assignments</h2><small>{orderReview.order.reference} · {orderReview.order.restaurant.name} · {orderReview.order.kitchen.name}</small></div><button type="button" className="modal-close" onClick={() => setOrderReview(null)} aria-label="Close">×</button></div>
        <p className="order-assignment-hint">The selected suppliers will receive the order after the restaurant approves the quote. Change any vegetable’s supplier below.</p>
        <div className="order-assignment-list">{orderReview.order.items.map(item => {
          const eligibleVendors = directory.vendors.filter(vendor =>
            vendor.products?.some(offer => offer.productId === item.productId)
          );
          const selectedVendorId = orderReview.vendorByItemId[item.id] || "";
          const selectedVendor = directory.vendors.find(vendor => vendor.id === selectedVendorId);
          const selectedVendorIsEligible = eligibleVendors.some(vendor => vendor.id === selectedVendorId);
          return <div className="order-assignment-item" key={item.id}>
            <div className="order-assignment-product"><strong>{item.product.emoji} {item.product.name}</strong><small>{item.quantity} {item.product.unit}{item.note ? ` · ${item.note}` : ""}</small></div>
            <label className="field">Supplier<select required value={selectedVendorId} onChange={event => setOrderReview(current => ({
              ...current,
              vendorByItemId: { ...current.vendorByItemId, [item.id]: event.target.value }
            }))}>
              <option value="">Choose supplier…</option>
              {selectedVendorId && !selectedVendorIsEligible && <option value={selectedVendorId}>{selectedVendor?.name || "Previously selected supplier"} · no longer offering this product</option>}
              {eligibleVendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
            </select></label>
          </div>;
        })}</div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setOrderReview(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>Save assignments &amp; request quote</button></div>
      </form></div>}
      {showPasswordForm && <div className="modal-backdrop" onClick={event => { if (!user.mustChangePassword && event.target === event.currentTarget) setShowPasswordForm(false); }}><form className="modal" onSubmit={changePassword}>
        <div className="modal-head"><h2>Change your password</h2>{!user.mustChangePassword && <button type="button" className="modal-close" onClick={() => setShowPasswordForm(false)} aria-label="Close">×</button>}</div>
        {user.mustChangePassword && <div className="notice">You must replace your temporary password before continuing.</div>}
        <label className="field">Current password<input type="password" autoComplete="current-password" minLength="1" maxLength="128" required value={passwordForm.currentPassword} onChange={event => setPasswordForm(value => ({ ...value, currentPassword: event.target.value }))} /></label>
        <label className="field">New password<input type="password" autoComplete="new-password" minLength="12" maxLength="128" required value={passwordForm.newPassword} onChange={event => setPasswordForm(value => ({ ...value, newPassword: event.target.value }))} /></label>
        <label className="field">Confirm new password<input type="password" autoComplete="new-password" minLength="12" maxLength="128" required value={passwordForm.confirmPassword} onChange={event => setPasswordForm(value => ({ ...value, confirmPassword: event.target.value }))} /></label>
        <div className="modal-actions">{!user.mustChangePassword && <button type="button" className="button button-secondary" onClick={() => setShowPasswordForm(false)}>Cancel</button>}<button className="button button-primary" disabled={busy}>Update password</button></div>
      </form></div>}
    </div>
  );
}

function OrderRow({ order, role }) {
  const title = role === "ADMIN" ? `${order.reference} · ${order.restaurant.name}` : role === "VENDOR" ? `Kitchen order ${order.reference}` : `${order.reference} · ${order.branch?.name ? `${order.branch.name} · ` : ""}${order.kitchen}`;
  return <div className="order-row"><div className="order-main"><strong>{title}</strong><small>{order.items.map(quantityText).join(", ")}</small></div><div className="order-qty">{when(order.createdAt)}</div><Badge status={order.status} /></div>;
}
