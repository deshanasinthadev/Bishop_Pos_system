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
