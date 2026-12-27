import { Button, Group, Text, Textarea } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/journal/Journal.module.css';

/** As many characters as the server takes. */
const MAX_LENGTH = 10000;

// What was typed and not saved, so that a look at another tab of the trip does
// not lose it. Gone once the app is closed or someone signs out.
const drafts = new Map<string, string>();

export const NoteEditor = ({
  draftKey,
  text = '',
  label,
  onSave,
  onClose,
}: {
  draftKey: string;
  text?: string;
  label: string;
  /** Tells whether the note was saved; when not, what was typed stays */
  onSave: (text: string) => Promise<boolean>;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [value, setValue] = useState(drafts.get(draftKey) ?? text);
  const [saving, setSaving] = useState(false);
  const ready = value.trim() !== '' && !saving;

  const close = () => {
    drafts.delete(draftKey);
    onClose();
  };

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    if (value.trim() === text || (await onSave(value.trim()))) close();
    else setSaving(false);
  };

  return (
    <div className={classes.editor}>
      <Textarea
        autosize
        minRows={3}
        maxRows={16}
        maxLength={MAX_LENGTH}
        data-autofocus
        autoFocus
        aria-label={label}
        placeholder={t('journal_placeholder', 'What do you want to remember about this day?')}
        description={t('journal_visible', 'Everyone on the trip can read this.')}
        inputWrapperOrder={['input', 'description']}
        value={value}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          drafts.set(draftKey, event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void save();
          }
        }}
      />
      <Group gap="xs" mt="xs">
        <Button size="compact-md" loading={saving} disabled={value.trim() === ''} onClick={save}>
          {t('save', 'Save')}
        </Button>
        <Button size="compact-md" variant="subtle" disabled={saving} onClick={close}>
          {t('cancel', 'Cancel')}
        </Button>
        {value.length > MAX_LENGTH * 0.9 && (
          <Text size="xs" c="dimmed">
            {value.length} / {MAX_LENGTH}
          </Text>
        )}
      </Group>
    </div>
  );
};
