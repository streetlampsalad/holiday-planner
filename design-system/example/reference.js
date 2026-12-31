// Fills in the repetitive parts of reference.html. All trip data is made up.
(() => {
  const MODES = {
    flight: { name: 'Flight', icon: 'plane' },
    train: { name: 'Train', icon: 'train-front' },
    car: { name: 'Car', icon: 'car' },
    bus: { name: 'Bus', icon: 'bus' },
    boat: { name: 'Boat', icon: 'ship' },
    daytrip: { name: 'Day trip', icon: 'footprints' },
  };
  const STOPS = [
    { id: 'krakow', name: 'Krakow', nights: 3 },
    { id: 'salzburg', name: 'Salzburg', nights: 6 },
    { id: 'cinque', name: 'Cinque Terre', nights: 3, left: true },
    { id: 'florence', name: 'Florence', nights: 6 },
    { id: 'athens', name: 'Athens', nights: 2 },
    { id: 'rhodes', name: 'Rhodes', nights: 5 },
    { id: 'amsterdam', name: 'Amsterdam', nights: 4 },
  ];
  // Legs in travel order; the first arrives at the first stop.
  const LEGS = [
    { from: 'amsterdam', to: 'krakow', mode: 'flight', time: '2 h', price: '$160', bend: 24 },
    { from: 'krakow', to: 'salzburg', mode: 'train', time: '7 h', price: '$90', via: 'brno' },
    { from: 'salzburg', to: 'cinque', mode: 'car', time: '7 h', price: '~$210' },
    { from: 'cinque', to: 'florence', mode: 'bus', time: '3 h', price: '$25' },
    { from: 'florence', to: 'athens', mode: 'flight', time: '6 h', price: '$190', bend: -30, label: true },
    { from: 'athens', to: 'rhodes', mode: 'boat', time: '15 h', price: '$80', bend: -60, label: true },
    { from: 'rhodes', to: 'amsterdam', mode: 'flight', time: '4 h', price: '$240', bend: 60 },
  ];
  const DAYTRIPS = [{ from: 'salzburg', to: [300, 226], name: 'Munich' }];
  const stopName = (id) => STOPS.find((s) => s.id === id).name;

  const nightsText = (n) => `${n} ${n === 1 ? 'night' : 'nights'}`;
  const icon = (name, small) => `<span class="hp-icon${small ? ' hp-icon--small' : ''} hp-icon--${name}" aria-hidden="true"></span>`;
  const swatch = (mode) => `<svg class="hp-swatch hp-mode--${mode}" viewBox="0 0 32 16" aria-hidden="true"><path class="hp-line" d="M2 8H30"/></svg>`;
  const $ = (id) => document.getElementById(id);

  // Panel: stops and the legs between them, on one line.
  const rail = (mode) => `<span class="hp-leg__rail hp-mode--${mode}" aria-hidden="true"><svg><line class="hp-line" x1="50%" y1="0" x2="50%" y2="100%"/></svg></span>`;
  $('view').innerHTML = `<ol class="hp-route" data-element="route">${LEGS.map((leg) => {
    const i = STOPS.findIndex((s) => s.id === leg.to);
    const stop = STOPS[i];
    return `
      <li>
        <div class="hp-leg" data-element="leg-row">
          ${rail(leg.mode)}
          <span class="hp-leg__mode hp-mode--${leg.mode}">${icon(MODES[leg.mode].icon, true)}${MODES[leg.mode].name}</span>
          <span class="hp-leg__meta">${leg.time} · ${leg.price}</span>
        </div>
        <div class="hp-stop" data-element="stop-row"${i === 1 ? ' aria-current="true"' : ''}>
          <span class="hp-stop__marker"><span class="hp-pin">${i + 1}</span></span>
          <span class="hp-thumb hp-thumb--row">${i === 1 ? '<img src="example/photos/cn-tower.jpg" alt="">' : icon('map-pin', true)}</span>
          <span class="hp-stop__name">${stop.name}</span>
          <span class="hp-stepper" data-element="nights-stepper">
            <button type="button" class="hp-icon-button" data-step="-1" aria-label="One night less in ${stop.name}">${icon('minus', true)}</button>
            <output aria-label="Nights in ${stop.name}">${nightsText(stop.nights)}</output>
            <button type="button" class="hp-icon-button" data-step="1" aria-label="One night more in ${stop.name}">${icon('plus', true)}</button>
          </span>
        </div>
      </li>`;
  }).join('')}</ol>`;

  $('view').addEventListener('click', (event) => {
    const button = event.target.closest('[data-step]');
    if (!button) return;
    const output = button.closest('.hp-stop').querySelector('output');
    const nights = Math.max(0, parseInt(output.textContent, 10) + Number(button.dataset.step));
    output.textContent = nightsText(nights);
  });

  // Map.
  const { width, height, land, borders, points } = window.HP_MAP;
  const curve = (a, b, bend) => {
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const c = [mx + ((b[1] - a[1]) / len) * bend * 2, my - ((b[0] - a[0]) / len) * bend * 2];
    return { d: `M${a}Q${c} ${b}`, mid: [(a[0] + 2 * c[0] + b[0]) / 4, (a[1] + 2 * c[1] + b[1]) / 4] };
  };
  const shape = (leg) => {
    const a = points[leg.from], b = points[leg.to];
    if (leg.bend) return curve(a, b, leg.bend);
    const via = leg.via ? `L${points[leg.via]}` : '';
    return { d: `M${a}${via}L${b}`, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  };
  const path = (cls, d) => `<path class="${cls}" d="${d}" vector-effect="non-scaling-stroke"/>`;
  const route = (mode, d) => `<g class="hp-mode--${mode}">${path('hp-line-casing', d)}${path('hp-line', d)}</g>`;
  const at = ([x, y]) => `left:${(x / width) * 100}%;top:${(y / height) * 100}%`;

  const lines = [
    ...DAYTRIPS.map((t) => route('daytrip', `M${points[t.from]}L${t.to}`)),
    ...LEGS.map((leg) => route(leg.mode, shape(leg).d)),
  ].join('');
  const labels = LEGS.filter((l) => l.label).map((leg) => `
    <span class="at hp-leg-label hp-mode--${leg.mode}" style="${at(shape(leg).mid)}" data-element="leg-label">${icon(MODES[leg.mode].icon, true)}${MODES[leg.mode].name} · ${leg.time}</span>`).join('');
  const passes = LEGS.filter((l) => l.via).map((leg) =>
    `<span class="at hp-pin hp-pin--pass" style="${at(points[leg.via])}"></span>`).join('');
  const trips = DAYTRIPS.map((t) =>
    `<span class="at hp-map-label__name hp-caption" style="${at([t.to[0] - 30, t.to[1]])}">${t.name}</span>`).join('');
  const pins = STOPS.map((s, i) => `
    <span class="hp-map-label${s.left ? ' hp-map-label--left' : ''}" style="${at(points[s.id])}" data-element="map-pin">
      <span class="hp-pin">${i + 1}</span><span class="hp-map-label__name">${s.name}</span>
    </span>`).join('');
  const legend = `<ul class="hp-legend ref-map__legend" data-element="map-legend">${Object.entries(MODES).map(([mode, m]) =>
    `<li class="hp-mode--${mode}">${swatch(mode)}${icon(m.icon, true)}${m.name}</li>`).join('')}</ul>`;

  $('map').innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <path class="ref-map__land" d="${land}"/>
      <path class="ref-map__borders" d="${borders}" vector-effect="non-scaling-stroke"/>
      ${lines}
    </svg>
    ${passes}${trips}${pins}${labels}${legend}
    <span class="ref-map__credit">Illustrative outlines: Natural Earth</span>`;

  // Modes, drawn on both map backgrounds.
  $('modes').innerHTML = Object.entries(MODES).map(([mode, m]) => `
    <div class="ref-mode hp-mode--${mode}">
      <svg viewBox="0 0 300 48" preserveAspectRatio="none" aria-hidden="true">
        <rect width="150" height="48" fill="var(--color-map-land)"/><rect x="150" width="150" height="48" fill="var(--color-map-water)"/>
        ${route(mode, 'M16 34Q150 2 284 34')}
      </svg>
      <div class="ref-mode__name">${icon(m.icon)}<strong>${m.name}</strong><code class="hp-caption">mode.${mode}</code></div>
    </div>`).join('');

  // Tokens.
  const tokens = window.HP_TOKENS;
  const cssName = (t) => `--${t.name.replaceAll('.', '-')}`;
  $('colours').innerHTML = tokens
    .filter((t) => t.type === 'color' && t.name.startsWith('color.') && !t.name.startsWith('color.palette.'))
    .map((t) => `<div class="ref-swatch"><i style="background:var(${cssName(t)})"></i><span><code>${cssName(t)}</code><code class="hp-muted" data-hex="${cssName(t)}"></code></span></div>`)
    .join('');
  $('type').innerHTML = tokens.filter((t) => t.type === 'typography').map((t) => `
    <div><div style="font:var(${cssName(t)});letter-spacing:var(${cssName(t)}-tracking)">3 nights in Florence, $1,250</div>
    <code class="hp-caption">${cssName(t)} · ${t.value.fontSize.value}px</code></div>`).join('');
  $('space').innerHTML = tokens.filter((t) => t.name.startsWith('space.')).map((t) =>
    `<div class="ref-row"><code class="hp-caption">${cssName(t)} · ${t.value.value}px</code><div class="ref-bar" style="width:var(${cssName(t)})"></div></div>`).join('');
  $('shape').innerHTML = tokens.filter((t) => t.name.startsWith('radius.') || t.type === 'shadow').map((t) => {
    const prop = t.type === 'shadow' ? 'box-shadow' : 'border-radius';
    return `<div><div class="ref-box" style="${prop}:var(${cssName(t)})"></div><code class="hp-caption">${t.name}</code></div>`;
  }).join('');

  const showHex = () => {
    const style = getComputedStyle(document.documentElement);
    for (const el of document.querySelectorAll('[data-hex]')) el.textContent = style.getPropertyValue(el.dataset.hex).trim();
  };
  showHex();

  for (const button of document.querySelectorAll('[data-accent-choice]')) {
    button.addEventListener('click', () => {
      document.documentElement.dataset.accent = button.dataset.accentChoice;
      for (const other of document.querySelectorAll('[data-accent-choice]')) other.setAttribute('aria-pressed', String(other === button));
      showHex();
    });
  }
})();
