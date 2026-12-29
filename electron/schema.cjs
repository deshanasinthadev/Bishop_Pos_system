const { seedCategories } = require('./product-categories.cjs')

const moneyColumns = {
  products: ['buying_price','selling_price','wholesale_price'],
  sales: ['subtotal','discount','service_charge','total','paid'],
  sale_items: ['unit_price','unit_cost','discount'],
  payments: ['amount'],
  repairs: ['estimated_cost','final_cost'],
  expenses: ['amount'],
  purchases: ['total'],
  purchase_items: ['unit_cost']
}

function minorUnitSchema() {
  return Object.entries(moneyColumns).map(([table, columns]) => {
    const assignments = prefix => columns.map(column =>
      `${column}_minor=CAST(ROUND(${prefix}${column}*100) AS INTEGER)`).join(',')
    return `
      ${columns.map(column => `ALTER TABLE ${table} ADD COLUMN ${column}_minor INTEGER NOT NULL DEFAULT 0;`).join('\n')}
      UPDATE ${table} SET ${assignments('')};
      CREATE TRIGGER ${table}_minor_insert AFTER INSERT ON ${table}
        BEGIN UPDATE ${table} SET ${assignments('NEW.')} WHERE id=NEW.id; END;
      CREATE TRIGGER ${table}_minor_update AFTER UPDATE OF ${columns.join(',')} ON ${table}
        BEGIN UPDATE ${table} SET ${assignments('NEW.')} WHERE id=NEW.id; END;
    `
  }).join('\n')
}

