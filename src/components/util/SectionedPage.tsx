import { Anchor, Card, NavLink, Text, Title } from '@mantine/core';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { Header } from '@src/components/nav/Header.tsx';
import classes from '@src/components/util/SectionedPage.module.css';

import type { Icon } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import type { ComponentType } from 'react';

export type PageSection<G extends string = string> = {
  /** The page's hash for this section: /settings#users */
  id: string;
  /** Hashes that led here before the page was divided differently, so old links still work */
  formerly?: string[];
  group?: G;
  icon: Icon;
  label: (t: TFunction) => string;
  description: (t: TFunction) => string;
  component: ComponentType;
};

export type PageSectionGroup<G extends string = string> = { id: G; label: (t: TFunction) => string };

const SectionLinks = ({
  sections,
  active,
  withDescriptions,
}: {
  sections: PageSection[];
  active?: string;
  withDescriptions: boolean;
}) => {
  const { t } = useTranslation();
  return sections.map((section) => (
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
  ));
};

const SectionList = ({
  title,
  groups,
  sections,
  active,
  withDescriptions,
}: {
  title: string;
  groups?: PageSectionGroup[];
  sections: PageSection[];
  active?: string;
  withDescriptions: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <nav aria-label={title}>
      {groups ? (
        groups.map((group) => (
          <div key={group.id} className={classes.group}>
            <Text className={classes.groupLabel}>{group.label(t)}</Text>
            <SectionLinks
              sections={sections.filter((section) => section.group === group.id)}
              active={active}
              withDescriptions={withDescriptions}
            />
          </div>
        ))
      ) : (
        <SectionLinks sections={sections} active={active} withDescriptions={withDescriptions} />
      )}
    </nav>
  );
};

/**
 * A page made of sections, such as the site settings and your profile. A wide
 * screen lists the sections beside the open one; a phone lists them first and
 * shows one at a time. The open section is the page's hash, so each has a link.
 */
export const SectionedPage = ({
  title,
  groups,
  sections,
}: {
  title: string;
  groups?: PageSectionGroup[];
  sections: PageSection[];
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const { hash } = useLocation();

  const wanted = hash.slice(1);
  const requested =
    sections.find((section) => section.id === wanted) || sections.find((section) => section.formerly?.includes(wanted));
  // A wide screen always has a section open; a phone starts at the list
  const active = requested || (isMobile ? undefined : sections[0]);
  const Content = active?.component;

  const header = (
    <Header>
      <Text component="h1" size={'md'} fw={650}>
        {title}
      </Text>
    </Header>
  );

  const heading = active && (
    <>
      <Title order={2} size="h3">
        {active.label(t)}
      </Title>
      <Text size="sm" c="dimmed">
        {active.description(t)}
      </Text>
    </>
  );

  if (isMobile) {
    return (
      <div>
        {header}
        {active && Content ? (
          <div>
            <Anchor component={Link} to={{ hash: '' }} size="sm" fw={600} className={classes.back}>
              <IconChevronLeft size={16} />
              {title}
            </Anchor>
            {heading}
            <div className={classes.body}>
              <Content />
            </div>
          </div>
        ) : (
          <Card withBorder p={6}>
            <SectionList title={title} groups={groups} sections={sections} withDescriptions />
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className={classes.layout}>
      {header}
      <Card withBorder p={6} className={classes.sidebar}>
        <SectionList title={title} groups={groups} sections={sections} active={active?.id} withDescriptions={false} />
      </Card>
      <div className={classes.content}>
        {heading}
        {Content && (
          <div className={classes.body}>
            <Content />
          </div>
        )}
      </div>
    </div>
  );
};
