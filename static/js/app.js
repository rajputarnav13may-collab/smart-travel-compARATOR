const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const FIELDS = {
  pub: [
    ['busType','Bus service','Non-AC','select',['Non-AC','AC']],
    ['busSlab4Km','Bus first slab limit (km)',4],
    ['busFare4','Bus fare up to first slab (₹/passenger)',5],
    ['busSlab12Km','Bus second slab limit (km)',12],
    ['busFare12','Bus fare up to second slab (₹/passenger)',10],
    ['busFareNonAC','Bus intercity fare (₹/passenger)',15],
    ['busFareAC','AC bus intercity fare (₹/passenger)',25],
    ['localTrainSlabKm','Local train slab limit (km)',25],
    ['localTrainShortFare','Local train fare up to slab (₹/passenger)',10],
    ['localTrainLongFare','Local train fare above slab (₹/passenger)',20],
    ['metroMaxKm','Metro practical distance limit (km)',60],
    ['metroFare2','Metro fare up to 2 km (₹)',10],
    ['metroFare5','Metro fare up to 5 km (₹)',20],
    ['metroFare12','Metro fare up to 12 km (₹)',30],
    ['metroFare21','Metro fare up to 21 km (₹)',40],
    ['metroFare32','Metro fare up to 32 km (₹)',50],
    ['metroFare60','Metro fare up to 60 km (₹)',60],
    ['autoBase','Auto base fare (₹)',30],
    ['autoBaseKm','Auto base distance (km)',1.5],
    ['autoRate','Auto rate after base distance (₹/km)',11],
    ['autoMaxKm','Auto practical distance limit (km)',50],
    ['cabBase','Cab base fare (₹)',60],
    ['cabBaseKm','Cab base distance (km)',2],
    ['cabRate','Cab rate after base distance (₹/km)',16]
  ],
  bike: [['bikeMil','Mileage (km/L)',45],['bikeFuel','Petrol price (₹/L)',105],
         ['bikeElectricMil','Electric mileage (km/kWh)',40],['bikeElectricPrice','Electricity price (₹/kWh)',12]],
  car: [['carMil','Mileage (km/L or km/kg)',15],['carFuel','Fuel price (₹/L or kg)',105],
        ['carElectricMil','Electric mileage (km/kWh)',5],['carElectricPrice','Electricity price (₹/kWh)',7.5]]
};
const FUEL_PRICE = {Petrol:105, Diesel:92, CNG:76};
const ICON = {Bus:'🚌',Metro:'🚇',Train:'🚆',Auto:'🛺',Cab:'🚕',Bike:'🏍️',Car:'🚗'};
const COL = {Bus:'#e8715a',Metro:'#7fb8a4',Train:'#e9b44c',Auto:'#d98b6a',Cab:'#9b8bb8',Bike:'#5f9ea0',Car:'#8a8f98'};
for (const k in FIELDS) $('#f-' + k).innerHTML = FIELDS[k].map(([id,l,d,type,options]) => {
  if (type === 'checkbox') return `<label class="check-setting"><input type="checkbox" data-k="${id}" ${d ? 'checked' : ''}>${l}</label>`;
  if (type === 'select') return `<label>${l}<select data-k="${id}">${options.map(option => `<option>${option}</option>`).join('')}</select></label>`;
  return `<label>${l}<input type="number" min="0" step="any" data-k="${id}" value="${d}"></label>`;
}).join('');
const DEFAULTS = {}; $$('[data-k]').forEach(e => DEFAULTS[e.dataset.k] = e.type === 'checkbox' ? e.checked : e.value);

function getV() {
  const v = {};
  $$('[data-k]').forEach(e => {
    v[e.dataset.k] = e.type === 'checkbox' ? e.checked
      : e.type === 'number' ? Math.max(0, parseFloat(e.value) || 0) : e.value;
  });
  v.pax = Math.max(1, Math.round(v.pax)); v.days = Math.max(1, Math.round(v.days));
  return v;
}
const roundMoney = n => {
  const value = Number(n);
  return Math.round((value + Number.EPSILON * Math.max(1, Math.abs(value))) * 100) / 100;
};
const fmt = n => '₹' + roundMoney(n).toLocaleString('en-IN', {maximumFractionDigits: 2});

