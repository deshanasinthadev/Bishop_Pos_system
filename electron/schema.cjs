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
    CREATE TABLE software_clients (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
      organization TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE software_projects (
      id INTEGER PRIMARY KEY, project_no TEXT NOT NULL UNIQUE, client_id INTEGER NOT NULL REFERENCES software_clients(id),
      title TEXT NOT NULL, requirements TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('Quoted','Awaiting Approval','Approved','In Progress','On Hold','Changes Requested','Completed','Deployed','Maintenance','Rejected','Cancelled')),
      assigned_to TEXT NOT NULL DEFAULT '', start_on TEXT NOT NULL DEFAULT '', due_on TEXT NOT NULL DEFAULT '',
      quotation_minor INTEGER NOT NULL DEFAULT 0 CHECK(quotation_minor>=0), deposit_minor INTEGER NOT NULL DEFAULT 0 CHECK(deposit_minor>=0),
      progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100), version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE software_milestones (
      id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES software_projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Planned' CHECK(status IN ('Planned','In Progress','Done')),
      due_on TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0, completed_at TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE software_tasks (
      id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES software_projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL, assigned_to TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Todo' CHECK(status IN ('Todo','In Progress','Blocked','Done')),
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low','Normal','High','Urgent')),
      due_on TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE software_invoices (
      id INTEGER PRIMARY KEY, invoice_no TEXT NOT NULL UNIQUE, project_id INTEGER NOT NULL REFERENCES software_projects(id),
      total_minor INTEGER NOT NULL CHECK(total_minor>0), description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE TABLE software_payments (
      id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES software_projects(id), invoice_id INTEGER REFERENCES software_invoices(id),
      amount_minor INTEGER NOT NULL CHECK(amount_minor>0), kind TEXT NOT NULL DEFAULT 'Partial' CHECK(kind IN ('Deposit','Partial','Final')),
      method TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE TABLE software_approvals (
      id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES software_projects(id), decision TEXT NOT NULL
        CHECK(decision IN ('Approved','Changes Requested','Rejected')), note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE website_outbox (
      id INTEGER PRIMARY KEY, event_id TEXT NOT NULL UNIQUE, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
      entity_version INTEGER NOT NULL, event_type TEXT NOT NULL, payload TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sent','retry','dead')),
      attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT NOT NULL DEFAULT '', last_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, sent_at TEXT, UNIQUE(entity_type,entity_id,entity_version,event_type)
    );
    CREATE INDEX idx_software_project_status ON software_projects(status,updated_at);
    CREATE INDEX idx_software_tasks_project ON software_tasks(project_id,status,due_on);
    CREATE INDEX idx_software_payments_project ON software_payments(project_id,created_at);
    CREATE INDEX idx_website_outbox_pending ON website_outbox(state,next_attempt_at,id);
  `]
]

function migrate(db, backup, existing) {
  const version = db.raw.exec('PRAGMA user_version')[0].values[0][0]
  if (version > migrations.at(-1)[0]) throw new Error('This database was created by a newer version of BISHOP POS')
  const pending = migrations.filter(([target]) => target > version)
  if (!pending.length) return
  if (existing) backup('before-migration')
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
}

module.exports = { migrate, schemaVersion: migrations.at(-1)[0] }
