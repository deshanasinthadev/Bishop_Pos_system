# BISHOP POS

BISHOP POS is the local desktop workspace for Bishop Technologies.

> **Public website:** the customer-facing site — live repair tracker, POS-synced
> store with WhatsApp checkout, software studio page and a partner control panel
> — lives in [`web/`](web/README.md). It is a separate React + Supabase app and
> is deployed to Cloudflare Pages; see [web/docs/DEPLOY.md](web/docs/DEPLOY.md).

BISHOP POS itself uses Electron, React, TypeScript and SQLite and runs without an
internet connection. WhatsApp opens in the browser when an operator chooses it.

## Windows

Install with [Bishop-POS-Setup.exe](release/Bishop-POS-Setup.exe). Close any running copy of BISHOP POS before upgrading. The installer is unsigned.

On an empty workspace, create the owner account with a password of at least 10 characters. Existing users keep their passwords and records and sign in once after the upgrade. The owner can add admin, cashier and technician accounts from Staff Management.

### Sign-in and screen lock

- After signing in with a password, create a four- or six-digit PIN. Select **Remember me** on a terminal you trust to unlock with that PIN when the app reopens. Trust lasts seven days and uses the operating system's encrypted device storage. Five consecutive incorrect PIN entries block PIN attempts for five minutes. The account password can still unlock the workspace.
- Select **Lock Screen** in the top bar to keep the current sale, invoice, and open forms in place. The default inactivity timeout is 15 minutes. **Account Settings** lets each user change the timeout, manage trusted devices, change their password or PIN, and sign out everywhere in this workspace. Use **Forgot PIN?** to authenticate with your password and replace the PIN.
- Staff and business permissions still apply. Sensitive administrative actions also require password verification within the last ten minutes. Password changes and resets revoke trusted devices. Disabling a staff account revokes its device trust and pending recovery codes.

### Password recovery email

Password recovery uses a single-use, 10-digit email code that expires in 15 minutes. Users verify their recovery address in **Account Settings → Recovery Email** before using **Forgot Password?**. A verified address can also be used to sign in. Sales, inventory, repairs, password sign-in and PIN unlock continue to work offline.

