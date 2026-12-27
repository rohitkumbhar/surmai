import { Alert, Button, Group, Loader, Modal, Radio, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { listPackingLists } from '@src/lib/api';
import { monthYearFormat } from '@src/lib/dateLanguage.ts';
import { packingToCopy } from '@src/lib/tripLists.ts';

import type { TripLists } from '@src/components/trip/notes/useTripLists.ts';
import type { PackingList } from '@src/lib/api';
import type { Trip } from '@src/types/trips.ts';

/** Starts this trip's packing list from the one of an earlier trip. */
export const CopyPackingModal = ({
  trip,
  lists,
  opened,
  onClose,
}: {
  trip: Trip;
  lists: TripLists;
  opened: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile, offline } = useSurmaiContext();
  const [chosenId, setChosenId] = useState<string>();
  const [copying, setCopying] = useState(false);

  const { data, isPending, isError } = useQuery<PackingList[]>({
    queryKey: ['listPackingLists', trip.id],
    queryFn: () => listPackingLists(trip.id),
    enabled: opened && !offline,
    // Another trip's list may have changed since this was last open
    staleTime: 0,
  });

  const chosen = data?.find((list) => list.trip.id === chosenId) || data?.[0];
  const toCopy = chosen ? packingToCopy(chosen.items, lists.items || [], trip.travellers) : [];

  const copy = async () => {
    setCopying(true);
    const first = Date.now();
    // Each one is on this trip once it is saved, so after a failure a second try copies the rest
    const saved = await Promise.all(
      toCopy.map((item, index) => lists.add({ ...item, kind: 'packing', position: first + index }))
    );
    setCopying(false);
    if (saved.every(Boolean)) onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('list_copy_title', 'Copy a packing list')}
      size="lg"
      fullScreen={isMobile}
    >
      <Stack>
        {offline ? (
          <Alert color="gray">{t('offline_needs_server', 'Needs a connection to your server')}</Alert>
        ) : isError ? (
          <Alert color="red">{t('list_copy_failed', 'Could not load your other trips. Try again.')}</Alert>
        ) : isPending ? (
          <Loader type="dots" size="sm" />
        ) : data.length === 0 ? (
          <Text size="sm">{t('list_copy_none', 'None of your other trips has a packing list yet.')}</Text>
        ) : (
          <>
            <Radio.Group
              label={t('list_copy_from', 'Copy from')}
              value={chosen?.trip.id}
              onChange={setChosenId}
              readOnly={copying}
            >
              <Stack gap="xs" mt="xs">
                {data.map(({ trip: other, items }) => (
                  <Radio
                    key={other.id}
                    value={other.id}
                    label={other.name}
                    description={[
                      dayjs(other.startDate).format(monthYearFormat()),
                      t('list_items_count', '{{count}} items', { count: items.length }),
                    ].join(' · ')}
                  />
                ))}
              </Stack>
            </Radio.Group>
            <Text size="sm" c="dimmed">
              {toCopy.length === 0
                ? t('list_copy_nothing', 'Everything on that list is on this one already.')
                : t(
                    'list_copy_hint',
                    'Nothing will be ticked. What belongs to someone who is not on this trip becomes shared.'
                  )}
            </Text>
          </>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            {t('cancel', 'Cancel')}
          </Button>
          {toCopy.length > 0 && !offline && (
            <Button loading={copying} onClick={copy}>
              {t('list_copy_items', 'Copy {{count}} items', { count: toCopy.length })}
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
};
