import { Group, Kbd, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

export const ShortcutsHelp = () => {
  const { t } = useTranslation();
  const groups: [string, [string[], string][]][] = [
    [
      t('shortcuts_everywhere', 'Everywhere'),
      [
        [['Ctrl', 'K'], t('shortcut_jump', 'Jump to a trip or page')],
        [['/'], t('shortcut_jump', 'Jump to a trip or page')],
        [['N'], t('shortcut_new_trip', 'New trip')],
        [['?'], t('shortcut_help', 'Show these shortcuts')],
      ],
    ],
    [
      t('shortcuts_trip', 'On a trip'),
      [
        [['1', '–', '6'], t('shortcut_tabs', 'Switch tabs')],
        [['E'], t('shortcut_edit_trip', 'Edit the trip')],
        [['J', '/', 'K'], t('shortcut_days', 'Next or previous day in the itinerary')],
      ],
    ],
    [
      t('shortcuts_forms', 'In a form'),
      [
        [['Ctrl', 'Enter'], t('shortcut_save', 'Save')],
        [['Esc'], t('shortcut_close', 'Close without saving')],
      ],
    ],
  ];
  return (
    <Stack gap="md">
      {groups.map(([title, rows]) => (
        <div key={title}>
          <Text size="xs" fw={700} tt="uppercase" c="dimmed" mb={4}>
            {title}
          </Text>
          {rows.map(([keys, label], index) => (
            <Group key={index} justify="space-between" py={3}>
              <Text size="sm">{label}</Text>
              <Group gap={4}>
                {keys.map((key, i) =>
                  key === '–' || key === '/' ? (
                    <Text key={i} size="xs" c="dimmed">
                      {key === '/' && keys.length > 1 ? '/' : key}
                    </Text>
                  ) : (
                    <Kbd key={i} size="xs">
                      {key}
                    </Kbd>
                  )
                )}
              </Group>
            </Group>
          ))}
        </div>
      ))}
      <Text size="xs" c="dimmed">
        {t('shortcuts_note', 'Shortcuts wait while you type in a field. On a Mac, Cmd works in place of Ctrl.')}{' '}
        {t('shortcuts_note_off', 'You can turn the single-key ones off in your profile.')}
      </Text>
    </Stack>
  );
};