function calc(v, trip = v.trip) {
  const legs = (trip === 'round' ? 2 : 1) * v.days, km = v.dist * legs, P = v.pax;
  const vehicles = {auto:Math.ceil(P / 3), cab:Math.ceil(P / 4), bike:Math.ceil(P / 2), car:Math.ceil(P / 4)};
  const ev = v.fuel === 'Electric', unit = v.fuel === 'CNG' ? 'kg' : 'L', M = [];
  const U = [];
  const add = (name, items, fq, fu, vehicleCount) => {
    const cost = roundMoney(items.reduce((s, i) => s + i[1], 0));
    M.push({name, cost, items, fq, fu, vehicles:vehicleCount || null, pp: cost / P, pk: km ? cost / km : 0});
  };
  const busPerJourney = v.dist <= v.busSlab4Km ? v.busFare4
    : v.dist <= v.busSlab12Km ? v.busFare12
      : v.busType === 'AC' ? v.busFareAC : v.busFareNonAC;
  add('Bus', [
    [`${v.busType} distance-slab fare: ${fmt(busPerJourney)} × ${P} passengers × ${legs} journeys`, busPerJourney * P * legs]
  ]);

  const metroFare = v.dist <= 2 ? v.metroFare2 : v.dist <= 5 ? v.metroFare5
    : v.dist <= 12 ? v.metroFare12 : v.dist <= 21 ? v.metroFare21
      : v.dist <= 32 ? v.metroFare32 : v.metroFare60;
  if (v.dist > v.metroMaxKm) U.push({name:'Metro',reason:`Not practical beyond ${v.metroMaxKm} km`});
  else add('Metro', [[`Distance-slab fare: ${fmt(metroFare)} × ${P} passengers × ${legs} journeys`, metroFare * P * legs]]);

  const trainFare = v.dist <= v.localTrainSlabKm ? v.localTrainShortFare : v.localTrainLongFare;
  add('Train', [[`Local train slab fare: ${fmt(trainFare)} × ${P} passengers × ${legs} journeys`, trainFare * P * legs]]);

  if (v.dist > v.autoMaxKm) U.push({name:'Auto',reason:`Not practical beyond ${v.autoMaxKm} km`});
  else {
    const autoFare = v.autoBase + v.autoRate * Math.max(0, v.dist - v.autoBaseKm);
    add('Auto', [[`Fare: ${fmt(autoFare)} × ${vehicles.auto} auto(s) × ${legs} journeys`, autoFare * vehicles.auto * legs],
    ], null, null, vehicles.auto);
  }

  const cabFare = v.cabBase + v.cabRate * Math.max(0, v.dist - v.cabBaseKm);
  add('Cab', [[`Fare: ${fmt(cabFare)} × ${vehicles.cab} cab(s) × ${legs} journeys`,
    cabFare * vehicles.cab * legs]], null, null, vehicles.cab);

  const nb = vehicles.bike;
  const bikeMileage = ev ? v.bikeElectricMil : v.bikeMil;
  const bikePrice = ev ? v.bikeElectricPrice : v.bikeFuel;
  const bikeUnit = ev ? 'kWh' : 'L';
  const bikeFuel = bikeMileage > 0 ? km / bikeMileage * nb : 0;
  if (bikeMileage > 0) add('Bike', [[`Fuel used (${bikeFuel.toFixed(2)} ${bikeUnit} × ${fmt(bikePrice)}/${bikeUnit})`,
    bikeFuel * bikePrice]], bikeFuel, bikeUnit, nb);

  const nc = vehicles.car;
  const carMileage = ev ? v.carElectricMil : v.carMil;
  const carPrice = ev ? v.carElectricPrice : v.carFuel;
  const carUnit = ev ? 'kWh' : unit;
  const carFuel = carMileage > 0 ? km / carMileage * nc : 0;
  if (carMileage > 0) add('Car', [[`${ev ? 'Electricity' : `${v.fuel} fuel`} used (${carFuel.toFixed(2)} ${carUnit} × ${fmt(carPrice)}/${carUnit})`,
    carFuel * carPrice]], carFuel, carUnit, nc);
  M.sort((a, b) => a.cost - b.cost);
  return {M, U, km, legs};
}

