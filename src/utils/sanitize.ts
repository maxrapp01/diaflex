let domPurifyPromise: Promise<typeof import('dompurify').default> | null = null;

function loadDOMPurify() {
  domPurifyPromise ??= import('dompurify').then((mod) => mod.default ?? (mod as unknown as typeof import('dompurify').default));
  return domPurifyPromise;
}

const ALLOWED_ELEMENTS = [
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr',
  'strong', 'em', 'del', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'span', 'div', 'input', 'label',
];

const ALLOWED_ATTRIBUTES = ['class', 'href', 'target', 'rel', 'type', 'checked', 'disabled'];

type ElementWithSetHTML = Element & {
  setHTML?: (
    input: string,
    options?: { sanitizer?: { elements: string[]; attributes: string[] } }
  ) => void;
};

/**
 * Safely sanitizes and inserts rendered Markdown HTML using the native Sanitizer API
 * (Element.prototype.setHTML) when available, lazily falling back to DOMPurify with
 * matching stripping semantics.
 */
export async function safeSetHTML(el: HTMLElement, html: string): Promise<void> {
  if ('setHTML' in Element.prototype) {
    (el as ElementWithSetHTML).setHTML!(html, {
      sanitizer: {
        elements: ALLOWED_ELEMENTS,
        attributes: ALLOWED_ATTRIBUTES,
      },
    });
  } else {
    const DOMPurify = await loadDOMPurify();
    el.innerHTML = DOMPurify.sanitize(html, {
      ALLOWED_TAGS: [...ALLOWED_ELEMENTS, '#text'],
      ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: false,
    });
  }
}
