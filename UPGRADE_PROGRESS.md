# BISHOP POS upgrade

## 1. Inspection and data protection

- Retained the Electron, React, TypeScript and SQLite architecture. Reviewed the renderer pages, IPC handlers, schema and existing integration test.
- Verified a byte-for-byte backup using SQLite integrity and foreign-key checks before starting development. The backup is in the app's local `backups` directory with the prefix `pre-upgrade-2026-12-09`.
- Baseline test, production build and lint passed.
- The workspace was supplied without Git history. The existing UI has date inputs and no Calendar module, route, or dependency.
- Searched the Desktop, Documents and local GitHub directory for FixFlow. No local checkout was found in those locations.
- Initial gaps include a nonfunctional notification button, page-scoped header search, incorrect repair customer retention when editing, loss of product description when editing, unguarded repeat checkout and incomplete credit and repair accounting.

## 2–3. Workspace and existing workflows

- Shipped a light design system with offline Inter assets, Lucide navigation, expandable role-filtered groups, remembered sidebar preferences, search, keyboard shortcuts, loading indicators and native accessible dialogs.
- Rebuilt sign-in, first-time setup, dashboard, checkout, inventory, sales history, customers, suppliers, purchases, staff, expenses, settings and reporting. Removed the nonfunctional notifications control.
- Checkout supports barcode entry, mixed payment, cash change, credit, held bills, service charges, idempotent posting, returns and A4 or thermal output. F8 opens review and requires a separate confirmation.
- Inventory supports stock history, damage adjustments, photo thumbnails, barcode printing, stock valuation and Excel round-trip. Duplicate SKUs and barcodes are rejected on entry and skipped on import.

## 4–5. Service workflows and offline tools

- Added repair intake photos and condition fields, job board, lifecycle and event history, customer message templates, parts reservations and consumption, payment and refund records, quality gating and warranties.
- Added editable rule-based diagnostics, prior confirmed findings, configured labour estimates, and inventory-based parts suggestions. Diagnostic results require technician review.
- Added quotation revisions, approval history, print and PDF output, and transactional conversion into an invoice or linked repair.
- Added warranty registration, automatic certificates for eligible products and new delivered repairs, claims, replacement history, and warranty jobs.
- Added the read-only BISHOP AI Assistant and budget-constrained restock recommendations with Excel, PDF and copyable text output. Built these from the feature brief.

## 6. Security, accounting and persistence

- Added an admin role alongside owner, cashier and technician. IPC enforces access and checks the originating window. Owner-only functions include backups, staff and business settings.
- Added OS-backed Remember Me, seven-day revocable credentials, idle locking, sign-in throttling, password changes and staff activation control.
- Added additive, pre-backed-up schema migrations through version 5. Legacy currency fields retain their values and integer minor-unit fields power the financial calculations. Sales and consumed parts snapshot historical unit cost.
- Repair revenue is recognized on delivery. Repair advances appear in receipts before delivery. Legacy purchases with unavailable payment history appear as untracked balances. Legacy repair records retain their data without assuming an historical revenue recognition date.
- Added daily and manual backups, verified restore with a recovery snapshot, and separate launch profiles for testing and demos.

## 7. Verification

| Check | Result |
| --- | --- |
| TypeScript and Vite production build | Passed |
| Lint | Passed |
| SQLite integration suite | Passed stock, checkout, payments, returns, quotations, repair lifecycle, quality, warranties, roles, lockout, Excel and backup restore |
| Desktop smoke | Passed all 22 navigation destinations, offline launch and operation, barcode search, safe checkout confirmation, repair board and checklist, assistant responses and remembered-session restart |
| PDF rendering | Passed eight document types using Electron's print-to-PDF engine |
| Migration of the verified pre-upgrade snapshot | Passed SQLite integrity and foreign-key checks. Compared original data across 14 tables and verified the pre-migration copy. Old repair status labels are normalized and retained in the repair event history. |
| Production dependency audit | Passed with zero reported vulnerabilities |

## 8. Windows installer

