import { Button, Select, Stack, TextInput, useMantineColorScheme } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconDeviceFloppy } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { ColorSchemeSelect } from '@src/components/account/ColorSchemeSelect.tsx';
import classes from '@src/components/account/UserSettingsForm.module.css';
import { currencyCodes } from '@src/components/util/currencyCodes.ts';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { updateUser } from '@src/lib/api';
import { supportedLanguages } from '@src/lib/i18n.ts';
import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { UserSettingsFormType } from '@src/types/auth.ts';

export const UserSettingsForm = () => {
  const { user, reloadUser } = useCurrentUser();
  const { t, i18n } = useTranslation();
  const { setColorScheme } = useMantineColorScheme();

  const appCtx = useSurmaiContext();

  const initialValues: UserSettingsFormType = {
    name: user?.name,
    // The theme colour in use when none was chosen, so the field is never blank
    colorScheme: user?.colorScheme || appCtx.primaryColor,
    currencyCode: user?.currencyCode || 'USD',
    timezone: user?.timezone || ((dayjs as any).tz?.guess?.() ?? 'UTC'),
    mapsProvider: user?.mapsProvider || 'openstreetmap',
    websiteAppearance: user?.websiteAppearance || 'auto',
    timeFormat: user?.timeFormat || 'locale',
    preferredLanguage: user?.preferredLanguage || i18n.language,
  };

  const form = useForm<UserSettingsFormType>({
    mode: 'uncontrolled',
    initialValues: initialValues,
  });

  const handleSubmission = (values: UserSettingsFormType) => {
    if (user?.id) {
      updateUser(user.id, {
        name: values.name,
        colorScheme: values.colorScheme,
        currencyCode: values.currencyCode,
        timezone: values.timezone,
        mapsProvider: values.mapsProvider,
        websiteAppearance: values.websiteAppearance,
        timeFormat: values.timeFormat,
        preferredLanguage: values.preferredLanguage,
      })
        .then(async () => {
          appCtx.changeColor?.(values.colorScheme);
          if (values.websiteAppearance) {
            setColorScheme(values.websiteAppearance as any);
          }
          if (values.preferredLanguage) {
            await i18n.changeLanguage(values.preferredLanguage);
          }
          reloadUser?.(true);
        })
        .then(() => {
          showSaveSuccessNotification({
            title: i18n.t('user_profile', 'User Profile'),
            message: i18n.t('user_settings_updated', 'User Setting updated'),
          });
        });
    }
  };

  return (
    <Stack mt={'sm'}>
      <form onSubmit={form.onSubmit(handleSubmission)} className={classes.form}>
        <TextInput
          mt={'sm'}
          name={'name'}
          label={t('change_name', 'Name')}
          description={t('name_desc', 'Update your name as needed')}
          required
          key={form.key('name')}
          {...form.getInputProps('name')}
        />

        <ColorSchemeSelect formKey={form.key('colorScheme')} formProps={{ ...form.getInputProps('colorScheme') }} />

        <Select
          mt={'sm'}
          name={'currencyCode'}
          label={t('currency_code', 'Currency Code')}
          description={t('currency_code_desc', 'Set your default currency code')}
          key={form.key('currencyCode')}
          {...form.getInputProps('currencyCode')}
          data={currencyCodes}
          searchable
          withCheckIcon={false}
        />

        <Select
          mt={'sm'}
          name={'timezone'}
          label={t('timezone', 'Timezone')}
          description={t('timezone_desc', 'Your preferred timezone.')}
          data={((Intl as any).supportedValuesOf?.('timeZone') as string[]) ?? []}
          key={form.key('timezone')}
          {...form.getInputProps('timezone')}
          searchable
          withCheckIcon={false}
        ></Select>

        <Select
          mt={'sm'}
          name={'websiteAppearance'}
          label={t('website_appearance', 'Website appearance')}
          description={t('website_appearance_desc', 'Choose light, dark or auto based on system')}
          data={[
            { value: 'auto', label: t('appearance_auto', 'Auto') },
            { value: 'light', label: t('appearance_light', 'Light') },
            { value: 'dark', label: t('appearance_dark', 'Dark') },
          ]}
          key={form.key('websiteAppearance')}
          {...form.getInputProps('websiteAppearance')}
          withCheckIcon={false}
        ></Select>

        <Select
          mt={'sm'}
          name={'preferredLanguage'}
          label={t('preferred_language', 'Preferred language')}
          description={t('preferred_language_desc', 'Choose your preferred language for the interface')}
          data={supportedLanguages.map((entry) => {
            return { value: entry.value, label: t(entry.value, entry.label) };
          })}
          key={form.key('preferredLanguage')}
          {...form.getInputProps('preferredLanguage')}
          searchable
          withCheckIcon={false}
        ></Select>

        <Select
          mt={'sm'}
          name={'timeFormat'}
          label={t('time_format', 'Time Format')}
          description={t(
            'time_format_desc',
            'Your preferred time format (12/24 hr).'
          )}
          data={[
            { value: 'locale', label: t('tf_use_locale','Use Locale') },
            { value: '12', label: t('tf_12_hour','12-hour') },
            { value: '24', label: t('tf_24_hour','24-hour') }
          ]}
          key={form.key('timeFormat')}
          {...form.getInputProps('timeFormat')}
          withCheckIcon={false}
        ></Select>

        <Select
          mt={'sm'}
          name={'mapsProvider'}
          label={t('maps_provider', 'Preferred Maps')}
          description={t(
            'maps_provider_desc',
            'Your preferred Maps provider. This is used to generate links to different locations.'
          )}
          descriptionProps={{ className: 'surmai-keep-description' }}
          data={[
            { value: 'google', label: 'Google Maps' },
            { value: 'openstreetmap', label: t('maps_openstreetmap_default', 'Open Street Map (default)') },
          ]}
          key={form.key('mapsProvider')}
          {...form.getInputProps('mapsProvider')}
          withCheckIcon={false}
        ></Select>

        <FormActions>
          <Button type={'submit'} leftSection={<IconDeviceFloppy size={16} />}>
            {t('save', 'Save')}
          </Button>
        </FormActions>
      </form>
    </Stack>
  );
};