let charts = {};
const mk = (id, cfg) => { charts[id]?.destroy(); charts[id] = new Chart($('#' + id), cfg); };

function render() {
  const v = getV(), cur = v.cur, f = n => fmt(n, cur), {M, U, km} = calc(v);
  Chart.defaults.color = getComputedStyle(document.body).getPropertyValue('--text');
  if (!M.length || v.dist <= 0) {
    Object.keys(charts).forEach(id => {
      charts[id]?.destroy();
      delete charts[id];
    });
    $('#reco').textContent = v.dist <= 0 ? 'Add your start and end places above to get the road distance and compare.' : 'Enter at least one fare or vehicle mileage to compare.';
    $('#unavailable').hidden = true;
    $('#unavailable').textContent = '';
    $('#stats').innerHTML = $('#tbl').innerHTML = $('#brk').innerHTML = ''; return;
  }
  const best = M[0], worst = M[M.length - 1], saving = worst.cost - best.cost;
  const pct = Math.max(8, Math.round(best.cost / worst.cost * 100));
  $('#reco').innerHTML = M.length < 2 ? `<span class="chip">Only option</span><div class="big">${ICON[best.name]} ${best.name} <b>${f(best.cost)}</b></div>` :
    `<span class="chip">${M.length} modes compared</span><small>Cheapest option</small><div class="big">${ICON[best.name]} ${best.name} <b>${f(best.cost)}</b></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <p>${best.name} is the cheapest option. You can save ${f(saving)} compared to travelling by ${worst.name}.</p>`;
  const unavailable = $('#unavailable');
  if (U.length) {
    unavailable.hidden = false;
    unavailable.innerHTML = `<b>Not practical for this route (${v.dist} km):</b> ${U.map(mode =>
      `${ICON[mode.name]} ${mode.name} — ${mode.reason}`).join(' · ')}`;
  } else {
    unavailable.hidden = true;
    unavailable.textContent = '';
  }
  const one = calc(v, 'one').M[0], rnd = calc(v, 'round').M[0];
  const stat = (a, b) => `<div class="stat"><small>${a}</small><b>${b}</b></div>`;
  $('#stats').innerHTML = stat('Cheapest', `${best.name} · ${f(best.cost)}`) + stat('Costliest', `${worst.name} · ${f(worst.cost)}`) +
    stat('Maximum savings', f(saving)) + stat('Cheapest one-way / round trip', `${one ? f(one.cost) : '-'} / ${rnd ? f(rnd.cost) : '-'}`);
  $('#tbl').innerHTML = '<tr><th>Mode</th><th>Total</th><th>Per person</th><th>Vehicles</th><th>Per KM</th><th>Fuel used</th><th>Savings vs costliest</th></tr>' +
    M.map((m, i) => `<tr class="${i ? '' : 'best'}"><td>${ICON[m.name]} ${m.name}${i ? '' : ' ✓ cheapest'}</td><td>${f(m.cost)}</td><td>${f(m.pp)}</td><td>${m.vehicles || '-'}</td><td>${f(m.pk)}</td>
    <td>${m.fq == null ? '-' : m.fq.toFixed(2) + ' ' + m.fu}</td><td>${f(worst.cost - m.cost)}</td></tr>`).join('');
  const names = M.map(m => m.name), green = '#16a34a';
  mk('c1', {type: 'bar', data: {labels: names, datasets: [{data: M.map(m => m.cost), backgroundColor: M.map((m, i) => i ? COL[m.name] : green)}]},
    options: {maintainAspectRatio: false, plugins: {legend: {display: false}}}});
  mk('c2', {type: 'bar', data: {labels: names, datasets: [{data: M.map(m => worst.cost - m.cost), backgroundColor: M.map((m, i) => i ? '#93c5fd' : green)}]},
    options: {maintainAspectRatio: false, plugins: {legend: {display: false}}}});
  const sel = $('#pieMode'), keep = names.includes(sel.value) ? sel.value : best.name;
  sel.innerHTML = names.map(n => `<option ${n === keep ? 'selected' : ''}>${n}</option>`).join('');
  const pm = M.find(m => m.name === keep).items.filter(i => i[1] > 0);
  mk('c3', {type: 'pie', data: {labels: pm.map(i => i[0].replace(/ \(.*|: .*/, '')), datasets: [{data: pm.map(i => i[1]),
    backgroundColor: ['#2f80ed', '#16a34a', '#f59e0b', '#ef4444', '#7c5cff', '#14b8a6']}]}, options: {maintainAspectRatio: false}});
  $('#brk').innerHTML = M.map((m, i) => `<details ${i ? '' : 'open'}><summary>${m.name} · ${f(m.cost)}</summary><table>` +
    m.items.map(it => `<tr><td>${it[0]}</td><td>${f(it[1])}</td></tr>`).join('') + '</table></details>').join('');
}

let HROWS = [];
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const CID = (() => { try { let c = localStorage.getItem('cid');
  if (!c) { c = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now()); localStorage.setItem('cid', c); } return c; } catch (e) { return 'anon'; } })();
