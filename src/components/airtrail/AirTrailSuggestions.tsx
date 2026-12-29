import { Button, Group, Paper, Stack, Text } from '@mantine/core';
import { IconPlaneTilt } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { airTrailProblem } from '@src/components/airtrail/airTrailProblem.ts';
import { useAirTrail, useAirTrailLinks } from '@src/components/airtrail/useAirTrail.ts';
import { DatePickerInput } from '@src/components/util/DateFields.tsx';
import { listAirTrailFlights } from '@src/lib/api';

import type { AirTrailSuggestion } from '@src/types/airtrail.ts';

const clock = (local?: string) => (local ? local.slice(11, 16) : '');

type Props = {
  tripId: string;
  /** The flight being changed, which is left alone once the user linked it */
  transportationId?: string;
  /** The day to look at first, as YYYY-MM-DD */
  day?: string;
  onPick: (flight: AirTrailSuggestion) => void;
};

/**
 * The user's flights in AirTrail on a day, offered to fill in the flight form.
 * Nothing is shown unless they connected their account, and nothing is asked
 * while AirTrail is off.
 */
export const AirTrailSuggestions = (props: Props) => {
  const { airtrailEnabled, offline } = useSurmaiContext();
  return airtrailEnabled && !offline ? <Suggestions {...props} /> : null;
};

const Suggestions = ({ tripId, transportationId, day: startDay, onPick }: Props) => {
  const { t } = useTranslation();
  const { ready } = useAirTrail();
  const links = useAirTrailLinks(tripId);
  const [day, setDay] = useState<string | null>(startDay || null);
  const [picked, setPicked] = useState<number>();

  const { data, isFetching, isError } = useQuery({
    queryKey: ['airtrailFlights', tripId, day],
    queryFn: () => listAirTrailFlights(tripId, day as string),
    enabled: ready && !!day,
    staleTime: 60 * 1000,
  });

  if (!ready || (transportationId && links[transportationId])) return null;

  const flights = data?.flights || [];
  let note: string | undefined;
  if (isError || (data && data.state !== 'ok')) {
    note = airTrailProblem(data?.state, t);
  } else if (data && day && flights.length === 0) {
    note = t('airtrail_no_flights', 'No flights of yours in AirTrail on this day.');
  }

  return (
    <Paper withBorder p="sm" radius="md" data-testid="airtrail-suggestions">
      <Stack gap="xs">
        <Group gap="sm" align="flex-end" wrap="wrap">
          <Group gap={6} wrap="nowrap" style={{ alignSelf: 'center' }}>
            <IconPlaneTilt size={16} />
            <Text size="sm" fw={600}>
              {t('airtrail_fill_from', 'Fill in from AirTrail')}
            </Text>
          </Group>
          <DatePickerInput
            size="xs"
            valueFormat="ll"
            label={t('airtrail_day', 'Day of the flight')}
            value={day}
            onChange={(value) => {
              setDay(value ? dayjs(value).format('YYYY-MM-DD') : null);
              setPicked(undefined);
            }}
            clearable
            style={{ minWidth: 160 }}
          />
        </Group>
        {isFetching && (
          <Text size="xs" c="dimmed">
            {t('airtrail_looking', 'Looking in AirTrail…')}
          </Text>
        )}
        {!isFetching && note && (
          <Text size="xs" c="dimmed" role="status">
            {note}
          </Text>
        )}
        {!isFetching && flights.length > 0 && (
          <Group gap="xs">
            {flights.map((flight) => (
              <Button
                key={flight.airtrailId}
                size="compact-sm"
                variant={picked === flight.airtrailId ? 'filled' : 'light'}
                disabled={!!flight.linked}
                title={flight.linked ? t('airtrail_already_on_trip', 'Already on this trip') : undefined}
                onClick={() => {
                  setPicked(flight.airtrailId);
                  onPick(flight);
                }}
              >
                {[
                  flight.flightNumber,
                  `${flight.originCode || '?'} → ${flight.destinationCode || '?'}`,
                  clock(flight.departureTime),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Button>
            ))}
          </Group>
        )}
      </Stack>
    </Paper>
  );
};
