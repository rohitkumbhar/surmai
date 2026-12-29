import { Button, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import {
  countAirlines,
  countAirports,
  countPlaces,
  getSettingsForKey,
  loadAirlines,
  loadAirports,
  loadCities,
} from '@src/lib/api';
import { clearLoadingNotification, showLoadingNotification } from '@src/lib/notifications.tsx';

export const Datasets = () => {
  const [cityCount, setCityCount] = useState<number>(0);
  const [airportCount, setAirportCount] = useState<number>(0);
  const [airlineCount, setAirlineCount] = useState<number>(0);
  const [dates, setDates] = useState<Record<string, { at?: string }>>({});

  const { t } = useTranslation();
  useEffect(() => {
    getSettingsForKey<Record<string, { at?: string }>>('datasets').then((lists) => setDates(lists || {}));
    countPlaces().then((count) => setCityCount(count));
    countAirports().then((count) => setAirportCount(count));
    countAirlines().then((count) => setAirlineCount(count));
  }, []);

  const confirmLoading = (
    name: string,
    load: () => Promise<{ count: number }>,
    setCount: (count: number) => void,
    texts: { title: string; info: string; loading: string; done: (count: number) => string }
  ) =>
    modals.openConfirmModal({
      title: texts.title,
      children: <Text size="sm">{texts.info}</Text>,
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => {
        const title = t('dataset', 'Dataset');
        const id = showLoadingNotification({ title, message: texts.loading });
        load()
          .then(({ count }) => {
            setCount(count);
            setDates((before) => ({ ...before, [name]: { at: new Date().toISOString() } }));
            clearLoadingNotification({ id, title, message: texts.done(count) });
          })
          .catch(() => {
            const message = t('dataset_failed', 'It could not be loaded. The logs of the server say why.');
            clearLoadingNotification({ id, title, message, failed: true });
          });
      },
    });

  const cityLoadConfirmationModal = () =>
    confirmLoading('places', loadCities, setCityCount, {
      title: t('load_places_title', 'Loading Places Dataset'),
      info: t(
        'places_loading_info',
        'This action will load about 200,000 places into your database and replace the ones loaded before.'
      ),
      loading: t('loading_places_dataset', 'Loading Places dataset'),
      done: (count) => t('places_loaded', 'Number of places loaded: {{count}}', { count }),
    });

  const airportsLoadConfirmationModal = () =>
    confirmLoading('airports', loadAirports, setAirportCount, {
      title: t('load_airports_title', 'Loading Airports Dataset'),
      info: t(
        'loading_airports_info',
        'This action will load airport information into your database and will take a long time.'
      ),
      loading: t('loading_airports_dataset', 'Loading Airports dataset'),
      done: (count) => t('airports_loaded', 'Number of airports loaded: {{count}}', { count }),
    });

  const airlinesLoadConfirmationModal = () =>
    confirmLoading('airlines', loadAirlines, setAirlineCount, {
      title: t('load_airlines_title', 'Loading Airlines Dataset'),
      info: t(
        'loading_airlines_info',
        'This action will load airline information into your database and will take a long time.'
      ),
      loading: t('loading_airlines_dataset', 'Loading Airlines dataset'),
      done: (count) => t('airlines_loaded', 'Number of airlines loaded: {{count}}', { count }),
    });

  const loaded = (count: number, suffix: string, name: string) => {
    const at = dates[name]?.at;
    return (
      count > 0 && (
        <Text size="sm" c="dimmed" className="surmai-numbers">
          {count.toLocaleString()} {suffix}
          {at && ` · ${t('dataset_updated', 'updated {{date}}', { date: dayjs(at).format('ll') })}`}
        </Text>
      )
    );
  };

  return (
    <Stack>
      <SettingCard
        title={t('world_places_dataset', 'World Places')}
        description={
          <>
            {t('places_dataset_info', 'A list of possible destinations. Loading it takes a moment.')}
            {loaded(cityCount, t('places_available_suffix', 'Places Available'), 'places')}
            <Text size="xs" c="dimmed">
              {t('explorer_osm_credit', 'Places from OpenStreetMap contributors')}
            </Text>
          </>
        }
        control={
          <Button variant={cityCount > 0 ? 'default' : 'filled'} onClick={cityLoadConfirmationModal}>
            {cityCount > 0 ? t('reload_places', 'Reload Places') : t('load_places', 'Load Places')}
          </Button>
        }
      />
      <SettingCard
        title={t('world_airports_dataset', 'World Airports')}
        description={
          <>
            {t('airport_dataset_info', 'A list of medium and large airports around the world.')}
            {loaded(airportCount, t('airports_available_suffix', 'Airports Available'), 'airports')}
            <Text size="xs" c="dimmed">
              {t('airports_credit', 'Airports from OurAirports contributors')}
            </Text>
          </>
        }
        control={
          <Button variant={airportCount > 0 ? 'default' : 'filled'} onClick={airportsLoadConfirmationModal}>
            {airportCount > 0 ? t('reload_airports', 'Reload Airports') : t('load_airports', 'Load Airports')}
          </Button>
        }
      />
      <SettingCard
        title={t('world_airline_dataset', 'World Airlines')}
        description={
          <>
            {t('airline_dataset_info', 'A list of airlines around the world.')}
            {loaded(airlineCount, t('airlines_available_suffix', 'Airlines Available'), 'airlines')}
            <Text size="xs" c="dimmed">
              {t('airlines_credit', 'Airlines from OpenTravelData contributors')}
            </Text>
          </>
        }
        control={
          <Button variant={airlineCount > 0 ? 'default' : 'filled'} onClick={airlinesLoadConfirmationModal}>
            {airlineCount > 0 ? t('reload_airlines', 'Reload Airlines') : t('load_airlines', 'Load Airlines')}
          </Button>
        }
      />
    </Stack>
  );
};
