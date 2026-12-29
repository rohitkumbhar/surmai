import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Group,
  SegmentedControl,
  Select,
  Skeleton,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconDeviceFloppy, IconRefresh, IconShieldLock } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { CATEGORIES } from '@src/components/trip/activities/explorer/categories.ts';
import { getPlacesExplorerStatus, getSettingsForKey, refreshPlacesExplorer, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

const settingsKey = 'places_explorer';
const statusKey = ['getPlacesExplorerStatus'];

/** The public one, run by Surmai's author. Suggested, and not used until an administrator turns the explorer on. */
const DEFAULT_GAZETTEER_URL = 'https://gazetteer.surmai.app';
const OWN_GAZETTEER_GUIDE = 'https://surmai.app/documentation/configuration/gazetteer';
const DEFAULT_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const DEFAULT_RADIUS_KM = 50;
/** As in backend/settings/places_explorer.go */
const RADIUS_CHOICES = [10, 25, 50];

type Settings = {
  enabled: boolean;
  /** Missing in settings from before there was a choice, when it was always Overpass */
  source?: 'gazetteer' | 'overpass';
  gazetteerUrl?: string;
  overpassUrl?: string;
  radiusKm?: number;
  hiddenCategories?: string[] | null;
};

type Values = {
  enabled: boolean;
  source: 'gazetteer' | 'overpass';
  gazetteerUrl: string;
  overpassUrl: string;
  radiusKm: string;
  categories: string[];
};

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !!url.host;
  } catch {
    return false;
  }
};

const isPublicGazetteer = (value: string) =>
  isHttpUrl(value.trim()) && new URL(value.trim()).host === new URL(DEFAULT_GAZETTEER_URL).host;

/**
 * The source that is in use or was chosen, and otherwise Gazetteer. Settings
 * from before there was a choice mean Overpass if the explorer is on, or if
 * someone entered a server of their own.
 */
const sourceFrom = (settings?: Settings | null): Values['source'] => {
  if (settings?.source) {
    return settings.source;
  }
  const ownOverpass = !!settings?.overpassUrl && settings.overpassUrl !== DEFAULT_OVERPASS_URL;
  return settings?.enabled || ownOverpass ? 'overpass' : 'gazetteer';
};

const valuesFrom = (settings?: Settings | null): Values => ({
  enabled: !!settings?.enabled,
  source: sourceFrom(settings),
  gazetteerUrl: settings?.gazetteerUrl || DEFAULT_GAZETTEER_URL,
  overpassUrl: settings?.overpassUrl || DEFAULT_OVERPASS_URL,
  radiusKm: String(settings?.radiusKm || DEFAULT_RADIUS_KM),
  categories: CATEGORIES.map((category) => category.value as string).filter(
    (category) => !settings?.hiddenCategories?.includes(category)
  ),
});

/**
 * How many places there are, how old they are, and whether their source
 * answers. Looks again while some are on their way.
 */
