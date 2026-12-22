import { Progress, Text, Tooltip } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/expenses/Expenses.module.css';
import { formatCost, getRandomColor } from '@src/components/trip/expenses/helper.ts';

import type { Trip } from '@src/types/trips.ts';

type CurrencyTotal = {
  total: number;
  convertedTotal: number;
};

const categoryColor = (color: string) => `var(--mantine-color-${color}-6)`;

/**
 * The budget, the split by category and the currencies in one strip.
 *
 * The totals are the server's (see useTripExpenses), so that they agree with
 * each other and with the trip overview, also while changes made on this
 * device wait to be synced.
 */
export const ExpenseStatCards = ({
  trip,
  totalExpenses,
  categoryTotals,
  totalsByCurrency,
  categoryData,
  currency,
}: {
  trip: Trip;
  totalExpenses: number;
  categoryTotals: Record<string, number>;
  totalsByCurrency: Record<string, CurrencyTotal>;
  categoryData: Record<string, { label: string; color: string }>;
  currency: string;
}) => {
  const { t } = useTranslation();

  const budgetAmount = trip.budget?.value || 0;
  const spentShare = budgetAmount > 0 ? (totalExpenses / budgetAmount) * 100 : 0;
  const sortedCategories = Object.entries(categoryTotals).sort(([, a], [, b]) => b - a);
  const share = (amount: number) => (totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0);

  return (
    <section className={classes.strip} aria-label={t('expenses_summary', 'Summary')}>
      <div className={classes.cell}>
        <div className={classes.label}>{t('budget_overview', 'Budget Overview')}</div>
        <Text className={`${classes.big} surmai-numbers`}>{formatCost({ value: totalExpenses, currency })}</Text>
        {budgetAmount > 0 ? (
          <>
            <Text size="sm" c="dimmed" className="surmai-numbers">
              {t('budget_of', 'of {{budget}}', { budget: formatCost({ value: budgetAmount, currency }) })}
            </Text>
            <Progress
              value={Math.min(spentShare, 100)}
              color={spentShare > 100 ? 'red' : spentShare > 90 ? 'orange' : undefined}
              size="sm"
              my={6}
              aria-label={t('budget_percent_spent', '{{ percentage }}% spent', { percentage: spentShare.toFixed(0) })}
            />
            <Text size="xs" c={budgetAmount - totalExpenses < 0 ? 'red' : 'dimmed'} className="surmai-numbers">
              <span>{`${spentShare.toFixed(0)}%`}</span>
              {' · '}
              <span>
                {budgetAmount - totalExpenses < 0
                  ? t('budget_over', '{{amount}} over', {
                      amount: formatCost({ value: totalExpenses - budgetAmount, currency }),
                    })
                  : t('budget_left', '{{amount}} left', {
                      amount: formatCost({ value: budgetAmount - totalExpenses, currency }),
                    })}
              </span>
            </Text>
          </>
        ) : (
          <Text size="sm" c="dimmed">
            {t('no_budget_set', 'No budget set')}
          </Text>
        )}
      </div>

      <div className={classes.cell}>
        <div className={classes.label}>{t('expenses_by_category', 'Expenses by Category')}</div>
        <div className={classes.stack} role="img" aria-label={t('expenses_by_category', 'Expenses by Category')}>
          {sortedCategories.map(([category, amount]) => (
            <Tooltip
              key={category}
              label={`${categoryData[category]?.label}: ${formatCost({ value: amount, currency })}`}
            >
              <span
                style={{
                  width: `${share(amount)}%`,
                  background: categoryColor(categoryData[category]?.color || 'gray'),
                }}
              />
            </Tooltip>
          ))}
        </div>
        <ul className={`${classes.legend} surmai-numbers`}>
          {sortedCategories.map(([category, amount]) => (
            <li key={category}>
              <span
                className={classes.swatch}
                style={{ background: categoryColor(categoryData[category]?.color || 'gray') }}
                aria-hidden
              />
              {categoryData[category]?.label} <b>{formatCost({ value: amount, currency })}</b>
              <Text span size="xs" c="dimmed">
                {` ${share(amount).toFixed(0)}%`}
              </Text>
            </li>
          ))}
        </ul>
      </div>

      <div className={classes.cell}>
        <div className={classes.label}>{t('expenses_by_curency', 'Expenses by Currency')}</div>
        <ul className={`${classes.currencies} surmai-numbers`}>
          {Object.entries(totalsByCurrency).map(([currencyCode, amount]) => (
            <li key={currencyCode}>
              <span>
                <span className={classes.swatch} style={{ background: getRandomColor(currencyCode) }} aria-hidden />
                {currencyCode}
              </span>
              <b>{formatCost({ value: amount.total, currency: currencyCode })}</b>
              <Text span size="xs" c="dimmed">
                {`${share(amount.convertedTotal).toFixed(0)}%`}
              </Text>
            </li>
          ))}
        </ul>
        <Text size="xs" c="dimmed" mt={6}>
          {t('expenses_rates_source', 'Exchange rates from ExchangeRate-API, updated daily by your server')}
        </Text>
      </div>
    </section>
  );
};