Configure the app process with an existing SMTP relay or mailbox that permits authenticated SMTP. The sender must be authorized by that provider. Recovery email needs internet access or connectivity to the configured mail relay. BISHOP POS uses [TLS-protected SMTP](https://nodemailer.com/smtp/) and validates the relay's certificate.

| Environment variable | Value |
| --- | --- |
| `BISHOP_SMTP_HOST` | The provider's SMTP hostname |
| `BISHOP_SMTP_PORT` | `587` for STARTTLS by default, or `465` for implicit TLS |
| `BISHOP_SMTP_FROM` | Authorized sender address |
| `BISHOP_SMTP_USER` | Provider username, when authentication is required |
| `BISHOP_SMTP_PASSWORD` | Provider-issued app password or SMTP credential, when authentication is required |

Set these variables in the environment that launches BISHOP POS and restart the app. Supply credentials through your terminal's managed launch environment. Keep them out of the repository and SQLite backups. You can confirm delivery by sending and verifying a code from Account Settings.

## Data and backups

The application stores its database in the Windows user profile. The packaged application reuses the existing development profile if its own application profile has no database. Migrations snapshot and validate the existing database before adding new tables, indexes or columns. Backup & Restore saves verified daily snapshots locally and can write a copy to an external drive.

Restore checks the SQLite database and schema, asks for confirmation, saves a pre-restore snapshot and ends the active session. It replaces the workspace with the selected snapshot, including its accounts and settings. Restoring a backup clears saved device trust and pending verification codes.

To start with a separate empty workspace, launch the executable with `--bishop-demo`. This uses the `bishop-pos-demo` user profile directory. Data entered there does not enter the business workspace.

## Billing, service and reporting

- Point of Sale supports barcode scanning, mixed payment, credit, held bills, service charges, returns and PDF or printer output. A completed sale updates stock and records the historical selling and buying prices. Typing a customer phone number auto-loads the matching customer (and can create a new one), and each cart line can capture one serial number per unit plus a warranty override (months, extra days, type) that applies only to that sale.
- Every eligible serialized unit sold gets its own warranty record (quantity-based when no serial is entered). Duplicate sold serials are rejected. From an invoice you can save/print the branded A4 invoice with serials, warranty table, terms and QR code, or use Share via WhatsApp — the PDF is generated into `Documents/Bishop Technologies/Invoices` and WhatsApp opens with a ready message for the operator to attach it (a `wa.me` link cannot attach a PDF by itself).
- Repair Jobs supports a five-step intake wizard (customer search or quick-create, device details, condition/damage flags, reported symptoms, initial diagnosis, expected date, advance, priority and category), an optional encrypted device password (shown only to managers), categorized photos (Received Condition, Damage, Diagnosis, Before/After Repair, Final Testing, etc.) with preview, re-categorize, replace, describe and confirmed deletion, a list and board, status-count dashboard cards, technician/priority/date-range filters, a lifecycle timeline, reservations and consumption, checklists, multiple payments and refunds. Collection requires an approved checklist and a cleared balance or manager-authorized credit. Moving a job that is awaiting quotation approval into chargeable work requires an approved quotation on record.
- The job **Sharing** tab sends branded job cards by WhatsApp (job received, diagnosis, quotation ready, approval request, ready for collection, completed, status update) with selected photos in the PDF, and assigns jobs to external technicians/repair centers with their own status trail (Assigned → Sent → Accepted → Under Diagnosis → Quotation Received → Approved → Repairing → Completed → Returned), external diagnosis/quotation/parts/completed-work/final-cost records and an assignment history that never overwrites the original job. Customer phone/address are hidden from external job cards unless you explicitly allow sharing the contact. Sharing attempts are logged without claiming delivery; attach the generated PDF manually in WhatsApp (a `wa.me` link cannot attach files).
- Price Management (owners/admins) maintains product prices, spare-part prices and repair service prices (code, standard/min/max price, duration). XLSX/CSV export and templates are available for each list. Imports always open a preview first — old vs new prices, duplicate/missing keys and invalid prices are flagged — and only validated rows apply, in one transaction, with success/failure results, import history and a full price-change history. Product price edits are recorded in the same history.
- **Hardware & dual screen (Hardware Settings, owners/admins):** USB keyboard-wedge barcode scanners are detected automatically on the POS screen — rapid scan bursts ending in Enter add the product (repeat scans increase quantity, rapid consecutive scans are queued), unknown barcodes show a notice with one-tap product registration, and the cashier does not need to keep clicking the search box. Thermal receipts support 58mm/80mm paper, a selectable Windows printer, silent auto-print after each sale, a test print and reprints from any invoice; a disconnected printer never fails a saved sale. An optional **customer-facing second monitor** opens as its own fullscreen-capable window with three modes — Welcome (branding and services), Live Checkout (scanned items, quantities, prices, discount and a very large total) and Payment Complete (paid amount, change and thank-you, returning to Welcome after 12 seconds). The display only ever receives sanitized customer-safe totals — never buying costs, stock levels or profit — and settings persist across restarts (scanner on/off, auto-print, printer, paper width, display monitor/fullscreen/enable). Works with a second HDMI/VGA monitor or a USB customer pole display presented as a Windows monitor.
- Quotations preserve revisions and approval events. An approved quotation can create one credit invoice or create or update a repair job.
- Warranty Management tracks coverage from invoices and repairs, certificate printing, claims and replacement history. Lookup works by phone/WhatsApp, name, serial number, warranty ID, invoice, repair job or product, with Active/Expired/No Warranty/Under Service/Warranty Claim statuses, expiring-soon alerts, claim status tracking and an audit trail for edits. Customer Profile brings together a customer's invoices, purchased products (with serials), warranties, repair history and payments.
- Smart Diagnostics uses editable offline rules. The supervisor reviews suggested steps and records the confirmed diagnosis on the repair job.
- Ask BISHOP answers supported questions from the local database with role restrictions. Restock Recommendations plans against an entered budget using recorded buying costs.
- Financial Reports separates collected payments from recognized revenue. Product sales are recognized at checkout and upgraded repair jobs at delivery. Previous repair records retain their original amounts and status history. A historic delivered repair without reliable recognition data is excluded from the new repair-revenue totals.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| F2 | Open Point of Sale |
| F3 | Focus product search or open workspace search |
| F4 | Open repair intake |
| F6 | Add a product |
| F8 | Review checkout for confirmation |
| Ctrl + K | Open workspace search |
| Ctrl + P | Print the current printable document |
| Esc | Close the active dialog |

## Development and verification

```powershell
npm install
npm run dev
npm run lint
npm test
npm run build
npm run test:desktop
npm run test:documents
npm run package:win
```

The Electron smoke test uses a separate temporary workspace. Set `BISHOP_SCREENSHOTS` to a writable directory to capture the renderer at key checkpoints. For the packaged smoke test, pass the path to the packaged executable to `node tests/desktop-smoke.cjs`.

See [UPGRADE_PROGRESS.md](UPGRADE_PROGRESS.md) for verification results and remaining acceptance checks.
