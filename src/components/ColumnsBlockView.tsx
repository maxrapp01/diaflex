import { AddTabButtons } from './CanvasTabs';
import React, { useMemo, useRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns2,
  ListCollapse,
  Plus,
  Rows3,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import type { ColumnsBlock, ColumnChild } from '../types/model';
import { normalizeColumnRatios } from '../utils/pageBlocks';

interface ColumnsBlockViewProps {
  pageId: string;
  block: ColumnsBlock;
  renderChild: (leaf: ColumnChild) => React.ReactNode;
}

export const ColumnsBlockView: React.FC<ColumnsBlockViewProps> = ({
  pageId,
  block,
  renderChild,
}) => {
  const {
    editMode,
    addBlockToColumn,
    addColumnToColumnsBlock,
    removeColumnFromColumnsBlock,
    unwrapColumnsBlock,
    setColumnsRatios,
    moveBlockInColumns,
    deleteBlock,
    wrapInToggle,
  } = useWorkspace();

  const rowRef = useRef<HTMLDivElement | null>(null);
  const colCount = block.columns.length;
  const ratios = useMemo(
    () => normalizeColumnRatios(colCount, block.ratios),
    [colCount, block.ratios]
  );

  const leftPercent = Math.round(ratios[0] * 100);
  const splits = [30, 40, 50, 60, 70];

  const gridTemplateColumns = useMemo(() => {
    const parts: string[] = [];
    for (let i = 0; i < ratios.length; i++) {
      parts.push(`minmax(164px, ${(ratios[i] * 100).toFixed(2)}fr)`);
      if (i < ratios.length - 1) {
        parts.push(editMode ? '12px' : '16px');
      }
    }
    return parts.join(' ');
  }, [editMode, ratios]);

  const startResize = (dividerIdx: number, e: React.PointerEvent) => {
    e.preventDefault();
    const rowEl = rowRef.current;
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    const startX = e.clientX;
    const startRatios = [...ratios];
    const pairTotal = startRatios[dividerIdx] + startRatios[dividerIdx + 1];
    const minShare = 0.2;

    const onMove = (ev: PointerEvent) => {
      const deltaFrac = (ev.clientX - startX) / rect.width;
      const nextLeft = Math.max(
        minShare,
        Math.min(pairTotal - minShare, startRatios[dividerIdx] + deltaFrac)
      );
      const nextRight = pairTotal - nextLeft;
      const updated = [...startRatios];
      updated[dividerIdx] = nextLeft;
      updated[dividerIdx + 1] = nextRight;
      setColumnsRatios(pageId, block.id, updated);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className={`columns-block${editMode ? ' is-editing' : ''}`}>
      {editMode && (
        <div className="columns-block-bar">
          <div className="columns-block-bar-left">
            <Columns2 size={12} style={{ color: 'var(--text-muted)' }} />
            <span>{colCount} columns</span>
            {colCount === 2 && (
              <select
                className="insert-pill"
                aria-label="Column widths"
                value={leftPercent}
                onChange={(e) => {
                  const left = Number(e.target.value);
                  setColumnsRatios(pageId, block.id, [left, 100 - left]);
                }}
              >
                {!splits.includes(leftPercent) && (
                  <option value={leftPercent}>{leftPercent}/{100 - leftPercent}</option>
                )}
                {splits.map((left) => (
                  <option key={left} value={left}>{left}/{100 - left}</option>
                ))}
              </select>
            )}
          </div>
          <div className="columns-block-bar-actions">
            {colCount < 3 && (
              <button
                type="button"
                className="insert-pill"
                title="Add another column (up to 3)"
                onClick={() => addColumnToColumnsBlock(pageId, block.id)}
              >
                <Plus size={10} /> Column
              </button>
            )}
            <button
              type="button"
              className="insert-pill"
              title="Unwrap columns back into stacked vertical blocks"
              onClick={() => unwrapColumnsBlock(pageId, block.id)}
            >
              <Rows3 size={10} /> Unwrap
            </button>
          </div>
        </div>
      )}

      <div
        ref={rowRef}
        className="columns-grid"
        style={{ gridTemplateColumns }}
      >
        {block.columns.map((colBlocks, colIdx) => (
          <React.Fragment key={colIdx}>
            <div className={`column-cell${colBlocks.length === 0 ? ' is-empty' : ''}`}>
              {colBlocks.map((leaf, itemIdx) => (
                <div
                  key={leaf.id}
                  className="column-item-wrapper"
                  data-block-id={leaf.id}
                  data-block-type={leaf.type}
                >
                  {editMode && (
                    <div className="column-item-controls">
                      {leaf.type !== 'markdown' && leaf.type !== 'toggle' && <div className="column-tabs"><AddTabButtons pageId={pageId} blockId={leaf.id} /></div>}
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 20, height: 20, minWidth: 20 }}
                        disabled={itemIdx === 0}
                        title="Move up in column"
                        onClick={() => moveBlockInColumns(pageId, block.id, colIdx, leaf.id, 'up')}
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 20, height: 20, minWidth: 20 }}
                        disabled={itemIdx === colBlocks.length - 1}
                        title="Move down in column"
                        onClick={() => moveBlockInColumns(pageId, block.id, colIdx, leaf.id, 'down')}
                      >
                        <ArrowDown size={11} />
                      </button>
                      {colIdx > 0 && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 20, height: 20, minWidth: 20 }}
                          title="Move to left column"
                          onClick={() => moveBlockInColumns(pageId, block.id, colIdx, leaf.id, 'left')}
                        >
                          <ArrowLeft size={11} />
                        </button>
                      )}
                      {colIdx < colCount - 1 && (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 20, height: 20, minWidth: 20 }}
                          title="Move to right column"
                          onClick={() => moveBlockInColumns(pageId, block.id, colIdx, leaf.id, 'right')}
                        >
                          <ArrowRight size={11} />
                        </button>
                      )}
                      {leaf.type !== 'toggle' && (
                        <button type="button" className="icon-btn" title="Wrap in toggle" aria-label="Wrap in toggle"
                          onClick={() => wrapInToggle(pageId, leaf.id)}>
                          <ListCollapse size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn danger"
                        style={{ width: 20, height: 20, minWidth: 20 }}
                        title="Delete block"
                        onClick={() => deleteBlock(pageId, leaf.id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                  {renderChild(leaf)}
                </div>
              ))}

              {editMode && (
                <div className="column-add-row">
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlockToColumn(pageId, block.id, colIdx, 'markdown')}
                  >
                    <Plus size={10} /> Text
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlockToColumn(pageId, block.id, colIdx, 'diagram')}
                  >
                    <Plus size={10} /> Diagram
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlockToColumn(pageId, block.id, colIdx, 'sketch')}
                  >
                    <Plus size={10} /> Sketch
                  </button>
                  <button
                    type="button"
                    className="insert-pill"
                    onClick={() => addBlockToColumn(pageId, block.id, colIdx, 'scene')}
                  >
                    <Plus size={10} /> 3D
                  </button>
                  <button type="button" className="insert-pill"
                    onClick={() => addBlockToColumn(pageId, block.id, colIdx, 'toggle')}>
                    <Plus size={10} /> Toggle
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    style={{ width: 20, height: 20, minWidth: 20, marginLeft: 'auto' }}
                    title={colCount <= 2 ? 'Remove column (unwraps remaining column)' : 'Remove column'}
                    aria-label="Remove column"
                    onClick={() => removeColumnFromColumnsBlock(pageId, block.id, colIdx)}
                  >
                    <X size={11} />
                  </button>
                </div>
              )}
            </div>

            {colIdx < colCount - 1 && (
              <div
                className={`columns-divider${editMode ? ' is-editable' : ''}`}
                title={editMode ? 'Drag to resize columns · Double-click to reset equal widths' : undefined}
                onPointerDown={editMode ? (e) => startResize(colIdx, e) : undefined}
                onDoubleClick={
                  editMode
                    ? () => setColumnsRatios(pageId, block.id, Array.from({ length: colCount }, () => 1 / colCount))
                    : undefined
                }
              />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};