const migrations = [
  [2, `
    CREATE TABLE remembered_sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL
    );
    CREATE TABLE staff_admins (user_id INTEGER PRIMARY KEY REFERENCES users(id));
    CREATE TABLE login_protection (id INTEGER PRIMARY KEY CHECK(id=1), failures INTEGER NOT NULL, until_at INTEGER NOT NULL);
    ALTER TABLE sales ADD COLUMN checkout_key TEXT;
    CREATE UNIQUE INDEX idx_sales_checkout ON sales(checkout_key) WHERE checkout_key IS NOT NULL;
    ALTER TABLE products ADD COLUMN image TEXT NOT NULL DEFAULT '';
    ALTER TABLE repairs ADD COLUMN physical_condition TEXT NOT NULL DEFAULT '';
    ALTER TABLE repairs ADD COLUMN accessories TEXT NOT NULL DEFAULT '';
    ALTER TABLE repairs ADD COLUMN labour_minor INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE repairs ADD COLUMN warranty_months INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE repairs ADD COLUMN recognized_at TEXT;
    CREATE TABLE repair_photos (
      id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), image TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE repair_events (
      id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id),
      status TEXT NOT NULL, description TEXT NOT NULL, user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL
    );
    INSERT INTO repair_events(repair_id,status,description,created_at)
      SELECT id,status,'Imported status at upgrade',updated_at FROM repairs;
    UPDATE repairs SET status=CASE status WHEN 'Quotation Pending' THEN 'Awaiting Quotation Approval'
      WHEN 'Waiting for Customer Approval' THEN 'Awaiting Quotation Approval'
      WHEN 'Waiting for Parts' THEN 'Waiting for Spare Parts'
      WHEN 'Completed' THEN 'Repair Completed' ELSE status END;
    CREATE TABLE repair_payments (
      id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), amount_minor INTEGER NOT NULL,
      method TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('Advance','Payment','Refund')),
      request_key TEXT UNIQUE, created_at TEXT NOT NULL
    );
    INSERT INTO repair_payments(repair_id,amount_minor,method,kind,created_at)
      SELECT id,CAST(ROUND(advance*100) AS INTEGER),'Unspecified','Advance',created_at FROM repairs WHERE advance>0;
    CREATE TABLE repair_parts (
      id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), product_id INTEGER NOT NULL REFERENCES products(id),
      quantity INTEGER NOT NULL CHECK(quantity>0), cost_minor INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL CHECK(state IN ('Reserved','Consumed','Released','Returned')), created_at TEXT NOT NULL
    );
    CREATE TABLE repair_quality (
      id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), technician TEXT NOT NULL,
      results TEXT NOT NULL, notes TEXT NOT NULL, approved INTEGER NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE diagnostic_rules (id INTEGER PRIMARY KEY, device TEXT NOT NULL, fault TEXT NOT NULL, content TEXT NOT NULL, UNIQUE(device,fault));
    CREATE TABLE quotations (
      id INTEGER PRIMARY KEY, quote_no TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id),
      repair_id INTEGER REFERENCES repairs(id), status TEXT NOT NULL, expires_on TEXT NOT NULL, sale_id INTEGER REFERENCES sales(id),
      converted_repair_id INTEGER REFERENCES repairs(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE quote_revisions (
      id INTEGER PRIMARY KEY, quote_id INTEGER NOT NULL REFERENCES quotations(id), revision INTEGER NOT NULL,
      lines TEXT NOT NULL, discount_minor INTEGER NOT NULL, total_minor INTEGER NOT NULL, notes TEXT NOT NULL,
      created_at TEXT NOT NULL, UNIQUE(quote_id,revision)
    );
    CREATE TABLE quote_events (
      id INTEGER PRIMARY KEY, quote_id INTEGER NOT NULL REFERENCES quotations(id), status TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE warranties (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, customer_id INTEGER REFERENCES customers(id), product_id INTEGER REFERENCES products(id),
      sale_id INTEGER REFERENCES sales(id), repair_id INTEGER REFERENCES repairs(id), starts_on TEXT NOT NULL, ends_on TEXT NOT NULL,
      description TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE warranty_claims (
      id INTEGER PRIMARY KEY, warranty_id INTEGER NOT NULL REFERENCES warranties(id), repair_id INTEGER REFERENCES repairs(id),
      notes TEXT NOT NULL, replacement TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE held_sales (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), label TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE sale_returns (
      id INTEGER PRIMARY KEY, sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), quantity INTEGER NOT NULL CHECK(quantity>0),
      amount_minor INTEGER NOT NULL, refund_minor INTEGER NOT NULL, method TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE cash_registers (
      id INTEGER PRIMARY KEY, opened_by INTEGER NOT NULL REFERENCES users(id), opening_minor INTEGER NOT NULL,
      opened_at TEXT NOT NULL, closed_at TEXT, counted_minor INTEGER, expected_minor INTEGER
    );
    CREATE UNIQUE INDEX idx_cash_open ON cash_registers((1)) WHERE closed_at IS NULL;
    CREATE INDEX idx_repair_parts_stock ON repair_parts(product_id,state);
    CREATE INDEX idx_repair_parts_job ON repair_parts(repair_id);
    CREATE INDEX idx_repair_events_job ON repair_events(repair_id,id);
    CREATE INDEX idx_repair_quality_job ON repair_quality(repair_id,id);
    CREATE INDEX idx_repair_payments_job ON repair_payments(repair_id,id);
    CREATE INDEX idx_sale_items_sale ON sale_items(sale_id);
    CREATE INDEX idx_payments_sale ON payments(sale_id);
    CREATE INDEX idx_returns_item ON sale_returns(sale_item_id);
    CREATE INDEX idx_expenses_date ON expenses(created_at);
  `],
  [3, `
    ALTER TABLE purchases ADD COLUMN paid_minor INTEGER;
    CREATE TABLE supplier_payments (
      id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), amount_minor INTEGER NOT NULL,
      method TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX idx_supplier_payments_purchase ON supplier_payments(purchase_id);
  `],
  [4, minorUnitSchema() + `
    ALTER TABLE quote_revisions ADD COLUMN customer_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE quote_revisions ADD COLUMN expires_on TEXT NOT NULL DEFAULT '';
    UPDATE quote_revisions SET customer_name=COALESCE((SELECT c.name FROM quotations q JOIN customers c ON c.id=q.customer_id
      WHERE q.id=quote_revisions.quote_id),''), expires_on=COALESCE((SELECT expires_on FROM quotations q WHERE q.id=quote_revisions.quote_id),'');
    CREATE INDEX idx_repairs_recognized ON repairs(recognized_at);
    CREATE INDEX idx_purchases_supplier ON purchases(supplier_id);
    CREATE INDEX idx_customers_name_phone ON customers(name,phone);
  `],
  [5, `
    ALTER TABLE sale_returns ADD COLUMN restocked INTEGER NOT NULL DEFAULT 1 CHECK(restocked IN (0,1));
    CREATE INDEX idx_returns_date ON sale_returns(created_at);
  `],
  [6, `
    CREATE TABLE product_categories (
      id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES product_categories(id), name TEXT NOT NULL,
      root_key TEXT UNIQUE, archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
    );
    CREATE UNIQUE INDEX idx_category_name ON product_categories(COALESCE(parent_id,0),name COLLATE NOCASE);
    CREATE TABLE products_upgrade (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, sku TEXT NOT NULL UNIQUE, barcode TEXT UNIQUE,
      category TEXT NOT NULL, brand TEXT, model TEXT, buying_price REAL, selling_price REAL, wholesale_price REAL,
      quantity INTEGER CHECK(quantity>=0), min_quantity INTEGER NOT NULL DEFAULT 3, warranty_months INTEGER,
      description TEXT, location TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', buying_price_minor INTEGER, selling_price_minor INTEGER,
      wholesale_price_minor INTEGER, external_id TEXT COLLATE NOCASE UNIQUE, category_id INTEGER REFERENCES product_categories(id),
      compatible_models TEXT, accessory_type TEXT, variant TEXT, model_year INTEGER,
      supplier_id INTEGER REFERENCES suppliers(id), notes TEXT, source_file TEXT, source_sheet TEXT, source_category TEXT,
      source_detail TEXT, category_review INTEGER NOT NULL DEFAULT 0 CHECK(category_review IN (0,1))
    );
    INSERT INTO products_upgrade(id,name,sku,barcode,category,brand,model,buying_price,selling_price,wholesale_price,quantity,
      min_quantity,warranty_months,description,location,archived,created_at,updated_at,image,buying_price_minor,selling_price_minor,wholesale_price_minor)
    SELECT id,name,sku,barcode,category,brand,model,buying_price,selling_price,wholesale_price,quantity,min_quantity,warranty_months,
      description,location,archived,created_at,updated_at,image,buying_price_minor,selling_price_minor,wholesale_price_minor FROM products;
    DROP TABLE products;
    ALTER TABLE products_upgrade RENAME TO products;
    CREATE INDEX idx_products_name ON products(name COLLATE NOCASE);
    CREATE INDEX idx_products_barcode ON products(barcode);
    CREATE INDEX idx_products_category ON products(category_id,archived);
    CREATE TRIGGER products_minor_insert AFTER INSERT ON products BEGIN
      UPDATE products SET buying_price_minor=ROUND(NEW.buying_price*100),selling_price_minor=ROUND(NEW.selling_price*100),
        wholesale_price_minor=ROUND(NEW.wholesale_price*100) WHERE id=NEW.id;
    END;
    CREATE TRIGGER products_minor_update AFTER UPDATE OF buying_price,selling_price,wholesale_price ON products BEGIN
      UPDATE products SET buying_price_minor=ROUND(NEW.buying_price*100),selling_price_minor=ROUND(NEW.selling_price*100),
        wholesale_price_minor=ROUND(NEW.wholesale_price*100) WHERE id=NEW.id;
    END;
    ALTER TABLE sale_items ADD COLUMN cost_unknown INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE repair_parts ADD COLUMN cost_unknown INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE stock_movements ADD COLUMN quantity_before INTEGER;
    ALTER TABLE stock_movements ADD COLUMN quantity_after INTEGER;
    CREATE TABLE inventory_imports (
      id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, user_id INTEGER REFERENCES users(id), operator TEXT NOT NULL,
      mode TEXT NOT NULL, sources TEXT NOT NULL, summary TEXT NOT NULL, backup_name TEXT NOT NULL, rolled_back_at TEXT,
      rollback_summary TEXT
    );
    CREATE TABLE inventory_import_changes (
      id INTEGER PRIMARY KEY, import_id INTEGER NOT NULL REFERENCES inventory_imports(id),
      product_id INTEGER NOT NULL REFERENCES products(id), before_data TEXT, after_data TEXT NOT NULL,
      stock_move_id INTEGER NOT NULL DEFAULT 0, rolled_back INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX idx_import_changes ON inventory_import_changes(import_id,product_id);
    CREATE TABLE inventory_import_files (
      import_id INTEGER NOT NULL REFERENCES inventory_imports(id), checksum TEXT NOT NULL, worksheet TEXT NOT NULL, mode TEXT NOT NULL,
      PRIMARY KEY(import_id,checksum,worksheet)
    );
    CREATE INDEX idx_import_files_identity ON inventory_import_files(checksum,worksheet,mode);
  `],
  [7, `
    ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE;
    ALTER TABLE users ADD COLUMN pending_email TEXT;
    ALTER TABLE users ADD COLUMN pin_hash TEXT;
    ALTER TABLE users ADD COLUMN pin_length INTEGER CHECK(pin_length IN (4,6));
    ALTER TABLE users ADD COLUMN auto_lock_minutes INTEGER NOT NULL DEFAULT 15 CHECK(auto_lock_minutes IN (0,1,5,10,15,30,60));
    CREATE UNIQUE INDEX idx_users_email ON users(email) WHERE email IS NOT NULL;
    DELETE FROM remembered_sessions;
    ALTER TABLE remembered_sessions ADD COLUMN device_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE remembered_sessions ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
    ALTER TABLE remembered_sessions ADD COLUMN last_used_at TEXT NOT NULL DEFAULT '';
    CREATE INDEX idx_remembered_user ON remembered_sessions(user_id);
    CREATE TABLE auth_limits (
      scope TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_at INTEGER NOT NULL
    );
    CREATE TABLE auth_codes (
      user_id INTEGER NOT NULL REFERENCES users(id), purpose TEXT NOT NULL, email TEXT NOT NULL,
      code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(user_id, purpose)
    );
  `],
  [8, `
    ALTER TABLE products ADD COLUMN warranty_days INTEGER NOT NULL DEFAULT 0 CHECK(warranty_days>=0);
    ALTER TABLE products ADD COLUMN warranty_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE customers ADD COLUMN whatsapp_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE sale_items ADD COLUMN serial_numbers TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE sale_items ADD COLUMN warranty_months INTEGER NOT NULL DEFAULT 0 CHECK(warranty_months>=0);
    ALTER TABLE sale_items ADD COLUMN warranty_days INTEGER NOT NULL DEFAULT 0 CHECK(warranty_days>=0);
    ALTER TABLE sale_items ADD COLUMN warranty_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE warranties ADD COLUMN warranty_code TEXT;
    ALTER TABLE warranties ADD COLUMN sale_item_id INTEGER REFERENCES sale_items(id);
    ALTER TABLE warranties ADD COLUMN serial_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE warranties ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>0);
    ALTER TABLE warranties ADD COLUMN brand TEXT NOT NULL DEFAULT '';
    ALTER TABLE warranties ADD COLUMN model TEXT NOT NULL DEFAULT '';
    ALTER TABLE warranties ADD COLUMN duration_months INTEGER NOT NULL DEFAULT 0 CHECK(duration_months>=0);
    ALTER TABLE warranties ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 0 CHECK(duration_days>=0);
    ALTER TABLE warranties ADD COLUMN warranty_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE warranties ADD COLUMN warranty_status TEXT NOT NULL DEFAULT 'Active';
    ALTER TABLE warranties ADD COLUMN terms TEXT NOT NULL DEFAULT '';
    ALTER TABLE warranties ADD COLUMN updated_at TEXT;
    ALTER TABLE warranty_claims ADD COLUMN status TEXT NOT NULL DEFAULT 'Open';
    ALTER TABLE warranty_claims ADD COLUMN updated_at TEXT;
    CREATE TABLE warranty_audit_logs (
      id INTEGER PRIMARY KEY, warranty_id INTEGER NOT NULL REFERENCES warranties(id), user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL
    );
    UPDATE warranties SET
      warranty_code='WAR-'||printf('%06d',id),
      brand=COALESCE((SELECT brand FROM products WHERE id=warranties.product_id),''),
      model=COALESCE((SELECT model FROM products WHERE id=warranties.product_id),''),
      duration_months=COALESCE((SELECT warranty_months FROM products WHERE id=warranties.product_id),
        (SELECT warranty_months FROM repairs WHERE id=warranties.repair_id),0),
      duration_days=COALESCE((SELECT warranty_days FROM products WHERE id=warranties.product_id),0),
      warranty_type=CASE WHEN kind='Repair' THEN 'Repair Workmanship'
        ELSE COALESCE(NULLIF((SELECT warranty_type FROM products WHERE id=warranties.product_id),''),'Shop Warranty') END,
      warranty_status=CASE WHEN ends_on<date('now','+5 hours','+30 minutes') THEN 'Expired' ELSE 'Active' END,
      terms='Covers manufacturing defects under normal use. Physical damage, liquid damage, misuse, unauthorized opening or repair, and consumable wear are excluded. Please retain this invoice for every warranty claim.',
      updated_at=created_at;
    UPDATE warranty_claims SET updated_at=created_at;
    CREATE UNIQUE INDEX idx_warranties_code ON warranties(warranty_code);
    CREATE INDEX idx_warranties_customer ON warranties(customer_id,id);
    CREATE INDEX idx_warranties_product ON warranties(product_id,id);
    CREATE INDEX idx_warranties_sale ON warranties(sale_id,id);
    CREATE INDEX idx_warranties_sale_item ON warranties(sale_item_id);
    CREATE INDEX idx_warranties_serial ON warranties(serial_number COLLATE NOCASE);
    CREATE INDEX idx_warranties_expiry ON warranties(ends_on,warranty_status);
    CREATE INDEX idx_warranty_claims_warranty ON warranty_claims(warranty_id,id);
    CREATE INDEX idx_warranty_audit_warranty ON warranty_audit_logs(warranty_id,id);
    CREATE INDEX idx_customers_phone_digits ON customers(phone);
    CREATE INDEX idx_customers_whatsapp ON customers(whatsapp_number);
  `],
  [9, `
    ALTER TABLE repairs ADD COLUMN reported_issues TEXT NOT NULL DEFAULT '';
    ALTER TABLE repairs ADD COLUMN physical_damage INTEGER NOT NULL DEFAULT 0 CHECK(physical_damage IN (0,1));
    ALTER TABLE repairs ADD COLUMN liquid_damage INTEGER NOT NULL DEFAULT 0 CHECK(liquid_damage IN (0,1));
    ALTER TABLE repairs ADD COLUMN repair_category TEXT NOT NULL DEFAULT '';
    ALTER TABLE repairs ADD COLUMN priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low','Normal','High','Urgent'));
    ALTER TABLE repairs ADD COLUMN device_password_enc TEXT NOT NULL DEFAULT '';
    ALTER TABLE repair_photos ADD COLUMN category TEXT NOT NULL DEFAULT 'Received Condition';
    ALTER TABLE repair_photos ADD COLUMN description TEXT NOT NULL DEFAULT '';
    ALTER TABLE repair_photos ADD COLUMN updated_at TEXT;
    UPDATE repair_photos SET updated_at=created_at;
    ALTER TABLE quote_revisions ADD COLUMN estimated_days INTEGER NOT NULL DEFAULT 0 CHECK(estimated_days>=0);
    ALTER TABLE quote_revisions ADD COLUMN warranty_months INTEGER NOT NULL DEFAULT 0 CHECK(warranty_months>=0);
    CREATE TABLE repair_assignments (
      id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id),
      technician_name TEXT NOT NULL, center_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
      whatsapp_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Assigned',
      description TEXT NOT NULL DEFAULT '', expected_date TEXT NOT NULL DEFAULT '', agreed_cost_minor INTEGER NOT NULL DEFAULT 0,
      include_customer_contact INTEGER NOT NULL DEFAULT 0 CHECK(include_customer_contact IN (0,1)),
      diagnosis TEXT NOT NULL DEFAULT '', quotation_notes TEXT NOT NULL DEFAULT '', required_parts TEXT NOT NULL DEFAULT '',
      repair_notes TEXT NOT NULL DEFAULT '', completed_work TEXT NOT NULL DEFAULT '', final_cost_minor INTEGER,
      assigned_by INTEGER REFERENCES users(id), sent_at TEXT, accepted_at TEXT, completed_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE repair_assignment_events (
      id INTEGER PRIMARY KEY, assignment_id INTEGER NOT NULL REFERENCES repair_assignments(id),
      status TEXT NOT NULL, details TEXT NOT NULL, user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE whatsapp_shares (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, repair_id INTEGER REFERENCES repairs(id),
      assignment_id INTEGER REFERENCES repair_assignments(id), sale_id INTEGER REFERENCES sales(id),
      recipient_name TEXT NOT NULL DEFAULT '', phone_last4 TEXT NOT NULL DEFAULT '', template TEXT NOT NULL DEFAULT '',
      pdf_path TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Opened',
      user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE repair_services (
      id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'General',
      standard_price_minor INTEGER NOT NULL DEFAULT 0 CHECK(standard_price_minor>=0),
      min_price_minor INTEGER NOT NULL DEFAULT 0 CHECK(min_price_minor>=0),
      max_price_minor INTEGER NOT NULL DEFAULT 0 CHECK(max_price_minor>=0),
      duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK(duration_minutes>=0),
      notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX idx_repair_services_code ON repair_services(code COLLATE NOCASE);
    CREATE TABLE price_import_batches (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Preview',
      summary_json TEXT NOT NULL DEFAULT '{}', created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL, applied_at TEXT
    );
    CREATE TABLE price_import_preview_rows (
      id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES price_import_batches(id), row_no INTEGER NOT NULL,
      entity_key TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, status TEXT NOT NULL,
      errors_json TEXT NOT NULL DEFAULT '[]', old_json TEXT NOT NULL DEFAULT '{}', new_json TEXT NOT NULL DEFAULT '{}',
      UNIQUE(batch_id,row_no)
    );
    CREATE TABLE price_change_history (
      id INTEGER PRIMARY KEY, entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL, entity_label TEXT NOT NULL DEFAULT '',
      field TEXT NOT NULL, old_minor INTEGER, new_minor INTEGER, batch_id INTEGER REFERENCES price_import_batches(id),
      user_id INTEGER REFERENCES users(id), details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE INDEX idx_repairs_priority ON repairs(priority,status,id);
    CREATE INDEX idx_repairs_technician ON repairs(technician,id);
    CREATE INDEX idx_repairs_expected ON repairs(expected_date,id);
    CREATE INDEX idx_repair_photos_job_category ON repair_photos(repair_id,category,id);
    CREATE INDEX idx_assignments_repair ON repair_assignments(repair_id,id);
    CREATE INDEX idx_assignment_events_assignment ON repair_assignment_events(assignment_id,id);
    CREATE INDEX idx_whatsapp_shares_repair ON whatsapp_shares(repair_id,id);
    CREATE INDEX idx_price_batches_created ON price_import_batches(created_at,id);
    CREATE INDEX idx_price_preview_batch ON price_import_preview_rows(batch_id,row_no);
    CREATE INDEX idx_price_history_entity ON price_change_history(entity_type,entity_id,id);
  `]
]

