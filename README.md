# Earthyuja

Earthyuja is a full-stack SaaS MVP for restaurant vegetable ordering, vendor coordination, and administrator-managed pricing and supply routing.

For the complete product overview, role workflows, features, technical stack, setup instructions, API map, current limitations, and messaging-cost planning assumptions, see [PROJECT_DOCUMENTATION.md](./PROJECT_DOCUMENTATION.md).
Download the formatted guide as [EARTHYUJA_PROJECT_DOCUMENTATION.pdf](./EARTHYUJA_PROJECT_DOCUMENTATION.pdf).

## Runtime and deployment notes

- The project targets Node.js 22.x and Next.js 16.4.6 (Pages Router). Keep Next.js and other dependencies patched.
- The application is still an evolving MVP and has not had a full production security review. Start with a protected Vercel preview and a separate staging database; do not use real customer data until access controls, monitoring, rate limiting, and operational procedures are reviewed.
- Never commit `.env`. Rotate database credentials and session secrets if exposed.

## Requirements

- Node.js 22.x
- A Neon PostgreSQL project, or another PostgreSQL 12+ database
- npm 8 or newer

## Local setup with Neon (Windows PowerShell)

1. Create a Neon project and database in the Neon console.
2. In the Neon console, open **Connect** and copy the connection strings. Use the pooled connection string for the app and the direct connection string for Prisma setup. Keep SSL enabled.
3. Copy the environment template and add the Neon connection strings:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `DATABASE_URL` to Neon's **pooled** connection string and `DIRECT_URL` to its **direct** connection string. Keep both private and do not commit `.env`. For photo uploads, create a Cloudinary account and set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
4. Set `NEXTAUTH_SECRET` to a long random value. For a local secret, generate one with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

5. Set a unique `SEED_PASSWORD` with at least 12 characters. The development seed gives it to all sample accounts; do not reuse it outside this local demo.
6. Install packages and create the schema and demo data:

   ```powershell
   npm install
   npm run db:setup
   ```

7. Start the app:

   ```powershell
   npm run dev
   ```

   Open `http://localhost:3000`.

