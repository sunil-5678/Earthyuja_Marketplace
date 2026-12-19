# Earthyuja Project Documentation

## 1. Project overview

Earthyuja is a SaaS MVP for coordinating vegetable orders among restaurant organizations, their branches and kitchens, a platform administrator, and vegetable vendors.

Restaurant owners and vendors can apply through public signup. An administrator reviews each application and activates the account. Restaurant owners create branches, kitchens, and manager logins. Vendors maintain the products they sell and current per-unit prices. The administrator organizes the shared catalog, chooses visible categories, configures an ordered supplier sequence per category, and assigns suppliers to every order before the restaurant reviews the quote. Vendors see only the items assigned to them, and restaurant users never see supplier identities. Operational notifications are in-app; SMS and WhatsApp delivery are future integrations.

## 2. Roles and access

### Administrator

- View and manage all restaurant orders.
- Review and approve/reject restaurant and vendor signup requests.
- Choose categories visible to each restaurant/branch/kitchen and order multiple suppliers by category priority.
- Review every submitted order, accept the category-priority supplier per item, or assign a different eligible supplier item by item.
- Create product categories and categorize products in the Categories section. Configure fixed or percentage margins by vendor and discounts by restaurant or branch, optionally scoped by category or product, in Pricing.
- Review vendor availability reports, reassign individual unavailable products, or let the restaurant source missing products separately.
- Close orders.
- Add restaurant or vendor partner records with an address, city, and pincode, and click a listed restaurant or vendor to edit those details. A restaurant partner also requires a branch name; the entered kitchens are created under that initial default branch.
- Manage the vegetable catalog.
- Review every vendor's product offers, assigned categories, current prices, and active/paused status.
- Review kitchen-list items across restaurants, branches, and kitchens without auto-adding suggestions to the shared catalog.
- Review restaurant vegetable requests and approve requests into the catalog.
- View order history, audit events, and in-app notifications.

### Restaurant owner

- Apply for an account; sign in after an administrator approves the application.
- View all restaurant branches, kitchens, order history, status, and prices.
- Create additional branches with a default “Meal” kitchen and a branch-manager username, phone number, and temporary password.
- Create kitchens and kitchen-manager accounts, and create a branch manager for an existing branch; manager accounts require a unique phone number.
- Approve priced orders when the restaurant has one branch. For multi-branch restaurants, owners can monitor all branches but branch managers approve their own branch's orders.
- Request a vegetable missing from the catalog and see requests submitted by their restaurant.
- Add, edit, and remove shared wishlist items for the restaurant's kitchens.

### Branch manager

- Access only their assigned branch and its kitchens/orders.
- Create kitchens and kitchen-manager accounts for that branch.
- Create and edit kitchen orders, see prices, and approve orders when the restaurant has multiple branches.
- Maintain kitchen-list items for kitchens in the assigned branch.

### Kitchen manager

- Access only their assigned kitchen.
- Create and edit kitchen orders, add preparation notes, and request missing vegetables.
- Add, edit, or remove wishlist items for their assigned kitchen.
- Cannot see vendor identity, vendor price, admin margin/discount, or customer quote.

Restaurant-side order responses and notifications do not disclose vendor identities.

### Vendor user

- Apply for an account; sign in after an administrator approves the application.
- Select products from the catalog or add new products (initially categorized as “Others”).
- Set or update the vendor's current price per unit and mark products offered.
- View orders/items assigned to their vendor account.
- Report each assigned vegetable as available or unavailable, with an optional note for an unavailable item.
- See orders only after the restaurant approves the quote, and see updated availability/status on their order board.
- View in-app notifications for relevant order changes.

Vendor order responses do not disclose the restaurant or kitchen identity.

## 3. Main workflows

### 3.1 Signup and activation

1. A restaurant owner or vendor submits its business/contact details and password on the public signup page.
2. The signup remains pending and is visible in the administrator dashboard. No active organization login is created yet.
3. On restaurant approval, the app creates the restaurant, a “Main Branch”, its default “Meal” kitchen, and the restaurant-owner login. On vendor approval, it creates the vendor and vendor login.
4. Rejected requests stay recorded as rejected. Duplicate contacts/usernames are rejected.

