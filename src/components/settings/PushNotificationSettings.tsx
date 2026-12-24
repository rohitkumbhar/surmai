import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

const settingsKey = 'push_notifications';

type Settings = { enabled: boolean; extraServices?: string[] };

/** Lets every user turn notifications on for their own devices. */
export const PushNotificationSettings = () => {
  const { t } = useTranslation();
  const { data: settings, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: async () => (await getSettingsForKey<Settings>(settingsKey)) || null,
  });
  const title = t('push_settings', 'Notifications on phones and computers');

  const save = async (enabled: boolean) => {
    try {
      // The push services an administrator added by hand stay
      await setSettingsForKey(settingsKey, { ...settings, enabled });
      await refetch();
      showSaveSuccessNotification({
        title,
        message: enabled
          ? t('push_settings_on', 'Users can now turn them on in their profile, once they reload the app')
          : t('push_settings_off', 'No more notifications are sent to devices'),
      });
    } catch (error) {
      showErrorNotification({ error, title, message: t('push_settings_failed', 'The setting could not be changed') });
    }
  };

  return (
    <SettingCard
      title={title}
      description={t(
        'push_settings_desc',
        "Each user can turn them on for their own devices. They pass through the push service of the browser's maker, such as Google, Apple or Mozilla. It cannot read them, but sees that something was sent and when. Your site needs HTTPS, and an iPhone needs Surmai on its Home Screen."
      )}
      toggle={{
        checked: !!settings?.enabled,
        disabled: !settings,
        onChange: (event) => void save(event.currentTarget.checked),
      }}
    />
  );
};
