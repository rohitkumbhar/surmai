import { useEffect, useRef } from 'react';

import classes from '@src/components/util/FormActions.module.css';

import type { ReactNode } from 'react';

/**
 * The Save and Cancel buttons of a form. They stay at the bottom of the
 * dialog while the fields scroll, Ctrl+Enter (Cmd+Enter) saves, and the
 * descriptions under the fields are read out rather than shown: in these
 * forms they repeat the labels, and the useful hints are placeholders.
 */
export const FormActions = ({
  children,
  justify = 'flex-end',
}: {
  children: ReactNode;
  justify?: 'flex-end' | 'space-between';
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form) return;
    form.dataset.compactForm = 'true';
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        // requestSubmit does not look at the button, which is disabled while saving
        const save = form.querySelector<HTMLButtonElement>('button[type="submit"]');
        if (event.repeat || !save || save.disabled) return;
        form.requestSubmit(save);
      }
    };
    form.addEventListener('keydown', onKeyDown);
    return () => form.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div ref={ref} className={classes.actions} style={{ justifyContent: justify }}>
      {children}
    </div>
  );
};
