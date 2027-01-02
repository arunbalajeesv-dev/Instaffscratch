// Runs real bookings through the app's own calc and price functions and checks the totals exactly.
//   npm install      (once, for jsdom)
//   npm run build:prices && npm test
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
const pricesJs = fs.readFileSync(path.join(root, 'app/prices.js'), 'utf8');

// The page is loaded as a customer would load it. withPrices = false imitates a missing app/prices.js.
function loadApp(withPrices, tweak) {
  const dom = new JSDOM(html, {
    url: 'https://example.test/app/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.localStorage.setItem('instaff.verified', '9876543210');   // skip the sign-in screen
      w.fetch = async () => ({ ok: false });
      if (withPrices) { w.eval(pricesJs); if (tweak) tweak(w.INSTAFF_PRICES); }
    }
  });
  const w = dom.window;
  return { w, byId: w.eval('byId'), SERVICES: w.eval('SERVICES') };
}

// Each case sets only the answers the booking needs; everything else stays at the service's own default.
const CASES = [
  ['Toilet, 2 WC, 2 urinals, 2 basins, 1 mirror (base 99 + 60 + 40 + 30 + 10)', 239, 'toilet_cleaning',
    st => { Object.assign(st.qty, { wc_qty: 2, urinal_qty: 2, wash_basin_qty: 2, mirror_qty: 1, countertop_qty: 0 }); }],
  ['Restaurant Ready, medium, 2 fans, 250 sqft carpet, 500 sqft outdoor (300 + 30 + 120 + 100)', 550, 'opening_closing',
    st => { st.pkg = 'pkg_medium'; Object.assign(st.qty, { fan_qty: 2, carpet_sqft: 250, outdoor_sqft: 500 }); }],
  ['Store, SC03, 10 deep racks, 250 sqft wall, 7 fixtures (460 + 500 + 90 + 90)', 1140, 'store_cleaning',
    st => { st.size = 'SC03'; Object.assign(st.qty, { deep_rack_bays: 10, wall_area_sqft: 250, fixture_count: 7 }); }],
  ['Counter Support, 1 fixer, 2 hours + 1 extra hour (300 + 100)', 400, 'pos_support',
    st => { st.dur = 'dur_2'; st.extra = 1; st.people = 1; }],
  ['Waiter Service, 1 fixer, 4 hours', 500, 'guest_assistance_server',
    st => { st.dur = 'dur_4'; st.extra = 0; st.people = 1; }],
  ['Stock Counting, warehouse, 501 to 1,000 units, 11 to 25 SKUs', 385, 'stock_counting',
    st => { st.stock_type = 'warehouse'; st.quantity_band = 'q3'; st.sku_band = 's2'; }],
  ['Packing + Tagging, 251 to 500 units, 6 to 10 SKUs, mixed stock', 469, 'packing_tagging_scanning',
    st => { st.task = 'packing_tagging'; st.qty_band = 'medium'; st.sku_band = 'sku_6_10'; st.stock_condition = 'mixed'; }],
  ['Loading & Unloading together, 40 medium cartons + 10 large furniture, stairs to floor 2, 100 ft (1600 x 1.75 x 1.10 x 1.5 + base 180)', 4800, 'loading_unloading',
    st => { Object.assign(st, { service_type: 'loading_unloading', ground_floor: false, service_lift: false, floor_number: 2, extraFt: 2,
      lines: [{ size: 'medium', qty: 40, types: ['carton_box'], crate: '', furn: '' },
              { size: 'large', qty: 10, types: ['furniture_equipment'], crate: '', furn: 'sofas' }] }); }]
];

