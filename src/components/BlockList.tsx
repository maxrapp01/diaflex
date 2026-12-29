import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown, ArrowUp, Box, ChevronRight, Columns2, FilePlus, FileText, ListCollapse,
  Network, Pencil, PenTool, Plus, Rows3, Trash2,
} from 'lucide-react';
import { useWorkspace } from '../store/workspaceStore';
import type { LeafBlock, PageBlock, ToggleBlock } from '../types/model';
import { Popover } from './Popover';
import { ColumnsBlockView } from './ColumnsBlockView';
import type { useToggleState } from './useToggleState';
import '../styles/toggle.css';

const choices = [
  ['markdown', 'Text', FileText],
  ['diagram', 'Diagram', Network],
  ['sketch', 'Sketch', PenTool],
  ['scene', '3D', Box],
  ['columns', 'Columns', Columns2],
  ['toggle', 'Toggle', ListCollapse],
] as const;

interface BlockListProps {
  pageId: string;
  blocks: PageBlock[];
  parentToggleId?: string;
  renderLeaf: (leaf: LeafBlock) => ReactNode;
  toggles: ReturnType<typeof useToggleState>;
  isActive: boolean;
  onAddPage?: () => void;
}

/** A page and a disclosure body share the same block controls and canvas renderers. */
export function BlockList(props: BlockListProps) {
  const { pageId, blocks, parentToggleId, renderLeaf, onAddPage } = props;
  const { editMode, addBlock, wrapInToggle, moveBlock, splitBlockIntoColumns, deleteBlock } = useWorkspace();

  function renderBlock(block: PageBlock): ReactNode {
    if (block.type === 'columns') return <ColumnsBlockView pageId={pageId} block={block} renderChild={renderBlock} />;
    if (block.type === 'toggle') return (
      <ToggleView pageId={pageId} block={block} isActive={props.isActive} toggles={props.toggles}>
        <BlockList {...props} blocks={block.blocks} parentToggleId={block.id} onAddPage={undefined} />
      </ToggleView>
    );
    return renderLeaf(block);
  }

  const insertZone = (after: string) => (
    <div className="block-insert-zone">
      <div className="block-insert-line" />
      <div className="block-insert-pills">
        {choices.map(([type, label]) => (
          <button key={type} type="button" className="insert-pill"
            onClick={() => addBlock(pageId, type, after, { parentToggleId })}>
            <Plus size={11} /> {label}
          </button>
        ))}
      </div>
      <div className="block-insert-line" />
    </div>
  );

  return <>
    <div className={`block-list${editMode ? ' is-editing' : ''}`}>
      {editMode && blocks.length > 0 && insertZone('__START__')}
      {blocks.map((block, i) => (
        <Fragment key={block.id}>
          <div className="block-wrapper" data-block-id={block.id} data-block-type={block.type}>
            {editMode && (
              <div className="block-controls">
                <button type="button" className="icon-btn" disabled={!i} title="Move block up"
                  onClick={() => moveBlock(pageId, block.id, 'up')}><ArrowUp size={12} /></button>
                <button type="button" className="icon-btn" disabled={i === blocks.length - 1} title="Move block down"
                  onClick={() => moveBlock(pageId, block.id, 'down')}><ArrowDown size={12} /></button>
                {block.type !== 'columns' && (
                  <button type="button" className="icon-btn" title="Split into 2 side-by-side columns"
                    onClick={() => splitBlockIntoColumns(pageId, block.id)}><Columns2 size={12} /></button>
                )}
                {block.type !== 'toggle' && (
                  <button type="button" className="icon-btn" title="Wrap in toggle" aria-label="Wrap in toggle"
                    onClick={() => wrapInToggle(pageId, block.id)}><ListCollapse size={12} /></button>
                )}
                <button type="button" className="icon-btn danger" title="Delete block"
                  onClick={() => deleteBlock(pageId, block.id)}><Trash2 size={12} /></button>
              </div>
            )}
            {renderBlock(block)}
            {parentToggleId && block.type === 'markdown' && (
              <button type="button" className="toggle-guide" aria-label="Collapse section" title="Collapse section"
                onKeyDown={e => { if (e.key === ' ') e.stopPropagation(); }}
                onClick={e => {
                  const heading = e.currentTarget.closest('.toggle-block')
                    ?.querySelector<HTMLButtonElement>(':scope > .toggle-heading > .toggle-summary');
                  props.toggles.setOpen(parentToggleId, false);
                  heading?.scrollIntoView({ block: 'nearest' });
                  if (e.detail === 0) heading?.focus();
                }} />
            )}
          </div>
          {editMode && insertZone(block.id)}
        </Fragment>
      ))}
    </div>
    {editMode && !parentToggleId && (
      <div className="add-block-row">
        {choices.map(([type, label, Icon]) => (
          <button key={type} type="button" className="btn btn-sm"
            onClick={() => addBlock(pageId, type)}>
            <Icon size={13} /> Add {label}
          </button>
        ))}
        {onAddPage && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onAddPage}>
            <FilePlus size={13} /> New Subpage
          </button>
        )}
      </div>
    )}
  </>;
}

