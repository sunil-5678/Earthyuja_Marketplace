# Earthyuja

Earthyuja is a full-stack SaaS MVP for restaurant vegetable ordering, vendor coordination, and administrator-managed pricing and supply routing.

For the complete product overview, role workflows, features, technical stack, setup instructions, API map, current limitations, and messaging-cost planning assumptions, see [PROJECT_DOCUMENTATION.md](./PROJECT_DOCUMENTATION.md).
Download the formatted guide as [EARTHYUJA_PROJECT_DOCUMENTATION.pdf](./EARTHYUJA_PROJECT_DOCUMENTATION.pdf).

## Important runtime and security warning

This workspace is intentionally pinned to legacy Next.js 13.4.19 so it can run with Node.js 16.13 as requested. That Next.js release has known critical security advisories. The development and start scripts bind to `127.0.0.1`, but **do not expose this app to the internet, a shared network, or real customer data**. Node.js 16 is also end-of-life. Upgrade Node.js and Next.js to supported patched releases before any shared or production deployment.

## Requirements

- Node.js 16.13.x
- A Neon PostgreSQL project, or another PostgreSQL 12+ database
- npm 8 or newer

## Local setup with Neon (Windows PowerShell)

1. Create a Neon project and database in the Neon console.
2. In the Neon console, open **Connect** and copy the connection strings. Use the pooled connection string for the app and the direct connection string for Prisma setup. Keep SSL enabled.
3. Copy the environment template and add the Neon connection strings:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `DATABASE_URL` to Neon's **pooled** connection string and `DIRECT_URL` to its **direct** connection string. Keep both private and do not commit `.env`.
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

If you already set up the database before a later app update, apply schema additions with `npm run db:push` before starting the app. This updates the schema without rerunning the demo seed.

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

- Credentials-based authentication with hashed passwords and database-backed role checks.
- Public restaurant/vendor signup with admin approval before account activation.
- Restaurant owner, branch manager, and kitchen manager accounts; owners can create branches and kitchens with temporary manager passwords.
- Branch- and kitchen-scoped ordering, previous quantities, preparation notes, edits, cancellations, and order history.
- Vendors manage the products they sell and their current prices; new vendor products start in “Others” until categorized by an admin.
- Admin-managed product categories, branch-specific fixed/percentage margins and discounts, and restaurant/branch/kitchen/product vendor routing.
- Price snapshots on orders. Restaurant owners or branch managers review and approve quotes before vendors can see the order; kitchen managers do not receive price data.
- Admin vegetable catalog for creating and editing names, units, seasonal labels, and active status. Deactivated vegetables remain in order history and cannot be selected for new orders.
- Restaurant users can request vegetables that are missing from the catalog. Requests remain pending until an admin approves them; approval adds or reactivates the catalog item and creates an in-app notification for the requester.
- Persistent in-app notifications can be viewed and marked as read by their recipient.
- Order notifications cover new orders, edits, cancellation, vendor assignment or reassignment, vendor availability reports, partial-fulfillment decisions, and order close-out. Each event is stored with an event type and order link alongside the exact in-app title and message, ready to reuse for future WhatsApp delivery; no external messages are sent now. Notification writes run after the order update so a notification delay does not hold the order transaction open.
- Order boards refresh automatically while the page is visible and refresh immediately when an admin opens Orders.
- Vendor availability reports, admin partial-fulfillment decisions, reassignment, close-out, and audit events.
- Vendor order responses omit restaurant and kitchen identity; restaurant order responses omit vendor identity.
- Admin partner and account provisioning, including signup review.
- Seasonal and historical-order suggestions, with no automatic order placement.

## Not connected yet

WhatsApp/SMS notifications, invitation emails, password recovery, delivery management, contract pricing, and payments are not implemented. All notifications are in-app only; no external messages are sent. Existing databases must first have the updated Prisma Client generated and the new schema applied. `npm run db:push` changes the configured database, so verify its target before running it. Production migration scripts, monitoring, rate limiting, account lockout, and automated end-to-end tests still need to be added before deployment.