const Status = ({ canRefresh }: { canRefresh: boolean }) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: status } = useQuery({
    queryKey: statusKey,
    queryFn: getPlacesExplorerStatus,
    refetchInterval: ({ state }) => (state.data?.waiting ? 3000 : 30_000),
  });
  const refresh = useMutation({
    mutationFn: async () => {
      // An answer from before would say that nothing is on its way
      await queryClient.cancelQueries({ queryKey: statusKey });
      return refreshPlacesExplorer();
    },
    onSuccess: (current) => queryClient.setQueryData(statusKey, current),
    onError: (error) =>
      showErrorNotification({
        title: t('failed', 'Failed'),
        message: t('places_explorer_refresh_failed', 'Could not refresh the places'),
        error,
      }),
  });
  if (!status) {
    return null;
  }

  const ago = (time: string) => (
    <time dateTime={time} title={new Date(time).toLocaleString(i18n.language)}>
      {dayjs(time).fromNow()}
    </time>
  );
  return (
    <Stack gap="xs" mt="lg" data-testid="places-explorer-status">
      <Group justify="space-between">
        <Text size="sm" fw={600}>
          {t('places_explorer_kept', 'Places on this server')}
        </Text>
        {canRefresh && (
          <Button
            variant="default"
            size="xs"
            leftSection={<IconRefresh size={14} />}
            loading={refresh.isPending}
            onClick={() => refresh.mutate()}
          >
            {t('places_explorer_refresh', 'Refresh places')}
          </Button>
        )}
      </Group>
      <Text size="sm">
        {t('places_explorer_status', '{{places}} places around the destinations of your trips, {{size}} MB', {
          places: status.places.toLocaleString(i18n.language),
          size: Math.max(0.1, status.bytes / 1_000_000).toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
        })}
      </Text>
      <Text size="sm" role="status">
        {status.waiting > 0
          ? t('places_explorer_waiting', '{{count}} map squares on their way', { count: status.waiting })
          : status.squares > 0 && !status.error && t('places_explorer_up_to_date', 'Everything has arrived')}
      </Text>
      <Text size="xs" c="dimmed" component="div">
        {status.checked && (
          <div>
            {t('places_explorer_checked', 'Last asked for new places:')} {ago(status.checked)}
          </div>
        )}
        {status.fetched && (
          <div>
            {t('places_explorer_fetched', 'Last places received:')} {ago(status.fetched)}
          </div>
        )}
        {status.updated && (
          <div>
            {t('places_explorer_updated', 'Made on {{date}} from: {{areas}}', {
              date: new Date(status.updated).toLocaleDateString(i18n.language),
              areas: status.areas?.join(', '),
            })}
          </div>
        )}
      </Text>
      {canRefresh && (
        <Text size="xs" c="dimmed">
          {t(
            'places_explorer_refresh_desc',
            'Surmai asks for new places once a day and fetches what changed. Refreshing fetches everything again now. People can go on using the places meanwhile.'
          )}
        </Text>
      )}
      {status.error && (
        <Alert color="orange" variant="light" title={t('places_explorer_no_answer', 'The source does not answer')}>
          {status.error}
        </Alert>
      )}
    </Stack>
  );
};

