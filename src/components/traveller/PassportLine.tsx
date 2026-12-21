import { ActionIcon, Badge, CopyButton, Text, Tooltip, VisuallyHidden } from '@mantine/core';
import { IconCheck, IconCopy, IconEye, IconEyeOff, IconPencil, IconTrash } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/traveller/Traveller.module.css';
import { countryFlag, countryName } from '@src/lib/countries.ts';
import { maskPassportNumber, passportStatus } from '@src/lib/passports.ts';

import type { TravellerPassport } from '@src/types/trips.ts';

/** Whether a passport is good to travel on, as a badge or a quiet line. */
export const PassportExpiry = ({ passport }: { passport: TravellerPassport }) => {
  const { t } = useTranslation();
  const status = passportStatus(passport);
  const date = passport.expiryDate ? dayjs(passport.expiryDate).format('ll') : '';
  if (status === 'expired') {
    return (
      <Badge color="red" variant="light" size="sm">
        {t('passport_expired_on', 'Expired {{date}}', { date })}
      </Badge>
    );
  }
  if (status === 'expiring') {
    return (
      <Badge color="orange" variant="light" size="sm">
        {t('passport_expires_on', 'Expires {{date}}', { date })}
      </Badge>
    );
  }
  if (status === 'unknown') {
    return (
      <Text span size="xs" c="dimmed">
        {t('passport_no_expiry', 'No expiry date')}
      </Text>
    );
  }
  return (
    <Text span size="sm">
      {t('passport_valid_until', 'Valid until {{date}}', { date })}
    </Text>
  );
};

/**
 * One passport: where it is from, its number (hidden but for the last four
 * characters until shown, and ready to copy), nationality, when it was issued
 * and whether it is still good. Edit and Delete when the person may change it.
 */
export const PassportLine = ({
  passport,
  onEdit,
  onDelete,
}: {
  passport: TravellerPassport;
  onEdit?: () => void;
  onDelete?: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const [shown, setShown] = useState(false);
  const labelId = useId();
  const country = passport.issuingCountry
    ? countryName(passport.issuingCountry, i18n.language)
    : t('passport', 'Passport');

  return (
    <li className={`${classes.passport} surmai-numbers`} aria-labelledby={labelId}>
      <div className={classes.country}>
        {passport.issuingCountry && (
          <span className={classes.flag} aria-hidden>
            {countryFlag(passport.issuingCountry)}
          </span>
        )}
        <span id={labelId}>
          <VisuallyHidden>{t('passport', 'Passport')}: </VisuallyHidden>
          {country}
        </span>
      </div>
      <div className={classes.number}>
        <span>
          {!passport.number ? (
            '—'
          ) : shown || passport.number.length <= 4 ? (
            passport.number
          ) : (
            <>
              <VisuallyHidden>{t('passport_number_ending', 'Number ending')} </VisuallyHidden>
              <span aria-hidden>{maskPassportNumber(passport.number).slice(0, -4)}</span>
              {passport.number.slice(-4)}
            </>
          )}
        </span>
        {passport.number && (
          <>
            <Tooltip label={shown ? t('hide_number', 'Hide number') : t('show_number', 'Show number')} openDelay={400}>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t('show_number', 'Show number')}
                aria-pressed={shown}
                aria-describedby={labelId}
                onClick={() => setShown((value) => !value)}
              >
                {shown ? <IconEyeOff size={15} stroke={1.6} /> : <IconEye size={15} stroke={1.6} />}
              </ActionIcon>
            </Tooltip>
            <CopyButton value={passport.number} timeout={1500}>
              {({ copied, copy }) => (
                <Tooltip label={copied ? t('copied', 'Copied') : t('copy_number', 'Copy number')} openDelay={400}>
                  <ActionIcon
                    variant="subtle"
                    color={copied ? 'teal' : 'gray'}
                    size="sm"
                    aria-label={t('copy_number', 'Copy number')}
                    aria-describedby={labelId}
                    onClick={copy}
                  >
                    {copied ? <IconCheck size={15} stroke={1.6} /> : <IconCopy size={15} stroke={1.6} />}
                  </ActionIcon>
                </Tooltip>
              )}
            </CopyButton>
          </>
        )}
      </div>
      <div className={classes.facts}>
        <div className={classes.cell} data-empty={!passport.nationality || undefined}>
          <span className={classes.cellLabel}>{t('passport_nationality', 'Nationality')}</span>
          {passport.nationality ? countryName(passport.nationality, i18n.language) : '—'}
        </div>
        <div className={classes.cell} data-empty={!passport.issueDate || undefined}>
          <span className={classes.cellLabel}>{t('passport_issued', 'Issued')}</span>
          {passport.issueDate ? dayjs(passport.issueDate).format('ll') : '—'}
        </div>
        <div className={classes.cell}>
          <PassportExpiry passport={passport} />
        </div>
      </div>
      {(onEdit || onDelete) && (
        <div className={classes.passportActions}>
          {onEdit && (
            <Tooltip label={t('edit', 'Edit')} openDelay={400}>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t('edit', 'Edit')}
                aria-describedby={labelId}
                onClick={onEdit}
              >
                <IconPencil size={16} stroke={1.6} />
              </ActionIcon>
            </Tooltip>
          )}
          {onDelete && (
            <Tooltip label={t('delete', 'Delete')} openDelay={400}>
              <ActionIcon
                variant="subtle"
                color="gray"
                className={classes.delete}
                aria-label={t('delete', 'Delete')}
                aria-describedby={labelId}
                onClick={onDelete}
              >
                <IconTrash size={16} stroke={1.6} />
              </ActionIcon>
            </Tooltip>
          )}
        </div>
      )}
    </li>
  );
};