- Installer build is in `release/Bishop-POS-Setup.exe` for Windows x64. The installer is unsigned.
- Extracted the final installer and verified that its application archive and executable matched the packaged build. Re-ran the full desktop smoke suite using the extracted executable and an isolated profile.
- Verified that the live database SHA-256 still matched the pre-upgrade snapshot after testing.
- Installer SHA-256: `3EB5B703B517126EA31231E4E95699ACC36B0057233DE15B7BECC306F16E3A14`.
- Acceptance still pending for physical A4 and thermal printers, installer-wizard and shortcut behavior, and a manual pass of every control with the shop’s data and peripherals.
- Directory tables paginate the returned results. Some legacy list endpoints return a maximum of 500 matches per query and require searching or narrowing filters on larger datasets.

## 2026-12-09 supplied inventory import

- Created a safe backup before migration/import at `AppData/Roaming/bishop-pos/backups/pre-inventory-import-2026-12-09T09-59-25-696Z.sqlite`.
- Imported 76 Bishop Technologies Mobile/PC records and 54 iPhone accessory records (27 back-cover groups and 27 tempered-glass records).
- Added 130 product records; 163 general inventory units were recorded in the source.
- Source back-cover quantities from the updated workbook total 40 units; 27 tempered-glass quantities remain Not Recorded.
- No buying or selling prices were invented; both price fields remain unset in the source rows.
- Nine source products remain category_review=1 for manual review or uncertain categorization.
- Re-import verification skipped all 130 records and changed zero quantities.
- The reusable import handler now recognizes Bishop Mobile Stock/PC Stock, iPhone Accessories Stock, CSV and standard Bishop POS export formats.

## 2026-12-29 Smart Product Sales & Warranty Management upgrade

- Added additive, pre-backed-up schema migration v8. Products gained warranty days/type defaults; customers gained a WhatsApp number; sale items snapshot serial numbers and warranty duration/type; warranties gained a human-readable `WAR-######` code, sale-item link, serial number, quantity, brand/model snapshots, duration months/days, warranty type, stored status, terms, timestamps and an audit-log table. Warranty claims gained status tracking. Indexes were added for phone/WhatsApp, serial number, warranty code, customer, product, sale and expiry lookups. Historical sales and warranties are preserved and backfilled.
- Checkout now captures one serial number per unit when supplied (blank serials produce one quantity-based warranty record), prevents duplicate sold serials, and lets staff override warranty months, extra days and type per cart line. Every eligible unit with a serial gets its own warranty record; expiry is calculated from the sale date. Held bills preserve serial and warranty overrides.
- Customer phone entry at the POS auto-selects an existing customer (normalised Sri Lankan numbers, including `+94` forms), shows purchase/warranty totals, and can create a new customer immediately. Duplicate phone numbers are rejected server-side.
- Warranty Lookup searches by phone/WhatsApp, customer name, serial number, warranty ID/code, invoice, repair job, product name/brand/model/SKU, with status and expiry-range filters. Effective status is derived as Active, Expired, No Warranty, Under Service or Warranty Claim. Managers can edit serial/dates/type/terms with an audit trail.
- Customer profiles (360°) combine totals, invoices, purchased products with serials, warranties, repair history and sale/repair payments in one place, with invoice reopening for PDF/thermal output.
- A4 invoices and warranty certificates now carry Bishop Technologies branding (navy/electric blue/violet), official contact details, serial numbers, a separate warranty table with terms, and a QR code containing invoice/warranty/serial/expiry details for in-store scanning. Thermal receipts remain compact.
- WhatsApp sharing generates the invoice PDF into `Documents/Bishop Technologies/Invoices`, opens WhatsApp with a prefilled professional message, and tells the operator to attach the generated PDF (a `wa.me` link cannot attach files by itself). Cloud API sending remains optional and is not faked.
- Dashboard and Warranty Management show active, expiring-soon (30 days), expired, under-service and open-claim counts, plus expiring-soon and recent-claim lists.
- Verified with `npm run build`, `npm run lint` (warnings only, including pre-existing web warnings) and `npm test` (7 tests passing, including new per-serial warranty creation, duration override, duplicate/partial serial rejection, phone/serial/code lookup, held-bill serial preservation, warranty edit audit, customer profile and dashboard warranty summary). Electron PDF/desktop smoke binaries could not be downloaded in the sandbox (`fetch failed` from the Electron installer), so physical printer/Electron PDF rendering still needs a local Windows pass.

## 2026-12-29 Advanced Repair Management & Price Management upgrade