const api = (u, o = {}) => fetch(u, {...o, headers: {...(o.headers || {}), 'X-Client-Id': CID}});
async function loadHist() {
  HROWS = await (await api('/api/history')).json();
  $('#hl').innerHTML = HROWS.length ? HROWS.map((r, i) => `<div class="h"><div><b>${esc(r.title)}</b><small>${esc(r.created)} · ${esc(r.summary.text)}</small></div>
    <div><button class="btn sm" onclick="loadTrip(${i})">Load</button> <button class="btn alt sm" onclick="delTrip(${r.id})">Delete</button></div></div>`).join('')
    : '<p>No saved comparisons yet. Save one from the dashboard.</p>';
}
window.loadTrip = i => {
  const inp = HROWS[i].inputs;
  $$('[data-k]').forEach(e => {
    const value = e.dataset.k in inp ? inp[e.dataset.k] : DEFAULTS[e.dataset.k];
    if (e.type === 'checkbox') e.checked = Boolean(value);
    else e.value = value;
    if (e.dataset.autocomplete) {
      delete e.dataset.lat;
      delete e.dataset.lon;
    }
  });
  show('dash'); render();
};
window.delTrip = async id => { await api('/api/history/' + id, {method: 'DELETE'}); loadHist(); };
$('#clr').onclick = async () => { await api('/api/history', {method: 'DELETE'}); loadHist(); };

$('#save').onclick = async () => {
  const v = getV(), {M} = calc(v); if (!M.length || v.dist <= 0) return;
  const b = M[0], w = M[M.length - 1];
  await api('/api/history', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
    title: `${v.from || '?'} → ${v.to || '?'} (${v.dist} km, ${v.pax} pax)`, inputs: v,
    summary: {text: `${b.name} cheapest at ${fmt(b.cost, v.cur)}, saves ${fmt(w.cost - b.cost, v.cur)} vs ${w.name}`}})});
  $('#save').textContent = 'Saved'; setTimeout(() => $('#save').textContent = 'Save comparison', 1500);
};

