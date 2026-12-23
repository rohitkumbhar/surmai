import { Accordion, Button, Loader, Menu, rem, VisuallyHidden } from '@mantine/core';
import { IconChevronDown, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/Section.module.css';

import type { ReactNode } from 'react';

/**
 * A part of the Organization or Notes tab: a header with its count and its actions, and
 * the rows. It is an accordion item so it can fold away, but on the Organization
 * tab it opens with the page.
 */
export const SectionItem = ({
  value,
  icon,
  title,
  count,
  actions,
  loading,
  children,
}: {
  value: string;
  icon: ReactNode;
  title: string;
  /** How many there are, or how far along they are */
  count?: ReactNode;
  actions?: ReactNode;
  loading?: boolean;
  children: ReactNode;
}) => (
  <Accordion.Item value={value} className={classes.item}>
    <div className={classes.header}>
      <Accordion.Control className={classes.control}>
        <span className={classes.icon} aria-hidden>
          {icon}
        </span>
        <span className={classes.heading}>
          <span className={classes.title}>{title}</span>
          {count !== undefined && <span className={classes.count}>{count}</span>}
        </span>
      </Accordion.Control>
      {actions && <div className={classes.actions}>{actions}</div>}
    </div>
    <Accordion.Panel classNames={{ content: classes.content }}>
      {loading ? <Loader type="dots" size="sm" m="md" /> : children}
    </Accordion.Panel>
  </Accordion.Item>
);

/** Rows with a hairline between them. */
export const SectionRows = ({ children }: { children: ReactNode }) => <div className={classes.rows}>{children}</div>;

/** One line saying there is nothing yet, next to the way to add one. */
export const SectionEmpty = ({ children }: { children: ReactNode }) => <div className={classes.empty}>{children}</div>;

export type AddType = { type: string; label: string; icon: ReactNode; divider?: boolean };

/**
 * One button per kind of entry, so adding one is a single click. On a phone
 * they fold into an "Add" menu.
 */
export const AddTypeButtons = ({
  items,
  onAdd,
  testId,
}: {
  items: AddType[];
  onAdd: (type: string) => void;
  testId?: string;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();

  if (isMobile && items.length > 1) {
    return (
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <Button
            size="compact-sm"
            variant="light"
            leftSection={<IconPlus size={14} />}
            rightSection={<IconChevronDown size={14} />}
            data-testid={testId}
          >
            {t('add', 'Add')}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {items.map((item) => (
            <div key={item.type}>
              {item.divider && <Menu.Divider />}
              <Menu.Item
                leftSection={<span style={{ display: 'flex', width: rem(16) }}>{item.icon}</span>}
                onClick={() => onAdd(item.type)}
              >
                {item.label}
              </Menu.Item>
            </div>
          ))}
        </Menu.Dropdown>
      </Menu>
    );
  }

  return (
    <div className={classes.addTypes} role="group" aria-label={t('add', 'Add')}>
      {items.map((item) => (
        <div key={item.type} className={classes.addType}>
          {item.divider && <span className={classes.divider} aria-hidden />}
          <Button size="compact-sm" variant="light" leftSection={item.icon} onClick={() => onAdd(item.type)}>
            <VisuallyHidden>{t('add', 'Add')} </VisuallyHidden>
            {item.label}
          </Button>
        </div>
      ))}
    </div>
  );
};