function repairNullMoney(db) {
  // Older databases (and inventory imports with blank price cells) can hold NULL
  // in money/quantity columns that newer code assumes are numbers — e.g. selling
  // an imported product used to fail with "NOT NULL constraint failed:
  // sale_items.unit_cost". Normalize NULLs to 0 before migrations read them.
  const statements = []
  for (const [table, columns] of Object.entries(moneyColumns))
    for (const column of columns) statements.push(`UPDATE ${table} SET ${column}=0 WHERE ${column} IS NULL`)
  statements.push('UPDATE products SET quantity=0 WHERE quantity IS NULL')
  statements.push('UPDATE products SET min_quantity=3 WHERE min_quantity IS NULL')
  try {
    db.transaction(() => {
      for (const sql of statements) { try { db.raw.run(sql) } catch { /* table or column absent in this database version */ } }
    })()
  } catch { /* best-effort repair; read-time COALESCE guards cover any leftovers */ }
}

let ensureAddedColumns = []

function ensureSchema(db) {
  // Databases written by a newer/customized build may be missing columns or
  // tables that migrations would have added (their version numbering diverged
  // from this build's). Add anything this build needs — idempotently — rather
  // than failing later with errors like "table customers has no column named
  // whatsapp_number" or "table products has no column named warranty_days".
  //
  // Deliberately NOT one big transaction: each statement runs on its own and
  // the database file is persisted after every phase, so one failing
  // statement (e.g. a unique index over legacy duplicate values) can never
  // roll back columns that were added successfully. Failures are logged
  // instead of swallowed, so the terminal shows exactly what was skipped.
  const added = []
  let dirty = false
  const persist = () => {
    if (!dirty) return
    dirty = false
    try { db.persist?.() } catch (error) { console.warn('Schema ensure: could not save database file:', error.message) }
  }
  const run = (sql, label) => {
    try { db.raw.run(sql); dirty = true; return true }
    catch (error) { console.warn(`Schema ensure skipped ${label}: ${error.message}`); return false }
  }
  const columnsOf = table => {
    try { return new Set(db.raw.exec(`PRAGMA table_info(${table})`)[0]?.values.map(row => row[1]) ?? []) } catch { return new Set() }
  }
  const tableExists = table => {
    try { return (db.raw.exec(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='${table}'`)[0]?.values.length ?? 0) > 0 } catch { return false }
  }
  const ensureColumns = (table, definitions) => {
    if (!tableExists(table)) return []
    const existing = columnsOf(table)
    const newlyAdded = []
    for (const [column, definition] of definitions) {
      if (existing.has(column)) continue
      if (run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`, `${table}.${column}`) && columnsOf(table).has(column)) {
        newlyAdded.push(column); added.push(`${table}.${column}`)
      }
    }
    return newlyAdded
  }
  const phase = (label, work) => { try { work() } catch (error) { console.warn(`Schema ensure phase "${label}" stopped:`, error.message) } persist() }

  const tables = [
    'CREATE TABLE IF NOT EXISTS remembered_sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS staff_admins (user_id INTEGER PRIMARY KEY REFERENCES users(id))',
    'CREATE TABLE IF NOT EXISTS login_protection (id INTEGER PRIMARY KEY CHECK(id=1), failures INTEGER NOT NULL, until_at INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS auth_limits (scope TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_at INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS auth_codes (user_id INTEGER NOT NULL REFERENCES users(id), purpose TEXT NOT NULL, email TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, purpose))',
    'CREATE TABLE IF NOT EXISTS repair_photos (id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), image TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS repair_events (id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), status TEXT NOT NULL, description TEXT NOT NULL, user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL)',
    "CREATE TABLE IF NOT EXISTS repair_payments (id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), amount_minor INTEGER NOT NULL, method TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('Advance','Payment','Refund')), request_key TEXT UNIQUE, created_at TEXT NOT NULL)",
    'CREATE TABLE IF NOT EXISTS cash_registers (id INTEGER PRIMARY KEY, opened_by INTEGER NOT NULL REFERENCES users(id), opening_minor INTEGER NOT NULL, opened_at TEXT NOT NULL, closed_at TEXT, counted_minor INTEGER, expected_minor INTEGER)',
    'CREATE TABLE IF NOT EXISTS supplier_payments (id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), amount_minor INTEGER NOT NULL, method TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS product_categories (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES product_categories(id), name TEXT NOT NULL, root_key TEXT UNIQUE, archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)))',
    'CREATE TABLE IF NOT EXISTS inventory_imports (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, user_id INTEGER REFERENCES users(id), operator TEXT NOT NULL, mode TEXT NOT NULL, sources TEXT NOT NULL, summary TEXT NOT NULL, backup_name TEXT NOT NULL, rolled_back_at TEXT, rollback_summary TEXT)',
    'CREATE TABLE IF NOT EXISTS inventory_import_changes (id INTEGER PRIMARY KEY, import_id INTEGER NOT NULL REFERENCES inventory_imports(id), product_id INTEGER NOT NULL REFERENCES products(id), before_data TEXT, after_data TEXT NOT NULL, stock_move_id INTEGER NOT NULL DEFAULT 0, rolled_back INTEGER NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS inventory_import_files (import_id INTEGER NOT NULL REFERENCES inventory_imports(id), checksum TEXT NOT NULL, worksheet TEXT NOT NULL, mode TEXT NOT NULL, PRIMARY KEY(import_id,checksum,worksheet))',
    'CREATE TABLE IF NOT EXISTS warranty_audit_logs (id INTEGER PRIMARY KEY, warranty_id INTEGER NOT NULL REFERENCES warranties(id), user_id INTEGER REFERENCES users(id), action TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL)',
    "CREATE TABLE IF NOT EXISTS repair_assignments (id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), technician_name TEXT NOT NULL, center_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', whatsapp_number TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Assigned', description TEXT NOT NULL DEFAULT '', expected_date TEXT NOT NULL DEFAULT '', agreed_cost_minor INTEGER NOT NULL DEFAULT 0, include_customer_contact INTEGER NOT NULL DEFAULT 0 CHECK(include_customer_contact IN (0,1)), diagnosis TEXT NOT NULL DEFAULT '', quotation_notes TEXT NOT NULL DEFAULT '', required_parts TEXT NOT NULL DEFAULT '', repair_notes TEXT NOT NULL DEFAULT '', completed_work TEXT NOT NULL DEFAULT '', final_cost_minor INTEGER, assigned_by INTEGER REFERENCES users(id), sent_at TEXT, accepted_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    'CREATE TABLE IF NOT EXISTS repair_assignment_events (id INTEGER PRIMARY KEY, assignment_id INTEGER NOT NULL REFERENCES repair_assignments(id), status TEXT NOT NULL, details TEXT NOT NULL, user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL)',
    "CREATE TABLE IF NOT EXISTS whatsapp_shares (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, repair_id INTEGER REFERENCES repairs(id), assignment_id INTEGER REFERENCES repair_assignments(id), sale_id INTEGER REFERENCES sales(id), recipient_name TEXT NOT NULL DEFAULT '', phone_last4 TEXT NOT NULL DEFAULT '', template TEXT NOT NULL DEFAULT '', pdf_path TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Opened', user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS repair_services (id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'General', standard_price_minor INTEGER NOT NULL DEFAULT 0 CHECK(standard_price_minor>=0), min_price_minor INTEGER NOT NULL DEFAULT 0 CHECK(min_price_minor>=0), max_price_minor INTEGER NOT NULL DEFAULT 0 CHECK(max_price_minor>=0), duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK(duration_minutes>=0), notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS price_import_batches (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Preview', summary_json TEXT NOT NULL DEFAULT '{}', created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, applied_at TEXT)",
    "CREATE TABLE IF NOT EXISTS price_import_preview_rows (id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL REFERENCES price_import_batches(id), row_no INTEGER NOT NULL, entity_key TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, status TEXT NOT NULL, errors_json TEXT NOT NULL DEFAULT '[]', old_json TEXT NOT NULL DEFAULT '{}', new_json TEXT NOT NULL DEFAULT '{}', UNIQUE(batch_id,row_no))",
    "CREATE TABLE IF NOT EXISTS price_change_history (id INTEGER PRIMARY KEY, entity_type TEXT NOT NULL, entity_id INTEGER NOT NULL, entity_label TEXT NOT NULL DEFAULT '', field TEXT NOT NULL, old_minor INTEGER, new_minor INTEGER, batch_id INTEGER REFERENCES price_import_batches(id), user_id INTEGER REFERENCES users(id), details TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
    'CREATE TABLE IF NOT EXISTS repair_parts (id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL CHECK(quantity>0), cost_minor INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL CHECK(state IN (\'Reserved\',\'Consumed\',\'Released\',\'Returned\')), created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS repair_quality (id INTEGER PRIMARY KEY, repair_id INTEGER NOT NULL REFERENCES repairs(id), technician TEXT NOT NULL, results TEXT NOT NULL, notes TEXT NOT NULL, approved INTEGER NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS diagnostic_rules (id INTEGER PRIMARY KEY, device TEXT NOT NULL, fault TEXT NOT NULL, content TEXT NOT NULL, UNIQUE(device,fault))',
    'CREATE TABLE IF NOT EXISTS quotations (id INTEGER PRIMARY KEY, quote_no TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id), repair_id INTEGER REFERENCES repairs(id), status TEXT NOT NULL, expires_on TEXT NOT NULL, sale_id INTEGER REFERENCES sales(id), converted_repair_id INTEGER REFERENCES repairs(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS quote_revisions (id INTEGER PRIMARY KEY, quote_id INTEGER NOT NULL REFERENCES quotations(id), revision INTEGER NOT NULL, lines TEXT NOT NULL, discount_minor INTEGER NOT NULL, total_minor INTEGER NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(quote_id,revision))',
    'CREATE TABLE IF NOT EXISTS quote_events (id INTEGER PRIMARY KEY, quote_id INTEGER NOT NULL REFERENCES quotations(id), status TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS warranties (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, customer_id INTEGER REFERENCES customers(id), product_id INTEGER REFERENCES products(id), sale_id INTEGER REFERENCES sales(id), repair_id INTEGER REFERENCES repairs(id), starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, description TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS warranty_claims (id INTEGER PRIMARY KEY, warranty_id INTEGER NOT NULL REFERENCES warranties(id), repair_id INTEGER REFERENCES repairs(id), notes TEXT NOT NULL, replacement TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS held_sales (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), label TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS sale_returns (id INTEGER PRIMARY KEY, sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), quantity INTEGER NOT NULL CHECK(quantity>0), amount_minor INTEGER NOT NULL, refund_minor INTEGER NOT NULL, method TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL)'
  ]
  const addedColumns = {
    sales: [['checkout_key', 'TEXT']],
    products: [['image', "TEXT NOT NULL DEFAULT ''"], ['warranty_days', 'INTEGER NOT NULL DEFAULT 0 CHECK(warranty_days>=0)'], ['warranty_type', "TEXT NOT NULL DEFAULT ''"], ['external_id', 'TEXT COLLATE NOCASE'], ['category_id', 'INTEGER REFERENCES product_categories(id)'], ['compatible_models', 'TEXT'], ['accessory_type', 'TEXT'], ['variant', 'TEXT'], ['model_year', 'INTEGER'], ['supplier_id', 'INTEGER REFERENCES suppliers(id)'], ['notes', 'TEXT'], ['source_file', 'TEXT'], ['source_sheet', 'TEXT'], ['source_category', 'TEXT'], ['source_detail', 'TEXT'], ['category_review', 'INTEGER NOT NULL DEFAULT 0 CHECK(category_review IN (0,1))']],
    repairs: [['physical_condition', "TEXT NOT NULL DEFAULT ''"], ['accessories', "TEXT NOT NULL DEFAULT ''"], ['labour_minor', 'INTEGER NOT NULL DEFAULT 0'], ['warranty_months', 'INTEGER NOT NULL DEFAULT 0'], ['recognized_at', 'TEXT'], ['reported_issues', "TEXT NOT NULL DEFAULT ''"], ['physical_damage', 'INTEGER NOT NULL DEFAULT 0 CHECK(physical_damage IN (0,1))'], ['liquid_damage', 'INTEGER NOT NULL DEFAULT 0 CHECK(liquid_damage IN (0,1))'], ['repair_category', "TEXT NOT NULL DEFAULT ''"], ['priority', "TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low','Normal','High','Urgent'))"], ['device_password_enc', "TEXT NOT NULL DEFAULT ''"]],
    sale_returns: [['restocked', 'INTEGER NOT NULL DEFAULT 1 CHECK(restocked IN (0,1))']],
    users: [['email', 'TEXT COLLATE NOCASE'], ['pending_email', 'TEXT'], ['pin_hash', 'TEXT'], ['pin_length', 'INTEGER CHECK(pin_length IN (4,6))'], ['auto_lock_minutes', 'INTEGER NOT NULL DEFAULT 15 CHECK(auto_lock_minutes IN (0,1,5,10,15,30,60))']],
    remembered_sessions: [['device_name', "TEXT NOT NULL DEFAULT ''"], ['created_at', "TEXT NOT NULL DEFAULT ''"], ['last_used_at', "TEXT NOT NULL DEFAULT ''"]],
    customers: [['whatsapp_number', "TEXT NOT NULL DEFAULT ''"]],
    sale_items: [['serial_numbers', "TEXT NOT NULL DEFAULT '[]'"], ['warranty_months', 'INTEGER NOT NULL DEFAULT 0 CHECK(warranty_months>=0)'], ['warranty_days', 'INTEGER NOT NULL DEFAULT 0 CHECK(warranty_days>=0)'], ['warranty_type', "TEXT NOT NULL DEFAULT ''"], ['cost_unknown', 'INTEGER NOT NULL DEFAULT 0']],
    warranties: [['warranty_code', 'TEXT'], ['sale_item_id', 'INTEGER REFERENCES sale_items(id)'], ['serial_number', "TEXT NOT NULL DEFAULT ''"], ['quantity', 'INTEGER NOT NULL DEFAULT 1 CHECK(quantity>0)'], ['brand', "TEXT NOT NULL DEFAULT ''"], ['model', "TEXT NOT NULL DEFAULT ''"], ['duration_months', 'INTEGER NOT NULL DEFAULT 0 CHECK(duration_months>=0)'], ['duration_days', 'INTEGER NOT NULL DEFAULT 0 CHECK(duration_days>=0)'], ['warranty_type', "TEXT NOT NULL DEFAULT ''"], ['warranty_status', "TEXT NOT NULL DEFAULT 'Active'"], ['terms', "TEXT NOT NULL DEFAULT ''"], ['updated_at', 'TEXT']],
    warranty_claims: [['status', "TEXT NOT NULL DEFAULT 'Open'"], ['updated_at', 'TEXT']],
    quote_revisions: [['customer_name', "TEXT NOT NULL DEFAULT ''"], ['expires_on', "TEXT NOT NULL DEFAULT ''"], ['estimated_days', 'INTEGER NOT NULL DEFAULT 0 CHECK(estimated_days>=0)'], ['warranty_months', 'INTEGER NOT NULL DEFAULT 0 CHECK(warranty_months>=0)']],
    repair_photos: [['category', "TEXT NOT NULL DEFAULT 'Received Condition'"], ['description', "TEXT NOT NULL DEFAULT ''"], ['updated_at', 'TEXT']],
    repair_parts: [['cost_unknown', 'INTEGER NOT NULL DEFAULT 0']],
    stock_movements: [['quantity_before', 'INTEGER'], ['quantity_after', 'INTEGER']],
    purchases: [['paid_minor', 'INTEGER']]
  }
  phase('tables', () => { for (const sql of tables) run(sql, 'a CREATE TABLE') })
  phase('columns', () => { for (const [table, definitions] of Object.entries(addedColumns)) ensureColumns(table, definitions) })
  phase('money columns', () => {
    for (const [table, columns] of Object.entries(moneyColumns)) {
      const newlyAdded = ensureColumns(table, columns.map(column => [column + '_minor', 'INTEGER NOT NULL DEFAULT 0']))
      for (const minorColumn of newlyAdded) run(`UPDATE ${table} SET ${minorColumn}=CAST(ROUND(${minorColumn.slice(0, -6)}*100) AS INTEGER)`, `${table}.${minorColumn} backfill`)
      const assignments = columns.map(column => `${column}_minor=CAST(ROUND(NEW.${column}*100) AS INTEGER)`).join(',')
      run(`CREATE TRIGGER IF NOT EXISTS ${table}_minor_insert AFTER INSERT ON ${table} BEGIN UPDATE ${table} SET ${assignments} WHERE id=NEW.id; END`, `${table} insert trigger`)
      run(`CREATE TRIGGER IF NOT EXISTS ${table}_minor_update AFTER UPDATE OF ${columns.join(',')} ON ${table} BEGIN UPDATE ${table} SET ${assignments} WHERE id=NEW.id; END`, `${table} update trigger`)
    }
  })
  phase('indexes', () => {
    for (const sql of [
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_checkout ON sales(checkout_key) WHERE checkout_key IS NOT NULL',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_open ON cash_registers((1)) WHERE closed_at IS NULL',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_category_name ON product_categories(COALESCE(parent_id,0),name COLLATE NOCASE)',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_warranties_code ON warranties(warranty_code)',
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_repair_services_code ON repair_services(code COLLATE NOCASE)'
    ]) run(sql, 'an index')
  })
  persist()
  ensureAddedColumns = added
  if (added.length) console.log(`Schema ensure: added ${added.length} missing column(s) for legacy database compatibility: ${added.join(', ')}`)
}

