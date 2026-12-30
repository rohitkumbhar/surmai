import { Anchor, Badge, Button, Group } from '@mantine/core';
import { IconPlaneTilt } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { airTrailProblem } from '@src/components/airtrail/airTrailProblem.ts';
import { airTrailLinksKey, useAirTrail, useAirTrailLinks } from '@src/components/airtrail/useAirTrail.ts';
import { addFlightToAirTrail, unlinkAirTrailFlight } from '@src/lib/api';
import { useFlightStatus } from '@src/lib/hooks/useFlightStatus.ts';
import { fromStored, instant } from '@src/lib/localTime.ts';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { Transportation } from '@src/types/trips.ts';

/**
 * Whether a flight has landed: its arrival, at the clock of the airport, is
 * past. Without a zone, the clock is read as if it were here.
 */
const landed = (transportation: Transportation, now = dayjs()) => {
  const { arrivalTime, arrivalTimezone, departureTime, departureTimezone } = transportation;
  const at =
    instant(arrivalTime, arrivalTimezone) ||
    (arrivalTime ? undefined : instant(departureTime, departureTimezone)) ||
    dayjs(fromStored(arrivalTime) || fromStored(departureTime) || null);
  return at.isValid() && at.isBefore(now);
};

type Props = {
  tripId: string;
  transportation: Transportation;
};

/**
 * Says that a flight is in the user's AirTrail, or offers to add it once it
 * has landed. Nothing is added to AirTrail unless they press the button.
 * A link can be undone, for a flight picked by mistake or rebooked.
 */
export const AirTrailFlightLine = (props: Props) => {
  const { airtrailEnabled, offline } = useSurmaiContext();
  return airtrailEnabled && !offline ? <FlightLine {...props} /> : null;
};

const FlightLine = ({ tripId, transportation }: Props) => {
  const { t } = useTranslation();
  const { ready, status } = useAirTrail();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const airtrailId = useAirTrailLinks(tripId)[transportation.id];
  // The live status, on the days it flies, knows better than the booked times
  const liveStatus = useFlightStatus(transportation)?.status;
  const title = t('airtrail_title', 'AirTrail');

  if (!ready) return null;

  const unlink = async () => {
    setBusy(true);
    try {
      await unlinkAirTrailFlight(tripId, transportation.id);
      await queryClient.invalidateQueries({ queryKey: airTrailLinksKey(tripId) });
      await queryClient.invalidateQueries({ queryKey: ['airtrailFlights', tripId] });
    } catch (error) {
      showErrorNotification({ error, title, message: t('airtrail_unlink_failed', 'Could not unlink the flight') });
    } finally {
      setBusy(false);
    }
  };

  if (airtrailId) {
    return (
      <Group gap={6}>
        <Badge variant="light" color="teal" leftSection={<IconPlaneTilt size={12} />}>
          {t('airtrail_in', 'In AirTrail')}
        </Badge>
        {status?.server && (
          <Anchor href={`${status.server}/?flight=${airtrailId}`} target="_blank" rel="noopener noreferrer" size="xs">
            {t('airtrail_open', 'Open AirTrail')}
          </Anchor>
        )}
        <Button size="compact-xs" variant="subtle" color="gray" onClick={unlink} loading={busy}>
          {t('airtrail_unlink', 'Unlink')}
        </Button>
      </Group>
    );
  }

  if (!landed(transportation) || (liveStatus && liveStatus !== 'landed')) return null;

  // An answer that did not come may still mean AirTrail took the flight
  const lost = t(
    'airtrail_add_lost',
    'Surmai did not hear back from AirTrail. Check whether the flight is in AirTrail before you try again.'
  );
  const add = async () => {
    setBusy(true);
    try {
      const answer = await addFlightToAirTrail(tripId, transportation.id);
      if (answer.state === 'ok' || answer.state === 'already') {
        showSaveSuccessNotification({ title, message: t('airtrail_added', 'The flight is in your AirTrail now.') });
        await queryClient.invalidateQueries({ queryKey: airTrailLinksKey(tripId) });
      } else {
        const message = answer.state === 'unreachable' ? lost : airTrailProblem(answer.state, t);
        showErrorNotification({ title, message, error: answer.state });
      }
    } catch (error) {
      showErrorNotification({ error, title, message: lost });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="compact-xs"
      variant="light"
      leftSection={<IconPlaneTilt size={13} />}
      onClick={add}
      loading={busy}
      style={{ alignSelf: 'flex-start' }}
    >
      {t('airtrail_add', 'Add to AirTrail')}
    </Button>
  );
};