### 3.2 Branch, kitchen, and manager setup

1. The restaurant owner creates branches and branch-manager accounts. Each branch starts with a “Meal” kitchen.
2. The owner or branch manager creates additional kitchens and assigns each a kitchen-manager username, unique phone number, and temporary password.
3. Temporary-password accounts are required to change the password on first login.
4. Branch managers see only their branch. Kitchen managers see only their kitchen.
5. Managers can sign in with either their username or phone number.

### 3.3 Vendor catalog and price configuration

1. Admins can upload product and category photos through Cloudinary, select an emoji, or leave the icon blank. Ordering shows category tiles first, then products in the selected category, with responsive layouts for mobile.
2. Vendors select an active shared-catalog product or add a new product and set its current unit price.
3. New vendor products are created in the “Others” category. Admins can create categories and move products into a category.
4. Admins can review all vendor offers in **Vendor products**, filtering by vendor, category, offer status, or a product/vendor search.
5. Admins configure each vendor's fixed or percentage margin, optionally overridden by category or product.
6. Admins configure fixed or percentage discounts at restaurant-wide or branch level, optionally overridden by category or product. Branch rules take precedence over restaurant-wide defaults. No kitchen-level pricing is used.
7. The customer unit price is calculated as vendor current price + vendor margin − restaurant/branch discount. Negative results are rejected.

### 3.4 Kitchen creates and submits an order

1. A kitchen manager, branch manager, or restaurant owner selects a kitchen and sees only categories enabled for its restaurant/branch/kitchen. A category's products are assembled from assigned suppliers' active offers; duplicate vegetables appear once, using the first supplier in priority order that offers each product.
2. The user enters positive quantities and optional preparation notes. Previous quantities are shown as suggestions and can be reset to zero.
3. The API validates the user's scope, active products, category visibility, supplier assignments, and duplicate items. It stores the first eligible category supplier as an admin-only suggestion for each item.
4. Every new or edited order is saved as `PENDING_ASSIGNMENT`. Suggested suppliers are not notified and vendors cannot view the order until admin assignment and restaurant quote approval are complete.
5. In-app notifications are created for the admin and restaurant after saving; notification failure does not undo the order.

### 3.5 Admin assigns suppliers, then restaurant approves the quote

1. In the admin order list, **Use category priority** accepts the suggested supplier for every item. **Change suppliers** opens a per-vegetable supplier selector; eligible suppliers must actively offer that product.
2. Supplier choices and the itemized price quote are saved as `PENDING_APPROVAL`. The admin sees supplier identities; restaurant responses show prices but never supplier identities. No vendor receives the order yet.
3. Restaurant owners and the approving branch manager can review the quote and total. Kitchen managers cannot access price fields from the API. For a single-branch restaurant, the owner approves; for a multi-branch restaurant, the order's branch manager approves.
4. Restaurant approval records the approving user and time, changes the status to `ASSIGNED`, and notifies only the suppliers assigned to items in that order. If an assignment changes later, the order returns to quote approval.

### 3.6 Vendor reports availability

1. After approval, each assigned vendor sees only its own vegetables in an order and marks unavailable items individually, or uses **All available** to mark its remaining items available at once.
2. After an unavailable item is reported, the bulk action changes to **Rest all available** so the vendor can confirm the remaining items together. For an unavailable item, the vendor can include an explanatory note.
3. The application records the availability report, changes the item/order status, and adds an audit event. If any product is unavailable, vendor dispatch waits until the admin resolves the issue. The restaurant is notified once all available items have been dispatched.
4. An in-app notification is sent to the admin. When an item is unavailable, the restaurant also receives an alert that does not reveal the vendor's identity.
5. The admin reviews unavailable products from the highlighted order row or the **Admin action required** list. No vendor may dispatch while an unavailable product still needs an admin decision.

### 3.7 Admin resolves an unavailable item

- **Continue without a replacement vendor:** the unavailable product is left unassigned, the restaurant's dispatch-status popup says to source it separately, and the remaining available products can proceed.
- **Reassign this product:** the admin chooses another vendor with an active offer for the product. For branch-priced orders, the updated quote must be approved by the restaurant before vendors can continue.