let failed = 0;
const fmt = n => (n === null ? 'on call' : String(n));
function check(label, got, want) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(96)} expected ${fmt(want).padStart(7)}   got ${fmt(got).padStart(7)}`);
}

const { w, byId, SERVICES } = loadApp(true);
function price(id, set) {
  const svc = byId(id), st = svc.init();
  set(st);
  const r = svc.calc(st);
  return { svc, st, r, p: w.priceFor(svc, st, r) };
}

console.log('--- Bookings through the real calc and price functions');
CASES.forEach(([label, want, id, set]) => check(label, price(id, set).p, want));

console.log('\n--- Safety rules');
// Anything the customer chose that has no price makes the whole booking "on call", never a partial figure.
{
  const t = loadApp(true, P => { delete P.services.toilet_cleaning.items.urinal_qty; });
  const svc = t.byId('toilet_cleaning'), st = svc.init();
  CASES[0][3](st);
  check('Toilet with the urinal price removed shows "on call", not a partial total', t.w.priceFor(svc, st, svc.calc(st)), null);
  const st2 = svc.init(); Object.assign(st2.qty, { wc_qty: 2, urinal_qty: 0, wash_basin_qty: 0, mirror_qty: 0 });
  check('Same file, but no urinals chosen, still prices (99 + 2 x 30)', t.w.priceFor(svc, st2, svc.calc(st2)), 159);
}
// A missing app/prices.js: every service shows "on call".
{
  const t = loadApp(false);
  const all = t.SERVICES.every(s => { const st = s.init(); return t.w.priceFor(s, st, s.calc(st)) === null; });
  check(`Without app/prices.js all ${t.SERVICES.length} services show "on call"`, all, true);
}
// Anything that goes to a call (care) has no price.
{
  const { p } = price('toilet_cleaning', st => { Object.assign(st.qty, { wc_qty: 100, urinal_qty: 100, wash_basin_qty: 100, mirror_qty: 100, countertop_qty: 50 }); });
  check('A booking that needs a call (more than 4 hours of work for toilets) has no price', p, null);
}
// live = N hides a service, Y or blank shows it.
{
  const t = loadApp(true, P => { P.services.pos_support.settings.live = 'N'; P.services.stock_counting.settings.live = ''; });
  const live = t.w.eval('serviceLive');
  check('live = N hides the service', live('pos_support'), false);
  check('live = blank shows the service', live('stock_counting'), true);
  check('live = Y shows the service', live('toilet_cleaning'), true);
}
// Every service in the file has a price rule, and the settings were read as described.
{
  const ids = Object.keys(w.INSTAFF_PRICES.services).sort().join(',');
  const app = SERVICES.map(s => s.id).sort().join(',');
  check('The price file and the app list the same 16 services', ids === app, true);
  const A = w.INSTAFF_PRICES.all.settings;
  check('tax_included is Y (no GST added)', A.tax_included, 'Y');
  check('show_price_as is Fixed (label "Price")', w.eval('priceLabel')(), 'Price');
}

console.log('\n--- Launch offer: 25% off every booking');
{
  const t = loadApp(true);
  const svc = t.byId('toilet_cleaning'), st = svc.init();
  CASES[0][3](st);
  const quote = () => t.w.eval('quoteFor')(svc, st, svc.calc(st));
  check('Launch offer: price 359, pays 179', `${quote().list}/${quote().pay}/${quote().off}`, '239/179/true');
  t.w.eval("bookings.push({status:'ok'})");
  check('2nd booking also gets the offer', `${quote().list}/${quote().pay}/${quote().off}`, '239/179/true');
  t.w.eval("bookings.push({status:'ok'}); bookings.push({status:'ok'})");
  check('Every later booking gets it too', quote().pay, 179);
}

console.log('\n--- Toilet pilot rates: minimums and the 240-minute limit');
{
  const t = loadApp(true);
  const svc = t.byId('toilet_cleaning');
  const run = qty => { const st = svc.init(); st.qty = Object.assign({ wc_qty: 0, urinal_qty: 0, wash_basin_qty: 0, mirror_qty: 0, countertop_qty: 0 }, qty); const r = svc.calc(st); return { r, p: t.w.priceFor(svc, st, r), q: t.w.eval('quoteFor')(svc, st, r) }; };
  let x = run({ wc_qty: 1 });
  check('1 WC alone: 99 + 30 = 129, no minimum price', x.p, 129);
  check('1 WC alone: 16 minutes is raised to 20', x.r.onsite, 20);
  check('The launch offer comes off the plain price (129 -> 97)', x.q.pay, 97);
  x = run({ wc_qty: 2, urinal_qty: 2, wash_basin_qty: 2, mirror_qty: 1 });
  check('The example is 36 minutes of work, rounded to 40 on site', `${x.r.workload}/${x.r.onsite}/${x.r.pros}`, '36/40/1');
  x = run({ wc_qty: 38 });
  check('38 WCs = 238 minutes: still one fixer', `${x.r.workload}/${x.r.pros}/${x.r.care || false}`, '238/1/false');
  x = run({ wc_qty: 39 });
  check('39 WCs = 244 minutes: over 240 goes to a call, no price', `${!!x.r.care}/${x.p}`, 'true/null');
  check('...and the reason says it is more than 4 hours', /4 hours/.test(x.r.reason), true);
}

console.log('\n--- Restaurant Housekeeping: duration only, price pending');
{
  const t = loadApp(true);
  const svc = t.byId('service_time_cleaning');
  const run = (dur, tweakP) => { const T = tweakP ? loadApp(true, tweakP) : t; const sv = T.byId('service_time_cleaning'), st = sv.init(); st.dur = dur; const r = sv.calc(st); return { r, p: T.w.priceFor(sv, st, r), q: T.w.eval('quoteFor')(sv, st, r) }; };
  check('The service is named Restaurant Housekeeping', svc.name, 'Restaurant Housekeeping');
  check('Its first screen is the duration cards only (one step)', svc.steps.length, 1);
  let x = run('dur_120');
  check('120 min: 120 minutes on site, 1 professional', `${x.r.onsite}/${x.r.pros}`, '120/1');
  check('120 min is priced at 350', x.p, 350);
  x = run('dur_240');
  check('240 min is the longest online booking: 240 on site, 1 professional', `${x.r.onsite}/${x.r.pros}/${x.r.care || false}`, '240/1/false');
  check('240 min has no price yet, so it is on call', x.p, null);
  x = run('dur_over');
  check('More than 4 hours goes to a call', `${!!x.r.care}/${x.p}`, 'true/null');
  x = run('dur_90', P => { P.services.service_time_cleaning.items.dur_90 = 400; });
  check('With a price filled in (400) it prices and the Launch offer takes 25% off', `${x.p}/${x.q.pay}`, '400/300');
}

console.log('\n--- Kitchen Cleaning, Equipment Cleaning and Equipment Deep Cleaning');
{
  const t = loadApp(true);
  const mk = (id, set, tweak) => { const T = tweak ? loadApp(true, tweak) : t; const sv = T.byId(id), st = sv.init(); set(st); const r = sv.calc(st);
    return { sv, st, r, T, p: T.w.priceFor(sv, st, r), q: T.w.eval('quoteFor')(sv, st, r) }; };
  // Equipment Cleaning
  let x = mk('equipment_cleaning', st => { st.qty.oven = 2; st.qty.mixer = 1; });
  check('Equipment Cleaning: 2 ovens + 1 mixer = 140 base + 120 + 35', x.p, 295);
  check('...and 15 + 30 + 5 = 50 minutes', `${x.r.workload}/${x.r.onsite}/${x.r.pros}`, '50/50/1');
  check('...Launch offer pays 25% off (221)', x.q.pay, 221);
  check('Equipment Cleaning needs at least one unit', x.sv.valid(x.sv.init()), false);
  x = mk('equipment_cleaning', st => { st.qty.fridge_3door = 20; });
  check('Equipment Cleaning above 240 minutes goes to a call', `${!!x.r.care}/${x.p}`, 'true/null');
  // Kitchen Cleaning: base price pending
  x = mk('kitchen_equipment_cleaning', st => { st.size = 'medium'; st.qty.oven = 2; });
  check('Kitchen Cleaning, medium + 2 ovens: base 300 + 80 = 380', x.p, 380);
  check('...time is the base 120 (90 + 30 for wall tiles) + 2 ovens 30 = 150', `${x.r.workload}/${x.r.onsite}`, '150/150');
  check('...Launch offer pays 25% off (285)', x.q.pay, 285);
  check('The four base prices: 234 / 300 / 390 / 445', ['small', 'medium', 'large', 'xl'].map(z => mk('kitchen_equipment_cleaning', st => { st.size = z; }).p).join('/'), '234/300/390/445');
  check('The four base times include the wall tiles: 85 / 120 / 145 / 200', ['small', 'medium', 'large', 'xl'].map(z => mk('kitchen_equipment_cleaning', st => { st.size = z; }).r.workload).join('/'), '85/120/145/200');
  const y = mk('kitchen_equipment_cleaning', st => { st.size = 'medium'; });
  x = mk('kitchen_equipment_cleaning', st => { st.size = 'medium'; Object.assign(st.qty, { oven: 2, mixer: 1 }); });
  check('2 ovens + a mixer add 95 and 35 minutes to a Kitchen Cleaning booking', `${x.p - y.p}/${x.r.workload - y.r.workload}`, '95/35');
  x = mk('kitchen_equipment_cleaning', st => { st.size = 'xl'; Object.assign(st.qty, { oven: 10, mixer: 10 }); });
  check('Kitchen Cleaning has no 240-minute limit: a long job books online with one fixer', `${x.r.workload > 240}/${!!x.r.care}/${x.r.pros}`, 'true/false/1');
  x = mk('kitchen_equipment_cleaning', st => { st.size = 'over'; });
  check('Kitchen above 1,500 sq ft goes to a call', `${!!x.r.care}/${x.p}`, 'true/null');
  const gasOf = (id, set) => { const sv = t.byId(id), st = sv.init(); set(st); const d = sv.disclaimerFor(st); return d ? 'gas:' + d.title : 'none'; };
  const GA = 'gas:Gas and safety';
  check('Kitchen Cleaning with no equipment: no gas confirmation', gasOf('kitchen_equipment_cleaning', st => {}), 'none');
  check('Kitchen Cleaning with only a fridge and a dishwasher: no gas confirmation', gasOf('kitchen_equipment_cleaning', st => { st.qty.fridge_2door = 1; st.qty.dishwasher = 1; }), 'none');
  check('Kitchen Cleaning with an oven: gas confirmation asked', gasOf('kitchen_equipment_cleaning', st => { st.qty.oven = 1; }), GA);
  check('Equipment Cleaning with a mixer and a microwave: no gas confirmation', gasOf('equipment_cleaning', st => { st.qty.mixer = 1; st.qty.microwave = 1; }), 'none');
  check('Equipment Cleaning with a deep fryer: gas confirmation asked', gasOf('equipment_cleaning', st => { st.qty.deep_fryer = 1; }), GA);
  check('Equipment Cleaning with a gas range, burner, griddle or tandoor: asked', ['gas_range', 'burner', 'griddle', 'tandoor'].every(k => gasOf('equipment_cleaning', st => { st.qty[k] = 1; }) === GA), true);
  // Equipment Deep Cleaning: a quote
  const dc = t.byId('equipment_deep_cleaning');
  const dcNeeds = s => t.w.eval('dcNeedsGas')(s);
  const st = dc.init();
  check('Deep Cleaning: a fridge with a quantity is valid, with nothing to tick', dc.valid(st), true);
  st.cat = 'oven_group'; dc.calc(st);
  check('An oven group needs at least one unit', dc.valid(st), false);
  st.rows[0].qty = 1; check('...valid with an oven, and still nothing to tick', dc.valid(st), true);
  check('...the gas notice applies to an oven and not to a refrigerator', `${dcNeeds(st)}/${(st.cat = 'refrigerator', dcNeeds(st))}`, 'true/false');
  st.cat = 'freezer'; dc.calc(st); st.other.push({ name: 'Deep fryer', qty: 1 });
  check('...a typed Deep fryer brings the gas notice in', dcNeeds(st), true);
  st.other.length = 0;
  st.cat = 'dishwasher'; check('A dishwasher needs its machine type typed', dc.valid(st), false);
  st.rows[0].text = 'under-counter'; check('...valid once the type is typed', dc.valid(st), true);
  st.other.push({ name: 'Deep fryer', qty: 1 }); 
  const lines = dc.rows(st, {}).map(([k, v]) => k + ': ' + v).join(' | ');
  check('Its list holds the machine and the other item', /Dishwasher: 1 \(under-counter\)/.test(lines) && /Other: Deep fryer: 1/.test(lines), true);
  check('The price is never shown (no price rule)', t.w.priceFor(dc, st, dc.calc(st)), null);
}

console.log('\n--- Restaurant Ready Cleaning: add-ons and the ready-by time');
{
  const t = loadApp(true);
  const sv = t.byId('opening_closing');
  check('The service is named Restaurant Ready Cleaning', sv.name, 'Restaurant Ready Cleaning');
  check('It has five add-ons (stain removal is gone)', t.w.eval('OC_ADDONS').map(a => a.id).join(','), 'fan_qty,sofa_qty,carpet_sqft,outdoor_sqft,glass_section_qty');
  const run = (pkg, qty) => { const st = sv.init(); st.pkg = pkg; Object.assign(st.qty, qty || {}); const r = sv.calc(st); return { r, p: t.w.priceFor(sv, st, r) }; };
  check('Seating packages: 60/90/120/150 minutes for 234/300/390/455', ['pkg_small', 'pkg_medium', 'pkg_large', 'pkg_xl'].map(k => { const x = run(k); return `${x.r.onsite}/${x.p}`; }).join(' '), '60/234 90/300 120/390 150/455');
  check('Above 100 seats goes to a call', `${!!run('pkg_over').r.care}/${run('pkg_over').p}`, 'true/null');
  let x = run('pkg_xl', { fan_qty: 2 });
  check('170 minutes: one fixer', `${!!x.r.care}/${x.r.pros}`, 'false/1');
  x = run('pkg_xl', { carpet_sqft: 500 });
  check('150 + 75 = 225 minutes: still one fixer', `${!!x.r.care}/${x.r.pros}/${x.r.onsite}`, 'false/1/225');
  x = run('pkg_xl', { carpet_sqft: 500, outdoor_sqft: 1500, fan_qty: 20 });
  check('No time limit: 150 + 75 + 90 + 200 = 515 minutes still books online with one fixer', `${!!x.r.care}/${x.r.pros}`, 'false/1');
  check('The booking shows "1 fixer booked", without a time', t.w.eval('(function(){ svc = byId("opening_closing"); return teamText({pros:1}); })()'), '1 fixer booked');
  check('Ready by is gone from the app', /Ready by|readyBy|readyOk/.test(t.w.document.documentElement.innerHTML), false);
}

console.log('\n--- Dishwashing: duration, add-ons, 240-minute limit');
{
  const t = loadApp(true);
  const sv = t.byId('kst_dishwashing');
  const run = (pkg, qty, tweakP) => { const T = tweakP ? loadApp(true, tweakP) : t; const v = T.byId('kst_dishwashing'), st = v.init(); st.pkg = pkg; Object.assign(st.qty, qty || {}); const r = v.calc(st); return { r, p: T.w.priceFor(v, st, r) }; };
  check('Named Dishwashing', sv.name, 'Dishwashing');
  check('Seven add-ons', t.w.eval('DW_ADDONS').map(a => a.id).join(','), 'oven_accessory_qty,tandoor_accessory_qty,crate_container_qty,trolley_qty,rack_qty,dishwasher_machine_qty,bulk_sanitisation_qty');
  let x = run('dur_90');
  check('90 min: 90 on site, 1 professional, price 300', `${x.r.onsite}/${x.r.pros}/${x.p}`, '90/1/300');
  x = run('dur_180', { oven_accessory_qty: 2, trolley_qty: 3, dishwasher_machine_qty: 1, bulk_sanitisation_qty: 1 });
  check('Add-ons are inside the booked hours: 180 min stays 180, 1 professional, no call', `${!!x.r.care}/${x.r.onsite}/${x.r.pros}`, 'false/180/1');
  x = run('dur_60', { oven_accessory_qty: 20, rack_qty: 10 });
  check('Even many add-ons do not lengthen a 60 min booking', `${x.r.onsite}`, '60');
  x = run('dur_120', { oven_accessory_qty: 2, tandoor_accessory_qty: 1, crate_container_qty: 4, trolley_qty: 2, rack_qty: 1, dishwasher_machine_qty: 1, bulk_sanitisation_qty: 1 }, P => { P.services.kst_dishwashing.items.dur_120 = 200; });
  check('Package 200 + add-ons (30 + 15 + 40 + 20 + 10 + 40 + 40) = 395', x.p, 395);
}

{
  const t = loadApp(true);
  const sv = t.byId('kst_dishwashing');
  check('Dishwashing has no difficult-vessel option', JSON.stringify(sv.init()).includes('difficult'), false);
  check('No service skips the accept tick', t.SERVICES.filter(s => s.noTick).length, 0);
}

console.log('\n--- Garbage & Waste Movement');
{
  const t = loadApp(true);
  const sv = t.byId('garbage_waste');
  const run = (qty, tweak) => { const st = sv.init(); Object.assign(st.qty, qty); if (tweak) Object.assign(st, tweak); const r = sv.calc(st); return { r, p: t.w.priceFor(sv, st, r) }; };
  check('Named Garbage & Waste Movement', sv.name, 'Garbage & Waste Movement');
  let x = run({ regular_dry: 2, regular_wet: 3, carton: 4 });
  check('Sheet example: 2 regular dry + 3 regular wet + 4 cartons = 99 + 208 = 307 / 30 min', `${x.p}/${x.r.onsite}`, '307/30');
  x = run({ small_dry: 1 });
  check('One small dry bag: 10 + 1 = 11 min is lifted to the 20-minute minimum, 99 + 25 = 124', `${x.p}/${x.r.onsite}`, '124/20');
  x = run({ regular_dry: 2, regular_wet: 3, carton: 4 }, { dist: 'd100' });
  check('51 to 100 ft: 99 + 208 x 1.15 = 338, 10 + 17 x 1.15 = 29.55 -> 30 min', `${x.p}/${x.r.onsite}`, '338/30');
  x = run({ regular_dry: 2, regular_wet: 3, carton: 4 }, { dist: 'd150', sameFloor: false, lift: true, floors: 2 });
  check('101 to 150 ft, lift 2 floors: 208 x 1.30 x 1.10 = 297.44 + 99 = 396; minutes 10 + 24.3 = 34.3 -> 35', `${x.p}/${x.r.onsite}`, '396/35');
  x = run({ bulk_mixed: 3, large_wet: 2 }, { dist: 'd200', sameFloor: false, lift: false, floors: 4 });
  check('Stairs 4 floors at 151 to 200 ft: (210 + 100) x 1.45 x 2 = 899 + 99 = 998', x.p, 998);
  check('Over 200 ft is a quote', `${!!run({ small_dry: 1 }, { dist: 'dover' }).r.care}`, 'true');
  x = run({ small_dry: 1 }, { sameFloor: false, lift: false, floors: 5 });
  check('Stairs for 5 floors is online, at x 2.25', `${!!x.r.care}/${x.r.a.f}`, 'false/2.25');
  check('Stairs for 6 floors is a quote', `${!!run({ small_dry: 1 }, { sameFloor: false, lift: false, floors: 6 }).r.care}`, 'true');
  check('Lift for 6 floors is a quote', `${!!run({ small_dry: 1 }, { sameFloor: false, lift: true, floors: 6 }).r.care}`, 'true');
  check('Lift for 5 floors is online', `${!!run({ small_dry: 1 }, { sameFloor: false, lift: true, floors: 5 }).r.care}`, 'false');
  check('Over 240 minutes is a call', `${!!run({ bulk_mixed: 30 }).r.care}`, 'true');
}

{
  const t = loadApp(true), sv = t.byId('stock_counting');
  const run = band => { const st = sv.init(); st.sku_band = band; return sv.calc(st); };
  check('Stock Counting product types stop at 25: bands s1, s2 and a call', t.w.eval('SC_SKU').map(s => s.id).join(','), 's1,s2,s_more');
  check('More than 25 product types goes to a call', `${!!run('s_more').care}/${run('s2').care || false}`, 'true/false');
}

{
  const t = loadApp(true);
  check('Packing, Tagging & Scanning is booked on WhatsApp only', !!t.byId('packing_tagging_scanning').whatsapp, true);
  check('No other service is WhatsApp-only', t.SERVICES.filter(s => s.whatsapp).length, 1);
}

console.log('\n--- Kitchen Prep: 60, 90 and 120 minutes at the Housekeeping rates');
{
  const t = loadApp(true), svc = t.byId('kitchen_prep');
  const run = d => { const st = svc.init(); st.dur = d; const r = svc.calc(st); return { r, p: t.w.priceFor(svc, st, r) }; };
  check('Only three duration cards: 60, 90 and 120 minutes', svc.init() && t.w.eval('KP_DURATIONS').map(x => x.mins).join('/'), '60/90/120');
  check('Prices are 260 / 300 / 350', ['dur_60', 'dur_90', 'dur_120'].map(d => run(d).p).join('/'), '260/300/350');
  const x = run('dur_90');
  check('One fixer for the booked time: 90 minutes on site', `${x.r.onsite}/${x.r.pros}/${!!x.r.care}`, '90/1/false');
}

console.log('\n--- Prices set in the admin Prices tab sit on top of the built-in prices');
{
  const t = loadApp(true), w = t.w;
  const price = (id, tweak) => { const sv = t.byId(id), st = sv.init(); if (tweak) tweak(st); return w.priceFor(sv, st, sv.calc(st)); };
  const before = price('toilet_cleaning', st => { Object.assign(st.qty, { wc_qty: 1, wash_basin_qty: 0, mirror_qty: 0 }); });
  check('Built-in price for 1 WC alone is 129 (no minimum)', before, 129);
  w.eval("CONTENT = {prices:{toilet_cleaning:{wc_qty:100}, service_time_cleaning:{dur_240:500}, kst_dishwashing:{dur_60:''}, nobody:{x:1}}}; applyContent();");
  check('An admin WC price of 100 is used: 99 + 100 = 199', price('toilet_cleaning', st => { Object.assign(st.qty, { wc_qty: 1, wash_basin_qty: 0, mirror_qty: 0 }); }), 199);
  check('A price typed for a service with none yet (240 min housekeeping) is used', price('service_time_cleaning', st => { st.dur = 'dur_240'; }), 500);
  check('A cleared price goes back to "confirmed on call"', price('kst_dishwashing', st => { st.pkg = 'dur_60'; }), null);
  check('An unchanged price is untouched', price('service_time_cleaning', st => { st.dur = 'dur_120'; }), 350);
  w.eval("CONTENT = {prices:{toilet_cleaning:{'setting.min_price':''}}}; applyContent();");
  check('A cleared minimum price removes the minimum (99 + 30 = 129)', price('toilet_cleaning', st => { Object.assign(st.qty, { wc_qty: 1, wash_basin_qty: 0, mirror_qty: 0 }); }), 129);
  w.eval("CONTENT = {}; applyContent();");
  check('Removing the admin prices restores the built-in ones', price('toilet_cleaning', st => { Object.assign(st.qty, { wc_qty: 1, wash_basin_qty: 0, mirror_qty: 0 }); }), 129);
}

// Service area: only Chennai district and nearby pincodes can be booked.
{
  const { w } = loadApp(true);
  const ok = (pincode, address) => { Object.assign(w.eval('lead'), {pincode, address: address || ''}); return w.eval('pinOk()'); };
  check('Chennai pincodes are accepted (Mylapore, Ambattur, Sholinganallur)', ['600004', '600053', '600119'].every(p => ok(p)), true);
  check('Nearby areas are accepted (Pallavaram, Chromepet, Tambaram, Avadi, Poonamallee, Medavakkam, Navalur)', ['600043', '600044', '600045', '600054', '600056', '600100', '600130'].every(p => ok(p)), true);
  check('Outside pincodes are refused (Chengalpattu, Kanchipuram, Bengaluru, blank)', ['603001', '631501', '560034', ''].some(p => ok(p)), false);
  check('A saved address outside the area is refused even with a Chennai pincode', ok('600040', '1 MG Road, Bengaluru 560034, India'), false);
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
