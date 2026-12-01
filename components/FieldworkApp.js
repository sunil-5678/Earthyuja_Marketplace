import { useCallback, useEffect, useMemo, useState } from "react";
import { signOut } from "next-auth/react";

const navByRole = {
  ADMIN: [["Overview", "◫"], ["Signups", "♙"], ["Orders", "▤"], ["Vegetable requests", "♧"], ["Vegetable catalog", "🥬"], ["Categories & pricing", "$"], ["Vendor routing", "↗"], ["Restaurants & vendors", "♙"]],
  RESTAURANT: [["Overview", "◫"], ["New order", "+"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen intelligence", "✳"]],
  RESTAURANT_OWNER: [["Overview", "◫"], ["New order", "+"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen intelligence", "✳"], ["Branches & kitchens", "⌂"]],
  BRANCH_MANAGER: [["Overview", "◫"], ["New order", "+"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen management", "⌂"]],
  KITCHEN_MANAGER: [["Overview", "◫"], ["New order", "+"], ["Order history", "▤"], ["Vegetable requests", "♧"], ["Kitchen intelligence", "✳"]],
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

function Stat({ title, value, note, icon }) {
  return <div className="stat-card"><div className="stat-top">{title}<span className="stat-icon">{icon}</span></div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></div>;
}

function when(value) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function quantityText(item) {
  return `${item.product.name} ${item.quantity} ${item.product.unit}`;
}

export default function FieldworkApp({ user }) {
  const [page, setPage] = useState("Overview");
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [productRequests, setProductRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [restaurantKitchens, setRestaurantKitchens] = useState([]);
  const [directory, setDirectory] = useState({ restaurants: [], vendors: [], users: [] });
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [history, setHistory] = useState(null);
  const [historyReference, setHistoryReference] = useState("");
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [orderFilter, setOrderFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [assignmentSelections, setAssignmentSelections] = useState({});
  const [productSearch, setProductSearch] = useState("");
  const [kitchenId, setKitchenId] = useState("");
  const [selected, setSelected] = useState({});
  const [editingOrder, setEditingOrder] = useState(null);
  const [routeForm, setRouteForm] = useState({ restaurantId: "", branchId: "", kitchenId: "", productId: "", vendorId: "" });
  const [directoryForm, setDirectoryForm] = useState({ type: "restaurant", name: "", kitchens: "" });
  const [userForm, setUserForm] = useState({ role: "RESTAURANT", name: "", email: "", password: "", organizationId: "" });
  const [catalogForm, setCatalogForm] = useState({ name: "", unit: "kg", emoji: "🥬", season: "Year-round" });
  const [editingProductId, setEditingProductId] = useState("");
  const [requestForm, setRequestForm] = useState({ name: "", unit: "kg", note: "" });
  const [signupRequests, setSignupRequests] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchCount, setBranchCount] = useState(0);
  const [priceData, setPriceData] = useState({ branches: [], categories: [], products: [], rules: [] });
  const [vendorProducts, setVendorProducts] = useState([]);
  const [categoryForm, setCategoryForm] = useState({ name: "" });
  const [priceForm, setPriceForm] = useState({ branchId: "", scope: "default", scopeId: "", marginType: "FIXED", marginValue: "0", discountType: "FIXED", discountValue: "0" });
  const [vendorProductForm, setVendorProductForm] = useState({ productId: "", name: "", unit: "kg", emoji: "🥬", price: "" });
  const [branchForm, setBranchForm] = useState({ name: "", location: "", managerName: "", username: "", temporaryPassword: "" });
  const [branchManagerForm, setBranchManagerForm] = useState({ branchId: "", managerName: "", username: "", temporaryPassword: "" });
  const [kitchenForm, setKitchenForm] = useState({ branchId: "", name: "", managerName: "", username: "", temporaryPassword: "" });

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
      const vendorProductsPromise = user.role === "VENDOR" ? request("/api/vendor/products") : Promise.resolve(null);
      const requestsPromise = user.role === "VENDOR" ? Promise.resolve(null) : request("/api/product-requests");
      const notificationsPromise = request("/api/notifications");
      const [orderData, productData, kitchenData, branchesData, directoryData, routingData, catalogData, signupData, priceDataResponse, vendorProductsData, requestData, notificationData] = await Promise.all([ordersPromise, productsPromise, kitchensPromise, branchesPromise, directoryPromise, routingPromise, catalogPromise, signupPromise, pricePromise, vendorProductsPromise, requestsPromise, notificationsPromise]);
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
      if (routingData) setAssignments(routingData.assignments);
      if (catalogData) setCatalog(catalogData.products);
      if (signupData) setSignupRequests(signupData.requests);
      if (priceDataResponse) {
        setPriceData(priceDataResponse);
        if (priceDataResponse.branches[0]) setPriceForm(value => ({ ...value, branchId: value.branchId || priceDataResponse.branches[0].id }));
      }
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
    if (user.mustChangePassword) setShowPasswordForm(true);
  }, [user.mustChangePassword]);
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

  async function handleAssignment(order, vendorId) {
    if (!vendorId) return;
    const successMessage = order.branch
      ? "Vendor assigned. The restaurant must approve the price quote before it appears on the vendor order board."
      : "Vendor assigned and order routed.";
    const saved = await perform(() => request(`/api/orders/${order.id}/assignment`, { method: "POST", body: JSON.stringify({ vendorId }) }), successMessage);
    if (saved) {
      setAssignmentSelections(current => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
    }
  }

  async function vendorAvailability(order, item, available, note = "") {
    await perform(() => request(`/api/orders/${order.id}/availability`, {
      method: "POST",
      body: JSON.stringify({ itemId: item.id, available, note })
    }), available ? "Availability updated." : "Unavailable item reported to the admin.");
  }

  async function markOrderDispatched(order) {
    await perform(() => request(`/api/orders/${order.id}/dispatch`, { method: "POST", body: "{}" }), "Order marked as dispatched.");
  }

  async function markOrderReceived(order) {
    await perform(() => request(`/api/orders/${order.id}/receive`, { method: "POST", body: "{}" }), "Order receipt confirmed. The admin can now close it.");
  }

  async function reviewException(order, decision) {
    let body = { decision };
    await perform(() => request(`/api/orders/${order.id}/review`, { method: "POST", body: JSON.stringify(body) }), decision === "PARTIAL" ? "Restaurant can source missing items separately." : "Whole order reassigned.");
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
      ...routeForm,
      branchId: routeForm.branchId || null,
      kitchenId: routeForm.kitchenId || null,
      productId: routeForm.productId || null
    };
    await perform(() => request("/api/admin/routing", { method: "POST", body: JSON.stringify(payload) }), "Vendor routing saved.");
    setRouteForm(value => ({ ...value, kitchenId: "", productId: "" }));
  }

  async function removeAssignment(id) {
    await perform(() => request("/api/admin/routing", { method: "DELETE", body: JSON.stringify({ id }) }), "Routing rule removed.");
  }

  async function saveDirectory(event) {
    event.preventDefault();
    const payload = directoryForm.type === "restaurant"
      ? { type: "restaurant", name: directoryForm.name, kitchens: directoryForm.kitchens.split(",").map(item => item.trim()).filter(Boolean) }
      : { type: "vendor", name: directoryForm.name };
    await perform(() => request("/api/admin/directory", { method: "POST", body: JSON.stringify(payload) }), `${directoryForm.type === "restaurant" ? "Restaurant" : "Vendor"} added.`);
    setDirectoryForm(value => ({ ...value, name: "", kitchens: "" }));
  }

  async function saveProduct(event) {
    event.preventDefault();
    const updating = Boolean(editingProductId);
    const payload = updating ? { id: editingProductId, ...catalogForm } : catalogForm;
    const saved = await perform(
      () => request("/api/admin/products", {
        method: updating ? "PATCH" : "POST",
        body: JSON.stringify(payload)
      }),
      updating ? "Vegetable updated." : "Vegetable added to the catalog."
    );
    if (saved) {
      setCatalogForm({ name: "", unit: "kg", emoji: "🥬", season: "Year-round" });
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
    setCatalogForm({ name: product.name, unit: product.unit, emoji: product.emoji, season: product.season });
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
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

  async function reviewSignup(id, decision) {
    await perform(() => request("/api/admin/signups", {
      method: "POST",
      body: JSON.stringify({ id, decision })
    }), `Signup ${decision === "APPROVE" ? "approved" : "rejected"}.`);
  }

  async function saveCategory(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify(categoryForm)
    }), "Product category created.");
    if (saved) setCategoryForm({ name: "" });
  }

  async function savePriceRule(event) {
    event.preventDefault();
    const payload = {
      branchId: priceForm.branchId,
      categoryId: priceForm.scope === "category" ? priceForm.scopeId : null,
      productId: priceForm.scope === "product" ? priceForm.scopeId : null,
      marginType: priceForm.marginType,
      marginValue: Number(priceForm.marginValue),
      discountType: priceForm.discountType,
      discountValue: Number(priceForm.discountValue)
    };
    await perform(() => request("/api/admin/pricing", {
      method: "POST",
      body: JSON.stringify(payload)
    }), "Branch pricing rule saved.");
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
    if (saved) setBranchForm({ name: "", location: "", managerName: "", username: "", temporaryPassword: "" });
  }

  async function createBranchManager(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/branches/manager", {
      method: "POST",
      body: JSON.stringify(branchManagerForm)
    }), "Branch manager account created.");
    if (saved) setBranchManagerForm(value => ({ ...value, managerName: "", username: "", temporaryPassword: "" }));
  }

  async function createKitchen(event) {
    event.preventDefault();
    const saved = await perform(() => request("/api/kitchens", {
      method: "POST",
      body: JSON.stringify(kitchenForm)
    }), "Kitchen and manager account created.");
    if (saved) setKitchenForm(value => ({ ...value, name: "", managerName: "", username: "", temporaryPassword: "" }));
  }

  async function approveOrder(order) {
    await perform(() => request(`/api/orders/${order.id}/approve`, {
      method: "POST",
      body: "{}"
    }), "Order approved and sent to the vendor.");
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

  function categoryAndPricing() {
    const scopeOptions = priceForm.scope === "category" ? priceData.categories : priceData.products;
    return <>
      {heading("Categories & pricing", "Organize shared products and configure branch-specific customer quotes.")}
      <div className="grid partner-grid">
        <Panel title="Create a product category">
          <form className="panel-body form-stack" onSubmit={saveCategory}>
            <label className="field">Category name<input required minLength="2" maxLength="80" value={categoryForm.name} onChange={event => setCategoryForm({ name: event.target.value })} /></label>
            <button className="button button-primary" disabled={busy}>Create category</button>
          </form>
          <div className="panel-body activity-list">{priceData.categories.map(category => <div className="activity" key={category.id}><strong>{category.name}</strong><small>{category._count?.products ?? priceData.products.filter(product => product.categoryId === category.id).length} products</small></div>)}</div>
        </Panel>
        <Panel title="Set branch pricing" subtitle="Customer price = vendor price + margin − discount. Product rules override category rules, which override the branch default.">
          <form className="panel-body form-stack" onSubmit={savePriceRule}>
            <label className="field">Branch<select required value={priceForm.branchId} onChange={event => setPriceForm(value => ({ ...value, branchId: event.target.value }))}>{priceData.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.restaurant.name} · {branch.name}</option>)}</select></label>
            <label className="field">Rule scope<select value={priceForm.scope} onChange={event => setPriceForm(value => ({ ...value, scope: event.target.value, scopeId: "" }))}><option value="default">Branch default</option><option value="category">Category</option><option value="product">Product</option></select></label>
            {priceForm.scope !== "default" && <label className="field">{priceForm.scope === "category" ? "Category" : "Product"}<select required value={priceForm.scopeId} onChange={event => setPriceForm(value => ({ ...value, scopeId: event.target.value }))}><option value="">Select…</option>{scopeOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
            <div className="form-row">
              <label className="field">Margin type<select value={priceForm.marginType} onChange={event => setPriceForm(value => ({ ...value, marginType: event.target.value }))}><option value="FIXED">Fixed per unit</option><option value="PERCENTAGE">Percent of vendor price</option></select></label>
              <label className="field">Margin value<input type="number" min="0" step="0.01" required value={priceForm.marginValue} onChange={event => setPriceForm(value => ({ ...value, marginValue: event.target.value }))} /></label>
              <label className="field">Discount type<select value={priceForm.discountType} onChange={event => setPriceForm(value => ({ ...value, discountType: event.target.value }))}><option value="FIXED">Fixed per unit</option><option value="PERCENTAGE">Percent of vendor price</option></select></label>
              <label className="field">Discount value<input type="number" min="0" step="0.01" required value={priceForm.discountValue} onChange={event => setPriceForm(value => ({ ...value, discountValue: event.target.value }))} /></label>
            </div>
            <button className="button button-primary" disabled={busy || !priceForm.branchId || (priceForm.scope !== "default" && !priceForm.scopeId)}>Save pricing rule</button>
          </form>
        </Panel>
      </div>
      <Panel className="spaced-panel" title="Categorize products">
        <div className="table-wrap"><table><thead><tr><th>Product</th><th>Current category</th><th>Set category</th></tr></thead><tbody>{priceData.products.map(product => <tr key={product.id}><td>{product.name}</td><td>{product.category?.name || "Others"}</td><td><select className="inline-select" value={product.categoryId || ""} onChange={event => event.target.value && perform(() => request("/api/admin/categories", { method: "PATCH", body: JSON.stringify({ productId: product.id, categoryId: event.target.value }) }), "Product category updated.")}><option value="">Uncategorized</option>{priceData.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></td></tr>)}</tbody></table></div>
      </Panel>
      <Panel className="spaced-panel" title="Saved branch pricing rules">
        <div className="table-wrap"><table><thead><tr><th>Branch</th><th>Scope</th><th>Margin</th><th>Discount</th></tr></thead><tbody>{priceData.rules.map(rule => <tr key={rule.id}><td>{rule.branch.restaurant.name} · {rule.branch.name}</td><td>{rule.product?.name || rule.category?.name || "Branch default"}</td><td>{rule.marginValue} {rule.marginType === "PERCENTAGE" ? "%" : "per unit"}</td><td>{rule.discountValue} {rule.discountType === "PERCENTAGE" ? "%" : "per unit"}</td></tr>)}</tbody></table>{!priceData.rules.length && <div className="empty-state">No pricing rules have been configured yet.</div>}</div>
      </Panel>
    </>;
  }

  function vendorProductManagement() {
    return <>
      {heading("Products & prices", "Set the products your business can supply and keep your current per-unit prices up to date.")}
      <Panel title="Add or update a product price" subtitle="New products are placed in Others until the admin categorizes them.">
        <form className="panel-body form-stack" onSubmit={saveVendorProduct}>
          <label className="field">Select a catalog product<select value={vendorProductForm.productId} onChange={event => setVendorProductForm(value => ({ ...value, productId: event.target.value }))}><option value="">Add a product not in the catalog</option>{vendorProducts.map(product => <option key={product.id} value={product.id}>{product.category?.name || "Others"} · {product.name}{product.offer ? " (listed)" : ""}</option>)}</select></label>
          {!vendorProductForm.productId && <div className="form-row"><label className="field">New product name<input required minLength="2" maxLength="80" value={vendorProductForm.name} onChange={event => setVendorProductForm(value => ({ ...value, name: event.target.value }))} /></label><label className="field">Unit<input required maxLength="24" value={vendorProductForm.unit} onChange={event => setVendorProductForm(value => ({ ...value, unit: event.target.value }))} /></label></div>}
          <label className="field">Price per unit<input type="number" required min="0" step="0.01" value={vendorProductForm.price} onChange={event => setVendorProductForm(value => ({ ...value, price: event.target.value }))} /></label>
          <button className="button button-primary" disabled={busy}>Save product price</button>
        </form>
      </Panel>
      <Panel className="spaced-panel" title="Catalog and your offer prices">
        <div className="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Unit</th><th>Your price</th><th>Status</th><th>Action</th></tr></thead><tbody>{vendorProducts.map(product => <tr key={product.id}><td>{product.name}</td><td>{product.category?.name || "Others"}</td><td>{product.unit}</td><td>{product.offer ? Number(product.offer.price).toFixed(2) : "—"}</td><td>{product.offer?.active ? "Offered" : "Not offered"}</td><td>{product.offer && <button className={`button ${product.offer.active ? "button-danger" : "button-secondary"} button-small`} disabled={busy} onClick={() => toggleVendorOffer(product)}>{product.offer.active ? "Disable" : "Enable"}</button>}</td></tr>)}</tbody></table></div>
      </Panel>
    </>;
  }

  function branchManagement() {
    const canCreateKitchen = ["RESTAURANT_OWNER", "BRANCH_MANAGER"].includes(user.role);
    return <>
      {heading("Branches & kitchens", "Manage restaurant locations and create manager logins for each kitchen.")}
      {user.role === "RESTAURANT_OWNER" && <Panel title="Create a branch" subtitle="Each branch starts with a Meal kitchen. Provide a unique username and temporary password for its manager.">
        <form className="panel-body form-stack" onSubmit={createBranch}>
          <div className="form-row"><label className="field">Branch name<input required minLength="2" value={branchForm.name} onChange={event => setBranchForm(value => ({ ...value, name: event.target.value }))} /></label><label className="field">Location<input value={branchForm.location} onChange={event => setBranchForm(value => ({ ...value, location: event.target.value }))} /></label></div>
          <div className="form-row"><label className="field">Manager name<input required minLength="2" value={branchForm.managerName} onChange={event => setBranchForm(value => ({ ...value, managerName: event.target.value }))} /></label><label className="field">Username<input required minLength="3" value={branchForm.username} onChange={event => setBranchForm(value => ({ ...value, username: event.target.value }))} /></label><label className="field">Temporary password<input required type="password" minLength="12" value={branchForm.temporaryPassword} onChange={event => setBranchForm(value => ({ ...value, temporaryPassword: event.target.value }))} /></label></div>
          <button className="button button-primary" disabled={busy}>Create branch</button>
        </form>
      </Panel>}
      {user.role === "RESTAURANT_OWNER" && <Panel className="spaced-panel" title="Add a manager to an existing branch" subtitle="Use this for the default branch or a branch created without its manager account.">
        <form className="panel-body form-stack" onSubmit={createBranchManager}>
          <label className="field">Branch<select required value={branchManagerForm.branchId} onChange={event => setBranchManagerForm(value => ({ ...value, branchId: event.target.value }))}><option value="">Select a branch</option>{branches.filter(branch => !branch.users?.some(account => account.role === "BRANCH_MANAGER")).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <div className="form-row"><label className="field">Manager name<input required minLength="2" value={branchManagerForm.managerName} onChange={event => setBranchManagerForm(value => ({ ...value, managerName: event.target.value }))} /></label><label className="field">Username<input required minLength="3" value={branchManagerForm.username} onChange={event => setBranchManagerForm(value => ({ ...value, username: event.target.value }))} /></label><label className="field">Temporary password<input required type="password" minLength="12" value={branchManagerForm.temporaryPassword} onChange={event => setBranchManagerForm(value => ({ ...value, temporaryPassword: event.target.value }))} /></label></div>
          <button className="button button-primary" disabled={busy || !branchManagerForm.branchId}>Create branch manager</button>
        </form>
      </Panel>}
      {canCreateKitchen && <Panel className="spaced-panel" title="Create a kitchen and kitchen manager">
        <form className="panel-body form-stack" onSubmit={createKitchen}>
          <div className="form-row"><label className="field">Branch<select required value={kitchenForm.branchId} disabled={user.role === "BRANCH_MANAGER"} onChange={event => setKitchenForm(value => ({ ...value, branchId: event.target.value }))}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label className="field">Kitchen name<input required minLength="2" value={kitchenForm.name} onChange={event => setKitchenForm(value => ({ ...value, name: event.target.value }))} /></label><label className="field">Manager name<input required minLength="2" value={kitchenForm.managerName} onChange={event => setKitchenForm(value => ({ ...value, managerName: event.target.value }))} /></label><label className="field">Username<input required minLength="3" value={kitchenForm.username} onChange={event => setKitchenForm(value => ({ ...value, username: event.target.value }))} /></label><label className="field">Temporary password<input required type="password" minLength="12" value={kitchenForm.temporaryPassword} onChange={event => setKitchenForm(value => ({ ...value, temporaryPassword: event.target.value }))} /></label></div>
          <button className="button button-primary" disabled={busy || !kitchenForm.branchId}>Create kitchen</button>
        </form>
      </Panel>}
      <Panel className="spaced-panel" title="Your branches and kitchens">
        <div className="panel-body activity-list">{branches.map(branch => <div className="activity" key={branch.id}><span className="avatar">{branch.name.slice(0, 2).toUpperCase()}</span><div><strong>{branch.name}{branch.isDefault ? " · Default" : ""}</strong><small>{branch.location || "No location"} · {(branch.kitchens || []).map(kitchen => kitchen.name).join(", ") || "No kitchens"}</small></div></div>)}</div>
      </Panel>
    </>;
  }

  function dashboard() {
    if (user.role === "ADMIN") {
      const needsAttention = orders.filter(order => ["PENDING_ASSIGNMENT", "PENDING_APPROVAL", "AVAILABILITY_REPORTED", "DISPATCHED", "RECEIVED"].includes(order.status));
      return <>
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
      </>;
    }
    if (user.role === "VENDOR") {
      const pending = orders.filter(order => order.items.some(item => item.availability === "UNREVIEWED"));
      return <>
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
      </>;
    }
    const last = orders[0];
    const mayConfirmReceipt = (user.role === "RESTAURANT_OWNER" && branchCount <= 1)
      || (user.role === "BRANCH_MANAGER" && branchCount > 1);
    const dispatchedOrders = orders.filter(order => order.status === "DISPATCHED");
    return <>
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
    </>;
  }

  function orderHistory() {
    if (user.role === "ADMIN") return orderManagement();
    if (user.role === "VENDOR") return vendorOrders();
    return <>
      {heading("Order history", "Track order status and update active requests.")}
      <Panel title="All kitchen orders" subtitle="Previous quantities are remembered by kitchen.">
        {orders.length ? <div className="order-list">{orders.map(order => <div className="history-row" key={order.id}>
          <div className="order-main"><strong>{order.reference} · {order.branch?.name ? `${order.branch.name} · ` : ""}{order.kitchen}</strong><small>{order.items.map(quantityText).join(", ")}{order.items.some(item => item.availability === "UNAVAILABLE") ? ` · Unavailable: ${order.items.filter(item => item.availability === "UNAVAILABLE").map(item => `${item.product.name}${item.unavailableNote ? ` (${item.unavailableNote})` : ""}`).join(", ")}` : ""}{order.total !== null && order.total !== undefined ? ` · Quoted total: ₹${order.total.toFixed(2)}` : ""}</small>{order.items.some(item => item.unitPrice !== null && item.unitPrice !== undefined) && <small>Quote per unit: {order.items.filter(item => item.unitPrice !== null && item.unitPrice !== undefined).map(item => `${item.product.name} ₹${item.unitPrice.toFixed(2)}/${item.product.unit}`).join(" · ")}</small>}</div>
          <div className="order-qty">{when(order.createdAt)}</div><Badge status={order.status} />
          <div className="table-actions"><button className="button button-secondary button-small" onClick={() => showOrderHistory(order)}>History</button>{order.status === "PENDING_APPROVAL" && ((user.role === "RESTAURANT_OWNER" && branchCount <= 1) || (user.role === "BRANCH_MANAGER" && branchCount > 1)) && <button className="button button-primary button-small" onClick={() => approveOrder(order)} disabled={busy}>Approve order</button>}{order.status === "DISPATCHED" && ((user.role === "RESTAURANT_OWNER" && branchCount <= 1) || (user.role === "BRANCH_MANAGER" && branchCount > 1)) && <button className="button button-primary button-small" onClick={() => markOrderReceived(order)} disabled={busy}>Confirm received</button>}{!["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status) && <><button className="button button-secondary button-small" onClick={() => startEdit(order)}>Edit</button><button className="button button-danger button-small" onClick={() => cancelOrder(order)} disabled={busy}>Cancel</button></>}</div>
        </div>)}</div> : <div className="empty-state">No orders yet. Create your first kitchen order.</div>}
      </Panel>
    </>;
  }

  function orderManagement() {
    const needsReview = filteredOrders.filter(order => order.status === "AVAILABILITY_REPORTED");
    return <>
      {heading("Order management", "Review requests, assign suppliers, and resolve unavailable items.", <button className="button button-secondary button-small" onClick={refreshOrdersNow}>Refresh orders</button>)}
      <Panel title={`All orders · ${filteredOrders.length}`} action={<div className="toolbar"><input className="search-input" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search orders" /><select className="select-input" value={orderFilter} onChange={event => setOrderFilter(event.target.value)}><option value="ALL">All statuses</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>}>
        <div className="table-wrap"><table><thead><tr><th>Order</th><th>Restaurant / kitchen</th><th>Items</th><th>Supplier</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {filteredOrders.map(order => {
            const vendorCoverage = directory.vendors.map(vendor => ({
              vendor,
              count: order.items.filter(item => vendor.products?.some(offer => offer.productId === item.productId)).length
            }));
            const hasCompleteCoverage = vendorCoverage.some(({ count }) => count === order.items.length);
            return <tr key={order.id}>
            <td><strong>{order.reference}</strong><span className="table-sub">{when(order.createdAt)}</span></td>
            <td><strong>{order.restaurant.name}</strong><span className="table-sub">{order.kitchen.name}</span></td>
            <td>{order.items.length} items<span className="table-sub">{order.items.map(quantityText).join(", ")}</span></td>
            <td>{order.vendorName}</td><td><Badge status={order.status} /></td>
            <td><div className="table-actions">
              <button className="button button-secondary button-small" onClick={() => showOrderHistory(order)}>History</button>
              {!["DISPATCHED", "RECEIVED", "CLOSED", "CANCELLED"].includes(order.status) && <>
                <select
                  className="inline-select"
                  aria-label={`Select vendor for ${order.reference}`}
                  value={assignmentSelections[order.id] ?? order.assignedVendorId ?? ""}
                  onChange={event => setAssignmentSelections(current => ({ ...current, [order.id]: event.target.value }))}
                >
                  <option value="">Select vendor…</option>
                  {vendorCoverage.map(({ vendor, count }) => <option key={vendor.id} value={vendor.id} disabled={Boolean(order.branch) && count !== order.items.length}>{vendor.name} · {count}/{order.items.length} products</option>)}
                </select>
                <button
                  className="button button-primary button-small"
                  disabled={busy || !assignmentSelections[order.id] || assignmentSelections[order.id] === (order.assignedVendorId || "")}
                  onClick={() => handleAssignment(order, assignmentSelections[order.id])}
                >
                  Assign &amp; route
                </button>
              </>}
              {order.status === "AVAILABILITY_REPORTED" && <button className="button button-secondary button-small" onClick={() => reviewException(order, "PARTIAL")}>Keep partial</button>}
              {order.status === "RECEIVED" && <button className="button button-secondary button-small" onClick={() => closeOrder(order)} disabled={busy}>Close order</button>}
              {order.status === "DISPATCHED" && <small className="table-sub">Waiting for restaurant to confirm receipt.</small>}
              {!hasCompleteCoverage && order.branch && order.status === "PENDING_ASSIGNMENT" && <small className="table-sub">No vendor has active prices for all requested products. Ask a vendor to add them under Products &amp; prices, then refresh orders.</small>}
            </div></td>
          </tr>;
          })}
        </tbody></table>{!filteredOrders.length && <div className="empty-state">No matching orders.</div>}</div>
      </Panel>
      {needsReview.length > 0 && <Panel title="Unavailable items" subtitle="Choose whether to keep the rest of the order or reassign the complete order." className="spaced-panel">
        <div className="order-list">{needsReview.map(order => <div className="order-row" key={order.id}><div className="order-main"><strong>{order.reference} · {order.restaurant.name}</strong><small>{order.items.filter(item => item.availability === "UNAVAILABLE").map(item => `${item.product.name}: ${item.unavailableNote || "Unavailable"}`).join("; ")}</small></div><div className="table-actions"><button className="button button-secondary button-small" onClick={() => reviewException(order, "PARTIAL")}>Keep current vendor</button><select className="inline-select" defaultValue="" onChange={event => event.target.value && perform(() => request(`/api/orders/${order.id}/review`, { method: "POST", body: JSON.stringify({ decision: "REASSIGN", vendorId: event.target.value }) }), "Whole order reassigned.")}><option value="">Reassign whole order…</option>{directory.vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select></div></div>)}</div>
      </Panel>}
    </>;
  }

  function vendorOrders() {
    return <>
      {heading("Kitchen orders", "Review each vegetable and report availability to the admin.")}
      <div className="notice">Restaurant and kitchen identities are not included in your orders. You only see vegetables routed to your vendor account.</div>
      {orders.map(order => <Panel key={order.id} title={`Kitchen order ${order.reference}`} subtitle={`${when(order.createdAt)} · ${order.items.length} items assigned to you`} action={<div className="table-actions"><Badge status={order.status} />{["ASSIGNED", "REASSIGNED", "PARTIALLY_AVAILABLE"].includes(order.status) && order.items.every(item => item.availability !== "UNREVIEWED") && <button className="button button-primary button-small" onClick={() => markOrderDispatched(order)} disabled={busy}>Mark dispatched</button>}</div>}>
        <div className="table-wrap"><table><thead><tr><th>Vegetable</th><th>Quantity</th><th>Preparation notes</th><th>Availability</th><th>Update</th></tr></thead><tbody>
          {order.items.map(item => <tr key={item.id}><td><strong>{item.product.emoji} {item.product.name}</strong></td><td>{item.quantity} {item.product.unit}</td><td>{item.note || "—"}{item.unavailableNote && <span className="table-sub">{item.unavailableNote}</span>}</td><td>{item.availability === "AVAILABLE" ? <span className="badge">Available</span> : item.availability === "UNAVAILABLE" ? <span className="badge red">Unavailable</span> : <span className="badge amber">Not reviewed</span>}</td>
            <td>{!["CLOSED", "CANCELLED"].includes(order.status) && item.availability === "UNREVIEWED" ? <div className="availability-actions"><input className="note-input" id={`availability-${item.id}`} placeholder="Optional note" /><button className="button button-secondary button-small" onClick={() => vendorAvailability(order, item, true)}>Available</button><button className="button button-danger button-small" onClick={() => vendorAvailability(order, item, false, document.getElementById(`availability-${item.id}`).value)}>Unavailable</button></div> : <span className="table-sub">No action needed</span>}</td>
          </tr>)}
        </tbody></table></div>
      </Panel>)}
      {!orders.length && <Panel title="Your order board"><div className="empty-state">No approved orders are currently routed to your vendor account. Orders with a price quote appear here after the restaurant owner or branch manager approves them.</div></Panel>}
    </>;
  }

  function newOrder() {
    const kitchen = restaurantKitchens.find(item => item.id === kitchenId);
    const previous = previousItems(kitchen?.id);
    const cart = Object.entries(selected).filter(([, item]) => item.checked);
    const visibleProducts = products.filter(product => `${product.name} ${product.category?.name || "Others"}`.toLowerCase().includes(productSearch.toLowerCase()));
    return <>
      {heading(editingOrder ? `Edit ${editingOrder.reference}` : "Build a kitchen order", "Choose vegetables, quantities, and any preparation notes.")}
      <form onSubmit={submitOrder} className="grid order-create-grid">
        <Panel title="Choose your vegetables" subtitle="Previous quantities are suggestions—adjust as needed." action={<button type="button" className="link-button" onClick={() => setSelected(current => Object.fromEntries(Object.entries(current).map(([id, item]) => [id, { ...item, quantity: 0 }]))) }>Reset quantities to zero</button>}>
          <div className="form-row"><label className="field">Ordering kitchen<select value={kitchenId} onChange={event => { setKitchenId(event.target.value); setSelected({}); }} required>{restaurantKitchens.map(item => <option key={item.id} value={item.id}>{item.branch?.name ? `${item.branch.name} · ` : ""}{item.name}</option>)}</select></label><div className="field"><label>Previous order</label><div className="field-hint">{orders.find(order => order.kitchenId === kitchen?.id) ? `Last ordered ${when(orders.find(order => order.kitchenId === kitchen?.id).createdAt)}` : "No previous order for this kitchen yet."}</div></div></div>
          <label className="field">Search products<input value={productSearch} onChange={event => setProductSearch(event.target.value)} placeholder="Search vegetables by name or category" /></label>
          {visibleProducts.map(product => {
            const item = selected[product.id] || {};
            return <div className="product-row" key={product.id}>
              <input type="checkbox" checked={!!item.checked} onChange={event => updateItem(product.id, { checked: event.target.checked, quantity: item.quantity ?? previous[product.id]?.quantity ?? 1, note: item.note || "" })} aria-label={`Select ${product.name}`} />
              <div className="product-name"><span className="produce-icon">{product.emoji}</span><div><strong>{product.name}</strong><small>{product.category?.name || "Others"} · {product.unit} · {product.season}</small></div></div>
              <span className="prev-qty">Last: {previous[product.id]?.quantity || 0}</span>
              <input className="qty-input" type="number" min="0.1" step="0.1" disabled={!item.checked} value={item.quantity ?? previous[product.id]?.quantity ?? 0} onChange={event => updateItem(product.id, { quantity: event.target.value })} aria-label={`${product.name} quantity`} />
              <input className="note-input" maxLength="500" disabled={!item.checked} value={item.note || ""} placeholder="Prep notes, e.g. peeled" onChange={event => updateItem(product.id, { note: event.target.value })} aria-label={`${product.name} notes`} />
            </div>;
          })}
          <div className="form-hint">Vendor details are private to the restaurant. You'll be notified when an item cannot be supplied.</div>
        </Panel>
        <aside className="panel cart-card"><div className="panel-head"><div><h2>Order summary</h2><small>{kitchen?.name || "Select a kitchen"}</small></div></div><div className="cart-body">
          <div className="cart-summary"><span>Selected items</span><strong>{cart.length}</strong></div>
          <div className="cart-items">{cart.map(([id, item]) => <div className="cart-item" key={id}><span>{products.find(product => product.id === id)?.emoji} {products.find(product => product.id === id)?.name}{item.note ? ` · ${item.note}` : ""}</span><strong>{item.quantity} {products.find(product => product.id === id)?.unit}</strong></div>)}</div>
          <button className="button button-primary full-width" disabled={busy || !cart.length}>{editingOrder ? "Save changes" : "Submit kitchen order"}</button>
        </div></aside>
      </form>
    </>;
  }

  function routing() {
    const routingBranches = priceData.branches.filter(branch => branch.restaurantId === routeForm.restaurantId);
    return <>
      {heading("Vendor routing", "Set supplier defaults by branch, kitchen, or vegetable.")}
      <div className="notice">Product-specific and kitchen-specific rules override branch and restaurant defaults. Branch orders are quoted from the selected vendor's active price list.</div>
      <Panel title="Add or update a routing rule" subtitle="Choose a restaurant and vendor; kitchen and product are optional.">
        <form className="form-row routing-form" onSubmit={saveAssignment}>
          <label className="field">Restaurant<select required value={routeForm.restaurantId} onChange={event => setRouteForm({ restaurantId: event.target.value, branchId: "", kitchenId: "", productId: "", vendorId: "" })}><option value="">Choose…</option>{directory.restaurants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">Branch<select value={routeForm.branchId} onChange={event => setRouteForm(value => ({ ...value, branchId: event.target.value, kitchenId: "" }))}><option value="">All branches</option>{routingBranches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">Kitchen<select value={routeForm.kitchenId} onChange={event => setRouteForm(value => ({ ...value, kitchenId: event.target.value }))}><option value="">All kitchens</option>{kitchens.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">Vegetable<select value={routeForm.productId} onChange={event => setRouteForm(value => ({ ...value, productId: event.target.value }))}><option value="">All vegetables</option>{products.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="field">Vendor<select required value={routeForm.vendorId} onChange={event => setRouteForm(value => ({ ...value, vendorId: event.target.value }))}><option value="">Choose…</option>{directory.vendors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <button className="button button-primary align-end" disabled={busy}>Save routing</button>
        </form>
      </Panel>
      <Panel className="spaced-panel" title={`Assignment rules · ${assignments.length}`}>
        <div className="table-wrap"><table><thead><tr><th>Restaurant</th><th>Branch</th><th>Kitchen</th><th>Vegetable</th><th>Vendor</th><th>Scope</th><th /></tr></thead><tbody>{assignments.map(item => <tr key={item.id}><td>{item.restaurant.name}</td><td>{item.branch?.name || "All branches"}</td><td>{item.kitchen?.name || "All kitchens"}</td><td>{item.product?.name || "All vegetables"}</td><td>{item.vendor.name}</td><td><span className="badge">{item.product ? "Product" : item.kitchen ? "Kitchen" : item.branch ? "Branch" : "Restaurant"}</span></td><td><button className="button button-danger button-small" onClick={() => removeAssignment(item.id)}>Remove</button></td></tr>)}</tbody></table>{!assignments.length && <div className="empty-state">No routing rules yet.</div>}</div>
      </Panel>
    </>;
  }

  function partners() {
    return <>
      {heading("Restaurants & vendors", "Manage partners, kitchen locations, and their sign-in accounts.")}
      <div className="grid partner-grid">
        <Panel title="Add a partner" subtitle="Add a restaurant with kitchens or a vendor.">
          <form className="panel-body form-stack" onSubmit={saveDirectory}>
            <label className="field">Partner type<select value={directoryForm.type} onChange={event => setDirectoryForm(value => ({ ...value, type: event.target.value }))}><option value="restaurant">Restaurant</option><option value="vendor">Vendor</option></select></label>
            <label className="field">Organization name<input required minLength="2" maxLength="120" value={directoryForm.name} onChange={event => setDirectoryForm(value => ({ ...value, name: event.target.value }))} /></label>
            {directoryForm.type === "restaurant" && <label className="field">Kitchen names<input required placeholder="Breakfast kitchen, Lunch kitchen, Dinner kitchen" value={directoryForm.kitchens} onChange={event => setDirectoryForm(value => ({ ...value, kitchens: event.target.value }))} /><small>Separate kitchen names with commas.</small></label>}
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
        <Panel title="Restaurant partners" subtitle={`${directory.restaurants.length} organizations`}>
          <div className="table-wrap"><table><thead><tr><th>Restaurant</th><th>Kitchens</th><th>Accounts</th></tr></thead><tbody>{directory.restaurants.map(item => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{item.kitchens.map(kitchen => <span className="table-sub" key={kitchen.id}>{kitchen.name}</span>)}</td><td>{item.users.length}</td></tr>)}</tbody></table></div>
        </Panel>
        <Panel title="Vendor partners" subtitle={`${directory.vendors.length} organizations`}>
          <div className="table-wrap"><table><thead><tr><th>Vendor</th><th>Accounts</th><th>Active rules</th></tr></thead><tbody>{directory.vendors.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.users.length}</td><td>{assignments.filter(rule => rule.vendorId === item.id).length}</td></tr>)}</tbody></table></div>
        </Panel>
      </div>
      <Panel className="spaced-panel" title="User accounts" subtitle="Accounts are scoped to a single restaurant or vendor organization.">
        <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Organization</th></tr></thead><tbody>{directory.users.map(account => <tr key={account.id}><td>{account.name}</td><td>{account.email}</td><td>{account.role}</td><td>{account.role === "VENDOR" ? directory.vendors.find(item => item.id === account.vendorId)?.name : directory.restaurants.find(item => item.id === account.restaurantId)?.name}</td></tr>)}</tbody></table></div>
      </Panel>
    </>;
  }

  function vegetableCatalog() {
    return <>
      {heading("Vegetable catalog", "Add products that kitchens can order, and manage the shared units and seasonal labels.")}
      <div className="notice">Add new vegetables here so they appear in restaurant order forms. Products already used in orders cannot be deleted; deactivate them to prevent new orders while keeping order history intact.</div>
      <Panel title={editingProductId ? "Edit vegetable" : "Add a vegetable"} subtitle="Product names must be unique. The unit is shown on every order.">
        <form className="form-row catalog-form" onSubmit={saveProduct}>
          <label className="field">Vegetable name<input required minLength="2" maxLength="80" placeholder="e.g. Zucchini" value={catalogForm.name} onChange={event => setCatalogForm(value => ({ ...value, name: event.target.value }))} /></label>
          <label className="field">Order unit<input required maxLength="24" placeholder="kg, bunch, piece" value={catalogForm.unit} onChange={event => setCatalogForm(value => ({ ...value, unit: event.target.value }))} /></label>
          <label className="field">Emoji<input required maxLength="8" value={catalogForm.emoji} onChange={event => setCatalogForm(value => ({ ...value, emoji: event.target.value }))} /></label>
          <label className="field">Season<input required maxLength="40" placeholder="Year-round or In season" value={catalogForm.season} onChange={event => setCatalogForm(value => ({ ...value, season: event.target.value }))} /></label>
          <div className="catalog-form-actions"><button type="submit" className="button button-primary" disabled={busy}>{editingProductId ? "Save changes" : "Add vegetable"}</button>{editingProductId && <button type="button" className="button button-secondary" onClick={() => { setEditingProductId(""); setCatalogForm({ name: "", unit: "kg", emoji: "🥬", season: "Year-round" }); }}>Cancel edit</button>}</div>
        </form>
      </Panel>
      <Panel className="spaced-panel" title={`Catalog · ${catalog.filter(product => product.active).length} active`} subtitle="Inactive products stay in previous order history but cannot be added to new orders.">
        <div className="table-wrap"><table><thead><tr><th>Vegetable</th><th>Order unit</th><th>Season</th><th>Orders</th><th>Product-specific rules</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {catalog.map(product => <tr key={product.id}>
            <td><strong>{product.emoji} {product.name}</strong></td>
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
      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <div className="brand"><span className="brand-mark">✳</span> Earthyuja</div>
        <div><p className="side-label">Workspace</p><nav className="nav-list">{navByRole[user.role].map(([name, icon]) => {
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
          }}><span className="nav-icon">{icon}</span>{name}{count > 0 && <span className="nav-count">{count}</span>}</button>;
        })}</nav></div>
        <div className="sidebar-bottom"><div className="help-card"><strong>Fresh ideas, close at hand</strong><p>Use kitchen history and seasonal picks to make repeat ordering easier.</p></div><div className="user-mini"><span className="avatar">{user.name.split(/\s+/).map(word => word[0]).slice(0, 2).join("").toUpperCase()}</span><div className="user-details"><strong>{user.organizationName}</strong><small>{roleLabels[user.role]}</small></div></div></div>
      </aside>
      <main className="main">
        <header className="topbar"><button className="mobile-menu" onClick={() => setMobileNav(value => !value)} aria-label="Toggle navigation">☰</button><div className="crumb">Workspace <span>/</span> <strong>{title}</strong></div><div className="top-actions"><span className="top-user">{user.name}</span><button className="icon-button notification-button" onClick={openNotifications} aria-label={`Notifications${notifications.some(item => !item.readAt) ? ", unread" : ""}`}>♧{notifications.some(item => !item.readAt) && <span className="notification-dot" />}</button><button className="button button-secondary button-small" onClick={() => setShowPasswordForm(true)}>Change password</button><button className="button button-secondary button-small" onClick={() => signOut({ callbackUrl: "/login" })}>Sign out</button></div></header>
        <section className="content">
          {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
          {loading ? <div className="loading-state">Loading your workspace…</div> : page === "Overview" ? dashboard()
                : page === "Orders" || page === "Order history" ? orderHistory()
                : page === "New order" ? newOrder()
                : page === "Vegetable requests" ? vegetableRequests()
                : page === "Vegetable catalog" ? vegetableCatalog()
                : page === "Signups" ? signupManagement()
                  : page === "Categories & pricing" ? categoryAndPricing()
                    : page === "Products & prices" ? vendorProductManagement()
                      : page === "Branches & kitchens" || page === "Kitchen management" ? branchManagement()
                : page === "Vendor routing" ? routing()
                  : page === "Restaurants & vendors" ? partners()
                    : intelligence()}
        </section>
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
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
