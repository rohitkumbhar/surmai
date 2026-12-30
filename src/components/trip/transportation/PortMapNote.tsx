import { Group, Text } from '@mantine/core';
import { IconMapPinOff } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { toLatLng } from '@src/components/trip/map/tripMapData.ts';

/** A note under a port without a location, which the trip map cannot show. Nothing while none is picked. */
export const PortMapNote = ({ place }: { place: unknown }) => {
  const { t } = useTranslation();
  if (!place || toLatLng(place)) {
    return null;
  }
  return (
    <Group gap={4} mt={4} wrap="nowrap" c="dimmed" data-testid="port-not-on-map">
      <IconMapPinOff size={14} aria-hidden />
      <Text size="xs">{t('cruise_port_not_on_map', "This port has no location, so it won't appear on the map")}</Text>
    </Group>
  );
};
