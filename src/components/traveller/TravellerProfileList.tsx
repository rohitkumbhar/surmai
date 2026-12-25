import {
  Alert,
  Anchor,
  Avatar,
  Button,
  Card,
  CloseButton,
  Modal,
  NavLink,
  Skeleton,
  Text,
  TextInput,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import {
  IconAlertTriangle,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
  IconSearch,
  IconShieldLock,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { ProfileInUseModal } from '@src/components/traveller/ProfileInUseModal.tsx';
import classes from '@src/components/traveller/Traveller.module.css';
import { TravellerDetail } from '@src/components/traveller/TravellerDetail.tsx';
import { TravellerProfileForm } from '@src/components/traveller/TravellerProfileForm.tsx';
import {
  createTravellerProfile,
  deleteTravellerProfile,
  listTravellerProfiles,
  removeTravellerManager,
  sharesInTheWay,
  updateTravellerProfile,
  uploadTravellerAttachments,
} from '@src/lib/api/index.ts';
import { countryFlag, countryName } from '@src/lib/countries.ts';
import { maskPassportNumber, passportStatus, travelPassport, travellerMatches } from '@src/lib/passports.ts';

import type {
  NewTravellerProfile,
  TravellerPassport,
  TravellerProfile,
  TravellerProfileManager,
  TravellerShares,
} from '@src/types/trips.ts';
import type { TFunction } from 'i18next';

/** A traveler's passport in a few characters, for the list: flag, number end, and when it runs out if soon. */
const passportSummary = (t: TFunction, profile: TravellerProfile) => {
  const passports = profile.passports || [];
  const passport = travelPassport(passports) || passports[0];
  if (!passport) return t('no_passport', 'No passport');
  const status = passportStatus(passport);
  return [
    `${countryFlag(passport.issuingCountry)} ${passport.number ? maskPassportNumber(passport.number) : ''}`.trim(),
    status === 'expired' &&
      t('passport_expired_on', 'Expired {{date}}', { date: dayjs(passport.expiryDate).format('ll') }),
    status === 'expiring' &&
      t('passport_expires_on', 'Expires {{date}}', { date: dayjs(passport.expiryDate).format('ll') }),
    passports.length > 1 && t('passport_count', '{{count}} passports', { count: passports.length }),
  ]
    .filter(Boolean)
    .join(' · ');
};

/**
 * Everyone you travel with, yourself first, listed beside the one open, as
 * in the site settings. The list can be searched; the open traveler is the
 * page's hash, so each has a link. A phone shows the list first.
 */
export const TravellerProfileList = () => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [opened, { open, close }] = useDisclosure(false);
  const [editingProfile, setEditingProfile] = useState<TravellerProfile | null>(null);
  const [inUse, setInUse] = useState<{ name: string; shares: TravellerShares }>();
  const [query, setQuery] = useState('');
  const { user: currentUser } = useCurrentUser();
  const { isMobile, offline } = useSurmaiContext();

  const { data: profiles, isLoading } = useQuery({
    queryKey: ['traveller_profiles'],
    queryFn: listTravellerProfiles,
  });

  const isYou = (profile: TravellerProfile) =>
    !!currentUser?.email && profile.email?.toLowerCase() === currentUser.email.toLowerCase();
  const canEdit = (profile: TravellerProfile) =>
    profile.ownerId === currentUser?.id || !!profile.managers?.some((manager) => manager.id === currentUser?.id);
  const sorted = [...(profiles || [])].sort(
    (a, b) => Number(isYou(b)) - Number(isYou(a)) || a.legalName.localeCompare(b.legalName)
  );
  const shown = sorted.filter((profile) =>
    travellerMatches(profile, query, (code) => countryName(code, i18n.language))
  );

  const requested = sorted.find((profile) => profile.id === hash.slice(1));
  // A wide screen always has a traveler open; a phone starts at the list
  const selected = requested || (isMobile ? undefined : sorted[0]);
  const show = (profile: TravellerProfile | undefined) => navigate({ hash: profile ? profile.id : '' });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['traveller_profiles'] }),
      queryClient.invalidateQueries({ queryKey: ['my_traveller_profile'] }),
    ]);

  const failed = (error: Error) =>
    notifications.show({ title: t('error', 'Error'), message: error.message, color: 'red' });

  const createMutation = useMutation({
    mutationFn: async ({ data, files }: { data: Partial<NewTravellerProfile>; files: File[] }) => {
      const profile = await createTravellerProfile({ ...data, ownerId: data.ownerId || currentUser?.id });
      if (files.length > 0) {
        await uploadTravellerAttachments(profile.id, files);
      }
      return profile;
    },
    onSuccess: (profile) =>
      refresh().then(() => {
        notifications.show({
          title: t('success', 'Success'),
          message: t('profile_created', 'Traveler profile created successfully'),
          color: 'green',
        });
        close();
        show(profile);
      }),
    onError: failed,
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      profile,
      data,
      files,
    }: {
      profile: TravellerProfile;
      data: Partial<TravellerProfile>;
      files: File[];
    }) => {
      await updateTravellerProfile(profile.id, data, profile);
      if (files.length > 0) {
        await uploadTravellerAttachments(profile.id, files);
      }
    },
    onSuccess: () =>
      refresh().then(() => {
        notifications.show({
          title: t('success', 'Success'),
          message: t('profile_updated', 'Traveler profile updated successfully'),
          color: 'green',
        });
        close();
      }),
    onError: failed,
  });

  const deleteMutation = useMutation({
    mutationFn: (profile: TravellerProfile) => deleteTravellerProfile(profile.id),
    onSuccess: () =>
      refresh().then(() => {
        notifications.show({
          title: t('success', 'Success'),
          message: t('profile_deleted', 'Traveler profile deleted successfully'),
          color: 'green',
        });
        show(undefined);
      }),
    onError: (error, profile) => {
      const shares = sharesInTheWay(error);
      if (shares) setInUse({ name: profile.legalName, shares });
      else failed(error);
    },
  });

  const savePassports = (profile: TravellerProfile, passports: TravellerPassport[]) =>
    updateTravellerProfile(profile.id, { passports }, profile)
      .then(refresh)
      .catch((error: Error) => {
        failed(error);
        throw error;
      });

  const removeManager = (profile: TravellerProfile, manager: TravellerProfileManager) =>
    removeTravellerManager(profile.id, manager.id)
      .then(refresh)
      .then(() =>
        notifications.show({
          title: t('success', 'Success'),
          message: t('manager_removed', '{{name}} no longer manages this profile', {
            name: manager.name || manager.email,
          }),
          color: 'green',
        })
      )
      .catch(failed);

  const confirmDelete = (profile: TravellerProfile) =>
    openConfirmModal({
      confirmProps: { color: 'red' },
      title: t('delete_profile_confirmation', 'Delete Traveler Profile'),
      children: <Text size="sm">{t('confirm_delete_profile', 'Are you sure you want to delete this profile?')}</Text>,
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => deleteMutation.mutate(profile),
    });

  const startEdit = (profile: TravellerProfile | null) => {
    setEditingProfile(profile);
    open();
  };

  const header = (
    <Header>
      <Text component="h1" size={'md'} fw={650}>
        {t('manage_traveller_profiles', 'Traveler Profiles')}
      </Text>
    </Header>
  );

  const list = (
    <Card withBorder p={0} className={isMobile ? undefined : classes.sidebar}>
      <div className={classes.sidebarHead}>
        <h2 className={classes.panelTitle}>{t('travellers', 'Travelers')}</h2>
        {profiles && <span className={classes.count}>{profiles.length}</span>}
        <span className={classes.grow} />
        <Button
          size="compact-sm"
          leftSection={<IconPlus size={14} />}
          onClick={() => startEdit(null)}
          disabled={offline}
        >
          {t('add_traveller', 'Add traveler')}
        </Button>
      </div>
      <TextInput
        mx={6}
        size="sm"
        type="search"
        aria-label={t('search_travellers', 'Search travelers')}
        placeholder={t('search_travellers_placeholder', 'Name, email or ID number')}
        leftSection={<IconSearch size={15} stroke={1.6} />}
        rightSection={
          query ? (
            <CloseButton size="sm" aria-label={t('clear_search', 'Clear search')} onClick={() => setQuery('')} />
          ) : undefined
        }
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          // Enter opens the first traveler found
          if (event.key === 'Enter' && shown[0]) show(shown[0]);
          if (event.key === 'Escape') setQuery('');
        }}
      />
      <nav aria-label={t('travellers', 'Travelers')} className={classes.navList}>
        {isLoading && <Skeleton height={44} m={6} />}
        {!isLoading && sorted.length === 0 && (
          <div className={classes.empty}>
            {t(
              'no_travellers_yet',
              'No travelers yet. Add yourself and the people you travel with, with their passports, to assign them to trips and be warned before a passport runs out.'
            )}
          </div>
        )}
        {!isLoading && sorted.length > 0 && shown.length === 0 && (
          <div className={classes.empty} role="status">
            {t('no_traveller_matches', 'No traveler matches “{{query}}”.', { query })}
          </div>
        )}
        {shown.map((profile) => {
          const passport = travelPassport(profile.passports);
          const status = passport ? passportStatus(passport) : undefined;
          const active = profile.id === selected?.id;
          return (
            <NavLink
              key={profile.id}
              component={Link}
              to={{ hash: profile.id }}
              replace={!isMobile}
              className={classes.link}
              active={active}
              aria-current={active ? 'page' : undefined}
              leftSection={<Avatar size={28} radius="xl" name={profile.legalName} color="initials" aria-hidden />}
              label={isYou(profile) ? `${profile.legalName} · ${t('you', 'You')}` : profile.legalName}
              description={passportSummary(t, profile)}
              rightSection={
                status === 'expired' || status === 'expiring' ? (
                  <IconAlertTriangle
                    size={16}
                    stroke={1.8}
                    className={status === 'expired' ? classes.danger : classes.warn}
                    aria-label={
                      status === 'expired'
                        ? t('passport_expired', 'Passport expired')
                        : t('passport_expiring', 'Passport expires soon')
                    }
                  />
                ) : isMobile ? (
                  <IconChevronRight size={16} stroke={1.5} />
                ) : undefined
              }
            />
          );
        })}
      </nav>
    </Card>
  );

  const detail = selected && (
    <TravellerDetail
      key={selected.id}
      profile={selected}
      isYou={isYou(selected)}
      canEdit={canEdit(selected)}
      canDelete={selected.ownerId === currentUser?.id}
      onEdit={() => startEdit(selected)}
      onDelete={() => confirmDelete(selected)}
      onSavePassports={(passports) => savePassports(selected, passports)}
      onRemoveManager={
        selected.ownerId === currentUser?.id ? (manager) => removeManager(selected, manager) : undefined
      }
    />
  );

  // Passport numbers are the most sensitive thing Surmai keeps, so say plainly who sees them
  const privacy = (
    <Alert
      variant="light"
      color="blue"
      mb="md"
      icon={<IconShieldLock size={18} />}
      title={t('traveller_profiles_privacy_title', 'Who can see these profiles')}
    >
      {t(
        'traveller_profiles_privacy',
        'Passports and ID numbers stay on this server. A profile is seen only by the person who made it, the people they let manage it, the traveler, and this server’s administrators.'
      )}
    </Alert>
  );

  const dialogs = (
    <>
      <Modal
        opened={opened}
        onClose={close}
        title={
          editingProfile
            ? t('edit_traveller', 'Edit {{name}}', { name: editingProfile.legalName })
            : t('add_traveller', 'Add traveler')
        }
        size="lg"
        fullScreen={isMobile}
      >
        <TravellerProfileForm
          initialValues={editingProfile || undefined}
          onSubmit={(data, files) =>
            editingProfile
              ? updateMutation.mutate({ profile: editingProfile, data, files })
              : createMutation.mutate({ data, files })
          }
          onCancel={close}
          saving={updateMutation.isPending || createMutation.isPending}
          isOwner={!editingProfile || editingProfile.ownerId === currentUser?.id}
        />
      </Modal>
      {inUse && <ProfileInUseModal {...inUse} onClose={() => setInUse(undefined)} />}
    </>
  );

  if (isMobile) {
    return (
      <div>
        {header}
        {detail ? (
          <>
            <Anchor component={Link} to={{ hash: '' }} size="sm" fw={600} className={classes.back}>
              <IconChevronLeft size={16} />
              {t('manage_traveller_profiles', 'Traveler Profiles')}
            </Anchor>
            {detail}
          </>
        ) : (
          <>
            {privacy}
            {list}
          </>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div>
      {header}
      {privacy}
      <div className={classes.layout}>
        {list}
        <div className={classes.content}>{detail}</div>
      </div>
      {dialogs}
    </div>
  );
};
