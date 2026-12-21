import { modals } from '@mantine/modals';
import i18n from 'i18next';
import { createElement } from 'react';

import { ShortcutsHelp } from '@src/components/nav/ShortcutsHelp.tsx';

export const JUMP_EVENT = 'surmai:jump';

/** Opens the jump-to dialog from anywhere, such as the header button. */
export const openJumpTo = () => window.dispatchEvent(new Event(JUMP_EVENT));

/** The list of keyboard shortcuts, from the account menu or with "?". */
export const openShortcutsHelp = () =>
  modals.open({
    modalId: 'keyboard-shortcuts',
    title: i18n.t('keyboard_shortcuts', 'Keyboard shortcuts'),
    size: 'md',
    children: createElement(ShortcutsHelp),
  });
