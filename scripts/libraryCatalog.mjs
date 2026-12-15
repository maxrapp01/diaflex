import fs from 'node:fs/promises';

const root = 'https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/main/';
async function download(path) {
  const response = await fetch(root + path, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw Error('Catalog request failed (' + response.status + ')');
  return response.json();
}

export async function catalog(query) {
  const terms = query.toLowerCase().split(/\s+/);
  return (await download('libraries.json')).filter(pack =>
    terms.every(term => [pack.name, pack.description, pack.source].join(' ').toLowerCase().includes(term))
  ).map(({ name, source, preview }) => ({ name, source, preview: root + 'libraries/' + preview }));
}

export async function loadPack(source, names) {
  if (!source) throw Error('Supply a source from diaflex catalog or a local .excalidrawlib file.');
  const local = source.startsWith('.') || source.startsWith('/');
  const pack = local ? undefined : (await catalog('')).find(entry => entry.source === source);
  if (!local && !pack) throw Error('Unknown catalog source. Use diaflex catalog or prefix a local path with ./');
  const data = local ? JSON.parse(await fs.readFile(source, 'utf8')) : await download('libraries/' + source);
  if (names) {
    const selected = new Set(String(names).split(',').map(name => name.trim().toLowerCase()));
    const items = data.libraryItems ?? [];
    data.libraryItems = items.filter(item => selected.delete(item.name?.toLowerCase()));
    if (selected.size) throw Error('Available item names: ' + items.map(item => item.name).join(', '));
  }
  if (!pack) return data;
  for (const item of data.libraryItems ?? []) {
    item.name ||= pack.name;
    item.catalog = { name: pack.name, source: root + 'libraries/' + source };
  }
  return data;
}
