import { VisuallyHidden } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';

import classes from '@src/components/nav/PageChange.module.css';

const focusMain = () => document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });

/** The first thing Tab reaches: past the menu and the header, straight to the page. */
export const SkipLink = () => {
  const { t } = useTranslation();
  return (
    <a
      href="#main"
      className={classes.skip}
      onClick={(event) => {
        // The page's hash says which tab is open, so it has to stay
        event.preventDefault();
        focusMain();
      }}
    >
      {t('skip_to_content', 'Skip to content')}
    </a>
  );
};

/**
 * What a browser does by itself when it loads a page, and a single-page app has
 * to do: say the new page's title to a screen reader, and start Tab in the page
 * rather than leave it in the menu.
 */
export const PageChange = () => {
  const { pathname } = useLocation();
  const shown = useRef(pathname);
  const [title, setTitle] = useState('');

  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    // A page that put the cursor in a field itself knows better
    if (!document.querySelector('main')?.contains(document.activeElement)) focusMain();
  }, [pathname]);

  useEffect(() => {
    let timer: number | undefined;
    // A trip sets its title once it has loaded, so wait for the last change
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setTitle(document.title), 400);
    });
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <VisuallyHidden role="status" data-testid="page-announcer">
      {title}
    </VisuallyHidden>
  );
};