### 3.8 Edit, cancellation, and close-out

- Restaurant users (and admins) can edit an active order. The previous version is stored as a revision and an audit event records the edit.
- Restaurant users (and admins) can cancel an active order.
- Admins can close an active order.
- These actions create order-linked in-app notifications for the relevant recipients.

### 3.9 Product catalog and requests

- Admins can add catalog products, assign an available category when creating or editing them, and edit the name, unit, emoji, season, or active status.
- Deactivating a vegetable excludes it from new orders while retaining its historical order data.
- A restaurant may request a vegetable not in the active catalog, including its unit and an optional note.
- The request remains pending until approved. There is no reject action currently.
- Admin approval creates or reactivates the catalog product, records who reviewed it, and creates a persistent in-app notification for the user who submitted the request.

### 3.10 Vendor routing

Routing can be set for:

1. A restaurant-wide default.
2. A particular branch within that restaurant.
3. A particular kitchen within that branch.
4. A product category.
5. A particular product/vegetable.

The admin can enable/disable categories and maintain an ordered list of suppliers at restaurant, branch, or kitchen scope. Categories with no enabled supplier route are not shown to restaurant users. For each product, a product-specific override takes precedence and routes it directly to the selected vendor when that vendor has an active offer. Each product can have only one override vendor per restaurant; remove the existing override before assigning that product to a different vendor. One vendor can be assigned to multiple products in a single action. Products without an override use the category supplier sequence: the first eligible supplier wins and later suppliers contribute only products not already offered by an earlier supplier. This keeps the catalog deduplicated and prevents unassigned vendors from exposing products. Inherited legacy category routes are not shown until explicitly enabled. A vendor may supply multiple restaurants and branches.

### 3.11 Kitchen wishlists

1. Restaurant owners can choose any restaurant kitchen, branch managers can choose kitchens in their branch, and kitchen managers can manage only their assigned kitchen.
2. Restaurant teams can save products already available in **New order** using the wishlist control, or enter a custom product name, category, optional preferred unit, and optional external vendor name and phone in **Kitchen list**.
3. Wishlist entries remain separate from the shared product catalog and category list. External vendor details are shared with the restaurant team and admin; the admin can call the listed vendor about joining Earthyuja from **Kitchen lists**. The admin explicitly creates or categorizes master products when appropriate.
4. **New order** includes a **Kitchen list** category with subcategories based on the saved product categories. Items currently available to that kitchen can be ordered there. Custom or no-longer-available items remain visible as wishlist requests but cannot be added to an order until they are added to the catalog and routed to that kitchen.

## 4. Order states

| State | Meaning |
|---|---|
| `PENDING_ASSIGNMENT` | The submitted order is waiting for admin supplier review; suggested category suppliers remain hidden from vendors. |
| `PENDING_APPROVAL` | A complete quote is available; restaurant owner/branch manager approval is required before the vendor sees the order. |
| `ASSIGNED` | The quote is approved and the assigned vendor can review item availability. |
| `AVAILABILITY_REPORTED` | A vendor has reported an item unavailable; admin review is needed. |
| `PARTIALLY_AVAILABLE` | Admin approved proceeding with available items; unavailable items are to be sourced separately. |
| `REASSIGNED` | Admin reassigned a legacy/unpriced order. Branch-priced reassignments return to `PENDING_APPROVAL` for a new quote decision. |
| `CLOSED` | Admin marked the order complete. |
| `CANCELLED` | The order was cancelled. |

Item availability is tracked separately as `UNREVIEWED`, `AVAILABLE`, or `UNAVAILABLE`.

## 5. Notifications and future messaging

### Implemented

- Persistent in-app notifications for product-request approval and order events.
- Notification records include a recipient, event type, title, message, optional order/product-request link, creation time, and read time.
- Notifications are scoped by role and relevant restaurant/vendor. Actioning users are not notified about their own action.
- Order notification writes happen after saving the associated order change so messaging does not extend the order transaction.
- The app refreshes notifications periodically and when the browser regains focus.

