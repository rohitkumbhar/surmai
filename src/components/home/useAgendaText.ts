import { useTranslation } from 'react-i18next';

import type { AgendaEvent } from '@src/lib/agenda.ts';

const nameOf = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value || undefined;
  if (value && typeof value === 'object' && 'name' in value) {
    const name = (value as { name?: unknown }).name;
    return typeof name === 'string' ? name : undefined;
  }
  return undefined;
};

const codeOf = (value: unknown, fallback: string): string => {
  if (value && typeof value === 'object' && 'iataCode' in value) {
    const code = (value as { iataCode?: unknown }).iataCode;
    if (typeof code === 'string' && code) return code;
  }
  return fallback;
};

export type AgendaText = {
  /** What kind of thing it is: "Flight", "Check-In" */
  kind: string;
  title: string;
  subtitle?: string;
  /** For a journey: where it starts and ends */
  from?: { code: string; name?: string };
  to?: { code: string; name?: string };
  confirmation?: string;
};

/** The words to show for one thing on the agenda. */
export const useAgendaText = () => {
  const { t } = useTranslation();

  return (event: AgendaEvent): AgendaText => {
    const { transportation, lodging, activity } = event;

    if (transportation) {
      const { metadata = {} } = transportation;
      const from = { code: codeOf(metadata.origin, transportation.origin), name: nameOf(metadata.origin) };
      const to = { code: codeOf(metadata.destination, transportation.destination), name: nameOf(metadata.destination) };
      const provider = [nameOf(metadata.provider), metadata.flightNumber].filter(Boolean).join(' ');
      return {
        kind:
          event.kind === 'flight'
            ? t('transportation_flight', 'Flight')
            : t(`transportation_${transportation.type}`, transportation.type),
        title: `${from.name && event.kind !== 'flight' ? from.name : from.code} → ${
          to.name && event.kind !== 'flight' ? to.name : to.code
        }`,
        subtitle: provider || undefined,
        from,
        to,
        confirmation: metadata.reservation || metadata.confirmationCode || undefined,
      };
    }

    if (lodging) {
      return {
        kind: event.kind === 'check_in' ? t('lodging_check_in', 'Check-In') : t('lodging_check_out', 'Check-Out'),
        title:
          event.kind === 'check_in'
            ? t('check_in_at', 'Check-In at {{ name }}', { name: lodging.name })
            : t('check_out_from', 'Check-Out from {{name }}', { name: lodging.name }),
        subtitle: lodging.address,
        confirmation: lodging.confirmationCode || undefined,
      };
    }

    return {
      kind: t('activity', 'Activity'),
      title: activity?.name || '',
      subtitle: activity?.address,
    };
  };
};
