import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil } from 'lucide-react';
import type { SketchData } from '../types/model';
import { hydrateSketchInput, sketchToCompactDocument } from '../utils/sketchCodec';
import { renderSketchToSvgString } from '../utils/sketchExport';
import { getEffectiveScheme, subscribeColorScheme } from '../utils/theme';
import { inlineToken } from '../utils/inlineSketches';

const Canvas = lazy(() => import('./ExcalidrawCanvas'));

export function InlineSketch({ json, save, id }: { json: string; save: (token: string) => void; id: string }) {
  const [theme, setTheme] = useState(getEffectiveScheme);
  const [sketch, setSketch] = useState<SketchData>();
  const [image, setImage] = useState('');
  const [wide, setWide] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const draft = useRef<SketchData | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => subscribeColorScheme(() => setTheme(getEffectiveScheme())), []);
  useEffect(() => {
    let cancelled = false;
    let url = '';
    void hydrateSketchInput(json).then(async ({ sketch }) => {
      if (cancelled) return;
      setSketch(sketch);
      const preview = await renderSketchToSvgString(sketch, theme, { padding: 5, exportBackground: false });
      if (!cancelled && preview) {
        url = URL.createObjectURL(new Blob([preview.svg], { type: 'image/svg+xml' }));
        setWide(preview.width > 170 || preview.height > 90);
        setImage(url);
      }
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [json, theme]);

  if (failed) return <code>Invalid inline sketch</code>;
  return <>
    <button className={wide ? 'inline-sketch inline-sketch-wide' : 'inline-sketch'} title="Enlarge or edit sketch" disabled={!sketch} onClick={e => {
      e.stopPropagation();
      draft.current = null;
      setEditing(!sketch?.elements.length);
      dialog.current?.showModal();
    }}>
      {image ? <img src={image} alt="Inline sketch" /> : <Pencil size={14} />}
    </button>
    {createPortal(<dialog ref={dialog} className="diagram-lightbox inline-view" aria-label="Inline sketch"
      onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
      onClose={() => setEditing(false)}>
      <header className="lightbox-header">
        Inline sketch
        <div className="md-editor-actions">
          <button className="btn btn-sm" onClick={() => dialog.current?.close()}>{editing ? 'Cancel' : 'Close'}</button>
          {editing ? <button className="btn btn-sm btn-primary" onClick={() => {
            dialog.current?.close();
            if (draft.current) save(inlineToken(sketchToCompactDocument(draft.current).elements));
          }}>Save sketch</button> : <button className="btn btn-sm" onClick={() => setEditing(true)}>Edit sketch</button>}
        </div>
      </header>
      <div className="lightbox-body">
        {editing && sketch ? <Suspense fallback="Loading…">
          <Canvas blockId={id} sketch={sketch} theme={theme} title="Inline sketch"
            draftRef={draft} onChange={() => {}} />
        </Suspense> : image && <img src={image} alt="Enlarged sketch" />}
      </div>
    </dialog>, document.body)}
  </>;
}