### Not implemented

- WhatsApp Business Platform integration.
- SMS alerts.
- SMS OTP, phone verification, OTP login, or OTP password recovery.
- Provider delivery receipts/retries or a background message queue.

The stored event type and text provide a starting point for future channels, but SMS/WhatsApp delivery still needs provider adapters, templates, consent/opt-in, phone-number fields, delivery tracking, and failure/retry handling.

## 6. Messaging price assumptions for future planning

The following are the project owner's estimates, supplied on October 29, 2026. They are planning assumptions—not verified or guaranteed provider quotes. Confirm exact billing units, message category, route, taxes, and any minimum charges with each provider before integration.

| Channel/provider | Planning estimate supplied by owner | Notes |
|---|---:|---|
| WhatsApp Business API | ₹0.10 per message | Actual Meta charges can depend on recipient market and message category; BSP/provider fees or taxes may be additional. |
| MSG91 SMS | ₹3 per SMS | Confirm whether this is transactional SMS, OTP, or another route, and whether GST/other fees are included. |
| Twilio SMS | ₹7 per SMS | Confirm India carrier/route charges, sender-ID availability, and applicable taxes/fees. |

For budgeting, calculate **delivered message count × assumed price**. A single order event sent to multiple recipients counts as multiple deliveries. SMS may also be billed by segment, so long text or Unicode content may count as more than one SMS. Do not treat these figures as live rates; provider tariffs can change.

OTP is not currently enabled. Adding it requires choosing whether it is for phone verification, sign-in, password recovery, or a combination. OTP codes must expire, be single-use, and have request/verification rate limits.

## 7. Technology stack

| Layer | Technology |
|---|---|
| Web application | Next.js 16.4.6 Pages Router |
| UI | React 19.3, JavaScript, CSS |
| Authentication | NextAuth 4 credentials provider |
| Password hashing | bcryptjs |
| Input validation | Zod |
| Database | PostgreSQL (configured for Neon; another PostgreSQL 12+ database can be used) |
| ORM / schema | Prisma 4.16.2 |
| Runtime pinned for this workspace | Node.js 22.x |

The application has Next.js API routes for authentication, accounts, products, kitchens, partner administration, routing, orders, availability, product requests, and notifications.

## 8. Data model at a glance

- **Restaurant** owns kitchens, restaurant users, routing rules, orders, and product requests.
- **SignupRequest** stores pending/approved/rejected restaurant and vendor applications.
- **Branch** belongs to a restaurant; **Kitchen** belongs to a restaurant and optionally to a branch.
- **User** may be an `ADMIN`, `RESTAURANT_OWNER`, `BRANCH_MANAGER`, `KITCHEN_MANAGER`, legacy `RESTAURANT`, or `VENDOR`, with optional branch/kitchen scope.
- **ProductCategory** groups catalog products and stores an optional emoji or hosted image URL. **Product** stores name, unit, optional emoji/image URL, season, active state, and optional category.
- **VendorProduct** records a vendor's active offer and current unit price for a catalog product.
- **VendorMargin** stores vendor-wide default/category/product margins.
- **PriceRule** stores restaurant-wide or branch-specific category/product discounts; kitchen-level rules are not supported.
- **VendorAssignment** connects a restaurant and optional branch/kitchen/category/product scope to a vendor, stores category supplier priority, and records whether a category route was inherited automatically.
- **CategoryVisibility** stores category show/hide overrides at restaurant, branch, or kitchen scope.
- **Order** belongs to a restaurant, branch, and kitchen; it stores assignment, approval actor/time, status, and items.
- **OrderItem** stores quantity, preparation note, item-level vendor, availability and dispatch time, product snapshots, and vendor-price/margin/discount/customer-price snapshots.
- **AvailabilityReport** stores vendor availability submissions.
- **AuditEvent** records important operations and the actor.
- **OrderRevision** preserves an earlier order snapshot when edited.
- **ProductRequest** stores restaurant requests and approval information.
- **KitchenListItem** stores a per-kitchen wishlist product or custom product/category request without creating a catalog product.
- **Notification** stores persistent in-app messages for users.

