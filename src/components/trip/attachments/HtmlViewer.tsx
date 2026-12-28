import DOMPurify from 'dompurify';
import { useEffect, useState } from 'react';

import styles from '@src/components/trip/attachments/HtmlViewer.module.css';
import { getHtmlFile } from '@src/lib/api';

/**
 * Comes before the document, so that it holds for all of it: no pictures from
 * elsewhere, which would tell a server that the file was opened, and links open
 * in a tab of their own.
 */
const HEAD = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'"><base target="_blank">`;

/**
 * An HTML document, such as a booking confirmation. Anyone can have written it,
 * so it is shown in a frame that keeps its styles off the rest of the page and
 * does not run scripts or send forms.
 */
export const HtmlViewer = ({ url, name }: { url: string; name: string }) => {
  const [htmlContents, setHtmlContents] = useState<string>();

  useEffect(() => {
    let active = true;
    getHtmlFile(url).then((text) => {
      if (active) setHtmlContents(HEAD + DOMPurify.sanitize(text, { WHOLE_DOCUMENT: true }));
    });
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <iframe
      className={styles.frame}
      title={name}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={htmlContents}
    />
  );
};