/** Where the destination explorer has its places from. Off until an administrator turns it on. */
export const PlacesExplorerSettingsCard = () => {
  const { t } = useTranslation();
  const { data: explorer, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: async () => (await getSettingsForKey<Settings>(settingsKey)) || null,
  });

  const form = useForm<Values>({
    initialValues: valuesFrom(),
    validate: {
      // What is not shown cannot be corrected, so it does not stand in the way of saving
      gazetteerUrl: (value, { enabled, source }) =>
        !enabled || source !== 'gazetteer' || isHttpUrl(value.trim())
          ? null
          : t('places_explorer_url_invalid', 'Use an http(s) address'),
      overpassUrl: (value, { enabled, source }) =>
        !enabled || source !== 'overpass' || isHttpUrl(value.trim())
          ? null
          : t('places_explorer_url_invalid', 'Use an http(s) address'),
    },
  });

  useEffect(() => {
    if (explorer) {
      form.setValues(valuesFrom(explorer));
      form.resetDirty(valuesFrom(explorer));
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explorer]);

  const save = (values: Values) =>
    setSettingsForKey(settingsKey, {
      ...explorer,
      enabled: values.enabled,
      source: values.source,
      gazetteerUrl: values.gazetteerUrl.trim(),
      overpassUrl: values.overpassUrl.trim(),
      radiusKm: Number(values.radiusKm),
      hiddenCategories: CATEGORIES.map((category) => category.value as string).filter(
        (category) => !values.categories.includes(category)
      ),
    })
      .then(() => {
        showSaveSuccessNotification({
          title: t('places_explorer', 'Destination explorer'),
          message: t('places_explorer_saved', 'Saved. Users see the change the next time Surmai is opened.'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('places_explorer_failed', 'Could not save the explorer settings'),
          error,
        });
      });

  if (explorer === undefined) {
    return <Skeleton h={160} />;
  }

  const fromGazetteer = form.values.source === 'gazetteer';
  return (
    <form onSubmit={form.onSubmit(save)} data-testid="places-explorer-settings">
      <SettingCard
        title={t('places_explorer_enable', 'Enable the destination explorer')}
        description={t(
          'places_explorer_desc',
          'Lets users browse a destination for things to do and add them to a trip. Surmai fetches the places around the destinations of current and upcoming trips ahead of time. They come from OpenStreetMap.'
        )}
        toggle={form.getInputProps('enabled', { type: 'checkbox' })}
        expanded={form.values.enabled}
        actions={
          <Button type="submit" leftSection={<IconDeviceFloppy size={14} />}>
            {t('save', 'Save')}
          </Button>
        }
      >
        <Stack gap="md">
          <div>
            <Text size="sm" fw={600} mb={6} id="places-explorer-source">
              {t('places_explorer_source', 'Where the places come from')}
            </Text>
            <SegmentedControl
              aria-labelledby="places-explorer-source"
              data={[
                { value: 'gazetteer', label: 'Gazetteer' },
                { value: 'overpass', label: 'Overpass' },
              ]}
              {...form.getInputProps('source')}
            />
          </div>

          {fromGazetteer ? (
            <>
              {isPublicGazetteer(form.values.gazetteerUrl) && (
                <Alert
                  variant="light"
                  color="orange"
                  icon={<IconShieldLock size={18} />}
                  title={t('places_explorer_public_gazetteer', 'This shares where your trips go')}
                >
                  {t(
                    'places_explorer_public_gazetteer_desc',
                    "{{host}} is run by Surmai's author. While the explorer is on, it sees the address of this server and which parts of the map its trips go to, in squares of about 55 km. It is not told who travels or when, and browsers do not contact it.",
                    { host: new URL(DEFAULT_GAZETTEER_URL).host }
                  )}{' '}
                  <Anchor
                    href={OWN_GAZETTEER_GUIDE}
                    target="_blank"
                    rel="noopener noreferrer"
                    inherit
                    c="inherit"
                    underline="always"
                  >
                    {t(
                      'places_explorer_public_gazetteer_own',
                      'To keep this to yourself, run a Gazetteer of your own.'
                    )}
                  </Anchor>
                </Alert>
              )}
              <TextInput
                label={t('places_explorer_gazetteer_url', 'Gazetteer address')}
                description={t(
                  'places_explorer_gazetteer_url_desc',
                  'The public one is {{url}} and has the whole world. One of your own can run next to Surmai, for example at http://gazetteer:8080',
                  { url: DEFAULT_GAZETTEER_URL }
                )}
                placeholder={DEFAULT_GAZETTEER_URL}
                required={form.values.enabled}
                {...form.getInputProps('gazetteerUrl')}
              />
            </>
          ) : (
            <>
              <Alert variant="light" color="yellow" icon={<IconShieldLock />}>
                {t(
                  'places_explorer_privacy',
                  'The Overpass server is sent the area around each destination, from this server rather than from browsers. The public overpass-api.de is often busy and asks apps not to use it, so places can take hours to arrive. A Gazetteer or an Overpass server of your own does not have that problem.'
                )}
              </Alert>
              <TextInput
                label={t('places_explorer_url', 'Overpass API endpoint')}
                description={t(
                  'places_explorer_url_desc',
                  'The interpreter URL, for example https://overpass-api.de/api/interpreter'
                )}
                required={form.values.enabled}
                {...form.getInputProps('overpassUrl')}
              />
            </>
          )}

          <Select
            label={t('places_explorer_radius', 'Around a destination')}
            description={t(
              'places_explorer_radius_desc',
              'How far to fetch places ahead of time. People can still look further, which takes a moment.'
            )}
            data={RADIUS_CHOICES.map((km) => ({ value: String(km), label: `${km} km` }))}
            allowDeselect={false}
            maw={400}
            {...form.getInputProps('radiusKm')}
          />

          <Checkbox.Group
            label={t('places_explorer_categories', 'What people can look for')}
            {...form.getInputProps('categories')}
          >
            <Group mt="xs">
              {CATEGORIES.map((category) => (
                <Checkbox key={category.value} value={category.value} label={t(category.labelKey, category.label)} />
              ))}
            </Group>
          </Checkbox.Group>
        </Stack>
        {explorer?.enabled && <Status canRefresh={sourceFrom(explorer) === 'gazetteer'} />}
      </SettingCard>
    </form>
  );
};
