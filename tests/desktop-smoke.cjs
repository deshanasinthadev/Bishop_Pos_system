const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const root = path.join(__dirname, '..')
const executable = process.argv[2] ? path.resolve(process.argv[2]) : require('electron')
const profile = process.argv[2] ? '--bishop-demo' : null
const screenshots = process.env.BISHOP_SCREENSHOTS
const password = 'isolated-desktop-smoke-password'
const pin = '024689'

async function waitFor(check, message, timeout = 30_000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const result = await check().catch(() => false)
    if (result) return result
    await delay(100)
  }
  throw new Error(message)
}

async function freePort() {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

async function openApp(dataDir) {
  const port = await freePort()
  const args = [...(profile ? [profile] : [root]), `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1']
  const env = { ...process.env, BISHOP_TEST_PROFILE: dataDir, BISHOP_USE_DIST: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(executable, args, {
    env
  })
  let output = ''
  child.stderr.on('data', buffer => { output += buffer })
  child.stdout.on('data', buffer => { output += buffer })
  let socket
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve))
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ id: 200000, method: 'Runtime.evaluate', params: { expression: 'window.close()', userGesture: true } }))
      }
      await Promise.race([exited, delay(3000)])
      if (child.exitCode === null && child.signalCode === null) { child.kill(); await exited }
    }
    socket?.close()
  }
  try {
    const target = await waitFor(async () => {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      return (await response.json()).find(item => item.url?.endsWith('/dist/index.html'))
    }, 'The renderer did not open')
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
    const pending = new Map()
    const exceptions = []
    let token = 0
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      if (message.error) request.reject(new Error(message.error.message))
      else request.resolve(message.result)
    })
    async function command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++token
        pending.set(id, { resolve, reject })
        socket.send(JSON.stringify({ id, method, params }))
      })
    }
    const evaluate = async expression => {
      const response = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
      if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
      return response.result.value
    }
    const click = (text, query = 'button') => evaluate(`(() => { const button = [...document.querySelectorAll(${JSON.stringify(query)})].find(el => el.textContent.trim() === ${JSON.stringify(text)}); if (!button || button.disabled) return false; button.click(); return true })()`)
    const heading = expected => waitFor(() => evaluate(`(document.querySelector('.workspace-lock[open] h1') || document.querySelector('h1'))?.textContent === ${JSON.stringify(expected)}`), 'Expected heading ' + expected)
    const capture = async name => {
      if (!screenshots) return
      await delay(190)
      await fs.mkdir(screenshots, { recursive: true })
      const { data } = await command('Page.captureScreenshot', { format: 'png' })
      await fs.writeFile(path.join(screenshots, name + '.png'), Buffer.from(data, 'base64'))
    }
    await command('Runtime.enable')
    await command('Page.enable')
    await command('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false })
    return { evaluate, click, heading, capture, command, close, exceptions }
  } catch (error) {
    await close()
    throw new Error(error.message + '\n' + output, { cause: error })
  }
}

async function enterPin(desktop, value, useKeypad) {
  for (const key of value) {
    if (useKeypad) assert.equal(await desktop.click(key, '.pin-keypad button'), true)
    else {
      await desktop.command('Input.dispatchKeyEvent', { type: 'keyDown', key, code: 'Digit' + key, windowsVirtualKeyCode: Number(key) + 48 })
      await desktop.command('Input.dispatchKeyEvent', { type: 'keyUp', key, code: 'Digit' + key, windowsVirtualKeyCode: Number(key) + 48 })
    }
  }
}

async function main() {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'bishop-desktop-smoke-'))
  let desktop
  try {
    desktop = await openApp(folder)
    await desktop.heading('Set up your business')
    await desktop.capture('01-first-launch')
    const auth = `{ name: 'Desktop QA', username: 'desktopqa', password: ${JSON.stringify(password)} }`
    await desktop.evaluate(`(() => {
      const values = ${auth}
      for (const [name, value] of Object.entries(values)) document.querySelector('input[name=' + name + ']').value = value
    })()`)
    assert.equal(await desktop.click('Create owner account'), true)
    await desktop.heading('Dashboard')
    assert.equal(await desktop.click('Sign out', '.logout-button'), true)
    await desktop.heading('Welcome back')
    await desktop.evaluate(`(() => {
      const values = ${auth}
      document.querySelector('input[name=username]').value = values.username
      document.querySelector('input[name=password]').value = values.password
      document.querySelector('input[name=remember]').click()
      document.querySelector('[aria-label="Show password"]').click()
    })()`)
    assert.equal(await desktop.evaluate('document.querySelector("input[name=password]").type'), 'text')
    assert.equal(await desktop.click('Sign in'), true)
    await desktop.heading('Dashboard')
    await waitFor(() => desktop.evaluate('Boolean(document.querySelector("dialog[open] input[name=pin]"))'), 'PIN setup did not open')
    await desktop.evaluate(`(() => {
      const select = document.querySelector('dialog[open] select')
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, '6')
      select.dispatchEvent(new Event('change', { bubbles: true }))
      document.querySelector('dialog[open] input[name=pin]').value = '${pin}'
      document.querySelector('dialog[open] input[name=confirm]').value = '024688'
    })()`)
    assert.equal(await desktop.click('Save PIN', 'dialog[open] button'), true)
    await waitFor(() => desktop.evaluate('document.querySelector("dialog[open]")?.textContent.includes("The PINs must match")'), 'PIN confirmation was not validated')
    await desktop.evaluate(`document.querySelector('dialog[open] input[name=confirm]').value = '${pin}'`)
    assert.equal(await desktop.click('Save PIN', 'dialog[open] button'), true)
    await waitFor(() => desktop.evaluate('!document.querySelector("dialog[open]")'), 'PIN setup did not finish')
    await desktop.command('Network.enable')
    await desktop.command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
    await desktop.evaluate(`(async () => {
      await window.bishop.saveProduct({ name: 'USB-C Charger', sku: 'CHARGE-1', barcode: '478000000001', category: 'Mobile',
        buyingPrice: 880, sellingPrice: 1600, quantity: 4, minQuantity: 3, warrantyMonths: 6 })
      await window.bishop.saveCustomer({ name: 'Sample Customer', phone: '0770001122' })
      await window.bishop.saveRepair({ customerId: 1, deviceType: 'Laptop', brand: 'Example', model: 'Pro 14',
        reportedFault: 'No power', status: 'Received', estimatedCost: 1800 })
      location.reload()
    })()`)
    await desktop.heading('Dashboard')
    assert.equal(await desktop.evaluate(`document.fonts.ready.then(() => document.fonts.check("14px 'Inter Variable'"))`), true)
    await waitFor(() => desktop.evaluate('Boolean(document.querySelector(".recharts-surface"))'), 'Revenue chart did not render')
    await desktop.capture('02-dashboard')
    assert.equal(await desktop.evaluate('navigator.onLine'), false)
    await desktop.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 })
    await desktop.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 })
    await waitFor(() => desktop.evaluate('Boolean(document.querySelector("dialog[open] .modal-search input"))'), 'Global search did not open')
    await desktop.command('Input.insertText', { text: '478000000001' })
    await waitFor(() => desktop.evaluate('document.querySelector(".search-results")?.textContent.includes("USB-C Charger")'), 'Global barcode search did not find the product')
    assert.equal(await desktop.evaluate('document.querySelector(".search-results button").click(); true'), true)
    await desktop.heading('Mobile Stock')

    const pageNames = ['Point of Sale','Sales History','Quotations','Customers','Computer Stock','Mobile Stock','Other Stock',
      'Purchases','Suppliers','Restock Recommendations','Repair Jobs','Smart Diagnostics','Quality Control','Warranty Management',
      'Cash Register','Expenses','Credit Payments','Financial Reports','Staff Management','Activity Logs','Backup & Restore','Settings']
    for (const page of pageNames) {
      assert.equal(await desktop.click(page, '.nav-item'), true, page)
      await desktop.heading(page)
      const overflow = await desktop.evaluate('document.documentElement.scrollWidth > window.innerWidth')
      assert.equal(overflow, false, page + ' should not overflow at 1280 px')
    }
    assert.equal(await desktop.click('Point of Sale', '.nav-item'), true)
    await waitFor(() => desktop.evaluate('Boolean(document.querySelector(".product-tile"))'), 'The POS catalog did not load')
    assert.equal(await desktop.evaluate('document.querySelector(".product-tile").click(); true'), true)
    await desktop.capture('03-point-of-sale')
    await desktop.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F8', code: 'F8', windowsVirtualKeyCode: 119 })
    await desktop.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F8', code: 'F8', windowsVirtualKeyCode: 119 })
    await waitFor(() => desktop.evaluate('document.querySelector("dialog[open] h2")?.textContent === "Confirm payment"'), 'F8 did not open checkout review')
    const paymentBefore = await desktop.evaluate('document.querySelector("dialog[open]").textContent')
    await desktop.evaluate("window.bishop.request('auth:lock')")
    await desktop.heading('Welcome back, Desktop QA')
    assert.equal(await desktop.evaluate('getComputedStyle(document.querySelector(".workspace-locked dialog")).visibility'), 'hidden')
    assert.equal(await desktop.evaluate(`window.bishop.listSales({ search: '' }).then(() => false, error => /sign in/i.test(error.message))`), true)
    await enterPin(desktop, pin, false)
    await desktop.heading('Point of Sale')
    assert.equal(await desktop.evaluate('document.querySelector("dialog[open]").textContent'), paymentBefore)
    assert.equal((await desktop.evaluate('window.bishop.listSales({ search: "" })')).length, 0)
    assert.equal(await desktop.click('Complete sale', 'dialog button'), true)
    await waitFor(() => desktop.evaluate('document.querySelector("dialog[open] h2")?.textContent?.startsWith("BTP-")'), 'Invoice did not open')
    await desktop.capture('04-invoice')
    const invoiceBefore = await desktop.evaluate('document.querySelector("dialog[open] h2").textContent')
    await desktop.evaluate("window.bishop.request('auth:lock')")
    await desktop.heading('Welcome back, Desktop QA')
    await enterPin(desktop, pin, true)
    await desktop.heading('Point of Sale')
    assert.equal(await desktop.evaluate('document.querySelector("dialog[open] h2").textContent'), invoiceBefore)
    assert.equal(await desktop.evaluate('document.querySelector("dialog [aria-label=\'Close dialog\']").click(); true'), true)
    assert.equal(await desktop.click('Repair Jobs', '.nav-item'), true)
    await waitFor(() => desktop.evaluate('Boolean(document.querySelector(".table-wrap tbody .text-button"))'), 'Repairs did not load')
    assert.equal(await desktop.click('Board', '.segmented button'), true)
    await desktop.capture('05-repair-board')
    assert.equal(await desktop.evaluate('document.querySelector(".kanban-card").click(); true'), true)
    await waitFor(() => desktop.evaluate('document.querySelector("dialog[open] h2")?.textContent?.startsWith("REP-")'), 'Repair detail did not open')
    assert.equal(await desktop.click('Quality', 'dialog button'), true)
    await desktop.capture('06-repair-quality')
    assert.equal(await desktop.evaluate('document.querySelectorAll("dialog select").length >= 10'), true)
    assert.equal(await desktop.evaluate('document.querySelector("dialog [aria-label=\'Close dialog\']").click(); true'), true)
    assert.equal(await desktop.click('Ask BISHOP'), true)
    assert.equal(await desktop.click('How much did I earn today?'), true)
    await waitFor(() => desktop.evaluate('document.querySelector(".assistant-answer").textContent.includes("1,600")'), 'Assistant response did not match posted invoice')
    await desktop.capture('07-assistant')
    assert.equal(desktop.exceptions.length, 0, desktop.exceptions.join('\n'))
    assert.ok((await fs.stat(path.join(folder, 'remembered-session.bin'))).size > 0)
    await desktop.close()

    desktop = await openApp(folder)
    await desktop.heading('Welcome back, Desktop QA')
    await desktop.capture('08-pin')
    await enterPin(desktop, pin, true)
    await desktop.heading('Dashboard')
    assert.equal(await desktop.click('Staff Management', '.nav-item'), true)
    await waitFor(() => desktop.evaluate('document.querySelector("dialog[open] h2")?.textContent === "Verify your password"'), 'Sensitive action did not request the password')
    await desktop.evaluate(`document.querySelector('dialog[open] input[name=password]').value = ${JSON.stringify(password)}`)
    assert.equal(await desktop.click('Verify password', 'dialog[open] button'), true)
    await waitFor(() => desktop.evaluate('document.querySelector("tbody")?.textContent.includes("Desktop QA")'), 'Staff Management did not reload after verification')
    assert.equal(await desktop.click('Lock Screen'), true)
    await desktop.heading('Welcome back, Desktop QA')
    assert.equal(await desktop.click('Forgot PIN?'), true)
    await desktop.heading('Unlock your workspace')
    await desktop.evaluate(`document.querySelector('.workspace-lock input[name=password]').value = ${JSON.stringify(password)}`)
    assert.equal(await desktop.click('Unlock with password'), true)
    await waitFor(() => desktop.evaluate('document.querySelector("dialog[open] h2")?.textContent === "Change PIN"'), 'Forgot PIN did not reach PIN replacement')
    assert.equal(await desktop.evaluate('document.querySelector("dialog[open] [aria-label=\'Close dialog\']").click(); true'), true)
    assert.equal((await desktop.evaluate('window.bishop.listSales({ search: "" })')).length, 1)
    assert.equal(await desktop.click('Sign out', '.logout-button'), true)
    await desktop.heading('Welcome back')
    await desktop.command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    assert.equal(await desktop.evaluate('document.documentElement.scrollWidth > window.innerWidth'), false)
    await desktop.capture('09-mobile-login')
    assert.equal(await desktop.click('Forgot Password?'), true)
    await desktop.heading('Forgot your password?')
    await desktop.capture('10-mobile-recovery')
    await desktop.close()
    desktop = await openApp(folder)
    await desktop.heading('Welcome back')
    await desktop.evaluate(`window.bishop.login(${auth}).then(() => location.reload())`)
    await desktop.heading('Dashboard')
    await desktop.close()
    desktop = await openApp(folder)
    await desktop.heading('Welcome back')
    console.log('Desktop smoke passed: 22 pages, checkout and invoice preservation, six-digit PIN enrollment, keyboard and keypad unlock, PIN recovery, password verification, mobile sign-in and logout')
  } finally {
    await desktop?.close()
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
