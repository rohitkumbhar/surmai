import { Text, Title } from '@mantine/core';

import classes from '@src/components/account/AuthCard.module.css';
import { FishOne } from '@src/components/logo/FishOne.tsx';

import type { ReactNode } from 'react';

/** The frame of the signed-out pages: the app's background, the logo, a title and the form. */
export const AuthCard = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className={classes.page}>
    <section className={classes.card} aria-labelledby="auth-title">
      <div className={classes.brand}>
        <span className={classes.logo} aria-hidden>
          <FishOne size={24} />
        </span>
        <Text fw={700} size="sm">
          Surmai
        </Text>
      </div>
      <Title order={1} id="auth-title" className={classes.title}>
        {title}
      </Title>
      {children}
    </section>
  </main>
);
