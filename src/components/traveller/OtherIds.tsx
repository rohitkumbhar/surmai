import { ActionIcon, CopyButton, Tooltip } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/traveller/Traveller.module.css';

import type { TravellerAdditionalField } from '@src/types/trips.ts';

const IdTile = ({ field }: { field: TravellerAdditionalField }) => {
  const { t } = useTranslation();
  const labelId = useId();
  return (
    <div className={classes.idTile}>
      <dt id={labelId} className={classes.idLabel}>
        {field.label || field.key}
      </dt>
      <dd className={`${classes.idValue} surmai-numbers`}>{field.value}</dd>
      <CopyButton value={field.value} timeout={1500}>
        {({ copied, copy }) => (
          <Tooltip label={copied ? t('copied', 'Copied') : t('copy', 'Copy')} openDelay={400}>
            <ActionIcon
              className={classes.idCopy}
              variant="subtle"
              color={copied ? 'teal' : 'gray'}
              aria-label={t('copy', 'Copy')}
              aria-describedby={labelId}
              onClick={copy}
            >
              {copied ? <IconCheck size={15} stroke={1.6} /> : <IconCopy size={15} stroke={1.6} />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
    </div>
  );
};

/** A traveler's other ID numbers, a tile each: what it is above its value, which copies with one click. */
export const OtherIds = ({ fields }: { fields: TravellerAdditionalField[] }) => {
  const shown = fields.filter((field) => field.key && field.value);
  if (shown.length === 0) return null;
  return (
    <dl className={classes.idGrid}>
      {shown.map((field, index) => (
        // merged profiles can have two numbers of the same kind
        <IdTile key={`${field.key}-${index}`} field={field} />
      ))}
    </dl>
  );
};
