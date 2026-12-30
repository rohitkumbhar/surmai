import type { AirTrailState } from '@src/types/airtrail.ts';
import type { TFunction } from 'i18next';

/** What to tell the user when a call to AirTrail did not work. */
export const airTrailProblem = (state: AirTrailState | undefined, t: TFunction): string => {
  switch (state) {
    case 'off':
      return t('airtrail_problem_off', 'AirTrail is turned off on this server.');
    case 'not_connected':
      return t('airtrail_problem_not_connected', 'Connect your AirTrail account in your profile first.');
    case 'key':
      return t('airtrail_problem_key', 'AirTrail does not accept the API key. Make a new one and connect again.');
    case 'scope':
      return t(
        'airtrail_problem_scope',
        'The API key may not do this. It needs flight.read.own, flight.create.own, reference_data.read and profile.read.'
      );
    case 'no_airport':
      return t('airtrail_problem_no_airport', 'AirTrail does not know one of the airports.');
    case 'rejected':
      return t('airtrail_problem_rejected', 'AirTrail did not take the flight. Check its times.');
    default:
      return t('airtrail_problem_unreachable', 'AirTrail does not answer. Try again later.');
  }
};
