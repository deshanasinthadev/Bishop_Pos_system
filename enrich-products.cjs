// BISHOP POS — product price/photo enrichment tool (not part of the app, not
// shipped in the installer). Matches the shop's live products against the
// researched reference catalog in product-reference.json and (only on
// request) fills in missing selling/buying prices and product photos.
//
// BEFORE RUNNING: close BISHOP POS completely.
//
//   node enrich-products.cjs                 -> REPORT only (safe, changes nothing)
//   node enrich-products.cjs --apply         -> fill BLANK prices/photos from the catalog
//   node enrich-products.cjs --apply --force-prices   -> also overwrite non-blank prices
//   node enrich-products.cjs --apply --force-photos   -> also replace existing photos
//   node enrich-products.cjs <dbPath> ...    -> explicit database file
//
// Report mode writes product-enrichment-report.csv to
// Documents/Bishop Technologies/ and prints: matched products with current
// vs suggested prices, and the UNMATCHED products (send that list back and
// the catalog can be extended with researched prices/photos for them).
// Apply mode backs up the database file first, then updates only the fields
// above. Photos are downloaded once and stored in the same base64 format the
// app itself uses, so they show in POS tiles even offline.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const initSqlJs = require('sql.js')

const normalizeText = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()

function entryScore(entry, text) {
  const all = (entry.match?.all || []).map(normalizeText).filter(Boolean)
  const any = (entry.match?.any || []).map(normalizeText).filter(Boolean)
  if (!all.every(term => text.includes(term))) return null
  const matchedAny = any.filter(term => text.includes(term))
  if (any.length && !matchedAny.length) return null
  return [...all, ...matchedAny].reduce((sum, term) => sum + term.length, 0)
}

function bestMatch(product, catalog) {
  const text = normalizeText([product.name, product.brand, product.model, product.sku, product.barcode].filter(Boolean).join(' '))
  let best = null
  let bestKey = null
  for (const entry of catalog.entries || []) {
    const score = entryScore(entry, text)
    if (score === null) continue
    // Explicit catalog priority wins first (specific brand/model entries are
    // listed with higher priority than generic fallbacks); keyword score
    // breaks ties within the same priority.
    const key = [Number(entry.priority || 0), score]
    if (!bestKey || key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) { best = entry; bestKey = key }
  }
  return best
}

function buildReportRows(products, catalog, { forcePrices = false, forcePhotos = false } = {}) {
  return products.map(product => {
    const entry = bestMatch(product, catalog)
    const blank = value => value === null || value === undefined || value === '' || Number(value) === 0
    const selling = entry && (forcePrices || blank(product.selling_price)) ? Number(entry.sellingPrice) : null
    const buying = entry && (forcePrices || blank(product.buying_price)) ? Number(entry.buyingPrice) : null
    const wholesale = entry && blank(product.wholesale_price) && entry.sellingPrice ? Math.round(Number(entry.sellingPrice) * 0.85) : null
    const photo = Boolean(entry?.imageUrl) && (forcePhotos || blank(product.image))
    return { product, entry, selling, buying, wholesale, photo }
  })
}

function sniffMime(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return 'image/webp'
  return ''
}

function bufferToDataUrl(buffer, contentType = '') {
  const mime = sniffMime(buffer) || String(contentType).split(';')[0].trim().toLowerCase()
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('downloaded file is not a JPEG/PNG/WebP image')
  if (buffer.length > 1_800_000) throw new Error(`image too large (${buffer.length} bytes, max 1.8 MB)`)
  return `data:${mime};base64,${buffer.toString('base64')}`
}

async function downloadImage(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) BISHOP-POS-product-enrichment' },
    signal: AbortSignal.timeout(20000)
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return bufferToDataUrl(Buffer.from(await response.arrayBuffer()), response.headers.get('content-type') || '')
}

