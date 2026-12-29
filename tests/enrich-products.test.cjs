const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')
const initSqlJs = require('sql.js')
const catalog = require('../product-reference.json')
const { bestMatch, buildReportRows, bufferToDataUrl } = require('../enrich-products.cjs')

test('catalog matcher picks the most specific researched entry', () => {
  const byName = (name, extra = {}) => bestMatch({ name, brand: '', model: '', sku: '', barcode: '', ...extra }, catalog)?.id
  assert.equal(byName('VenDens Power Bank 10000mAh VD-PB041'), 'vendens-pb-10000')
  assert.equal(byName('Ven Dens 20000mAh Power Bank'), 'vendens-pb-20000')
  assert.equal(byName('Aspor A323 Power Bank'), 'aspor-a323')
  assert.equal(byName('LDNIO LC641C Type-C Cable 65W'), 'ldnio-65w-cable')
  assert.equal(byName('M10 TWS Wireless Earbuds'), 'm10-tws')
  assert.equal(byName('Matte Tempered Glass iPhone 13'), 'tempered-glass-premium')
  assert.equal(byName('Tempered Glass Samsung A14'), 'tempered-glass-generic')
  assert.equal(byName('Some Gantry 10000mAh Power Bank'), 'powerbank-10000-generic')
  assert.equal(byName('Logitech M170 Wireless Mouse'), 'logitech-m170')
  assert.equal(byName('Meetion R545 Wireless Mouse'), 'wireless-mouse-generic')
  assert.equal(byName('SanDisk Cruzer Glide 64GB USB 3.0 Pendrive'), 'pendrive-64gb')
  assert.equal(byName('T900 Pro Max Smart Watch'), 'smartwatch-clone')
  assert.equal(byName('Dual USB Car Charger 2.4A'), 'car-charger-generic')
  assert.equal(byName('Mystery Thingamajig 3000'), undefined)
})

test('report rows only fill blanks unless forced', () => {
  const products = [
    { id: 1, sku: 'VD1', name: 'VenDens Power Bank 10000mAh', buying_price: 0, selling_price: 0, wholesale_price: 0, image: '' },
    { id: 2, sku: 'A323', name: 'Aspor A323 Power Bank', buying_price: null, selling_price: 9999, wholesale_price: 0, image: 'data:image/png;base64,xx' }
  ]
  const [fresh, priced] = buildReportRows(products, catalog)
  assert.equal(fresh.selling, 2900)
  assert.equal(fresh.buying, 1900)
  assert.equal(priced.selling, null) // existing price kept
  assert.equal(priced.buying, 1700) // blank buying filled
  const forced = buildReportRows(products, catalog, { forcePrices: true })
  assert.equal(forced[1].selling, 2490)
})

test('photo data-url validation mirrors the app rules', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
  assert.match(bufferToDataUrl(jpeg), /^data:image\/jpeg;base64,/)
  assert.throws(() => bufferToDataUrl(Buffer.from('not an image')), /not a JPEG/)
  assert.throws(() => bufferToDataUrl(Buffer.alloc(1_800_001, 0xff), 'image/jpeg'), /too large|not a JPEG/)
})

test('standalone script reports, then applies fills on a fabricated database', async () => {
  const SQL = await initSqlJs()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bishop-enrich-'))
  const file = path.join(dir, 'bishop-pos.sqlite')
  const seed = new SQL.Database()
  seed.run(`CREATE TABLE products (id INTEGER PRIMARY KEY, sku TEXT, barcode TEXT, name TEXT, brand TEXT DEFAULT '', model TEXT DEFAULT '',
    category TEXT DEFAULT 'Mobile', buying_price REAL, selling_price REAL, wholesale_price REAL, quantity INTEGER DEFAULT 0,
    image TEXT DEFAULT '', archived INTEGER DEFAULT 0, updated_at TEXT DEFAULT '',
    buying_price_minor INTEGER, selling_price_minor INTEGER, wholesale_price_minor INTEGER);
    INSERT INTO products(id,sku,name,brand,model,buying_price,selling_price,wholesale_price,quantity) VALUES
      (1,'VD1','VenDens Power Bank 10000mAh','VenDens','VD-PB041',0,0,0,5),
      (2,'A323','Aspor A323 Power Bank','Aspor','A323',NULL,9999,0,3),
      (3,'ZZ1','Mystery Thingamajig 3000','Acme','ZZ',100,200,0,1)`)
  fs.writeFileSync(file, Buffer.from(seed.export()))
  seed.close()
  const reportPath = path.join(dir, 'report.csv')
  const env = { ...process.env, BISHOP_DB_PATH: file, BISHOP_REPORT_PATH: reportPath }
  const script = path.join(__dirname, '..', 'enrich-products.cjs')

  const reportOut = execFileSync(process.execPath, [script], { encoding: 'utf8', env })
  assert.match(reportOut, /Matched to catalog: 2/)
  assert.match(reportOut, /UNMATCHED products \(1\)/)
  const reportCsv = fs.readFileSync(reportPath, 'utf8')
  assert.match(reportCsv, /VD1.*2900/s)

  const applyOut = execFileSync(process.execPath, [script, '--apply'], { encoding: 'utf8', env })
  assert.match(applyOut, /APPLIED/)
  assert.ok(fs.readdirSync(dir).some(name => name.includes('.before-enrich-')))

  const check = new SQL.Database(fs.readFileSync(file))
  const rows = check.exec('SELECT sku,buying_price,selling_price,selling_price_minor FROM products ORDER BY id')[0].values
  assert.deepEqual(rows[0], ['VD1', 1900, 2900, 290000])
  assert.equal(rows[1][1], 1700) // buying filled
  assert.equal(rows[1][2], 9999) // existing selling price preserved without --force-prices
  assert.equal(rows[2][2], 200) // unmatched product untouched
  check.close()
})