$('#pdf').onclick = () => {
  const v = getV(), {M} = calc(v); if (!M.length || v.dist <= 0) return;
  const d = new window.jspdf.jsPDF(), n = x => 'INR ' + roundMoney(x).toLocaleString('en-US', {maximumFractionDigits: 2});
  let y = 18; const line = (t, s = 10) => { d.setFontSize(s); d.text(t, 14, y); y += s * 0.6 + 3; if (y > 280) { d.addPage(); y = 18; } };
  line('Smart Travel Cost Comparator', 16);
  line('Estimated fares use distance-based standard Indian rates; not live ticket quotes.');
  line(`${v.from || '?'} to ${v.to || '?'} | ${v.dist} km | ${v.pax} passengers | ${v.trip === 'round' ? 'Round trip' : 'One way'} | ${v.days} day(s)`);
  line(`Result: ${M[0].name} is cheapest (${n(M[0].cost)}). Saves ${n(M[M.length - 1].cost - M[0].cost)} vs ${M[M.length - 1].name}.`, 11); y += 3;
  M.forEach(m => { line(`${m.name}: total ${n(m.cost)} | per person ${n(m.pp)} | per km ${n(m.pk)}`, 11);
    m.items.forEach(i => line(`   ${i[0]}: ${n(i[1])}`, 9)); });
  const {U} = calc(v);
  U.forEach(mode => line(`${mode.name}: N/A — ${mode.reason}`, 10));
  d.save('travel-cost-report.pdf');
};

