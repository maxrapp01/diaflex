import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FolderArchive, RotateCcw, Upload, X } from 'lucide-react';
import {
  exportPageToMarkdown,
  pageDownload,
  exportPortablePage,
  exportWorkspaceToZip,
  slugifyFilename,
} from '../mermaid/markdown';
import { loadAllSketchFiles } from '../store/sketchFilesDb';
import { useWorkspace } from '../store/workspaceStore';

interface ExportModalProps {
  open: boolean;
  initialPageId?: string;
  onClose: () => void;
  onTriggerImport: () => void;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  initialPageId,
  onClose,
  onTriggerImport,
}) => {
  const { state, resetToSeed } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const activePane = state.panes.find((p) => p.id === state.activePaneId);
  const [selectedPageId, setSelectedPageId] = useState<string>(
    initialPageId ?? activePane?.pageId ?? Object.keys(state.pages)[0]
  );
  const [includeLayoutComments, setIncludeLayoutComments] = useState(true);
  const [includeStyles, setIncludeStyles] = useState(true);
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState<'page' | 'tree' | null>(null);
  const [zipError, setZipError] = useState('');

  useEffect(() => {
    if (open) {
      setZipError('');
      setSelectedPageId(initialPageId ?? activePane?.pageId ?? Object.keys(state.pages)[0]);
    }
  }, [open, initialPageId, activePane?.pageId, state.pages]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onNativeClose = () => {
      dlg.returnValue = '';
      onClose();
    };
    dlg.addEventListener('close', onNativeClose);

    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) dlg.close();
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', onNativeClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  const page = state.pages[selectedPageId] ?? Object.values(state.pages)[0];
  const markdown = useMemo(() => {
    if (!open || !page) return '';
    return exportPageToMarkdown(page, state.pages, {
      includeLayoutComments,
      includeStyles,
      colorKey: state.colorKey,
    });
  }, [open, page, state.pages, state.colorKey, includeLayoutComments, includeStyles]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleDownloadMd = async () => {
    if (!page) return;
    setZipError('');
    try {
      const text = await pageDownload(page,state.pages,{includeLayoutComments,includeStyles,colorKey:state.colorKey});
      downloadBlob(new Blob([text], { type: 'text/markdown;charset=utf-8' }), `${slugifyFilename(page.title)}.md`);
    } catch (error) {
      setZipError(error instanceof Error ? error.message : 'Could not render the page.');
    }
  };

  const handleDownloadZip = async (target: 'page' | 'tree') => {
    if (!page || zipping) return;
    setZipError('');
    setZipping(target);
    try {
      const options = { includeLayoutComments, includeStyles, colorKey: state.colorKey };
      if (target === 'page') {
        downloadBlob(await exportPortablePage(page, state.pages, options), `${slugifyFilename(page.title)}.zip`);
      } else {
        downloadBlob(await exportWorkspaceToZip(state.pages, options), 'diaflex-workspace.zip');
      }
    } catch (error) {
      setZipError(error instanceof Error ? error.message : 'Could not build the ZIP file.');
    } finally {
      setZipping(null);
    }
  };

  const handleDownloadJson = async () => {
    const sketchFiles = await loadAllSketchFiles();
    const payload =
      Object.keys(sketchFiles).length > 0 ? { ...state, sketchFiles } : state;
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      'diaflex-backup.json'
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="export-dialog-title"
      style={{ width: 668 }}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="modal-head">
        <h1 id="export-dialog-title">Export &amp; Import Markdown</h1>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close export dialog"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={16} />
        </button>
      </div>

      <div className="modal-body scroller">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Page</span>
            <select
              className="inspector-select"
              style={{ width: 220 }}
              value={page?.id ?? ''}
              onChange={(e) => setSelectedPageId(e.target.value)}
            >
              {Object.values(state.pages)
                .sort((a, b) => a.title.localeCompare(b.title))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
            </select>
          </label>

          <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'var(--text-secondary)' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeStyles}
                onChange={(e) => setIncludeStyles(e.target.checked)}
              />
              Mermaid styles
            </label>
            <label
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}
              title="Emits standard %% @pos / %% @sg / %% @drill Mermaid comments so AI agents and Diaflex can read & write exact coordinates"
            >
              <input
                type="checkbox"
                checked={includeLayoutComments}
                onChange={(e) => setIncludeLayoutComments(e.target.checked)}
              />
              Spatial <code>@pos</code> comments
            </label>
          </div>
        </div>

        <pre
          className="scroller"
          style={{
            margin: 0,
            padding: 12,
            height: 270,
            overflow: 'auto',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            fontFamily: 'var(--font-mono)',
            fontSize: 11.5,
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
          }}
        >
          {markdown}
        </pre>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                dialogRef.current?.close();
                onTriggerImport();
              }}
            >
              <Upload size={13} /> Import .md / .excalidraw / .json
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={handleDownloadJson}>
              JSON Backup
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ color: 'var(--danger)' }}
            onClick={() => {
              resetToSeed();
              dialogRef.current?.close();
            }}
          >
            <RotateCcw size={12} /> Reset Starter Docs
          </button>
        </div>
      </div>

      <div className="modal-foot">
        {zipError && <span role="alert" style={{ color: 'var(--danger)', width: '100%' }}>{zipError}</span>}
        <button type="button" className="btn" onClick={handleCopy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy .md'}
        </button>
        <button type="button" className="btn" title="Embed 3D previews as PNG data URLs. Copy .md keeps the editable source." onClick={handleDownloadMd}>
          <Download size={14} /> Page .md
        </button>
        {!page?.pdf && (
          <button type="button" className="btn" disabled={!!zipping} onClick={() => handleDownloadZip('page')}
            title="One Markdown page with Mermaid diagrams and PNG images for sketches, 3D scenes and diagrams with overlays">
            <FolderArchive size={14} /> {zipping === 'page' ? 'Building ZIP…' : 'Page + images (.zip)'}
          </button>
        )}
        <button type="button" className="btn btn-primary" disabled={!!zipping} onClick={() => handleDownloadZip('tree')}>
          <FolderArchive size={14} /> {zipping === 'tree' ? 'Building ZIP…' : 'Export Tree (.zip)'}
        </button>
      </div>
    </dialog>
  );
};
