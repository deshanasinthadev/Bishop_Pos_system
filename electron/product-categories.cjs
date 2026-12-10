const catalog = [
  ['computer', 'Computer & Laptop', 'Computer', ['Keyboards','Gaming Keyboards','Mouse','Gaming Mouse','Mouse Pads','SSD','HDD','External Storage','USB Flash Drives','RAM','Laptop Chargers','Laptop Bags','Laptop Stands','Cooling Pads','USB Hubs','Bluetooth Adapters','Wi-Fi Adapters','USB Sound Adapters','HDMI Cables','DVI Cables','VGA Cables','Power Cables','Display Adapters','Connectors','Monitor Mounts','Other Computer Accessories']],
  ['mobile', 'Mobile Accessories', 'Mobile', ['Power Adapters','Fast Chargers','USB to Lightning Cables','USB to Type-C Cables','USB to Micro USB Cables','Type-C to Lightning Cables','Type-C to Type-C Cables','Earphones','Handsfree','AirPods','AirPods Cases','Power Banks','Car Chargers','Phone Holders','Bike Holders','OTG Adapters','Gaming Finger Sleeves','Cable Protectors','Back Covers','Tempered Glass','Mobile Batteries','Other Mobile Accessories']],
  ['phones', 'Mobile Phones', 'Mobile', ['Apple','Samsung','Nokia','Other Brands']],
  ['parts', 'Spare Parts & Components', 'Other', ['Laptop Displays','Mobile Displays','Laptop Batteries','Mobile Batteries','Motherboards','Processors','RAM','Power Supplies','Charging Ports','Other Spare Parts']],
  ['tools', 'Tools & Other Accessories', 'Other', ['Repair Tools','Cleaning Equipment','Blowers','Networking Equipment','CCTV Equipment','Other Accessories']]
]
const buckets = Object.fromEntries(catalog.map(([key,, bucket]) => [key,bucket]))
const oldRoots = { Computer: 'computer', Mobile: 'mobile', Other: 'tools' }

function seedCategories(raw) {
  for (const [key, name, , children] of catalog) {
    raw.run('INSERT INTO product_categories(name,root_key) VALUES (?,?)', [name,key])
    const id = raw.exec('SELECT last_insert_rowid()')[0].values[0][0]
    for (const child of children) raw.run('INSERT INTO product_categories(name,parent_id) VALUES (?,?)',[child,id])
  }
}

const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()

