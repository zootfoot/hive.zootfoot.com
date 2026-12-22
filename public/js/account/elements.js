// Building blocks for the account editor.
export function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
export const img = (slug, cls) =>
  Object.assign(h('img', cls), { src: 'img/items/' + slug + '.png', alt: '', loading: 'lazy' });
export const shortNum = (v) =>
  v >= 1e6 ? +(v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? +(v / 1e3).toFixed(1) + 'K' : String(+(+v).toFixed(1));
export function card(title, aside) {
  const c = h('section', 'card space-y-4');
  const head = h('div', 'flex flex-wrap items-baseline justify-between gap-2');
  head.append(h('h2', 'font-semibold', title));
  if (aside) head.append(h('span', 'text-sm text-stone-400', aside));
  c.append(head);
  return c;
}
export function select(options, value, onchange, cls = 'input mt-0') {
  const s = h('select', cls);
  for (const [v, label] of options) s.add(new Option(label, v));
  s.value = value;
  s.onchange = () => onchange(s.value);
  return s;
}

export function iconTile(label, slug, description, action) {
  const b = h('button', 'iconTile');
  b.type = 'button';
  b.title = description;
  b.setAttribute('aria-label', label + ' â€” ' + description);
  if (slug) b.append(img(slug, 'size-9 object-contain'));
  else b.append(h('span', 'size-9 text-stone-500', 'â€”'));
  b.append(h('span', '', label));
  b.onclick = action;
  return b;
}
export function button(text, onclick, pressed) {
  const b = h('button', 'btn', text);
  b.type = 'button';
  b.onclick = onclick;
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  return b;
}
