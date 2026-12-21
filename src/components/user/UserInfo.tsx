import { Avatar, Menu, rem, Text, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { IconBook, IconInfoCircle, IconKeyboard, IconLogout, IconPinInvoke, IconUser } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { openShortcutsHelp } from '@src/components/nav/shortcuts.ts';
import { useSignOut } from '@src/components/offline/useSignOut.tsx';
import classes from '@src/components/user/UserInfo.module.css';
import { getAttachmentUrl, listInvitations } from '@src/lib/api';

import type { Invitation } from '@src/types/invitations.ts';

const icon = { width: rem(16), height: rem(16) };

/**
 * The account menu in the header: only the avatar shows, so the header has
 * room for the page. The name and email are in the button's accessible name
 * and at the top of the menu.
 */
export const UserInfo = () => {
  const signOut = useSignOut();
  const { user } = useCurrentUser();
  const { t } = useTranslation();
  const { version, offline } = useSurmaiContext();

  const { data: invitations } = useQuery<Invitation[]>({
    queryKey: ['listInvitations'],
    queryFn: () => listInvitations(),
    enabled: !offline,
  });

  return (
    <Menu position="bottom-end" withinPortal width={240}>
      <Menu.Target>
        <UnstyledButton className={classes.button}>
          <Avatar
            src={user?.avatar ? getAttachmentUrl(user, user.avatar) : null}
            alt=""
            name={user?.name}
            radius="xl"
            size={30}
          />
          <VisuallyHidden>
            {user?.name} {user?.email}
          </VisuallyHidden>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <div className={classes.who}>
          <Text size="sm" fw={600} truncate>
            {user?.name}
          </Text>
          <Text c="dimmed" size="xs" truncate>
            {user?.email}
          </Text>
        </div>
        <Menu.Divider />
        <Menu.Item component={Link} to="/profile" leftSection={<IconUser style={icon} stroke={1.5} />}>
          {t('profile', 'Profile')}
        </Menu.Item>
        <Menu.Item component={Link} to="/invitations" leftSection={<IconPinInvoke style={icon} stroke={1.5} />}>
          {t('invitations', 'Invitations')} {invitations && invitations.length > 0 ? ` (${invitations.length})` : ''}
        </Menu.Item>
        <Menu.Item onClick={openShortcutsHelp} leftSection={<IconKeyboard style={icon} stroke={1.5} />}>
          {t('keyboard_shortcuts', 'Keyboard shortcuts')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          component="a"
          href="https://surmai.app/documentation"
          target="_blank"
          rel="noopener noreferrer"
          leftSection={<IconBook style={icon} stroke={1.5} />}
        >
          {t('documentation', 'Documentation')}
        </Menu.Item>
        <Menu.Item
          component="a"
          href="https://surmai.app/documentation/about.html"
          target="_blank"
          rel="noopener noreferrer"
          leftSection={<IconInfoCircle style={icon} stroke={1.5} />}
        >
          {t('about_surmai', 'About Surmai')}
          {version && (
            <Text span size="xs" c="dimmed">
              {` · ${version.tag}${version.dirty ? '*' : ''}`}
            </Text>
          )}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item onClick={signOut} leftSection={<IconLogout style={icon} stroke={1.5} />}>
          {t('logout', 'Logout')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
};