## 9. Local setup (Windows PowerShell)

### Requirements

- Node.js 22.x (required by the current package engine range)
- npm 8 or newer
- Neon PostgreSQL, or another PostgreSQL 12+ database

### First-time setup

1. Create a database and obtain its pooled and direct PostgreSQL connection strings.
2. In the project folder, copy `.env.example` to `.env`:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Set `DATABASE_URL` to the pooled connection string and `DIRECT_URL` to the direct connection string. Keep SSL enabled.
4. Set `NEXTAUTH_SECRET` to a long random secret. For a local generated value:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. Set `SEED_PASSWORD` to a unique password with at least 12 characters. It is shared by the demo accounts when the seed runs.
6. Install dependencies, generate Prisma Client, apply schema, and seed demo data:

   ```powershell
   npm install
   npm run db:setup
   ```

7. Start the development server:

   ```powershell
   npm run dev
   ```

8. Open `http://localhost:3000`.

For an existing database after a schema update, use `npm run db:push` and restart the app. Avoid rerunning `npm run db:setup` casually: it also runs the demo seed and updates the seeded account passwords to the current `SEED_PASSWORD`.

### Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL pooled connection used by the app. |
| `DIRECT_URL` | Direct PostgreSQL connection for Prisma schema operations. |
| `NEXTAUTH_URL` | Local app base URL (normally `http://localhost:3000`). |
| `NEXTAUTH_SECRET` | Secret used by NextAuth sessions. |
| `SEED_PASSWORD` | Local demo-account password used by the seed script. |

Never paste `.env` values into chat, screenshots, issue trackers, or source control. Rotate credentials if they have been exposed.

## 10. Demo accounts and test walkthrough

The seed creates the following demo emails with the same `SEED_PASSWORD` configured at the time the seed last ran:

| Role | Email |
|---|---|
| Admin | `admin@fieldwork.local` |
| Green Fork restaurant owner | `restaurant@fieldwork.local` |
| Urban Plate restaurant owner | `urbanplate@fieldwork.local` |
| Fresh Fields vendor | `freshfields@fieldwork.local` |
| Harvest Lane vendor | `harvestlane@fieldwork.local` |
| Earth Basket vendor | `earthbasket@fieldwork.local` |

These are existing local demo credentials; their `@fieldwork.local` email domain is retained for compatibility and does not indicate the product name.

Suggested manual end-to-end check after schema/client setup:

1. Sign in as admin, configure vendor offers and pricing, then enable two categories for a restaurant and assign multiple suppliers in priority order for one category.
2. Ensure two assigned suppliers offer the same product and a later supplier offers a unique product. As the restaurant, confirm duplicates appear once from the first supplier and unique products appear; products from unassigned suppliers and disabled categories remain hidden. Then assign a product override to a vendor outside that category's supplier list, verify the product appears from that vendor, and confirm it is disabled in the product picker after assignment. Attempting to add another override for that product must be rejected; remove the existing rule before assigning it to a different vendor.
3. Place an order. Confirm it appears for admin review but is not visible to any vendor. As admin, accept the category-priority suggestions and verify an item can be reassigned to another active-offer supplier.
4. Confirm the restaurant sees a quote without vendor identities, then approve it from **Order history**. Verify each vendor sees only its assigned items, without restaurant/kitchen identity.
5. Sign in as a vendor, mark one item unavailable with a note and mark the remaining items available. Confirm dispatch is blocked until the admin resolves the unavailable product.
6. As admin, reassign only the unavailable product or continue without a replacement. Verify the restaurant sees the source-separately message for an unassigned product, and that a replacement quote is approved before a replacement supplier sees a reassigned product.
7. Test editing/cancelling an active order and requesting a missing vegetable, then approving the request as admin.
8. Submit a test restaurant or vendor signup; approve it from **Signups** and verify that the account can sign in.
9. As an owner, add a manager to the default branch, create another branch, and create kitchen manager accounts. Verify username and phone-number login, scoped order access, and first-login password change.
10. As vendor, add a catalog product or a new product, set its price, and confirm the new product starts under “Others” until categorized and routed by admin.
11. As owner, branch manager, and kitchen manager, add offered products and custom wishlist entries to kitchens within each permitted scope. Include external vendor contact details on a custom entry, then confirm the admin sees them under **Kitchen lists** with a working phone link, custom entries do not appear in the master catalog, and only currently offered products can be ordered from the **Kitchen list** category.