If you already set up the database before a later app update, apply schema additions with `npm run db:push` before starting the app. This updates the schema without rerunning the demo seed. For Vercel, configure `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, and the Cloudinary credentials in the project environment settings. Use a separate Neon branch/database for Preview deployments and apply schema changes to it deliberately; do not run the demo seed against production.

## Vercel preview deployment

1. Push the project to a private GitHub repository and import it in Vercel as a Next.js project.
2. Set the Vercel Node.js version to **22.x**. The project engine range is also pinned to `22.x`.
3. Configure `DATABASE_URL` (Neon pooled URL), `DIRECT_URL` (Neon direct URL), `NEXTAUTH_SECRET` (unique secret), `NEXTAUTH_URL` (the deployment's stable HTTPS URL), and the three Cloudinary credentials. Set values separately for Preview and Production; use a separate Neon branch/database for Preview.
4. Apply the Prisma schema to the selected staging database deliberately from a local terminal configured with its connection values. Do not run `npm run db:setup` or seed demo accounts against Production.
5. Push a non-production Git branch first and test signup, authentication, order approval, vendor dispatch, restaurant receipt confirmation, and admin close-out before considering Production.

The `postinstall` script generates Prisma Client during Vercel's dependency installation. Do not put database schema pushes in the Vercel build command.

The same `SEED_PASSWORD` works for the seeded accounts:

| Role | Local demo email |
|---|---|
| Admin | `admin@fieldwork.local` |
| Green Fork restaurant owner | `restaurant@fieldwork.local` |
| Urban Plate restaurant owner | `urbanplate@fieldwork.local` |
| Fresh Fields vendor | `freshfields@fieldwork.local` |
| Harvest Lane vendor | `harvestlane@fieldwork.local` |
| Earth Basket vendor | `earthbasket@fieldwork.local` |

The demo seed is disabled when `NODE_ENV=production`. Seeded accounts are for local exploration only.
The existing demo login email addresses retain the `@fieldwork.local` domain; these are seed credentials, not the public app name.

## Included

- Credentials-based authentication with hashed passwords and database-backed role checks; users can sign in with their username, email, or phone number.
- Public restaurant/vendor signup with admin approval before account activation.
- Admin partner records include address, city, and pincode and can be edited from the restaurant/vendor lists; restaurant partners also receive an initial default branch with the kitchens entered during setup.
- Restaurant owner, branch manager, and kitchen manager accounts; manager setup requires a unique phone number as well as a username, and owners can create branches and kitchens with temporary passwords.
- Branch- and kitchen-scoped ordering, previous quantities, preparation notes, edits, cancellations, and order history.
- Shared per-kitchen wishlists for restaurant owners, branch managers, and kitchen managers. Offered products can be saved from New order; custom product/category requests stay outside the master catalog until an admin explicitly creates them. Custom requests can include optional external vendor contact details, visible to the restaurant team and admin; admins can call the vendor from the Kitchen lists page.
- Vendors manage the products they sell and their current prices; new vendor products start in “Others” until categorized by an admin.
- Admins can inspect vendor offers by product and category, search/filter by vendor, category, and status, and view current vendor prices.
- Separate category management, pricing, and vendor routing. Admins choose which categories each restaurant/branch/kitchen can see, then set an ordered supplier list per category. Products are deduplicated and shown once from the first assigned supplier with an active offer; unassigned suppliers' products remain hidden. A product-specific override takes precedence over that sequence, with at most one override vendor per product per restaurant; remove an existing override before assigning that product to a different vendor. One vendor can still be assigned to multiple products, and category visibility still applies.
- Every submitted or edited restaurant order waits for admin review. The admin can accept the category-priority supplier for each vegetable or change suppliers item by item; the restaurant then approves the resulting price quote before any vendor sees the order.
- Vendors can mark all remaining order items available in one action after individually reporting unavailable items. An order needing an unavailable-item decision is highlighted for the admin, and vendors cannot dispatch until each issue is reassigned to another active supplier or left unassigned for the restaurant to source separately.
- Price snapshots on orders. Restaurant owners or branch managers review and approve quotes before vendors can see the order; kitchen managers do not receive price data. Multi-vendor orders are split into vendor-specific item views, and each vendor dispatches only their own items.
- Admin product catalog for creating and editing names, categories, units, seasonal labels, and active status. Deactivated products remain in order history and cannot be selected for new orders.
- Restaurant users can request vegetables that are missing from the catalog. Requests remain pending until an admin approves them; approval adds or reactivates the catalog item and creates an in-app notification for the requester.
- Persistent in-app notifications can be viewed and marked as read by their recipient.
- Order notifications cover new orders, edits, cancellation, vendor assignment or reassignment, vendor availability reports, partial-fulfillment decisions, and order close-out. Each event is stored with an event type and order link alongside the exact in-app title and message, ready to reuse for future WhatsApp delivery; no external messages are sent now. Notification writes run after the order update so a notification delay does not hold the order transaction open.
- Order boards refresh automatically while the page is visible and refresh immediately when an admin opens Orders.
- Vendor availability reports, admin partial-fulfillment decisions, reassignment, close-out, and audit events.
- Vendor order responses omit restaurant and kitchen identity; restaurant order responses omit vendor identity.
- Admin partner and account provisioning, including signup review.
- Restaurant ordering is browsable by category and adapts to mobile screens. Admins can add hosted category/product photos, use an emoji, or leave the icon blank.
- Seasonal and historical-order suggestions, with no automatic order placement.

## Not connected yet

WhatsApp/SMS notifications, invitation emails, password recovery, delivery management, contract pricing, and payments are not implemented. All notifications are in-app only; no external messages are sent. Existing databases must first have the updated Prisma Client generated and the new schema applied. `npm run db:push` changes the configured database, so verify its target before running it. Production migration scripts, monitoring, rate limiting, account lockout, and automated end-to-end tests still need to be added before deployment.