- Added additive, pre-backed-up schema migration v9. Repairs gained reported issues/symptoms, physical/liquid damage flags, repair category, priority and an encrypted device-password column (OS `safeStorage`; list/detail responses never expose the ciphertext, and only managers can reveal the value). Repair photos gained category, description and `updated_at`. Quotation revisions gained estimated completion days and repair-warranty months. New tables: `repair_assignments` + `repair_assignment_events` (external technician workflow), `whatsapp_shares` (share-attempt log), `repair_services` (repair price list), `price_import_batches` + `price_import_preview_rows` (validated import previews), and `price_change_history`. Indexes cover priority/status, technician, expected date, photo category, assignment, sharing and price history lookups. Existing jobs, photos, quotations and warranties are preserved; prior photos default to the Received Condition category.
- Repair intake is now a five-step wizard (Customer & Device → Condition & Issues → Photos → Charges & Schedule → Review) with customer search/filter, quick-create customer, reported symptoms vs initial diagnosis, structured damage flags, category/priority, expected date, advance, and categorized photo staging with preview/remove. Photos are resized client-side (max 1280px WebP) before storage. The Repair Jobs dashboard shows clickable counts (total, new, waiting diagnosis, waiting approval, repairing incl. waiting parts, quality, ready, completed) plus technician, priority and date-range filters; list/board show priority, external assignment status and photo counts.
- The job workspace gained a Photos gallery (grouped by category; add with category/description, re-categorize, edit description, replace, confirmed delete, and select photos to include in PDFs/WhatsApp) and a Sharing tab. Customer WhatsApp templates (job received, diagnosis update, quotation ready, approval request, ready for collection, completed, status update) generate the branded job-card PDF into `Documents/Bishop Technologies/Repair Job Cards`, log the attempt and open WhatsApp for manual attachment. External assignments track Assigned → Sent to Technician → Accepted → Under Diagnosis → Quotation Received → Approved → Repairing → Completed → Returned with external diagnosis, quotation, required parts, repair notes, completed work, agreed/final cost and before/after photo selection. The external job-card PDF hides customer phone/address unless the operator explicitly allows sharing contact details, and never overwrites the original job or its history. Device passwords appear on internal job cards for managers only, and on external cards only when contact sharing is enabled.
- Chargeable work is gated: a job in “Awaiting Quotation Approval” cannot move to Waiting for Spare Parts/Repairing/Quality Checking/Repair Completed until an approved quotation exists for that repair. Quotations now record estimated completion days and repair warranty months in every revision, shown on the quotation PDF and editor.
- Price Management (owner/admin) covers product prices, spare-part prices and repair service prices (code, name, category, standard/min/max price, duration, notes, active flag, with min ≤ standard ≤ max validation). XLSX export and blank templates are available per list. Spreadsheet/CSV imports open a mandatory preview showing old vs new prices per row and flagging duplicate keys, missing product IDs/SKUs/service codes and invalid prices; nothing changes until the operator confirms, then ready rows apply in a single transaction with updated/created/failed reporting. Every applied change (imports and manual product/service edits) is written to price-change history alongside import batches and row-level previews.
- Verified with `npm run build`, `npm run lint` (0 errors; 25 warnings) and `npm test` (8 tests passing, including new coverage for intake fields/encrypted password, categorized photo add/update/delete, the full external assignment lifecycle without overwriting the original job, the quotation approval gate, service price CRUD/history, product and service import preview → confirm → apply with duplicate/missing/invalid detection, and restart persistence of assignments and price history). Electron desktop/document smoke tests still need a local Windows run because the sandbox cannot download the Electron binary (`fetch failed`); run `npm run test:desktop` and `npm run test:documents` on the shop PC.
- Deferred ideas kept out of this release: touch-friendly technician response forms, and expiry-limited secure share links for external technicians (would need a hosted component; the current PDF + WhatsApp workflow is the supported manual path). WhatsApp Cloud API auto-sending remains optional and is not simulated.

## 2026-12-29 Smart Dual Screen Checkout & POS Hardware upgrade

