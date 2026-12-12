import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// Native top layer keeps a menu inside its editor (blur, dialog, keyboard)
// while escaping the pane and canvas overflow clips.
export function Popover({ label, button, children, className = '', onClose }: {
  label: string;
  button: ReactNode;
  children: ReactNode;
  className?: string;
  onClose?: () => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const el = panel.current!;
    const place = () => {
      const r = trigger.current!.getBoundingClientRect();
      const below = innerHeight - r.bottom;
      el.style.maxHeight = Math.max(50, Math.max(r.top, below) - 14) + 'px';
      el.style.top = (below >= el.offsetHeight + 8 || below >= r.top ? r.bottom + 4 : r.top - el.offsetHeight - 4) + 'px';
      el.style.left = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, r.right - el.offsetWidth)) + 'px';
    };
    place();
    el.querySelector<HTMLElement>('input,button:not(:disabled)')?.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(el);
    const close = (e: Event) => { if (!el.contains(e.target as Node)) el.hidePopover(); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" className="icon-btn" title={label} aria-label={label}
      popoverTarget={id} aria-expanded={open}>{button}</button>
    <div id={id} ref={panel} popover="auto" className={'study-popover scroller ' + className}
      onToggle={e => {
        setOpen(e.newState === 'open');
        if (e.newState === 'closed') onClose?.();
      }}
      onClick={e => {
        if ((e.target as HTMLElement).closest('button') && panel.current?.isConnected) panel.current.hidePopover();
      }}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.defaultPrevented || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }}>
      {open && children}
    </div>
  </>;
}
