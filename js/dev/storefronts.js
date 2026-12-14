const el = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const id = params.get('city') || 'offenbach';
const batch = 15;
function add(parent, tag, text, href) {
  const child = document.createElement(tag);
  child.textContent = text;
  if (href) {
    child.href = href;
    child.target = '_blank';
    child.rel = 'noopener noreferrer';
  }
  parent.append(child);
  return child;
}
async function load(file) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('Invalid city id');
  const response = await fetch('./generated/' + id + '/' + file + '.json', { cache: 'no-store' });
  if (!response.ok || !response.headers.get('content-type')?.includes('json'))
    throw new Error('Generate the city first with npm run city:generate -- ' + id);
  return response.json();
}
async function review() {
  const [report, shops] = await Promise.all([load('report'), load('shops')]);
  el('city').textContent = id[0].toUpperCase() + id.slice(1).replaceAll('-', ' ');
  const url = new URL(report.simulator, location.origin);
  if (url.origin !== location.origin) throw new Error('Unexpected simulator URL');
  el('open').setAttribute('href', url.href);
  const query = el('query');
  const status = el('status');
  if (!(query instanceof HTMLInputElement && status instanceof HTMLSelectElement))
    throw new Error('Review filters missing');
  url.searchParams.delete('activity');
  url.searchParams.delete('spot');
  el('stats').textContent =
    shops.length +
    ' mapped shops · ' +
    report.renderedSigns +
    ' generated signs · ' +
    report.shopsWithCandidates +
    ' shops with photo candidates';
  query.value = params.get('q') || '';
  let page = 0;
  const render = () => {
    const q = query.value.toLowerCase().trim();
    const matches = shops.filter((shop) => {
      const has = shop.candidates.length > 0;
      const filters = {
        all: true,
        both: shop.sign && has,
        missing: !shop.sign && has,
        noSign: !shop.sign,
        noPhoto: !has,
      };
      return filters[status.value] && shop.name.toLowerCase().includes(q);
    });
    const start = page * batch;
    el('rows').replaceChildren();
    el('range').textContent = matches.length
      ? start + 1 + '–' + Math.min(start + batch, matches.length) + ' of ' + matches.length
      : 'No shops match';
    el('prev').toggleAttribute('disabled', !page);
    el('next').toggleAttribute('disabled', start + batch >= matches.length);
    for (const shop of matches.slice(start, start + batch)) {
      const row = add(el('rows'), 'article', '');
      row.className = 'row';
      const title = add(row, 'div', '');
      add(title, 'strong', shop.name);
      add(title, 'small', (shop.sign ? '3D sign' : 'No nearby sign') + ' · ' + shop.x + ', ' + shop.z);
      const links = add(row, 'div', '');
      links.className = 'bar';
      links.style.margin = '0';
      if (!shop.candidates.length) add(links, 'small', 'No photo candidate');
      for (const p of shop.candidates) {
        const pair = add(links, 'div', '');
        pair.className = 'pair';
        const year = p.captured ? new Date(p.captured).getUTCFullYear() : '';
        add(pair, 'a', 'Photo ' + year + ' ↗', 'https://www.mapillary.com/app/?pKey=' + encodeURIComponent(p.id));
        url.searchParams.set('street', p.camera.join(','));
        add(pair, 'a', '3D · ' + p.distance + ' m ↗', url.href);
      }
    }
  };

  query.oninput = status.onchange = () => {
    page = 0;
    render();
  };
  el('prev').onclick = () => {
    page--;
    render();
  };
  el('next').onclick = () => {
    page++;
    render();
  };
  render();
}
review().catch((error) => {
  el('city').textContent = 'Review unavailable';
  el('stats').textContent = error.message;
});