- Barcode scanner support (USB HID keyboard-wedge): the POS screen now detects rapid scanner bursts ending with the Enter suffix without requiring focus in the search box (search-field refocus behaviour keeps the scanner ready; typing in other fields is left alone). Scanned barcodes/SKUs auto-add to the cart, repeat scans increase quantity (capped by stock), rapid consecutive scans are queued and processed in order, out-of-stock scans explain themselves, and unknown barcodes show a notice with a one-tap “Register this product” action that opens the product form prefilled with the barcode/SKU. The dedicated barcode field keeps working as a manual fallback. Auto-scan can be disabled in Hardware Settings.
- Thermal receipt printing now supports printer selection (Windows printers listed via Electron, persisted in settings), 58mm/80mm widths (existing `receiptSize` setting), silent printing to the selected printer, a test-receipt document, and automatic printing after a completed sale (configurable). Print failures produce a clear reconnect/reprint message and never fail or roll back a saved sale; receipts can always be reprinted from the invoice.
- Customer-facing second monitor: a dedicated Electron window opens on the secondary display (or the saved display ID), with optional fullscreen, across resolutions. It renders `#customer-display` in the same renderer behind context isolation, receives only a sanitized payload (items name/quantity/unit price, subtotal, discount, service charge, total, payment method, paid amount, change, invoice number, shop branding) — never costs, stock or profit. Three modes: Welcome (branding, services, promo, clock), Live Checkout (items and a very large total), and Payment Complete (invoice number, total paid, change, thank-you) which holds for 12 seconds before returning to Welcome. The cashier window syncs cart, quantity, discount, service charge and payment changes immediately via a whitelisted IPC channel relayed by the main process. Monitor add/remove events reposition or reopen the display; the setting persists across restarts, and the display reopens automatically when enabled. A USB/serial LED pole display that presents as a Windows monitor works the same way; true serial-programmable pole displays would need a vendor protocol driver and are not claimed.
- Hardware Settings page (owners/admins): scanner status/toggle, receipt printer selection, paper width, auto-print toggle, test print, customer-display monitor selection, enable/fullscreen toggles, open/close controls, an embedded live preview of the customer display, and diagnostics (printers/displays detected, selected printer found-or-missing, window state, mode and last sync time). Hardware values persist in the existing settings table through owner/admin-only IPC with a strict key whitelist.
- Verified with `npm run build`, `npm run lint` (0 errors) and `npm test` (9 tests passing, adding coverage for hardware settings persistence and whitelist validation, display/printer listing guards, customer-display state sanitization (cost/secret fields stripped), display window open/status/close, and friendly thermal-print failure handling that leaves sales intact). Physical scanner, printer and second-monitor behaviour still needs a local Windows pass with the shop's actual hardware: run `npm run test:desktop` / `npm run test:documents`, scan a few barcodes, print 58mm and 80mm test receipts, and confirm the customer monitor follows the cart.

## 2026-12-29 Premium UI & branded document redesign

- Processed the Bishop Technologies logo (laptop + bishop piece) into a transparent PNG (white-keyed, cropped, optimized) stored at `electron/assets/bishop-logo.png` (embedded as base64 in documents) and `src/assets/bishop-logo.png` (renderer). It now appears in the sidebar brand, splash screen, sign-in branding, and the customer display header (white tile), and on every A4 document (header logo tile + footer) and thermal receipt header (grayscale).
- A4 documents (invoice, quotation, repair job card, external assignment card, warranty) share a new premium header: navy→blue→violet band with a wave accent, logo tile, business name/tagline, and labelled Phone/WhatsApp/Email/Address contact columns. Invoices were restructured to the professional layout: “Billed to” customer block opposite a large spaced document title with Invoice No/Date/Payment meta, serial-aware item table with zebra rows, a Payment Information panel beside a totals box with a gradient Grand Total bar, Paid and Balance Due rows, a thank-you note, warranty table/terms/QR retained, and a gradient-ruled footer. Quotation totals got the same gradient total bar. Thermal output keeps compact, printer-safe layouts with responsive overrides for the new blocks.
- App UI refresh (soft premium surfaces): mint/blue ambient page background, glass sidebar/topbar, dark navy gradient active nav pills (matching the supplied dashboard references), 16px-radius panels with softer layered shadows, pastel-tinted metric cards with hover lift, gradient primary buttons, rounder inputs with stronger focus rings, uppercase table headers, pill segmented controls with dark active state, lifted product tiles, larger rounded dialogs, custom scrollbars, and a larger navy page-heading treatment. Customer display header now shows the real logo tile.
- Verified with `npm run build`, `npm run lint` (0 errors) and `npm test` (9 tests passing). Visual confirmation of printed PDFs still needs the local Windows Electron run (`npm run test:documents`, then print one invoice/repair card at A4 and one thermal receipt).

