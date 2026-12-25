import { Switch } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { saveSingleKeyShortcuts, singleKeyShortcutsOn } from '@src/lib/singleKeyShortcuts.ts';

/** Applied at once and kept on the device, like the text size. */
export const ShortcutsSetting = () => {
  const { t } = useTranslation();
  const [on, setOn] = useState(singleKeyShortcutsOn);

  return (
    <Switch
      mt="md"
      checked={on}
      onChange={(event) => {
        setOn(event.currentTarget.checked);
        saveSingleKeyShortcuts(event.currentTarget.checked);
      }}
      label={t('single_key_shortcuts', 'Single-key shortcuts')}
      description={t(
        'single_key_shortcuts_desc',
        'Keys such as N for a new trip. Turn them off if you press them by accident. On this device only'
      )}
    />
  );
};