function findDatabase() {
  if (process.env.BISHOP_DB_PATH) return process.env.BISHOP_DB_PATH
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  const candidates = [
    path.join(appData, 'bishop-pos', 'bishop-pos.sqlite'),
    path.join(appData, 'BISHOP POS', 'bishop-pos.sqlite'),
    path.join(appData, 'Electron', 'bishop-pos.sqlite')
  ]
  return candidates.find(candidate => fs.existsSync(candidate)) || null
}

const csvCell = value => {
  const textValue = String(value ?? '')
  return /[",\r\n]/.test(textValue) ? '"' + textValue.replace(/"/g, '""') + '"' : textValue
}

const REPORT_HEADER = ['SKU', 'Barcode', 'Product', 'Brand', 'Model', 'Qty', 'Current Buying', 'Current Selling',
  'Suggested Buying', 'Suggested Selling', 'Reference Match', 'Photo', 'Action']

function reportCsv(rows, applied) {
  const lines = [REPORT_HEADER.map(csvCell).join(',')]
  for (const row of rows) {
    const p = row.product
    const actions = []
    if (row.selling !== null) actions.push(`selling -> ${row.selling}`)
    if (row.buying !== null) actions.push(`buying -> ${row.buying}`)
    if (row.wholesale !== null) actions.push(`wholesale -> ${row.wholesale}`)
    if (row.photo) actions.push('photo <- catalog image')
    lines.push([
      p.sku, p.barcode || '', p.name, p.brand || '', p.model || '', p.quantity ?? '',
      p.buying_price ?? '', p.selling_price ?? '',
      row.entry ? row.entry.buyingPrice : '', row.entry ? row.entry.sellingPrice : '',
      row.entry ? row.entry.label : 'NO MATCH', row.entry?.imageUrl ? 'catalog image available' : 'none',
      applied ? (actions.length ? 'APPLIED: ' + actions.join('; ') : 'unchanged') : (actions.length ? 'would ' + actions.join('; ') : 'unchanged')
    ].map(csvCell).join(','))
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n'
}

async function main() {
  const args = process.argv.slice(2)
  const apply = args.includes('--apply')
  const options = {
    forcePrices: args.includes('--force-prices'),
    forcePhotos: args.includes('--force-photos')
  }
  const file = args.find(arg => !arg.startsWith('--')) || findDatabase()
  if (!file || !fs.existsSync(file)) {
    console.error('Database file not found. Close BISHOP POS, then run:  node enrich-products.cjs  (or pass the .sqlite path)')
    process.exit(1)
  }
  const catalogPath = process.env.BISHOP_CATALOG_PATH || path.join(__dirname, 'product-reference.json')
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
  const reportPath = process.env.BISHOP_REPORT_PATH
    || path.join(os.homedir(), 'Documents', 'Bishop Technologies', 'product-enrichment-report.csv')

  console.log('Database:', file)
  console.log(`Catalog: ${catalogPath} (${(catalog.entries || []).length} reference entries, researched ${catalog.researchedOn || '?'})`)
  console.log(apply ? `Mode: APPLY (forcePrices=${options.forcePrices}, forcePhotos=${options.forcePhotos})` : 'Mode: REPORT only — nothing will be changed. Add --apply to write changes.')

  const SQL = await initSqlJs()
  const raw = new SQL.Database(fs.readFileSync(file))
  const columns = new Set(raw.exec('PRAGMA table_info(products)')[0]?.values.map(row => row[1]) ?? [])
  const wanted = ['id', 'sku', 'barcode', 'name', 'brand', 'model', 'category', 'buying_price', 'selling_price', 'wholesale_price', 'quantity', 'image']
  const selectColumns = wanted.filter(column => columns.has(column)).join(',')
  const products = raw.exec(`SELECT ${selectColumns} FROM products WHERE archived=0 ORDER BY name`)[0]?.values
    .map(row => Object.fromEntries(selectColumns.split(',').map((column, index) => [column, row[index]]))) || []
  console.log(`Products in database: ${products.length}`)

  const rows = buildReportRows(products, catalog, options)
  const matched = rows.filter(row => row.entry)
  const unmatched = rows.filter(row => !row.entry)
  const wouldChange = rows.filter(row => row.selling !== null || row.buying !== null || row.wholesale !== null || row.photo)
  console.log(`Matched to catalog: ${matched.length} | Unmatched: ${unmatched.length} | With changes: ${wouldChange.length}`)

  // Download photos before opening the write transaction.
  const photos = new Map()
  if (apply) {
    for (const row of rows.filter(item => item.photo)) {
      try {
        photos.set(row.product.id, await downloadImage(row.entry.imageUrl))
        console.log(`  photo OK: ${row.product.sku || row.product.name}`)
      } catch (error) {
        console.warn(`  photo FAILED (${row.product.sku || row.product.name}): ${error.message} — price will still apply`)
      }
    }
  }

  if (apply) {
    const backup = `${file}.before-enrich-${new Date().toISOString().replace(/[:.]/g, '-')}`
    fs.copyFileSync(file, backup)
    console.log('Database backup saved:', backup)
    const nowIso = new Date().toISOString()
    raw.run('BEGIN IMMEDIATE')
    try {
      const stmt = raw.prepare(`UPDATE products SET ${[
        'selling_price=?', 'buying_price=?', 'wholesale_price=?', 'image=?', 'updated_at=?',
        ...(columns.has('selling_price_minor') ? ['selling_price_minor=?'] : []),
        ...(columns.has('buying_price_minor') ? ['buying_price_minor=?'] : []),
        ...(columns.has('wholesale_price_minor') ? ['wholesale_price_minor=?'] : [])
      ].join(',')} WHERE id=?`)
      for (const row of rows) {
        const p = row.product
        const changed = row.selling !== null || row.buying !== null || row.wholesale !== null || photos.has(p.id)
        if (!changed) continue
        const params = [
          row.selling !== null ? row.selling : p.selling_price ?? 0,
          row.buying !== null ? row.buying : p.buying_price ?? 0,
          row.wholesale !== null ? row.wholesale : p.wholesale_price ?? 0,
          photos.get(p.id) || p.image || '',
          nowIso,
          ...(columns.has('selling_price_minor') ? [Math.round((row.selling !== null ? row.selling : Number(p.selling_price || 0)) * 100)] : []),
          ...(columns.has('buying_price_minor') ? [Math.round((row.buying !== null ? row.buying : Number(p.buying_price || 0)) * 100)] : []),
          ...(columns.has('wholesale_price_minor') ? [Math.round((row.wholesale !== null ? row.wholesale : Number(p.wholesale_price || 0)) * 100)] : []),
          p.id
        ]
        stmt.bind(params); stmt.step(); stmt.reset()
      }
      stmt.free()
      raw.run('COMMIT')
    } catch (error) {
      raw.run('ROLLBACK')
      throw error
    }
    const bytes = Buffer.from(raw.export())
    const temporary = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`
    try {
      fs.writeFileSync(temporary, bytes, { flag: 'wx' })
      fs.renameSync(temporary, file)
    } finally { fs.rmSync(temporary, { force: true }) }
  }
  raw.close()

  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  fs.writeFileSync(reportPath, reportCsv(rows, apply), 'utf8')
  console.log('Report written:', reportPath)
  if (unmatched.length) {
    console.log(`\nUNMATCHED products (${unmatched.length}) — send this list back so their prices/photos can be researched:`)
    for (const row of unmatched) console.log(`  - ${row.product.sku || '(no SKU)'} | ${row.product.name}${row.product.brand ? ' | ' + row.product.brand : ''}${row.product.model ? ' | ' + row.product.model : ''} | selling now: ${row.product.selling_price ?? 0}`)
  }
  console.log(apply
    ? `\n✅ APPLIED — ${wouldChange.length} product(s) updated. Restart BISHOP POS to see the new prices/photos.`
    : `\n✅ Report only — nothing changed. Review the CSV, then run with --apply to fill the blanks.`)
}

if (require.main === module) {
  main().catch(error => { console.error('FAILED:', error.message); process.exit(1) })
}

module.exports = { normalizeText, entryScore, bestMatch, buildReportRows, bufferToDataUrl, sniffMime, REPORT_HEADER }
