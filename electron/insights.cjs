const { registerDiagnostics } = require('./diagnostics.cjs')

const money = amount => 'Rs. ' + amount.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const utc = day => new Date(Date.parse(day + 'T00:00:00+05:30')).toISOString()
const shift = (day, offset) => new Date(Date.parse(day + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10)
const cents = column => column + '_minor'

function registerInsights(api) {
  const { register, one, rows, run, tx, minor, integer, now, text, required, localDay, checkedDate, addDays, warrantyStatusSql, warrantyRows,
    manage, staff, sales, service, getUser, canManage, audit, repairList, paymentMethod } = api
  const { diagnostic } = registerDiagnostics(api)
  const canSell = () => sales.includes(getUser().role)
  const canRepair = () => service.includes(getUser().role)
  const total = (sql, ...params) => one(sql, ...params).amount ?? 0
  const availability = "p.quantity-COALESCE((SELECT SUM(quantity) FROM repair_parts WHERE product_id=p.id AND state='Reserved'),0)"

  function financial(from, to) {
    const dates = [utc(checkedDate(from, 'start date')), utc(shift(checkedDate(to, 'end date'), 1))]
    if (from > to) throw new Error('End date must be on or after the start date')
    const selling = one(`SELECT COALESCE(SUM(${cents('total')}),0) invoiced,COALESCE(SUM(${cents('discount')}),0) discounts,COUNT(*) invoices
      FROM sales WHERE created_at>=? AND created_at<? AND status='completed'`, ...dates)
    const cost = total(`SELECT SUM(i.quantity*${cents('i.unit_cost')}) amount FROM sale_items i JOIN sales s ON s.id=i.sale_id
      WHERE s.created_at>=? AND s.created_at<? AND s.status='completed'`, ...dates)
    const returns = one(`SELECT COALESCE(SUM(r.amount_minor),0) amount,COALESCE(SUM(r.restocked*r.quantity*${cents('i.unit_cost')}),0) cost
      FROM sale_returns r JOIN sale_items i ON i.id=r.sale_item_id WHERE r.created_at>=? AND r.created_at<?`, ...dates)
    const repairs = total(`SELECT SUM(${cents('final_cost')}) amount FROM repairs WHERE recognized_at>=? AND recognized_at<?`, ...dates)
    const parts = total(`SELECT SUM(p.quantity*p.cost_minor) amount FROM repair_parts p JOIN repairs r ON r.id=p.repair_id
      WHERE p.state='Consumed' AND r.recognized_at>=? AND r.recognized_at<?`, ...dates)
    const expenses = total(`SELECT SUM(${cents('amount')}) amount FROM expenses WHERE created_at>=? AND created_at<?`, ...dates)
    const incoming = receipts(dates)
    const purchases = total('SELECT SUM(amount_minor) amount FROM supplier_payments WHERE created_at>=? AND created_at<?', ...dates)
    const productIncome = selling.invoiced - returns.amount
    const revenue = productIncome + repairs
    const itemCost = cost - returns.cost + parts
    const gross = revenue - itemCost
    return { revenue: revenue/100, productIncome: productIncome/100, repairIncome: repairs/100, cost: itemCost/100,
      repairProfit: (repairs-parts)/100, expenses: expenses/100, grossProfit: gross/100, operatingProfit: (gross-expenses)/100,
      discounts: selling.discounts/100, invoices: selling.invoices, collected: incoming/100, cashFlow: (incoming-expenses-purchases)/100 }
  }

  function dailySeries(from, to) {
    const count = Math.min(31, Math.max(7, Math.round((Date.parse(to) - Date.parse(from))/86400000) + 1))
    const days = [utc(shift(to, 1-count)), utc(shift(to, 1))]
    const grouped = rows(`SELECT date(instant,'+5 hours','+30 minutes') day,SUM(revenue) revenue,SUM(expenses) expenses
      FROM (
        SELECT created_at instant,total_minor revenue,0 expenses FROM sales WHERE status='completed' AND created_at>=? AND created_at<?
        UNION ALL SELECT created_at,-amount_minor,0 FROM sale_returns WHERE created_at>=? AND created_at<?
        UNION ALL SELECT recognized_at,final_cost_minor,0 FROM repairs WHERE recognized_at>=? AND recognized_at<?
        UNION ALL SELECT created_at,0,amount_minor FROM expenses WHERE created_at>=? AND created_at<?
      ) GROUP BY day`, ...days, ...days, ...days, ...days)
    const byDate = new Map(grouped.map(row => [row.day, row]))
    return Array.from({ length: count }, (_, index) => {
      const day = shift(to, index+1-count)
      const values = byDate.get(day)
      return { day, revenue: (values?.revenue ?? 0)/100, expenses: canManage() ? (values?.expenses ?? 0)/100 : null }
    })
  }
  function receipts(dates, cash = false) {
    const method = cash ? " AND method='Cash'" : ''
    return total(`SELECT SUM(${cents('amount')}) amount FROM payments WHERE created_at>=? AND created_at<?${method}`, ...dates)
      - total(`SELECT SUM(refund_minor) amount FROM sale_returns WHERE created_at>=? AND created_at<?${method}`, ...dates)
      + total(`SELECT SUM(CASE WHEN kind='Refund' THEN -amount_minor ELSE amount_minor END) amount FROM repair_payments
        WHERE created_at>=? AND created_at<?${method}`, ...dates)
  }
  const saleBalance = `(${cents('s.total')}-${cents('s.paid')}-COALESCE((SELECT SUM(r.amount_minor-r.refund_minor)
    FROM sale_returns r JOIN sale_items i ON i.id=r.sale_item_id WHERE i.sale_id=s.id),0))`
  const repairBalance = `(${cents('r.final_cost')}-COALESCE((SELECT SUM(CASE WHEN kind='Refund' THEN -amount_minor ELSE amount_minor END)
    FROM repair_payments p WHERE p.repair_id=r.id),0))`
  function outstanding() {
    return rows(`SELECT s.id,s.invoice_no,s.total,s.paid,${saleBalance}/100.0 balance,s.created_at,c.name customer,c.phone,'Sale' kind
      FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.status='completed' AND ${saleBalance}>0
      UNION ALL
      SELECT r.id,r.job_no,r.final_cost,(CAST(ROUND(r.final_cost*100) AS INTEGER)-${repairBalance})/100.0,${repairBalance}/100.0,
      r.created_at,c.name,c.phone,'Repair' FROM repairs r LEFT JOIN customers c ON c.id=r.customer_id
      WHERE r.recognized_at IS NOT NULL AND ${repairBalance}>0 ORDER BY 6 DESC`)
  }
  function topProducts(from, to, slow = false) {
    return rows(`SELECT p.id,p.name,COALESCE(SUM(CASE WHEN s.id IS NULL THEN 0 ELSE i.quantity-
      COALESCE((SELECT SUM(quantity) FROM sale_returns WHERE sale_item_id=i.id AND created_at<?),0) END),0) units
      FROM products p LEFT JOIN sale_items i ON i.product_id=p.id LEFT JOIN sales s ON s.id=i.sale_id
        AND s.created_at>=? AND s.created_at<? AND s.status='completed'
      WHERE p.archived=0 GROUP BY p.id HAVING ${slow ? 'p.quantity>0' : 'units>0'}
      ORDER BY units ${slow ? 'ASC' : 'DESC'},p.name LIMIT 8`, utc(shift(to, 1)), utc(from), utc(shift(to, 1)))
  }
  function lowStock() {
    return rows(`SELECT p.id,p.name,p.sku,p.category,${availability} quantity,p.min_quantity FROM products p
      WHERE p.archived=0 AND (${availability}<p.min_quantity OR ${availability}=0) ORDER BY quantity,p.name`)
  }
  function warrantySummary() {
    const today = localDay()
    const soon = addDays(today, 30)
    const counts = one(`WITH classified AS (SELECT (${warrantyStatusSql('w')}) status,w.ends_on FROM warranties w)
      SELECT COUNT(*) total,SUM(status='Active') active,SUM(status='Active' AND ends_on BETWEEN ? AND ?) expiringSoon,
        SUM(status='Expired') expired,SUM(status='Under Service') underService,SUM(status='Warranty Claim') claims,
        SUM(status='No Warranty') noWarranty FROM classified`, today, soon)
    return { counts: { total: Number(counts.total || 0), active: Number(counts.active || 0),
        expiringSoon: Number(counts.expiringSoon || 0), expired: Number(counts.expired || 0),
        underService: Number(counts.underService || 0), claims: Number(counts.claims || 0),
        noWarranty: Number(counts.noWarranty || 0) },
      expiring: warrantyRows('w.ends_on BETWEEN ? AND ?', [today, soon], 'w.ends_on ASC,w.id DESC', 6),
      recentClaims: rows(`SELECT cl.id,cl.status,cl.notes,cl.created_at,w.warranty_code,w.description,c.name customer,r.job_no
        FROM warranty_claims cl JOIN warranties w ON w.id=cl.warranty_id LEFT JOIN customers c ON c.id=w.customer_id
        LEFT JOIN repairs r ON r.id=cl.repair_id ORDER BY cl.id DESC LIMIT 6`) }
  }
  function summary(from = localDay(), to = from) {
    const currentDay = localDay()
    const day = canSell() ? financial(currentDay, currentDay) : null
    const period = canSell() ? financial(from, to) : null
    const monthly = canSell() ? financial(currentDay.slice(0, 7) + '-01', currentDay) : null
    const series = canSell() ? dailySeries(from, to) : []
    const low = lowStock()
    const repairs = canRepair() ? one(`SELECT COUNT(CASE WHEN status NOT IN ('Delivered','Cancelled','Unrepairable') THEN 1 END) active,
      COUNT(CASE WHEN status IN ('Repair Completed','Ready for Collection') THEN 1 END) completed FROM repairs`) : { active: null, completed: null }
    const owing = canManage() ? outstanding() : []
    const warrantyInfo = warrantySummary()
    return { revenue: period?.revenue ?? null, todayRevenue: day?.revenue ?? null, monthlyRevenue: monthly?.revenue ?? null,
      paid: period?.collected ?? null, transactions: period?.invoices ?? null, expenses: canManage() ? day.expenses : null,
      grossProfit: canManage() ? day.grossProfit : null, operatingProfit: canManage() ? day.operatingProfit : null, ...repairs,
      products: total('SELECT COUNT(*) amount FROM products WHERE archived=0'),
      stock_value: canManage() ? total(`SELECT SUM(quantity*${cents('buying_price')}) amount FROM products WHERE archived=0`)/100 : null,
      low_stock: low.filter(item => item.quantity > 0).length, out_of_stock: low.filter(item => item.quantity === 0).length,
      pending: canManage() ? owing.reduce((sum, row) => sum + minor(row.balance), 0)/100 : null,
      low: low.slice(0, 8), owing: owing.slice(0, 6), series,
      recent: canSell() ? rows(`SELECT s.id,s.invoice_no,s.total,s.paid,s.payment_method,s.created_at,c.name customer
        FROM sales s LEFT JOIN customers c ON c.id=s.customer_id ORDER BY s.id DESC LIMIT 6`) : [],
      recentRepairs: canRepair() ? repairList().slice(0, 6) : [],
      ready: canRepair() ? repairList('Ready for Collection').slice(0, 6) : [],
      repairStatuses: canRepair() ? rows('SELECT status,COUNT(*) count FROM repairs GROUP BY status ORDER BY count DESC') : [],
      bestSellers: canSell() ? topProducts(from, to) : [],
      warranties: warrantyInfo.counts, expiringWarranties: warrantyInfo.expiring,
      recentWarrantyClaims: warrantyInfo.recentClaims }
  }
  register('dashboard:summary', staff, ({ from, to }) => summary(from, to))
  function report(from, to) {
    return { ...financial(from, to), outstanding: outstanding().reduce((sum, row) => sum + minor(row.balance), 0)/100,
      supplierBalance: total(`SELECT SUM(${cents('total')}-paid_minor) amount FROM purchases WHERE paid_minor IS NOT NULL`)/100,
      stockValue: total(`SELECT SUM(quantity*${cents('buying_price')}) amount FROM products WHERE archived=0`)/100 }
  }
  register('reports:summary', manage, ({ from, to }) => report(from, to))
  register('credits:list', manage, () => outstanding())
  register('credits:receive', manage, ({ saleId, method, amount }) => tx(() => {
    const sale = one(`SELECT s.invoice_no,s.paid,${saleBalance} balance FROM sales s WHERE s.id=? AND s.status='completed'`, integer(saleId, 'sale ID'))
    const payment = minor(amount)
    if (!sale || !payment) throw new Error('Enter a valid invoice payment')
    if (payment > sale.balance) throw new Error('Payment exceeds the outstanding balance')
    run('UPDATE sales SET paid=? WHERE id=?', (minor(sale.paid)+payment)/100, saleId)
    run('INSERT INTO payments(sale_id,method,amount,created_at) VALUES (?,?,?,?)', saleId, paymentMethod(method), payment/100, now())
    audit('Credit payment received', sale.invoice_no + ' · ' + money(payment/100))
    return (sale.balance-payment)/100
  }))

  function restock(budget) {
    const ceiling = minor(budget, 'budget')
    let remaining = ceiling
    const from = utc(shift(localDay(), -30))
    const stock = rows(`SELECT p.id,p.name,p.sku,p.buying_price,p.selling_price,p.min_quantity,${availability} quantity,
      COALESCE((SELECT SUM(i.quantity) FROM sale_items i JOIN sales s ON s.id=i.sale_id
        WHERE i.product_id=p.id AND s.created_at>=? AND s.status='completed'),0) demand
      FROM products p WHERE p.archived=0`, from).map(product => {
      const target = Math.max(product.min_quantity, Math.ceil(product.demand/4))
      const margin = product.buying_price > 0 ? (product.selling_price-product.buying_price)/product.buying_price : 0
      return { ...product, need: Math.max(0, target-product.quantity), score: (product.quantity === 0 ? 1000 : 0) + Math.min(100, product.demand)*3 + Math.max(-1, Math.min(1, margin))*10 }
    }).filter(product => product.need > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    const missing = stock.filter(product => !product.buying_price).map(product => product.name)
    const recommendations = []
    for (const item of stock) {
      if (!item.buying_price) continue
      const unit = minor(item.buying_price)
      if (!unit) continue
      const quantity = Math.min(item.need, Math.floor(remaining/unit))
      if (quantity <= 0) continue
      remaining -= unit*quantity
      recommendations.push({ id: item.id, name: item.name, sku: item.sku, quantity: item.quantity, recommend: quantity,
        cost: unit*quantity/100, unitCost: unit/100, priority: item.quantity === 0 ? 'Urgent' : item.quantity < item.min_quantity ? 'High' : 'Routine' })
    }
    return { recommendations, missing, budget: ceiling/100, remaining: remaining/100, spent: (ceiling-remaining)/100 }
  }
  register('restock:recommend', manage, ({ budget }) => restock(budget))

  register('search:global', staff, ({ query }) => {
    const value = text(query, 'search', 100)
    if (value.length < 2) return []
    const term = '%' + value + '%'
    const results = rows(`SELECT id,name title,sku detail,category,'Product' kind FROM products WHERE archived=0
      AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?) ORDER BY name LIMIT 7`, term, term, term)
    results.push(...rows("SELECT id,name title,phone detail,'Customer' kind FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name LIMIT 7", term, term))
    if (canSell()) results.push(...rows(`SELECT s.id,s.invoice_no title,COALESCE(c.name,'Walk-in') detail,'Invoice' kind
      FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.invoice_no LIKE ? OR c.name LIKE ? OR c.phone LIKE ? ORDER BY s.id DESC LIMIT 7`, term, term, term))
    if (canRepair()) results.push(...rows(`SELECT r.id,r.job_no title,r.device_type || ' · ' || r.status detail,'Repair' kind
      FROM repairs r LEFT JOIN customers c ON c.id=r.customer_id
      WHERE r.job_no LIKE ? OR r.serial_number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? ORDER BY r.id DESC LIMIT 7`, term, term, term, term))
    return results
  })

  function cashState() {
    const open = one('SELECT * FROM cash_registers WHERE closed_at IS NULL')
    if (open) {
      const dates = [open.opened_at, new Date(Date.now() + 1).toISOString()]
      const spent = total(`SELECT SUM(${cents('amount')}) amount FROM expenses WHERE payment_method='Cash' AND created_at>=? AND created_at<?`, ...dates)
      const suppliers = total("SELECT SUM(amount_minor) amount FROM supplier_payments WHERE method='Cash' AND created_at>=? AND created_at<?", ...dates)
      open.expected_minor = open.opening_minor + receipts(dates, true) - spent - suppliers
    }
    return { open: open ?? null, history: rows('SELECT * FROM cash_registers WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 60') }
  }
  register('cash:state', sales, cashState)
  register('cash:open', sales, ({ amount }) => tx(() => {
    if (cashState().open) throw new Error('A cash register is already open')
    run('INSERT INTO cash_registers(opened_by,opening_minor,opened_at) VALUES (?,?,?)', getUser().id, minor(amount), now())
    audit('Cash register opened', 'Opening float · ' + money(Number(amount)))
    return cashState()
  }))
  register('cash:close', sales, ({ amount }) => tx(() => {
    const open = cashState().open
    if (!open) throw new Error('Open a cash register first')
    run('UPDATE cash_registers SET counted_minor=?,expected_minor=?,closed_at=? WHERE id=?', minor(amount), open.expected_minor, now(), open.id)
    audit('Cash register closed', 'Counted · ' + money(Number(amount)))
    return cashState()
  }))
  register('purchases:payment', manage, ({ id, amount, method }) => tx(() => {
    const purchase = one('SELECT * FROM purchases WHERE id=?', integer(id, 'purchase ID'))
    const payment = minor(amount)
    if (!purchase || purchase.paid_minor === null || !payment || payment > minor(purchase.total)-purchase.paid_minor) {
      throw new Error('Payment exceeds the tracked supplier balance')
    }
    run('INSERT INTO supplier_payments(purchase_id,amount_minor,method,created_at) VALUES (?,?,?,?)', id, payment, paymentMethod(method), now())
    run('UPDATE purchases SET paid_minor=paid_minor+? WHERE id=?', payment, id)
    audit('Supplier payment recorded', purchase.reference + ' · ' + money(payment/100))
    return true
  }))

  register('assistant:ask', staff, ({ question }) => {
    const original = required(question, 'a question', 350)
    const q = original.toLowerCase()
    const today = localDay()
    const month = today.slice(0, 7) + '-01'
    const denied = 'Your role does not have access to that information.'
    const formatProducts = list => list.map(item => item.name + ' · ' + item.units + ' sold').join('\n') || 'No matching product sales.'
    if (/restock|low.stock|purchasing/.test(q)) {
      if (!canManage()) return denied
      const value = q.match(/(?:rs\.?\s*|lkr\s*|budget\s*|within\s*)([\d,]+(?:\.\d{1,2})?)/)
      if (!value) return lowStock().slice(0, 12).map(item => item.name + ' · ' + item.quantity + ' available, minimum ' + item.min_quantity).join('\n') || 'All active products are at or above their stock thresholds.'
      const result = restock(value[1].replaceAll(',', ''))
      return result.recommendations.map(item => item.name + ' × ' + item.recommend + ' · ' + money(item.cost)).concat('Remaining budget ' + money(result.remaining)).join('\n')
    }
    if (/outstanding|pending payment|owe|unpaid/.test(q)) {
      if (!canManage()) return denied
      return outstanding().slice(0, 12).map(item => (item.customer || 'Unassigned customer') + ' · ' + item.invoice_no + ' · ' + money(item.balance)).join('\n') || 'There are no outstanding invoices or completed repair balances.'
    }
    if (/slow.moving|selling fastest|best.sell|popular product/.test(q)) {
      if (!canSell()) return denied
      return formatProducts(topProducts(shift(today, -29), today, /slow/.test(q)))
    }
    const rule = /no power|no display|overheating|charging problems|slow performance|windows boot failure|blue screen errors|battery issues|storage failures|ram problems|wi-fi connectivity problems/i.exec(original)
    if (rule) {
      if (!canRepair()) return denied
      const options = require('./diagnostics.cjs').faults
      const fault = options.find(value => value.toLowerCase() === rule[0].toLowerCase())
      const device = /desktop/.test(q) ? 'Desktop' : /mobile|phone/.test(q) ? 'Mobile' : /network/.test(q) ? 'Networking' : /software/.test(q) ? 'Software' : 'Laptop'
      const result = diagnostic(device, fault)
      return 'Suggested checks for ' + device + ' · ' + fault + '\n' + result.sequence + '\n' + result.tests
    }
    if (/repair|collect/.test(q)) {
      if (!canRepair()) return denied
      const job = original.match(/[a-z]+-[a-z\d]+(?:-[a-z\d]+)?/i)?.[0]
      const type = q.match(/laptop|desktop|mobile|networking|software/)?.[0] || ''
      const collect = /collect|completed/.test(q)
      const filtered = repairList(job || type).filter(item => job || (collect
        ? ['Repair Completed','Ready for Collection'].includes(item.status)
        : !['Delivered','Cancelled','Unrepairable'].includes(item.status)))
      return filtered.length ? filtered.length + ' matching repair jobs\n' + filtered.slice(0, 10).map(item => item.job_no + ' · ' + item.device_type + ' · ' + item.status).join('\n') : 'No matching repairs.'
    }
    if (/customer/.test(q)) {
      const name = original.match(/(?:for|customer)\s+(.+)/i)?.[1]?.replace(/[?]/g, '').trim()
      if (!name) return 'Enter a customer name or phone number, for example “Customer history for 0771234567”.'
      const search = '%' + name + '%'
      const customers = rows('SELECT id,name,phone FROM customers WHERE name LIKE ? OR phone LIKE ? LIMIT 8', search, search)
      return customers.map(customer => {
        const repairCount = canRepair() ? total('SELECT COUNT(*) amount FROM repairs WHERE customer_id=?', customer.id) + ' repair jobs' : ''
        const saleCount = canSell() ? total('SELECT COUNT(*) amount FROM sales WHERE customer_id=?', customer.id) + ' invoices' : ''
        return [customer.name, customer.phone, saleCount, repairCount].filter(Boolean).join(' · ')
      }).join('\n') || 'No matching customers.'
    }
    if (/sales|revenue|earn|profit|expense|performance/.test(q)) {
      if (!canSell() || (/profit|expense|performance/.test(q) && !canManage())) return denied
      const result = financial(/month/.test(q) ? month : today, today)
      const income = ['Revenue ' + money(result.revenue), result.invoices + ' sales invoices', 'Receipts ' + money(result.collected)]
      if (canManage()) income.push('Gross profit ' + money(result.grossProfit), 'Expenses ' + money(result.expenses), 'Operating profit ' + money(result.operatingProfit))
      return (/month/.test(q) ? 'This month through ' : 'Today · ') + today + '\n' + income.join('\n')
    }
    return 'Ask about sales, monthly profit, outstanding payments, stock, repair jobs, customer history, or a known diagnostic fault.'
  })
  return { financial, report, restock }
}

module.exports = { registerInsights }