const computer = [
  [/gaming keyboard/, 'Gaming Keyboards'], [/\bkeyboard\b/, 'Keyboards'],
  [/mouse pad/, 'Mouse Pads'], [/gaming mouse/, 'Gaming Mouse'], [/\bmouse\b/, 'Mouse'],
  [/kingston pen|flash drive|pen drive/, 'USB Flash Drives'], [/wd elements|external (hard drive|storage)/,'External Storage'],
  [/\bssd\b|\blecar ns100\b|\bnvme\b/, 'SSD'], [/\bhdd\b|internal hard drive/,'HDD'],
  [/\bram\b/, 'RAM'], [/laptop charger/, 'Laptop Chargers'], [/laptop bag/,'Laptop Bags'],
  [/laptop stand/,'Laptop Stands'], [/cooling pad/,'Cooling Pads'], [/usb (?:3 0 )?hub/, 'USB Hubs'],
  [/bluetooth|\bbt 5 1\b/,'Bluetooth Adapters'], [/wi fi adapter/,'Wi-Fi Adapters'], [/usb sound adapter/,'USB Sound Adapters'],
  [/hdmi to|type c to hdmi|vga to|dvi to/, 'Display Adapters'], [/hdmi cable/, 'HDMI Cables'], [/dvi cable/,'DVI Cables'],
  [/vga cable/,'VGA Cables'], [/power cable/, 'Power Cables'], [/wall mount|monitor mount/,'Monitor Mounts'], [/connector/, 'Connectors']
]
const mobile = [
  [/\bairpods case\b/, 'AirPods Cases'], [/\bairpods\b/, 'AirPods'], [/handsfree/, 'Handsfree'], [/earphones|earbuds/,'Earphones'],
  [/\btempered glass\b/,'Tempered Glass'], [/back cover|phone case/,'Back Covers'], [/battery/,'Mobile Batteries'],
  [/power bank/, 'Power Banks'], [/car charger/, 'Car Chargers'], [/riding bracket|bike holder/, 'Bike Holders'],
  [/phone holder/, 'Phone Holders'], [/\botg\b/, 'OTG Adapters'], [/finger sleeve/, 'Gaming Finger Sleeves'],
  [/cable protector/,'Cable Protectors'], [/power adapter/, 'Power Adapters'], [/\bcharger\b/, 'Fast Chargers'],
  [/type c to lightning|usb c to lightning/,'Type-C to Lightning Cables'],
  [/type c to type c|usb c to usb c/,'Type-C to Type-C Cables'],
  [/(?:usb(?: a)? to lightning|lightning to usb(?: a)?)(?! c)/, 'USB to Lightning Cables'],
  [/usb (?:a )?to micro usb|micro usb to usb(?: a)?/, 'USB to Micro USB Cables'],
  [/usb (?:a )?to type c|type c to usb cable|usb a to usb c/, 'USB to Type-C Cables']
]
const parts = [
  [/laptop (?:display|screen)/,'Laptop Displays'], [/(?:phone|mobile) (?:display|screen)/,'Mobile Displays'],
  [/laptop battery/,'Laptop Batteries'], [/(?:phone|mobile) battery/,'Mobile Batteries'], [/motherboard/,'Motherboards'],
  [/\bprocessor\b|\bcpu\b/,'Processors'], [/\bram\b/,'RAM'], [/power supply/,'Power Supplies'], [/charging port/,'Charging Ports']
]
const tools = [[/repair tool|screwdriver/, 'Repair Tools'], [/cleaning/, 'Cleaning Equipment'], [/blower/, 'Blowers'],
  [/router|networking/, 'Networking Equipment'], [/cctv/, 'CCTV Equipment']]

function suggestCategory(product) {
  const label = normalize(product.name)
  const value = [label, normalize(product.model), normalize(product.detail)].join(' ')
  const scope = product.root || oldRoots[product.legacy]
  const source = normalize(product.sourceCategory)
  const result = (root, subcategory, review = false) => ({ root, subcategory, review })
  if (['3g power','vendens vdbt 031'].includes(label)) return result('mobile', null, true)
  if (source === 'phones' || /(?:nokia|samsung|apple) mobile phone/.test(value) || scope === 'phones') {
    const matched = ['Apple','Samsung','Nokia'].find(name => value.includes(normalize(name)) || normalize(product.brand) === normalize(name))
    return result('phones', matched || 'Other Brands', !matched)
  }
  const scopes = scope ? [scope] : ['parts','tools','computer','mobile']
  const rules = { computer, mobile, parts, tools }
  for (const root of scopes) {
    const match = rules[root]?.find(([pattern]) => pattern.test(value))
    if (match) return result(root, match[1])
  }
  if (scope === 'mobile' && source === 'chargers') return result('mobile', 'Power Adapters', true)
  return result(scope || 'tools', null, true)
}

const categoryTree = `WITH RECURSIVE tree(id,parent_id,name,root_key,path,archived) AS (
  SELECT id,parent_id,name,root_key,name,archived FROM product_categories WHERE parent_id IS NULL
  UNION ALL SELECT c.id,c.parent_id,c.name,t.root_key,t.path || ' / ' || c.name,c.archived
  FROM product_categories c JOIN tree t ON c.parent_id=t.id
)`

module.exports = { catalog, buckets, oldRoots, seedCategories, categoryTree, suggestCategory, normalize }