## 11. Useful commands

```powershell
npm run dev          # Start local development server
npm run build        # Build the Next.js app
npm run start        # Start production build, bound to loopback
npm run db:generate  # Generate Prisma Client
npm run db:push      # Apply Prisma schema to configured database
npm run db:seed      # Seed local demo accounts/data
npm run db:setup     # Generate client, push schema, and seed
```

## 12. API route map

| Route | Purpose |
|---|---|
| `/api/auth/[...nextauth]` | Credentials sign-in/session support. |
| `/api/orders` | List role-scoped orders; restaurant creates orders. |
| `/api/orders/[id]` | Restaurant/admin edits an order and refreshes its quote. |
| `/api/orders/[id]/approve` | Owner or branch manager approves a quoted order. |
| `/api/orders/[id]/assignment` | Admin assigns/reassigns vendor. |
| `/api/orders/[id]/availability` | Vendor reports an item available/unavailable. |
| `/api/orders/[id]/review` | Admin resolves unavailable products individually or reassigns the whole order. |
| `/api/orders/[id]/cancel` | Restaurant/admin cancels an active order. |
| `/api/orders/[id]/close` | Admin closes an order. |
| `/api/orders/[id]/history` | Admin/restaurant reads audit and revision history. |
| `/api/branches` | Owner creates branches; owners/branch managers list their permitted branches. |
| `/api/branches/manager` | Owner provisions a manager for an existing branch. |
| `/api/products` | Read active product catalog. |
| `/api/kitchens` | Read scoped kitchens; owners/branch managers create kitchens and kitchen-manager accounts. |
| `/api/signup` | Submit a restaurant or vendor signup request. |
| `/api/admin/signups` | Admin reviews signup applications. |
| `/api/vendor/products` | Vendor selects/adds products and updates its prices. |
| `/api/admin/categories` | Admin manages categories and categorizes products. |
| `/api/admin/pricing` | Admin manages branch/category/product pricing rules. |
| `/api/admin/directory` | Admin reads/creates restaurants, kitchens, vendors. |
| `/api/admin/users` | Admin creates restaurant/vendor login accounts. |
| `/api/admin/products` | Admin manages the vegetable catalog. |
| `/api/admin/routing` | Admin manages vendor routing rules. |
| `/api/product-requests` | Restaurant submits and views requests; admin views requests. |
| `/api/admin/product-requests/[id]/approve` | Admin approves a vegetable request. |
| `/api/notifications` | Read notifications and mark them as read. |
| `/api/account/password` | Signed-in user changes their password. |

## 13. Current limitations and production readiness

- The project is an evolving MVP. It targets Node.js 22.x and Next.js 16.4.6 (Pages Router).
- **Deployment caution:** the application has not had a full production security review. Begin with a protected Vercel Preview deployment and a separate staging database. Do not use real customer data until access controls, monitoring, rate limiting, and operational procedures have been reviewed.
- Restaurant/vendor self-signup and admin approval are implemented. Phone/email invitation delivery and password recovery are not implemented. Manager accounts are provisioned by an owner/branch manager with a temporary password and forced change on first sign-in.
- WhatsApp, SMS, and external delivery receipts are not connected. All application notifications are in-app only.
- Delivery management, contract prices, payments, and automatic accounting are not implemented.
- Admin must review signups, configure vendor margins and restaurant/branch discounts, and manage vendor assignment/routing.
- Existing databases require Prisma Client regeneration and schema application before the new roles, branches, vendor product prices, and pricing rules can be used. `npm run db:push` changes the configured database; verify the target connection before running it. No schema push is performed automatically by the app.
- The seed is for local exploration and is disabled in production.
- Automated end-to-end tests, production-grade migrations, monitoring, rate limiting, and account lockout are not yet included.
