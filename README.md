# BISHOP POS

BISHOP POS is the local desktop workspace for Bishop Technologies. It uses Electron, React, TypeScript and SQLite and runs without an internet connection. WhatsApp opens in the browser when an operator chooses it.

## Windows

Install with [Bishop-POS-Setup.exe](release/Bishop-POS-Setup.exe). Close any running copy of BISHOP POS before upgrading. The installer is unsigned.

On an empty workspace, create the owner account with a password of at least 10 characters. Existing profiles continue to use their original credentials and database. The owner can add admin, cashier and technician accounts from Staff Management.

Remember Me uses Electron's operating-system-backed credential storage and a revocable seven-day token. Signing out revokes the token. Fifteen minutes of inactivity locks the workspace and requires a fresh sign-in. Ordinary sign-in lasts for the application session.

## Data and backups

The application stores its database in the Windows user profile. The packaged application reuses the existing development profile if its own application profile has no database. Migrations snapshot and validate the existing database before adding new tables, indexes or columns. Backup & Restore saves verified daily snapshots locally and can write a copy to an external drive.

Restore checks the SQLite database and schema, asks for confirmation, saves a pre-restore snapshot and ends the active session. It replaces the workspace with the selected snapshot, including its accounts and settings.

To start with a separate empty workspace, launch the executable with `--bishop-demo`. This uses the `bishop-pos-demo` user profile directory. Data entered there does not enter the business workspace.

## Billing, service and reporting

- Point of Sale supports barcode scanning, mixed payment, credit, held bills, service charges, returns and PDF or printer output. A completed sale updates stock and records the historical selling and buying prices.
- Repair Jobs supports intake, a list and board, photos, a lifecycle timeline, reservations and consumption, checklists, multiple payments and refunds. Collection requires an approved checklist and a cleared balance or manager-authorized credit.
- Quotations preserve revisions and approval events. An approved quotation can create one credit invoice or create or update a repair job.
- Warranty Management tracks coverage from invoices and repairs, certificate printing, claims and replacement history.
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
