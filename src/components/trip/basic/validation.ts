import dayjs from 'dayjs';

import i18n from '@src/lib/i18n.ts';

export const basicInfoFormValidation = {
  dateRange: (value: [string | null, string | null]) => {
    if (!value) {
      return i18n.t('value_required', 'A value is required');
    }

    if (value.length != 2 || !value[0] || !value[1]) {
      return i18n.t('trip_dates_required', 'A start date and end date is required');
    }

    const start = dayjs(value[0]);
    const end = dayjs(value[1]);

    if (start.isAfter(end)) {
      return i18n.t('trip_dates_order', 'End date cannot be earlier than start date');
    }

    return null;
  },
};
