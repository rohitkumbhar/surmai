import { Anchor, Card, Group, NavLink, Stack, Text, Title } from '@mantine/core';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { adminAuthRefresh, logoutCurrentUser } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import classes from '@src/pages/Settings/Settings.module.css';
import { settingsGroups, settingsSections } from '@src/pages/Settings/settingsSections.tsx';

import type { SettingsSection } from '@src/pages/Settings/settingsSections.tsx';

const SectionList = ({ active, withDescriptions }: { active?: string; withDescriptions: boolean }) => {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('site_settings', 'Site Settings')}>
      {settingsGroups.map((group) => (
        <div key={group.id} className={classes.group}>
          <Text className={classes.groupLabel}>{group.label(t)}</Text>
          {settingsSections
            .filter((section) => section.group === group.id)
            .map((section) => (
              <NavLink
                key={section.id}
                component={Link}
                to={{ hash: section.id }}
                replace={!withDescriptions}
                className={classes.link}
                active={section.id === active}
                aria-current={section.id === active ? 'page' : undefined}
                label={section.label(t)}
                description={withDescriptions ? section.description(t) : undefined}
                leftSection={<section.icon size={18} stroke={1.6} />}
                rightSection={withDescriptions ? <IconChevronRight size={16} stroke={1.5} /> : undefined}
              />
            ))}
        </div>
      ))}
    </nav>
  );
};

const SectionContent = ({ section }: { section: SettingsSection }) => {
  const Component = section.component;
  return <Component />;
};

/**
 * The site settings, as a list of sections. A wide screen shows the list beside
 * the open section; a phone shows the list first and one section at a time.
 */
const Settings = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isMobile } = useSurmaiContext();
  const { hash } = useLocation();
  usePageTitle(t('site_settings', 'Site Settings'));

  useEffect(() => {
    adminAuthRefresh().catch(() => {
      logoutCurrentUser().then(() => {
        navigate(0);
      });
    });
  }, [navigate]);

  const requested = settingsSections.find((section) => section.id === hash.slice(1));
  // A wide screen always has a section open; a phone starts at the list
  const active = requested || (isMobile ? undefined : settingsSections[0]);

  const header = (
    <Header>
      <Text size={'md'} fw={650}>
        {t('site_settings', 'Site Settings')}
      </Text>
    </Header>
  );

  if (isMobile) {
    return (
      <div>
        {header}
        {active ? (
          <Stack gap="sm">
            <div>
              <Anchor component={Link} to={{ hash: '' }} size="sm" fw={600} className={classes.back}>
                <IconChevronLeft size={16} />
                {t('site_settings', 'Site Settings')}
              </Anchor>
              <Title order={2} size="h3">
                {active.label(t)}
              </Title>
              <Text size="sm" c="dimmed">
                {active.description(t)}
              </Text>
            </div>
            <SectionContent section={active} />
          </Stack>
        ) : (
          <Card withBorder p={6}>
            <SectionList withDescriptions />
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className={classes.layout}>
      {header}
      <Card withBorder p={6} className={classes.sidebar}>
        <SectionList active={active?.id} withDescriptions={false} />
      </Card>
      <div className={classes.content}>
        {active && (
          <>
            <Group gap="xs" mb={2}>
              <Title order={2} size="h3">
                {active.label(t)}
              </Title>
            </Group>
            <Text size="sm" c="dimmed">
              {active.description(t)}
            </Text>
            <SectionContent section={active} />
          </>
        )}
      </div>
    </div>
  );
};

export default Settings;