function migrate(db, backup, existing) {
  const version = db.raw.exec('PRAGMA user_version')[0].values[0][0]
  const latest = migrations.at(-1)[0]
  const newer = version > latest
  if (newer) {
    // Database written by a newer (e.g. locally customized) build. Refusing to
    // start would leave the shop with no working app at all, so back the file
    // up first, repair NULLs, ensure the columns/tables this build needs, and
    // continue without running migrations.
    console.warn(`Database schema version ${version} is newer than this build (${latest}); opening it without migrations after a backup.`)
  }
  const pending = migrations.filter(([target]) => target > version)
  if (existing) {
    console.log(`Opening existing database (schema version ${version}, this build latest ${latest})`)
    if (pending.length) backup('before-migration')
    else if (newer) { try { backup('before-newer-version-open') } catch { /* best-effort: no migrations will touch the file */ } }
    repairNullMoney(db)
    if (!pending.length) ensureSchema(db)
  }
  if (!pending.length) return
  const rebuild = pending.some(([target]) => target === 6)
  if (rebuild) db.raw.run('PRAGMA foreign_keys = OFF')
  try {
    db.transaction(() => {
      for (const [target, sql] of pending) {
        db.raw.run(sql)
        if (target === 6) {
          seedCategories(db.raw)
          db.raw.run(`UPDATE products SET category_id=(SELECT id FROM product_categories WHERE root_key=
            CASE products.category WHEN 'Computer' THEN 'computer' WHEN 'Mobile' THEN 'mobile' ELSE 'tools' END)`)
        }
        db.raw.run(`PRAGMA user_version = ${target}`)
      }
      if (rebuild && db.raw.exec('PRAGMA foreign_key_check').length) throw new Error('Inventory migration broke a database relationship')
    })()
  } finally { if (rebuild) db.raw.run('PRAGMA foreign_keys = ON') }
  // Migrations brought the version number up to date, but a diverged/custom
  // database can still be missing pieces (or have extras with different
  // shapes) — make sure this build's columns/tables exist right away.
  if (existing) ensureSchema(db)
}

module.exports = { migrate, schemaVersion: migrations.at(-1)[0], lastEnsureAdded: () => ensureAddedColumns }
