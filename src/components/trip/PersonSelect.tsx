import { Button, Group, Select, Text } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { TravellerProfile } from '@src/types/trips.ts';

/**
 * One of the trip's travelers, on a line under the field it goes with. It is
 * optional and starts as a small button to add it, unless it is open already.
 */
export const PersonSelect = ({
  label,
  tripTravellers,
  open: startsOpen = false,
  value,
  defaultValue,
  onChange,
}: {
  label: string;
  tripTravellers: TravellerProfile[];
  open?: boolean;
  value?: string | null;
  defaultValue?: string | null;
  onChange: (id: string | null) => void;
}) => {
  const { t } = useTranslation();
  const labelId = useId();
  const chosen = value || defaultValue;
  const [added, setAdded] = useState(false);

  if (tripTravellers.length === 0) return null;

  if (!startsOpen && !added && !chosen) {
    return (
      <Button
        variant="subtle"
        size="compact-xs"
        leftSection={<IconPlus size={13} />}
        ml={-6}
        mt={4}
        onClick={() => setAdded(true)}
      >
        {label}
      </Button>
    );
  }

  const people = tripTravellers.map((traveller) => ({ value: traveller.id, label: traveller.legalName }));
  if (chosen && !people.some((person) => person.value === chosen)) {
    // No longer on the trip, or not shared with this user
    people.push({ value: chosen, label: t('list_other_traveller', 'Another traveler') });
  }

  return (
    <Group gap="xs" mt={6} wrap="nowrap">
      <Text id={labelId} size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
        {label}
      </Text>
      <Select
        aria-labelledby={labelId}
        size="xs"
        variant="filled"
        placeholder={t('choose', 'Choose')}
        data={people}
        clearable
        autoFocus={added}
        style={{ flex: '0 1 200px' }}
        {...(value === undefined ? { defaultValue } : { value })}
        onChange={onChange}
      />
    </Group>
  );
};
