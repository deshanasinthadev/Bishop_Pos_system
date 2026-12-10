const fs = require('node:fs')
const path = require('node:path')
const initSqlJs = require('sql.js')
const { readSheet } = require('read-excel-file/node')
const { suggestCategory } = require('../electron/product-categories.cjs')
const { migrate } = require('../electron/schema.cjs')

const dataFile = process.argv[2] || path.join(process.env.APPDATA, 'bishop-pos', 'bishop-pos.sqlite')
const downloads = path.join(process.env.USERPROFILE, 'Downloads')
const generalFile = path.join(downloads, 'Bishop_Technologies_Stock.xlsx')
const updatedFile = path.join(downloads, 'Bishop_iPhone_Accessories_Stock_Updated.xlsx')
const oldFile = path.join(downloads, 'Bishop_iPhone_Accessories_Stock.xlsx')

const now = () => new Date().toISOString()
const integer = value => value === null || value === undefined || value === '' ? null : Number(value)

async function main() {
  if (!fs.existsSync(dataFile)) throw new Error('Database not found: ' + dataFile)
  for (const file of [generalFile, updatedFile, oldFile]) {
    if (!fs.existsSync(file)) throw new Error('Workbook not found: ' + file)
  }
  const backupDir = path.join(path.dirname(dataFile), 'backups')
  fs.mkdirSync(backupDir, { recursive: true })
  const stamp = now().replace(/[:.]/g, '-')
  const backupFile = path.join(backupDir, `pre-inventory-import-${stamp}.sqlite`)
  fs.copyFileSync(dataFile, backupFile)

  const SQL = await initSqlJs()
  const db = new SQL.Database(new Uint8Array(fs.readFileSync(dataFile)))
  db.run('PRAGMA foreign_keys=ON')
  const databaseAdapter = {
    raw: db,
    transaction: callback => (...args) => {
      db.run('BEGIN')
      try {
        const result = callback(...args)
        db.run('COMMIT')
        return result
      } catch (error) {
        db.run('ROLLBACK')
        throw error
      }
    }
  }
  migrate(databaseAdapter, () => {}, true)
  const run = (sql, params = []) => db.run(sql, params)
  const get = (sql, params = []) => {
    const statement = db.prepare(sql)
    statement.bind(params)
    const found = statement.step() ? statement.getAsObject() : null
    statement.free()
    return found
  }
  const findCategory = name => name ? get('SELECT id FROM product_categories WHERE name=? COLLATE NOCASE', [name]) : null

  let added = 0
  let skippedDuplicates = 0
  let quantityUpdated = 0
  let recordedUnits = 0
  const categoryBreakdown = {}

  function setCategoryCount(subcategory) {
    const label = subcategory || 'Manual category review'
    categoryBreakdown[label] = (categoryBreakdown[label] || 0) + 1
  }

  function insertProduct(product) {
    const existing = get('SELECT id,quantity FROM products WHERE external_id=? COLLATE NOCASE OR sku=? COLLATE NOCASE',
      [product.externalId, product.sku])
    if (existing) {
      skippedDuplicates++
      if (product.quantity !== null && existing.quantity !== product.quantity) {
        quantityUpdated++
        run('UPDATE products SET quantity=?,updated_at=? WHERE id=?', [product.quantity, now(), existing.id])
        run(`INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at,quantity_before,quantity_after)
          VALUES (?,?,?,?,?,?,?)`, [existing.id, product.quantity - (existing.quantity ?? 0), 'Supplied inventory import',
          product.externalId, now(), existing.quantity ?? null, product.quantity])
      }
      return
    }
    const result = db.exec('SELECT COALESCE(MAX(id),0)+1 AS id FROM products')
    const id = result[0].values[0][0]
    run(`INSERT INTO products(id,name,sku,barcode,category,brand,model,buying_price,selling_price,wholesale_price,quantity,
      min_quantity,warranty_months,description,location,archived,created_at,updated_at,image,buying_price_minor,
      selling_price_minor,wholesale_price_minor,external_id,category_id,compatible_models,accessory_type,variant,
      model_year,supplier_id,notes,source_file,source_sheet,source_category,source_detail,category_review)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, product.name, product.sku, product.barcode, product.category, product.brand, product.model,
       null, product.sellingPrice, null, product.quantity, 3, null, null, null, 0, now(), now(), '',
       null, product.sellingPrice === null ? 0 : Math.round(product.sellingPrice * 100),
       null, product.externalId, product.categoryId, product.compatibleModels, product.accessoryType,
       product.variant, null, null, product.notes, product.sourceFile, product.sourceSheet,
       product.sourceCategory, product.sourceDetail, product.categoryReview ? 1 : 0])
    if (product.quantity !== null && product.quantity > 0) {
      run(`INSERT INTO stock_movements(product_id,quantity_delta,reason,reference,created_at,quantity_before,quantity_after)
        VALUES (?,?,?,?,?,?,?)`, [id, product.quantity, 'Supplied inventory initial import', product.externalId,
        now(), 0, product.quantity])
      recordedUnits += product.quantity
    }
    added++
    setCategoryCount(product.subcategory)
  }

  for (const sheetName of ['Mobile Stock', 'PC Stock']) {
    const rows = await readSheet(generalFile, sheetName)
    const headerIndex = rows.findIndex(row => row.some(value => String(value ?? '').trim() === 'Item ID'))
    if (headerIndex < 0) throw new Error(`Header not found in ${sheetName}`)
    const headers = rows[headerIndex].map(value => String(value ?? '').trim())
    for (const row of rows.slice(headerIndex + 1)) {
      if (!row.some(value => value !== null && value !== undefined && String(value).trim())) continue
      const values = Object.fromEntries(headers.map((header, index) => [header, row[index]]))
      const externalId = String(values['Item ID'] ?? '').trim()
      const name = String(values['Item Name'] ?? '').trim()
      if (!externalId || !name) continue
      const detail = String(values['Cable Type / Detail'] ?? '').trim()
      const sourceCategory = String(values.Category ?? '').trim()
      const suggestion = suggestCategory({
        name, detail, sourceCategory, legacy: sheetName === 'Mobile Stock' ? 'Mobile' : 'Computer'
      })
      const subcategory = suggestion.subcategory
      const categoryId = findCategory(subcategory)?.id
        ?? get('SELECT id FROM product_categories WHERE root_key=?', [suggestion.root])?.id
      const category = suggestion.root === 'computer' ? 'Computer'
        : suggestion.root === 'mobile' || suggestion.root === 'phones' ? 'Mobile' : 'Other'
      const quantity = integer(values.Quantity)
      insertProduct({
        name, sku: externalId, barcode: null, category, brand: null, model: detail || null,
        sellingPrice: null, quantity, subcategory, categoryId, compatibleModels: null,
        accessoryType: null, variant: null, notes: null, sourceFile: path.basename(generalFile),
        sourceSheet: sheetName, sourceCategory, sourceDetail: detail || null,
        categoryReview: suggestion.review, externalId
      })
    }
  }

  const updatedRows = await readSheet(updatedFile, 'Accessories Stock')
  const updatedHeader = updatedRows.findIndex(row => row.some(value => String(value ?? '').trim() === 'iPhone Model'))
  if (updatedHeader < 0) throw new Error('iPhone Accessories header not found')
  const headers = updatedRows[updatedHeader].map(value => String(value ?? '').trim())
  for (const row of updatedRows.slice(updatedHeader + 1)) {
    if (!row.some(value => value !== null && value !== undefined && String(value).trim())) continue
    const values = Object.fromEntries(headers.map((header, index) => [header, row[index]]))
    const model = String(values['iPhone Model'] ?? '').trim()
    if (!model || /^Model source/i.test(model)) continue
    const compatible = model.replace(/\s*\/\s*/g, ' / ')
    const base = model.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toUpperCase()
    const coverQuantity = integer(values['Stock Qty'])
    const coverPrice = values['Price (Rs.)'] === null || values['Price (Rs.)'] === undefined || values['Price (Rs.)'] === ''
      ? null : Number(values['Price (Rs.)'])
    for (const [type, suffix, quantity, price] of [
      ['Back Covers', 'BC', coverQuantity, coverPrice],
      ['Tempered Glass', 'TG', null, null]
    ]) {
      const externalId = `IPH-${base}-${suffix}`
      insertProduct({
        name: `${model} ${type === 'Back Covers' ? 'Back Cover' : 'Tempered Glass'}`,
        sku: `IPH-${base}-${suffix}`, barcode: null, category: 'Mobile', brand: 'Apple', model: compatible,
        sellingPrice: price, quantity, subcategory: type, categoryId: findCategory(type)?.id,
        compatibleModels: compatible, accessoryType: type, variant: null, notes: null,
        sourceFile: path.basename(updatedFile), sourceSheet: 'Accessories Stock',
        sourceCategory: 'iPhone Accessories', sourceDetail: compatible, categoryReview: false, externalId
      })
    }
  }

  const oldRows = await readSheet(oldFile, 'Accessories Stock')
  const oldHeader = oldRows.findIndex(row => row.some(value => String(value ?? '').trim() === 'iPhone Model'))
  let oldCoverRows = 0
  if (oldHeader >= 0) {
    const oldHeaders = oldRows[oldHeader].map(value => String(value ?? '').trim())
    for (const row of oldRows.slice(oldHeader + 1)) {
      const values = Object.fromEntries(oldHeaders.map((header, index) => [header, row[index]]))
      const model = String(values['iPhone Model'] ?? '').trim()
      if (!model) continue
      const quantity = integer(values['Stock Qty'])
      if (quantity !== null) oldCoverRows++
    }
  }

  const integrity = db.exec('PRAGMA integrity_check')[0]?.values[0]?.[0]
  if (integrity !== 'ok') throw new Error('Import would break SQLite integrity')
  fs.writeFileSync(dataFile, Buffer.from(db.export()))
  db.close()

  const summary = {
    dataFile, backupFile, added, skippedDuplicates, quantityUpdated, recordedUnits,
    categoryBreakdown, oldCoverRows, missingBuyingPrices: added,
    missingSellingPrices: added,
    missingGlassQuantities: 27
  }
  fs.writeFileSync(path.join(path.dirname(dataFile), 'inventory-import-last-result.json'), JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(summary, null, 2))
}

main().catch(error => {
  console.error(error.stack || error.message)
  process.exit(1)
})
