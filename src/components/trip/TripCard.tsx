import { ActionIcon, AspectRatio, Badge, Card, Group, Image, Overlay, Text } from '@mantine/core';
import { useHover } from '@mantine/hooks';
import { openContextModal } from '@mantine/modals';
import { IconCircleCheck, IconPencil, IconPhoto } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { nanoid } from 'nanoid';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/TripCard.module.css';
import { getAttachmentUrl, uploadTripCoverImage } from '@src/lib/api';

import type { Trip } from '@src/types/trips.ts';

export const TripCoverImage = ({ trip, onSave }: { trip: Trip; onSave: () => void }) => {
  const { hovered, ref } = useHover();
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const { coverImage } = trip;

  const [tripCoverImage, setTripCoverImage] = useState<string | undefined>(coverImage);

  return (
    <AspectRatio ratio={1920 / 800} pos="relative" ref={ref}>
      {tripCoverImage && (
        <Image src={getAttachmentUrl(trip, tripCoverImage, { thumb: '300x125' })} alt={'Cover Image'} fit={'cover'} />
      )}
      {!tripCoverImage && (
        <ActionIcon variant={'light'} aria-label={'Trip Details'} style={{ height: '100%' }}>
          <IconPhoto stroke={1.5} />
        </ActionIcon>
      )}
      {hovered && trip.canUpdate !== false && (
        <Overlay color="#000" backgroundOpacity={0.05}>
          <ActionIcon
            variant={'filled'}
            title={t('edit_cover_image', 'Edit Cover Image')}
            style={{ height: '100%' }}
            onClick={(e) => {
              e.stopPropagation();
              openContextModal({
                modal: 'uploadImageForm',
                title: t('trip_add_cover_image', 'Add Cover Image'),
                radius: 'md',
                withCloseButton: false,
                size: 'auto',
                fullScreen: isMobile,
                innerProps: {
                  aspectRatio: 1920 / 800,
                  saveUploadedImage: (uploadedImage: File | Blob) => {
                    uploadTripCoverImage(trip.id, uploadedImage).then((result) => {
                      setTripCoverImage(result.coverImage);
                      onSave();
                    });
                  },
                },
              });
            }}
          >
            <IconPencil stroke={1} />
          </ActionIcon>
        </Overlay>
      )}
    </AspectRatio>
  );
};

export function TripCard({
  trip,
  onSave,
  savedOffline = false,
}: {
  trip: Trip;
  onSave: () => void;
  savedOffline?: boolean;
}) {
  const navigateFunction = useNavigate();
  const { t } = useTranslation();
  const { id, name, destinations } = trip;

  const destinationBadge = destinations?.map((destination) => (
    <Badge variant="light" key={destination.id || nanoid()}>
      {destination.name}
    </Badge>
  ));

  const singleDay = dayjs(trip.endDate).startOf('day').isSame(trip.startDate);

  return (
    <Card
      withBorder
      radius={'md'}
      p={'md'}
      className={classes.card}
      onClick={(event) => {
        navigateFunction(`/trips/${id}`);
        event.preventDefault();
      }}
    >
      <Card.Section>
        <TripCoverImage trip={trip} onSave={onSave} />
      </Card.Section>

      <Card.Section className={classes.section} mt="md">
        <Group justify="apart">
          <Text fz="md" fw={'bold'}>
            {name}
          </Text>
        </Group>
        <Text c="dimmed" size="xs" tt="uppercase" fw={700}>
          {singleDay
            ? `${dayjs(trip.startDate).format('LL')}`
            : `${dayjs(trip.startDate).format('LL')} - ${dayjs(trip.endDate).format('LL')}`}
        </Text>
      </Card.Section>

      <Card.Section className={classes.section}>
        <Group gap={7} mt={'md'}>
          {destinationBadge}
        </Group>
        {savedOffline && (
          <Group gap={4} mt={'sm'}>
            <IconCircleCheck size={14} color="var(--mantine-color-green-6)" />
            <Text size="xs" c="dimmed">
              {t('offline_available', 'Available offline')}
            </Text>
          </Group>
        )}
      </Card.Section>
    </Card>
  );
}
