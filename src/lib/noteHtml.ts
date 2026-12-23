import DOMPurify from 'dompurify';

/** What the notes editor writes, and the plain formatting older notes may have. */
const TAGS = [
  'p',
  'br',
  'hr',
  'div',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'strike',
  'mark',
  'sub',
  'sup',
  'code',
  'pre',
  'blockquote',
  'a',
  'ul',
  'ol',
  'li',
  'label',
  'input',
  'table',
  'colgroup',
  'col',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
];

const ATTRIBUTES = [
  'href',
  'target',
  'rel',
  'title',
  'style',
  'type',
  'checked',
  'disabled',
  'start',
  'colspan',
  'rowspan',
  'colwidth',
  'data-type',
  'data-checked',
  'data-color',
];

/** The styles the editor sets. Others could cover the page with something else. */
const STYLES = ['color', 'background-color', 'text-align', 'width', 'min-width'];

/**
 * Trip notes as HTML that is safe to put on the page. Everyone who can edit a
 * trip can save any HTML in its notes, and a script in it would run as whoever
 * opens the trip.
 */
export const cleanNotes = (html: string): string => {
  const body = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ATTRIBUTES,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM: true,
  }) as HTMLElement;

  body.querySelectorAll<HTMLElement>('[style]').forEach((element) => {
    const kept = STYLES.map((name) => [name, element.style.getPropertyValue(name)]).filter(([, value]) => value);
    element.removeAttribute('style');
    kept.forEach(([name, value]) => element.style.setProperty(name, value));
  });
  // The only input the editor writes is the box of a task
  body.querySelectorAll('input:not([type="checkbox"])').forEach((element) => element.remove());
  body.querySelectorAll('a[target]').forEach((link) => link.setAttribute('rel', 'noopener noreferrer nofollow'));

  return body.innerHTML;
};