function ToggleView({ pageId, block, isActive, toggles, children }: Pick<BlockListProps, 'pageId' | 'isActive' | 'toggles'> & {
  block: ToggleBlock;
  children: ReactNode;
}) {
  const { editMode, addBlock, setToggleTitle, unwrapToggle, autoEditBlockId, clearAutoEdit } = useWorkspace();
  const { expanded, setOpen } = toggles;
  const open = expanded.has(block.id);
  const [draft, setDraft] = useState<string | null>(null);
  const bodyId = useId();
  const summary = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (isActive && autoEditBlockId === block.id) {
      setOpen(block.id, true);
      setDraft(block.title);
      clearAutoEdit();
    }
  }, [isActive, autoEditBlockId, block.id, block.title, setOpen, clearAutoEdit]);

  const append = (type: PageBlock['type']) => {
    setOpen(block.id, true);
    addBlock(pageId, type, undefined, { parentToggleId: block.id });
  };
  const finish = (save: boolean) => {
    const title = draft?.trim();
    if (save && title && title !== block.title) setToggleTitle(pageId, block.id, title);
    setDraft(null);
  };
  return <div className="toggle-block">
    <div className="toggle-heading">
      <button type="button" className="toggle-summary" ref={summary}
        aria-expanded={open} aria-controls={bodyId}
        aria-label={draft !== null ? block.title : undefined}
        onClick={e => {
          setOpen(block.id, !open);
          // After a mouse click, Space should ask about the page again. From the keyboard it still folds.
          if (e.detail > 0) e.currentTarget.blur();
        }}
        onKeyDown={e => {
          // Space activates this button instead of starting a new capture.
          if (e.key === ' ') e.stopPropagation();
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            setOpen(block.id, e.key === 'ArrowRight');
          }
          if (editMode && e.key === 'F2') setDraft(block.title);
        }}>
        <ChevronRight size={16} aria-hidden="true" />
        {draft === null && <span>{block.title}</span>}
      </button>
      {draft !== null && (
        <input className="toggle-title-input" autoFocus aria-label="Toggle title" value={draft}
          onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.target.value)}
          onBlur={() => finish(true)} onKeyDown={e => {
            if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
            e.preventDefault();
            e.stopPropagation();
            finish(e.key === 'Enter');
            requestAnimationFrame(() => summary.current?.focus({ preventScroll: true }));
          }} />
      )}
      {editMode && draft === null && <>
        <Popover label="Add inside toggle" button={<Plus size={14} />}>
          {choices.map(([type, label, Icon]) => (
            <button key={type} type="button" onClick={() => append(type)}>
              <Icon size={14} /> Add {label}
            </button>
          ))}
        </Popover>
        <button type="button" className="icon-btn" title="Rename toggle" aria-label="Rename toggle"
          onClick={() => setDraft(block.title)}><Pencil size={13} /></button>
        <button type="button" className="icon-btn" title="Unwrap toggle" aria-label="Unwrap toggle"
          onClick={() => unwrapToggle(pageId, block.id)}><Rows3 size={13} /></button>
      </>}
    </div>
    <div className="toggle-content" id={bodyId} hidden={!open}>
      {open && (block.blocks.length ? children : (
        <div className="toggle-empty">
          {editMode ? (
            <button type="button" className="insert-pill" onClick={() => append('markdown')}>
              <Plus size={11} /> Add text
            </button>
          ) : 'Empty toggle'}
        </div>
      ))}
    </div>
  </div>;
}
