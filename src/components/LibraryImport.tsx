import { useState } from 'react';
import { importLibrary, sharedLibraryEnabled } from '../store/library';

// Catalog returns can open a fresh tab with no Excalidraw editor mounted.
// Keep this tab separate from the workspace and its navigation history.
export function LibraryImport({ source }: { source: string }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function install() {
    setBusy(true);
    try {
      const url = new URL(decodeURIComponent(source));
      const allowed = url.hostname === 'excalidraw.com' || url.hostname.endsWith('.excalidraw.com')
        || (url.hostname === 'raw.githubusercontent.com' && url.pathname.startsWith('/excalidraw/excalidraw-libraries/'));
      if (!allowed || url.protocol !== 'https:') throw new Error('Unsupported source');
      const response = await fetch(url, { credentials: 'omit', redirect: 'error' });
      if (!response.ok) throw new Error('Download failed');
      const count = await importLibrary(await response.blob());
      setStatus(count ? 'Added ' + count + ' items. Return to your sketch to use them.' : 'These items are already in your library.');
      setDone(true);
    } catch {
      setStatus('Could not import this pack. Download the .excalidrawlib file and use Import library in the sketch editor.');
    } finally {
      setBusy(false);
    }
  }
  return <main className="library-import">
    <h2>Import into your sketch library</h2>
    <p>New pictures will join your sketch library {sharedLibraryEnabled ? 'in this workspace' : 'in this browser at ' + location.host}.</p>
    <p>{source}</p>
    <p role="status">{status}</p>
    {!done && <button className="btn btn-primary" disabled={busy} onClick={install}>{busy ? 'Importing…' : 'Add to library'}</button>}
    <a href={location.pathname}>Open Diaflex</a>
  </main>;
}
