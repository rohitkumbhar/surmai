import { Button, Modal, Skeleton, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/traveller/Traveller.module.css';
import { TravellerProfileForm } from '@src/components/traveller/TravellerProfileForm.tsx';
import { TravellerRow } from '@src/components/traveller/TravellerRow.tsx';
import {
  createTravellerProfile,
  deleteTravellerProfile,
  listTravellerProfiles,
  updateTravellerProfile,
  uploadTravellerAttachments,
} from '@src/lib/api/index.ts';

import type { NewTravellerProfile, TravellerPassport, TravellerProfile } from '@src/types/trips.ts';

/**
 * Everyone you travel with, yourself first: a row each, with their passports
 * under them. Opens the full form to add or change a traveler, and adds or
 * changes a single passport from its row.
 */
export const TravellerProfileList = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  const [editingProfile, setEditingProfile] = useState<TravellerProfile | null>(null);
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
    onSuccess: () =>
      refresh().then(() => {
        notifications.show({
          title: t('success', 'Success'),
          message: t('profile_created', 'Traveler profile created successfully'),
          color: 'green',
        });
        close();
      }),
    onError: failed,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data, files }: { id: string; data: Partial<TravellerProfile>; files: File[] }) => {
      await updateTravellerProfile(id, data);
      if (files.length > 0) {
        await uploadTravellerAttachments(id, files);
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
    mutationFn: deleteTravellerProfile,
    onSuccess: () =>
      refresh().then(() =>
        notifications.show({
          title: t('success', 'Success'),
          message: t('profile_deleted', 'Traveler profile deleted successfully'),
          color: 'green',
        })
      ),
    onError: failed,
  });

  const savePassports = (profile: TravellerProfile, passports: TravellerPassport[]) =>
    updateTravellerProfile(profile.id, { passports })
      .then(refresh)
      .catch((error: Error) => {
        failed(error);
        throw error;
      });

  const confirmDelete = (profile: TravellerProfile) =>
    openConfirmModal({
      confirmProps: { color: 'red' },
      title: t('delete_profile_confirmation', 'Delete Traveler Profile'),
      children: <Text size="sm">{t('confirm_delete_profile', 'Are you sure you want to delete this profile?')}</Text>,
      labels: { confirm: t('confirm', 'Confirm'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => deleteMutation.mutate(profile.id),
    });

  const startEdit = (profile: TravellerProfile | null) => {
    setEditingProfile(profile);
    open();
  };

  return (
    <section className={classes.panel} aria-labelledby="travellers-title">
      <header className={classes.panelHead}>
        <h2 id="travellers-title" className={classes.panelTitle}>
          {t('travellers', 'Travelers')}
        </h2>
        {profiles && <span className={classes.count}>{profiles.length}</span>}
        <span className={classes.grow} />
        <Button size="compact-sm" leftSection={<IconPlus size={14} />} onClick={() => startEdit(null)} disabled={offline}>
          {t('add_traveller', 'Add traveler')}
        </Button>
      </header>

      {isLoading && <Skeleton height={64} m="sm" />}
      {!isLoading && sorted.length === 0 && (
        <div className={classes.empty}>
          {t(
            'no_travellers_yet',
            'No travelers yet. Add yourself and the people you travel with, with their passports, to assign them to trips and be warned before a passport runs out.'
          )}
        </div>
      )}
      {sorted.map((profile) => (
        <TravellerRow
          key={profile.id}
          profile={profile}
          isYou={isYou(profile)}
          canEdit={canEdit(profile)}
          canDelete={profile.ownerId === currentUser?.id}
          onEdit={() => startEdit(profile)}
          onDelete={() => confirmDelete(profile)}
          onSavePassports={(passports) => savePassports(profile, passports)}
        />
      ))}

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
              ? updateMutation.mutate({ id: editingProfile.id, data, files })
              : createMutation.mutate({ data, files })
          }
          onCancel={close}
          isOwner={!editingProfile || editingProfile.ownerId === currentUser?.id}
        />
      </Modal>
    </section>
  );
};
