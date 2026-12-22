import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  CloseButton,
  Skeleton,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { IconSearch, IconTrash } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DeleteTravellerModal } from '@src/components/settings/DeleteTravellerModal.tsx';
import { MergeTravellersModal } from '@src/components/settings/MergeTravellersModal.tsx';
import classes from '@src/components/settings/TravellerAdmin.module.css';
import { shortPassport, travellerMeta } from '@src/components/settings/travellerFacts.ts';
import { listAllTravellers } from '@src/lib/api';
import { countryName } from '@src/lib/countries.ts';
import { duplicateTravellers } from '@src/lib/duplicateTravellers.ts';
import { travellerMatches } from '@src/lib/passports.ts';

import type { AdminTraveller } from '@src/types/travellerAdmin.ts';

/** How many travelers are listed before asking for more. */
const PAGE = 50;

/**
 * Every traveler profile on the instance, whoever owns it, to tidy up: delete
 * one, or select two or more that are the same person and merge them.
 */
export const TravellerAdmin = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [merging, setMerging] = useState(false);
  const [deleting, setDeleting] = useState<AdminTraveller>();

  const { data, error, isPending } = useQuery({
    queryKey: ['admin_travellers', 'list'],
    queryFn: listAllTravellers,
  });

  const profiles = data || [];
  const duplicates = duplicateTravellers(profiles);
  // Someone who may be on the instance twice comes first, next to their double
  const sorted = [...profiles].sort((a, b) => Number(duplicates.has(b.id)) - Number(duplicates.has(a.id)));
  const matching = sorted.filter(
    (profile) =>
      travellerMatches(profile, query, (code) => countryName(code, i18n.language)) ||
      travellerMatches({ legalName: profile.owner?.name, email: profile.owner?.email }, query)
  );
  const selected = profiles.filter((profile) => selectedIds.includes(profile.id));

  const finished = () => {
    setMerging(false);
    setDeleting(undefined);
    setSelectedIds([]);
    // Trips, bookings and expenses name travelers too
    queryClient.invalidateQueries();
  };

  return (
    <Card withBorder radius="md" p={0} style={{ overflow: 'visible' }}>
      <div className={classes.toolbar}>
        <TextInput
          className={classes.search}
          size="sm"
          type="search"
          aria-label={t('search_travellers', 'Search travelers')}
          placeholder={t('search_all_travellers_placeholder', 'Name, email, ID number or owner')}
          leftSection={<IconSearch size={15} stroke={1.6} />}
          rightSection={
            query ? (
              <CloseButton size="sm" aria-label={t('clear_search', 'Clear search')} onClick={() => setQuery('')} />
            ) : undefined
          }
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setLimit(PAGE);
          }}
        />
        {data && (
          <Text size="sm" c="dimmed">
            {t('travellers_count', '{{count}} travelers', { count: profiles.length })}
          </Text>
        )}
      </div>

      {error && (
        <Alert color="red" m="sm" role="alert">
          {error.message}
        </Alert>
      )}
      {isPending && <Skeleton height={44} m="sm" width="auto" />}
      {data && matching.length === 0 && (
        <div className={classes.empty} role="status">
          {query
            ? t('no_traveller_matches', 'No traveler matches “{{query}}”.', { query })
            : t('no_profiles_found', 'No traveler profiles found')}
        </div>
      )}

      <ul className={classes.list} aria-label={t('travellers', 'Travelers')}>
        {matching.slice(0, limit).map((profile) => {
          const checked = selectedIds.includes(profile.id);
          return (
            <li key={profile.id} className={classes.row} data-selected={checked || undefined}>
              <Checkbox
                aria-label={t('select_traveller', 'Select {{name}} ({{email}})', {
                  name: profile.legalName,
                  email: profile.email,
                })}
                checked={checked}
                onChange={() =>
                  setSelectedIds((ids) => (checked ? ids.filter((id) => id !== profile.id) : [...ids, profile.id]))
                }
              />
              <div>
                <div className={classes.name}>
                  {profile.legalName}
                  {duplicates.has(profile.id) && (
                    <Badge size="sm" variant="light" color="orange">
                      {t('possible_duplicate', 'Possible duplicate')}
                    </Badge>
                  )}
                </div>
                <div className={classes.meta}>{travellerMeta(t, profile)}</div>
              </div>
              <div className={`${classes.fact} surmai-numbers`}>
                {profile.passports.length > 0
                  ? profile.passports.map((passport) => shortPassport(t, passport, i18n.language)).join(', ')
                  : t('no_passport', 'No passport')}
              </div>
              <div className={classes.fact}>
                {t('traveller_trips_count', '{{count}} trips', { count: profile.trips })}
              </div>
              <Tooltip label={t('delete', 'Delete')} openDelay={400}>
                <ActionIcon
                  className={classes.delete}
                  variant="subtle"
                  color="gray"
                  aria-label={t('delete_named_traveller', 'Delete {{name}} ({{email}})', {
                    name: profile.legalName,
                    email: profile.email,
                  })}
                  onClick={() => setDeleting(profile)}
                >
                  <IconTrash size={17} stroke={1.6} />
                </ActionIcon>
              </Tooltip>
            </li>
          );
        })}
      </ul>

      {matching.length > limit && (
        <div className={classes.toolbar}>
          <Button variant="subtle" size="compact-sm" onClick={() => setLimit((shown) => shown + PAGE)}>
            {t('show_more_travellers', 'Show more ({{count}} left)', { count: matching.length - limit })}
          </Button>
        </div>
      )}

      {selected.length > 0 && (
        <div className={classes.selection} role="status">
          <Text size="sm" fw={600}>
            {t('travellers_selected', '{{count}} selected', { count: selected.length })}
          </Text>
          {selected.length === 1 && (
            <Text size="xs" c="dimmed">
              {t('select_another_traveller', 'Select another to merge them')}
            </Text>
          )}
          <span className={classes.grow} />
          <Button variant="subtle" size="compact-sm" onClick={() => setSelectedIds([])}>
            {t('clear_selection', 'Clear')}
          </Button>
          <Button size="compact-sm" disabled={selected.length < 2} onClick={() => setMerging(true)}>
            {t('merge_selected', 'Merge…')}
          </Button>
        </div>
      )}

      {merging && selected.length > 1 && (
        <MergeTravellersModal profiles={selected} onClose={() => setMerging(false)} onMerged={finished} />
      )}
      {deleting && (
        <DeleteTravellerModal profile={deleting} onClose={() => setDeleting(undefined)} onDeleted={finished} />
      )}
    </Card>
  );
};
