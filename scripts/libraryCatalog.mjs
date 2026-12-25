import fs from 'node:fs/promises';

const root = 'https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/main/';
let index;
/** The pack list is read once per command, however many packs are opened. */
const packList = () => index ??= download('libraries.json');
async function download(path) {
  let response;
  try {
    response = await fetch(root + path, { signal: AbortSignal.timeout(20000) });
  } catch {
    throw Error('Cannot reach the official Excalidraw catalog. Check the network. Saved items still work: pnpm diaflex library <words>.');
  }
  if (!response.ok) throw Error('Catalog request failed (' + response.status + ')');
  return response.json();
}

const describe = ({ name, source, preview }) => ({ name, source, preview: root + 'libraries/' + preview });
export async function catalog(query) {
  const terms = query.toLowerCase().split(/\s+/);
  return (await packList()).filter(pack =>
    terms.every(term => [pack.name, pack.description, pack.source, ...(pack.itemNames ?? [])].join(' ').toLowerCase().includes(term))
  ).map(describe);
}

// Everyday words and the names library authors use for the same thing.
const same = [
  ['person', 'user', 'human', 'people', 'actor', 'man', 'woman', 'customer'],
  ['database', 'db', 'datastore'],
  ['computer', 'laptop', 'pc', 'desktop', 'workstation', 'client'],
  ['phone', 'mobile', 'smartphone', 'iphone'],
  ['browser', 'webpage', 'website'],
  ['document', 'file', 'page', 'paper'],
  ['message', 'mail', 'email', 'envelope', 'letter'],
  ['settings', 'gear', 'cog'],
  ['lock', 'padlock'],
  ['robot', 'bot'],
  ['money', 'dollar', 'coin', 'cash'],
  ['idea', 'bulb', 'lightbulb'],
  ['folder', 'directory'],
  ['car', 'vehicle'],
  ['house', 'home', 'building'],
  ['time', 'clock', 'timer'],
  ['internet', 'web', 'globe', 'world'],
];
const filler = new Set(['a', 'an', 'the', 'of', 'icon', 'picture', 'drawing', 'sketch', 'image', 'symbol']);
const words = text => String(text ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter(Boolean).map(w => w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const alike = same.map(group => group.flatMap(words));

/** Best matches first. An item needs every word. Partial matches count only when nothing has them all. */
export function rankItems(query, items) {
  const all = words(query);
  const terms = all.some(w => !filler.has(w)) ? all.filter(w => !filler.has(w)) : all;
  if (!terms.length) return [];
  const scored = items.map(item => {
    const name = words(item.title), about = words([item.pack, item.about].join(' '));
    const hits = terms.map(term => {
      if (name.includes(term)) return 100;
      const others = alike.find(group => group.includes(term)) ?? [];
      if (name.some(w => others.includes(w))) return 80;
      if (term.length > 3 && name.some(w => w.startsWith(term))) return 50;
      return about.includes(term) ? 25 : 0;
    });
    // The last word is usually the thing itself: "order database" is a database.
    const extra = Math.max(0, name.length - hits.filter(n => n >= 50).length);
    const score = (hits.reduce((sum, n) => sum + n, 0) + hits.at(-1)) / (hits.length + 1)
      - 6 * Math.min(5, extra) + (extra ? 0 : 10) + (item.boost ?? 0);
    return { item, score, full: hits.every(Boolean), some: Math.max(...hits) >= 50 };
  });
  const full = scored.filter(s => s.full);
  return (full.length ? full : scored.filter(s => s.some)).sort((a, b) => b.score - a.score).map(s => s.item);
}

const packId = source => source.replace(/\.excalidrawlib$/, '');
const itemName = (pack, name, index) => name || pack.name + ' ' + (index + 1);

/** Every named item in the official index, without downloading a pack. IDs are "author/pack#number". */
export async function catalogItems() {
  const [packs, stats] = await Promise.all([packList(), download('stats.json').catch(() => ({}))]);
  const items = packs.flatMap(pack => {
    const uses = stats[packId(pack.source).replaceAll('/', '-')]?.total ?? 0;
    return (pack.itemNames ?? []).map((name, i) => ({
      id: packId(pack.source) + '#' + (i + 1), title: itemName(pack, name, i), pack: pack.name,
      about: pack.description, boost: Math.min(12, Math.log10(uses + 1) * 3),
    }));
  });
  // A third of the packs do not name their items. Offer those as a whole.
  return { items, unnamed: packs.filter(pack => !pack.itemNames?.length) };
}

export function rankPacks(query, packs) {
  return rankItems(query, packs.map(pack => ({ ...describe(pack), title: pack.name, about: pack.description })))
    .map(({ name, source, preview }) => ({ name, source, preview }));
}

export async function loadPack(source, names) {
  if (!source) throw Error('Supply a source from diaflex catalog or a local .excalidrawlib file.');
  const local = source.startsWith('.') || source.startsWith('/');
  const packs = local ? [] : await packList();
  const pack = packs.find(entry => packId(entry.source) === packId(source));
  if (!local && !pack) throw Error('Unknown catalog source. Use diaflex catalog or prefix a local path with ./');
  const data = local ? JSON.parse(await fs.readFile(source, 'utf8')) : await download('libraries/' + pack.source);
  // Version 1 packs hold bare arrays of shapes. Give those stable IDs and names too.
  const fallback = pack ?? { name: source.split('/').at(-1).replace(/\.\w+$/, '') };
  let items = (data.libraryItems ?? data.library ?? []).map((raw, i) => {
    const item = Array.isArray(raw) ? { status: 'published', created: 1, elements: raw } : raw;
    return {
      ...item, id: item.id || packId(pack?.source ?? fallback.name) + '#' + (i + 1),
      name: itemName(fallback, item.name, i), number: i + 1,
      ...(pack ? { catalog: { name: pack.name, source: root + 'libraries/' + pack.source } } : {}),
    };
  });
  if (names) {
    const wanted = String(names).split(',').map(name => name.trim()).filter(Boolean);
    const find = name => items.find(item => item.name.toLowerCase() === name.toLowerCase())
      ?? items.find(item => item.id === name || String(item.number) === name.replace(/^#/, ''));
    const missing = wanted.filter(name => !find(name));
    if (missing.length) throw Error('No item called ' + missing.join(', ') + '. Available: ' + items.map(item => item.number + ' ' + item.name).join(', '));
    items = [...new Set(wanted.map(find))];
  }
  return { type: 'excalidrawlib', version: 2, libraryItems: items };
}

/** Template items hold sentences to fill in. Prefer a plain picture when choosing for someone. */
export const wordy = (title, text) => words(text).filter(w => !words(title).includes(w)).join('').length > 16;
export const itemText = item => item.elements.flatMap(el => el.type === 'text' ? [el.text] : []).join(' ');

/** Downloads only the packs that hold the given catalog results. */
export async function loadItems(found) {
  const packs = new Map();
  return Promise.all(found.map(async ({ id, title }) => {
    const [source, number] = id.split('#');
    if (!packs.has(source)) packs.set(source, loadPack(source));
    const { libraryItems } = await packs.get(source);
    // The index lists the items of a few packs in another order, so the name wins.
    const item = libraryItems[number - 1];
    const named = !title || item?.name === title ? item : libraryItems.find(i => i.name === title) ?? item;
    if (!named) throw Error('No item ' + number + ' in ' + source + '. It has ' + libraryItems.length + '.');
    return named;
  }));
}
