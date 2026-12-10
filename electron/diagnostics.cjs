const catalog = {
  'No power': ['Power adapter, battery, power switch or main board', 'Does any power indicator light up? Was the device dropped or exposed to liquid?',
    'Disconnect external devices. Try a known-good compatible adapter or power cable. Check for signs of battery swelling or liquid damage before applying power.',
    'Verify adapter output against the manufacturer rating. Check standby voltage and record observations.', 'charger,battery,power supply'],
  'No display': ['Display cable, panel, memory or graphics', 'Does the device emit startup sounds? Does an external display work?',
    'Verify brightness and input selection. Test a known-good external monitor and cable. If the device supports it, run the manufacturer display self-test.',
    'Record external display and self-test results. For serviceable desktops, test installed memory one module at a time with power disconnected.', 'display,monitor,ram'],
  Overheating: ['Restricted airflow, failed fan, degraded thermal interface or high workload', 'When does it heat up? Do fans run and are vents obstructed?',
    'Inspect airflow and fan operation. Read temperatures at idle. Check for background load before attempting a short monitored load test.',
    'Compare temperatures to manufacturer limits and stop the test if temperatures rise abnormally.', 'fan,thermal paste'],
  'Charging problems': ['Adapter, connector, battery or charging circuitry', 'Is charging intermittent? Does another compatible charger work?',
    'Try a known-good manufacturer-compatible charger and cable. Inspect the port with power removed. Check battery health where available.',
    'Measure charging behavior with an appropriate tester and record voltage/current against specifications.', 'charger,charging port,battery'],
  'Slow performance': ['Low free storage, background activity, insufficient RAM or failing storage', 'When did the slowdown start? Is it limited to one application?',
    'Check resource usage and available storage. Inspect storage health. Review startup software and compare performance after a clean restart.',
    'Record CPU, memory and storage utilization during the reported workload. Check drive health before extended tests.', 'ssd,ram'],
  'Windows boot failure': ['Boot configuration, update failure or storage fault', 'What changed before the failure? What message appears?',
    'Record the error. Disconnect unnecessary peripherals. Check whether firmware detects the boot drive. Protect customer data before recovery.',
    'Run read-only drive health checks first. Use manufacturer recovery tools after assessing backup needs.', 'ssd,storage'],
  'Blue screen errors': ['Driver failure, RAM instability, storage issue or hardware fault', 'Which stop code appears? Did drivers or hardware change?',
    'Record the stop code. Compare recent changes to crash timing. Check storage health, then run memory diagnostics if hardware is stable.',
    'Review the crash log and the manufacturer hardware test results. Confirm reproduction after the suspected change is isolated.', 'ram,ssd'],
  'Battery issues': ['Battery wear, charging path or abnormal power drain', 'What runtime does the customer observe? Is the battery swollen or unusually hot?',
    'Check for swelling before charging. Compare designed capacity with reported full-charge capacity. Review power usage.',
    'Record battery health and runtime during a short, monitored test if the battery is physically sound.', 'battery,charger'],
  'Storage failures': ['Failing media, loose connector or file-system damage', 'Is the drive detected? Are there clicks, stalls or read errors?',
    'Stop nonessential writes. Assess data protection needs. Check detection and read-only drive health before running extended tests.',
    'Record health indicators and interface errors. Avoid write tests or repairs until the customer approves the data-handling plan.', 'ssd,hard drive,storage'],
  'RAM problems': ['Faulty module, incompatible pair or slot issue', 'Did the fault begin after a memory upgrade? What errors recur?',
    'Check supported memory specifications. Run the manufacturer memory test. Isolate serviceable modules and slots with power disconnected.',
    'Record each module/slot result separately and repeat the failing configuration for confirmation.', 'ram,memory'],
  'Wi-Fi connectivity problems': ['Access point, radio, driver, authentication or DHCP issue', 'Do other devices connect? Does the problem affect more than one network?',
    'Compare against a known-good network. Check radio state and signal strength. Verify IP and gateway assignment and review driver status.',
    'Test local gateway reachability and compare wired access where available. Record signal and roaming behavior.', 'wifi,router,network adapter']
}
const devices = ['Laptop', 'Desktop', 'Mobile', 'Networking', 'Software']
const faults = Object.keys(catalog)
const ruleFields = ['causes', 'questions', 'sequence', 'tests', 'keywords']

function registerDiagnostics(api) {
  const { register, one, rows, run, text, required, minor, service, audit } = api
  function diagnostic(device, fault) {
    if (!devices.includes(device) || !Object.hasOwn(catalog, fault)) throw new Error('Select a supported device and fault')
    const custom = one('SELECT content FROM diagnostic_rules WHERE device=? AND fault=?', device, fault)
    const rule = custom ? JSON.parse(custom.content) : Object.fromEntries(ruleFields.map((key, index) => [key, catalog[fault][index]]))
    const keywords = rule.keywords.split(',').map(keyword => keyword.trim()).filter(Boolean).slice(0, 8)
    const parts = keywords.length ? rows(`SELECT DISTINCT id,name,selling_price,category FROM products WHERE archived=0 AND
      (${keywords.map(() => 'name LIKE ?').join(' OR ')}) ORDER BY name LIMIT 8`, ...keywords.map(word => '%' + word + '%')) : []
    const history = rows(`SELECT job_no,device_type,reported_fault,diagnosis,status FROM repairs WHERE device_type=? AND diagnosis<>''
      AND (reported_fault LIKE ? OR diagnosis LIKE ?) ORDER BY id DESC LIMIT 5`, device, '%' + fault + '%', '%' + fault + '%')
    const configured = one("SELECT value FROM settings WHERE key IN (?, 'diagnosticLabour') ORDER BY key=? DESC LIMIT 1", 'diagnosticLabour' + device, 'diagnosticLabour' + device)
    const labour = configured && /^\d+(?:\.\d{1,2})?$/.test(configured.value) ? minor(configured.value)/100 : null
    return { ...rule, device, fault, parts, history, labour, custom: Boolean(custom) }
  }
  register('diagnostics:options', service, () => ({ devices, faults }))
  register('diagnostics:run', service, ({ device, fault }) => diagnostic(device, fault))
  register('diagnostics:save', ['owner'], ({ device, fault, rule }) => {
    diagnostic(device, fault)
    const parsed = Object.fromEntries(ruleFields.map(key => [key, key === 'keywords' ? text(rule?.[key] || '', key, 200) : required(rule?.[key], key, 1800)]))
    run(`INSERT INTO diagnostic_rules(device,fault,content) VALUES (?,?,?)
      ON CONFLICT(device,fault) DO UPDATE SET content=excluded.content`, device, fault, JSON.stringify(parsed))
    audit('Diagnostic rule edited', device + ' · ' + fault)
    return true
  })
  return { diagnostic }
}

module.exports = { registerDiagnostics, faults }