$('#reset').onclick = () => {
  $$('[data-k]').forEach(e => {
    if (e.type === 'checkbox') e.checked = DEFAULTS[e.dataset.k];
    else e.value = DEFAULTS[e.dataset.k];
    if (e.dataset.autocomplete) {
      delete e.dataset.lat;
      delete e.dataset.lon;
    }
  });
  render();
};
const show = id => { $$('main > section').forEach(s => s.hidden = s.id !== id); $$('.nav[data-v]').forEach(b => b.classList.toggle('active', b.dataset.v === id)); if (id === 'hist') loadHist(); };
$$('.nav[data-v]').forEach(b => b.onclick = () => show(b.dataset.v));
$('#assistant [data-v="dash"]').onclick = () => show('dash');
$('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch (e) {} render(); };
try { document.documentElement.dataset.theme = localStorage.getItem('theme') || 'light'; } catch (e) {}
document.querySelector('[data-k=fuel]').addEventListener('change', e => {
  if (FUEL_PRICE[e.target.value]) document.querySelector('[data-k=carFuel]').value = FUEL_PRICE[e.target.value]; });
$$('[data-k]').forEach(e => e.addEventListener('input', render));
$$('select[data-k]').forEach(e => e.addEventListener('change', render));
$('#pieMode').onchange = render;

// ---- map + route (Photon and OSRM: free, no API key) ----
const map = L.map('map').setView([28.61, 77.21], 10); let layer = L.layerGroup().addTo(map);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {attribution: '© OpenStreetMap'}).addTo(map);
async function geo(q) {
  const response = await fetch('/api/locations?q=' + encodeURIComponent(q));
  if (!response.ok) throw new Error('Geocoding service unavailable');
  const payload = await response.json();
  return payload.results && payload.results[0] ? [payload.results[0].lat, payload.results[0].lon] : null;
}
let rid = 0;
const routeDirections = $('#routeDirections'), routeSteps = $('#routeSteps');
function formatDuration(seconds) {
  const minutes = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60), remaining = minutes % 60;
  return hours ? `${hours} hr ${remaining} min` : `${remaining} min`;
}
function stepInstruction(step) {
  const maneuver = step.maneuver || {}, type = maneuver.type || 'continue';
  const modifier = maneuver.modifier ? ` ${maneuver.modifier}` : '';
  const road = step.name ? ` onto ${step.name}` : '';
  if (type === 'depart') return `Depart${road}`;
  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'turn' || type === 'end of road') return `${type === 'turn' ? 'Turn' : 'At the end of the road, turn'}${modifier}${road}`;
  if (type === 'roundabout' || type === 'rotary') return `Enter the roundabout${modifier}${road}`;
  if (type === 'merge') return `Merge${modifier}${road}`;
  if (type === 'fork' || type === 'on ramp' || type === 'off ramp') return `${type}${modifier}${road}`;
  return `Continue${modifier}${road}`;
}
async function route() {
  const stops = $$('.stop').filter(i => i.value.trim());
  if (stops.length < 2) return;
  const my = ++rid, msg = $('#rmsg'); msg.textContent = 'Finding route…';
  try {
    const pts = [];
    for (const stop of stops) {
      const p = stop.dataset.lat && stop.dataset.lon
        ? [+stop.dataset.lat, +stop.dataset.lon]
        : await geo(stop.value.trim());
      if (!p) throw stop.value.trim();
      pts.push(p);
    }
    const response = await fetch('https://router.project-osrm.org/route/v1/driving/' + pts.map(p => p[1] + ',' + p[0]).join(';') + '?overview=full&geometries=geojson&steps=true');
    if (!response.ok) throw new Error('Route service unavailable');
    const j = await response.json();
    if (my !== rid) return;
    if (j.code !== 'Ok' || !j.routes || !j.routes.length) {
      msg.textContent = 'No drivable road route found between these locations. Try another suggestion.';
      return;
    }
    const rt = j.routes[0], line = L.geoJSON(rt.geometry, {style: {color: '#e8715a', weight: 5}});
    layer.clearLayers(); line.addTo(layer);
    pts.forEach((p, i) => L.marker(p).bindTooltip('ABCDEFGH'[i], {permanent: true, direction: 'top'}).addTo(layer));
    map.fitBounds(line.getBounds(), {padding: [20, 20]});
    const km = Math.round(rt.distance / 100) / 10; $('[data-k=dist]').value = km;
    msg.textContent = `Route found: ${km} km by road · about ${formatDuration(rt.duration)}.`;
    routeSteps.replaceChildren();
    (rt.legs || []).forEach((leg, index) => {
      (leg.steps || []).forEach(step => {
        const item = document.createElement('li');
        item.textContent = `${stepInstruction(step)} (${(step.distance / 1000).toFixed(1)} km, ${formatDuration(step.duration)})`;
        routeSteps.appendChild(item);
      });
      if (index < rt.legs.length - 1) {
        const via = document.createElement('li');
        via.textContent = `Via stop ${index + 1}`;
        via.className = 'route-via';
        routeSteps.appendChild(via);
      }
    });
    routeDirections.hidden = !routeSteps.children.length;
    render();
    if (qs.get('mode') === 'assistant') show('assistant');
  } catch (e) {
    if (my !== rid) return;
    routeDirections.hidden = true;
    msg.textContent = typeof e === 'string'
      ? `Could not find "${e}". Check the spelling and try again.`
      : 'Route service not reachable. Check your internet connection and try again.';
  }
}
document.addEventListener('location:changed', () => {
  rid++;
  $('[data-k=dist]').value = 0;
  layer.clearLayers();
  routeDirections.hidden = true;
  $('#rmsg').textContent = 'Choose a start and destination suggestion to calculate the road route automatically.';
  render();
});
document.addEventListener('location:selected', event => {
  if (event.detail.input.classList.contains('stop')) route();
});
$('#addStop').onclick = () => {
  const d = document.createElement('div'); d.className = 'srow';
  d.innerHTML = '<label>Stop<input class="stop" placeholder="Via…"></label><button type="button" class="btn alt sm">Remove</button>';
  d.querySelector('button').onclick = () => { d.remove(); route(); };
  d.querySelector('input').addEventListener('change', route); $('#mid').appendChild(d);
};
$$('.stop').forEach(i => i.addEventListener('change', route)); $('#findRoute').onclick = route;
const qs = new URLSearchParams(location.search);
if (qs.get('from') && qs.get('to')) {
  const from = $('[data-k=from]'), to = $('[data-k=to]');
  from.value = qs.get('from'); to.value = qs.get('to');
  [['fromLat', 'fromLon', from], ['toLat', 'toLon', to]].forEach(([latKey, lonKey, input]) => {
    const lat = Number(qs.get(latKey)), lon = Number(qs.get(lonKey));
    if (qs.has(latKey) && qs.has(lonKey) && Number.isFinite(lat) && Number.isFinite(lon)) {
      input.dataset.lat = String(lat);
      input.dataset.lon = String(lon);
    }
  });
  route();
}
render();