## 2026-12-29 Full-system audit fixes

- Audited every feature area one by one (auth/PIN/lock, POS checkout/holds/returns/split payments, inventory/purchases/suppliers, customers/profile, repairs lifecycle/parts/quality/payments/photos/assignments/sharing, quotations, warranties/claims, credits, expenses, cash register, reports/dashboard, diagnostics, assistant, restock, documents incl. thermal, settings, backup/restore, prices import/export, hardware/customer display) and cross-checked all 63 frontend IPC channels against the preload allowlist and backend registrations — wiring is complete with no unreachable or missing channels, and no dead buttons, placeholders or mock data were found in production UI.
- Fix: locking the workspace now immediately returns the customer-facing display to the Welcome screen (totals are no longer visible on the unattended second monitor while locked), and unlocking resumes normal cart sync.
- Fix: CSV parsing now strips a UTF-8 BOM, so Excel-exported CSV files import correctly in both the inventory importer and the Price Management importer (previously the first header cell could fail to match).
- Fix: the customer display component now guards against a missing preload bridge instead of throwing.
- Hardened the integration test harness (print/printToPDF/printer-list mocks) and added a subtest covering customer WhatsApp job-card generation + share history, external assignment WhatsApp sending and its Sent status, the repair-assignment PDF, invoice PDF after redesign, product/service price exports, BOM-prefixed CSV price-import preview, and lock-screen display clearing. Full verification: `npm run build` ✅, `npm run lint` ✅ 0 errors, `npm test` ✅ 10/10 passing. Electron desktop/document smoke tests still require a local Windows run (sandbox cannot download the Electron binary).

## 2026-12-29 Legacy NULL-price sale crash + silent printer failure fixes

Found from a real shop-PC console log (the machine was running an older local build because its `git pull` was blocked by local modifications):

- Fix (sale crash): completing a sale for a product whose `buying_price` is NULL failed with "NOT NULL constraint failed: sale_items.unit_cost". Legacy databases — and inventory spreadsheet imports with blank price cells — can hold NULL prices because the v6 products table is nullable and the importers bound blank cells as NULL. `createSale` now reads prices with `COALESCE(...,0)` and binds `buying_price ?? 0`.
- Fix (imports): all four product-insert paths in the spreadsheet importer now store `0` (not NULL) for blank buying/selling prices and blank quantity.
- Fix (data repair): on startup against an existing database, `migrate()` now normalizes NULL money/quantity columns to 0 before pending migrations run (also protects the v4 minor-unit backfill) — idempotent and best-effort per statement. This also repairs their existing imported products (prices then show Rs. 0.00 instead of blank; the shop still needs to enter real prices).
- Fix (printer): a failing silent thermal print (e.g. no printer available) no longer throws a raw handler error. `documents:output` returns `false` with a console warning; the POS success message now reports "receipt did not print — reprint from the invoice any time" and Hardware Settings' test print shows a friendly error. Dialog (non-silent) prints keep the friendly thrown message. Sales are never marked failed because of printing.
- The "Enter a reason for the warranty override" error in the same log came from a local-only fork file (`electron/customer-data.cjs`) that has never existed in this repository's history; it is not part of the shipped code (the merged smart-warranty system replaces it). No change needed in mainline.
- Tests: added a subtest covering blank-price CSV import (stored 0, sale completes with `sale_items.unit_cost = 0`), silent thermal print failure returning `false` (invoice + test receipt) and recovery, and a poisoned legacy database (NULL prices injected into the SQLite file) being repaired on reopen with sales working afterwards. Verification: `npm run build` ✅, `npm run lint` ✅ 0 errors, `npm test` ✅ 11/11.

### Addendum — newer-version databases open instead of refusing to start

