import { Button, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { countAirlines, countAirports, countPlaces, loadAirlines, loadAirports, loadCities } from '@src/lib/api';
import { clearLoadingNotification, showLoadingNotification } from '@src/lib/notifications.tsx';

export const Datasets = () => {
  const [cityCount, setCityCount] = useState<number>(0);
  const [airportCount, setAirportCount] = useState<number>(0);
  const [airlineCount, setAirlineCount] = useState<number>(0);

  const { t } = useTranslation();
  useEffect(() => {
    countPlaces().then((count) => setCityCount(count));
    countAirports().then((count) => setAirportCount(count));
    countAirlines().then((count) => setAirlineCount(count));
  }, []);

  const cityLoadConfirmationModal = () =>
    modals.openConfirmModal({
      title: t('load_places_title', 'Loading Places Dataset'),
      children: (
        <Text size="sm">
          {t(
            'places_loading_info',
            'This action will load approximately 150000 places into your database and will take a long time.'
          )}
        </Text>
      ),
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onCancel: () => {},
      onConfirm: () => {
        const notificationId = showLoadingNotification({
          title: t('dataset', 'Dataset'),
          message: t('loading_places_dataset', 'Loading Places dataset'),
        });
        loadCities().then((results) => {
          clearLoadingNotification({
            id: notificationId,
            title: t('dataset', 'Dataset'),
            message: t('places_loaded', 'Number of places loaded: {{count}}', { count: results.count }),
          });
        });
      },
    });

  const airportsLoadConfirmationModal = () =>
    modals.openConfirmModal({
      title: t('load_airports_title', 'Loading Airports Dataset'),
      children: (
        <Text size="sm">
          {t(
            'loading_airports_info',
            'This action will load airport information into your database and will take a long time.'
          )}
        </Text>
      ),
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onCancel: () => {},
      onConfirm: () => {
        const notificationId = showLoadingNotification({
          title: t('dataset', 'Dataset'),
          message: t('loading_airports_dataset', 'Loading Airports dataset'),
        });

        loadAirports().then((results) => {
          setAirportCount(results.count);
          clearLoadingNotification({
            id: notificationId,
            title: t('dataset', 'Dataset'),
            message: t('airports_loaded', 'Number of airports loaded: {{count}}', { count: results.count }),
          });
        });
      },
    });

  const airlinesLoadConfirmationModal = () =>
    modals.openConfirmModal({
      title: t('load_airlines_title', 'Loading Airlines Dataset'),
      children: (
        <Text size="sm">
          {t(
            'loading_airlines_info',
            'This action will load airline information into your database and will take a long time.'
          )}
        </Text>
      ),
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onCancel: () => {},
      onConfirm: () => {
        const notificationId = showLoadingNotification({
          title: t('dataset', 'Dataset'),
          message: t('loading_airlines_dataset', 'Loading Airlines dataset'),
        });

        loadAirlines().then((results) => {
          clearLoadingNotification({
            id: notificationId,
            title: t('dataset', 'Dataset'),
            message: t('airlines_loaded', 'Number of airlines loaded: {{count}}', { count: results.count }),
          });
        });
      },
    });

  const loaded = (count: number, suffix: string) =>
    count > 0 && (
      <Text size="sm" c="dimmed" className="surmai-numbers">
        {count.toLocaleString()} {suffix}
      </Text>
    );

  return (
    <Stack>
      <SettingCard
        title={t('world_places_dataset', 'World Places')}
        description={
          <>
            {t(
              'places_dataset_info',
              'A list of possible destinations. This list requires a manual loading action since it may take a long time to load.'
            )}
            {loaded(cityCount, t('places_available_suffix', 'Places Available'))}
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
            {loaded(airportCount, t('airports_available_suffix', 'Airports Available'))}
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
            {loaded(airlineCount, t('airlines_available_suffix', 'Airlines Available'))}
          </>
        }
        control={
          airlineCount === 0 && (
            <Button onClick={airlinesLoadConfirmationModal}>{t('load_airlines', 'Load Airlines')}</Button>
          )
        }
      />
    </Stack>
  );
};
