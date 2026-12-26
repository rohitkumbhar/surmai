import { Card, Collapse, Group, Switch, Text } from '@mantine/core';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/settings/SettingCard.module.css';

import type { SwitchProps } from '@mantine/core';
import type { ReactNode } from 'react';

/**
 * One setting, laid out the same way in every section of the site settings
 * and the profile: a title, what it does, the switch that turns it on, and
 * whatever it needs below. The section above already names the page, so a
 * card never repeats it.
 */
export const SettingCard = ({
  title,
  description,
  toggle,
  toggleKey,
  control,
  actions,
  expanded,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** The switch that turns this setting on, named by the title */
  toggle?: SwitchProps;
  /** The key of the switch, for a switch in an uncontrolled form (form.key) */
  toggleKey?: string;
  /** Anything else to show beside the title, such as a button */
  control?: ReactNode;
  /** Buttons at the foot of the card, such as Save */
  actions?: ReactNode;
  /** Shows what is below the title only while true, such as a setting's options once it is on */
  expanded?: boolean;
  children?: ReactNode;
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Card withBorder padding="md" radius="md" className={classes.card}>
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xl">
        <div className={classes.head}>
          <Text component="h3" id={titleId} className={classes.title}>
            {title}
          </Text>
          {description && (
            <Text size="sm" c="dimmed" component="div">
              {description}
            </Text>
          )}
        </div>
        {control}
        {toggle && (
          <Switch
            key={toggleKey}
            aria-labelledby={toggle['aria-label'] ? undefined : titleId}
            onLabel={t('switch_on', 'ON')}
            offLabel={t('switch_off', 'OFF')}
            size="md"
            className={classes.switch}
            {...toggle}
          />
        )}
      </Group>
      {children &&
        (expanded === undefined ? (
          <div className={classes.body}>{children}</div>
        ) : (
          <Collapse expanded={expanded}>
            <div className={classes.body}>{children}</div>
          </Collapse>
        ))}
      {actions && <div className={classes.actions}>{actions}</div>}
    </Card>
  );
};