A shop PC whose database had been written by a locally customized build (schema version beyond this build's v9) showed "This database was created by a newer version of BISHOP POS" and would not start at all. `migrate()` now handles that case by backing the database up (`before-newer-version-open`), running the NULL repair, logging a warning, and continuing without migrations — columns/tables added by the newer build are ignored. The stricter guard on backup *restore* is unchanged. Covered by the integration subtest, which now also reopens the poisoned database at `user_version = 99`.

### Addendum — case-insensitive username login for legacy databases

A shop whose database came from a locally customized build could not sign in ("Incorrect username, email or password") even with the right username: login normalizes input to lowercase, but the legacy row stored the username in its original case (e.g. `DESHANASINTHA`) and the `username` column has no NOCASE collation. The login lookup now compares `username COLLATE NOCASE` (the email column already is NOCASE). The integration subtest covers this by reopening the poisoned database with the stored username uppercased while signing in lowercase.

### Addendum — owner password recovery script

Shops migrating from a locally customized build may not know a password that verifies against the shipped scrypt format (and such passwords are at least 10 characters). `reset-owner-password.cjs` (repo root, deliberately excluded from the installer `files` list) is a one-time recovery tool: it locates `bishop-pos.sqlite`, backs it up next to the original, resets the owner hash to a temporary password (`Bishop12345`, or an argument), lowercases the stored username, reactivates the account, and clears login lockout counters. No other rows are touched. Verified against a fabricated legacy database (hash format, lowercase normalization, lockout clearing, backup creation, untouched products).

### Addendum — in-app owner password reset via environment variable

The external reset script proved unreliable on a shop PC (the app overwrites its in-memory database over the script's edits if any instance is still running, and the edited file may not be the one the running build opens). Startup now supports `BISHOP_RESET_OWNER_PASSWORD`: when set for a single launch, the app itself updates the owner hash (same normalization + lockout clearing as the script) on the database it actually opened, then deletes the variable in-process. The external script remains as an alternative. Covered by an integration subtest that reboots twice via the variable and signs in with each password.

### Addendum — PIN sign-in from the login screen + one-time PIN assignment

The sign-in screen now offers "Use PIN instead" whenever any active account has a security PIN: entering the 4/6-digit PIN signs that account in directly (new `auth:pinLogin` handler; matches the PIN against PIN-enabled accounts, rate-limited via the `pin-login` auth_limits scope — 5 failures block for 5 minutes; audit-logged as "Signed in with PIN"; does not count as password verification). This covers migrated shops whose trusted-device session from a customized build is not recognized, where previously only the password form was available. Paired with it, startup accepts `BISHOP_RESET_OWNER_PIN=0927`-style values for one launch to assign the owner PIN (device-keyed hash via the auth module's new `hashPin` export), so `BISHOP_RESET_OWNER_PASSWORD` + `BISHOP_RESET_OWNER_PIN` together restore both login paths in a single launch. Covered by the integration subtest (env-set PIN 0927, wrong PIN rejected, correct PIN signs in as owner, `pinLoginAvailable` exposed on `auth:status`).

### Addendum — ensure-schema for divergent legacy databases + simpler repair intake

Opening a database from a locally customized build with migrations skipped could still fail later (e.g. "table customers has no column named whatsapp_number" when saving a repair with a new customer) because that database was missing columns/tables this build's migrations normally add. `migrate()` now runs an idempotent `ensureSchema` whenever no migrations are pending (at-latest or newer-version databases): it creates any missing tables/indexes, adds missing columns with their migration definitions, and ensures the `*_minor` money columns with backfill + triggers. Verified by a new standalone test (`tests/schema-ensure.test.cjs`) against a fabricated legacy database at `user_version = 99`. The normal upgrade path (pending migrations) is unchanged.

Repair intake simplified per shop feedback: the new-customer section of wizard step 1 now asks only for name + phone (WhatsApp number defaults to the phone; address is no longer asked during intake and can be added later from the Customers page).

### Addendum — quick-add unknown scanned products at the POS and sell immediately

When a barcode/SKU scan matches no product, the POS notice previously only offered the full product dialog. Owners/admins now also get an inline quick-add form (name, selling price, optional buying price): "Save & add to sale" writes the product straight to the database (code as SKU+barcode, category Other, quantity 1), refreshes the product list, adds it to the current cart, and refocuses the search box — no leaving the POS screen. The full-details registration path also now adds the saved product to the sale automatically when it was opened from an unknown scan. Cashiers see a hint to ask a manager instead (product creation remains owner/admin-only backend-side). Scanner burst detection ignores keystrokes inside the quick form.
