import { ActionIcon, AspectRatio, Badge, Card, Group, Image, Overlay, Text } from '@mantine/core';
import { useHover } from '@mantine/hooks';
import { openContextModal } from '@mantine/modals';
import { IconCircleCheck, IconPencil, IconPhoto } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/TripCard.module.css';
import { getAttachmentUrl, uploadTripCoverImage } from '@src/lib/api';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { formatTripDates } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';

// Earthy pairs that sit well under white text in light and dark
const gradients = [
  ['#d4a373', '#b5653c'],
  ['#7b9484', '#4a6354'],
  ['#8792a9', '#41506c'],
  ['#66b7b0', '#1d7d78'],
  ['#b9a5a5', '#765252'],
  ['#c8a26a', '#7d5b2a'],
];

const placeholderGradient = (seed: string) => {
  const sum = [...seed].reduce((total, char) => total + char.charCodeAt(0), 0);
  const [from, to] = gradients[sum % gradients.length];
  return `linear-gradient(135deg, ${from}, ${to})`;
};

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
        <div className={classes.placeholder} style={{ background: placeholderGradient(trip.id) }}>
          <IconPhoto stroke={1.5} aria-hidden />
        </div>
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
  const phaseLabel = useTripPhaseLabel();
  const { id, name, destinations } = trip;
  const places = (destinations || []).map((destination) => destination.name).filter(Boolean);

  return (
    <Card
      withBorder
      p={0}
      className={classes.card}
      role="link"
      tabIndex={0}
      aria-label={name}
      onClick={(event) => {
        navigateFunction(`/trips/${id}`);
        event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          navigateFunction(`/trips/${id}`);
        }
      }}
    >
      <div className={classes.cover}>
        <TripCoverImage trip={trip} onSave={onSave} />
        <Badge className={classes.badge} size="sm" variant="filled">
          {phaseLabel(trip)}
        </Badge>
      </div>

      <div className={classes.body}>
        <Text className={classes.name} lineClamp={1}>
          {name}
        </Text>
        <Text c="dimmed" size="xs" className="surmai-numbers" lineClamp={1}>
          {formatTripDates(trip)}
          {places.length > 0 && ` · ${places.join(', ')}`}
        </Text>
        {savedOffline && (
          <Group gap={4} mt={6}>
            <IconCircleCheck size={14} color="var(--mantine-color-green-6)" />
            <Text size="xs" c="dimmed">
              {t('offline_available', 'Available offline')}
            </Text>
          </Group>
        )}
      </div>
    </Card>
  );
}
