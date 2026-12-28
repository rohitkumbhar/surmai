import { Alert, Button, Group, Modal, NumberInput, SegmentedControl, Table, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconDownload } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { MissingPayers } from '@src/components/trip/expenses/settle/MissingPayers.tsx';
import { balanceText, downloadSettlementCsv, settlementCsv } from '@src/components/trip/expenses/settle/report.ts';
import classes from '@src/components/trip/expenses/settle/SettleUp.module.css';
import { useSavePayers } from '@src/components/trip/expenses/settle/useSavePayers.ts';
import { useSettleUp } from '@src/components/trip/expenses/settle/useSettleUp.ts';
import { showErrorNotification } from '@src/lib/notifications.tsx';
import { currencyDigits } from '@src/lib/settleUp.ts';

import type { ConvertedExpense, TravellerProfile, Trip } from '@src/types/trips.ts';

/** Who owes whom for the trip, by shares that can be changed and tried out. */
export const SettleUpModal = ({
  opened,
  onClose,
  trip,
  expenses,
  currency,
  tripTravellers,
  isMobile,
}: {
  opened: boolean;
  onClose: () => void;
  trip: Trip;
  expenses: ConvertedExpense[];
  currency: string;
  tripTravellers: TravellerProfile[];
  isMobile: boolean;
}) => {
  const { t } = useTranslation();
  const settlement = useSettleUp({ trip, expenses, currency, tripTravellers });
  const { save, saving, saved } = useSavePayers(trip, settlement);
  const { format, nameOf, evenly, complete, suggestion, people, payments, lines, unconverted } = settlement;

  const ownSplits = lines.filter((line) => line.ownSplit && line.paidBy);

  const close = () => {
    if (!trip.canUpdate || Object.keys(settlement.chosen).length === 0) {
      onClose();
      return;
    }
    openConfirmModal({
      title: t('settle_save_question', 'Save the payers you chose?'),
      children: <Text size="sm">{t('settle_save_explained', 'They are saved with the expenses, for everyone on the trip.')}</Text>,
      labels: { confirm: t('save', 'Save'), cancel: t('settle_discard', 'Discard') },
      onConfirm: async () => {
        if (await save()) onClose();
      },
      onCancel: () => {
        settlement.setChosen({});
        onClose();
      },
    });
  };

  const downloadPdf = async () => {
    try {
      const { downloadSettlementPdf } = await import('@src/components/trip/expenses/settle/settlePdf.ts');
      downloadSettlementPdf(trip, settlement, currency, tripTravellers);
    } catch (error) {
      showErrorNotification({
        error,
        title: t('settle_up', 'Settle up'),
        message: t('try_again_later', 'Please try again later.'),
      });
    }
  };
  const downloadCsv = () =>
    downloadSettlementCsv(trip.name, settlementCsv(settlement, 10 ** currencyDigits(currency), currency));

  return (
    <Modal opened={opened} onClose={close} title={t('settle_up', 'Settle up')} size={1000} fullScreen={isMobile}>
      <Group justify="space-between" mb="md" gap="xs">
        <SegmentedControl
          aria-label={t('settle_how', 'How to share the costs')}
          value={evenly ? 'evenly' : 'percentages'}
          onChange={(value) => settlement.setEvenly(value === 'evenly')}
          data={[
            { value: 'evenly', label: t('settle_evenly', 'Split evenly') },
            { value: 'percentages', label: t('settle_percentages', 'Percentages') },
          ]}
        />
        <Group gap="xs">
          <Button
            size="sm"
            variant="default"
            leftSection={<IconDownload size={16} />}
            disabled={!complete}
            onClick={downloadPdf}
          >
            {t('settle_download_pdf', 'Download PDF')}
          </Button>
          <Button
            size="sm"
            variant="default"
            leftSection={<IconDownload size={16} />}
            disabled={!complete}
            onClick={downloadCsv}
          >
            {t('download_csv', 'Download CSV')}
          </Button>
        </Group>
      </Group>

      <div className={classes.report}>
        <div>
          <Table className={classes.table} verticalSpacing={7} horizontalSpacing={6}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('settle_traveller', 'Traveler')}</Table.Th>
                <Table.Th>{t('settle_share', 'Share')}</Table.Th>
                <Table.Th>{t('settle_should_pay', 'Should pay')}</Table.Th>
                <Table.Th>{t('settle_paid', 'Paid')}</Table.Th>
                <Table.Th>{t('settle_balance', 'Balance')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {people.map(({ id, name, share, due, own, paid, balance }) => (
                <Table.Tr key={id}>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {name}
                    </Text>
                    {own > 0 && (
                      <Text size="xs" c="dimmed">
                        {t('settle_own_split', 'incl. {{amount}} split separately', { amount: format(own) })}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td className={`${classes.share} surmai-numbers`}>
                    {evenly ? (
                      `${share}%`
                    ) : (
                      <>
                        <NumberInput
                          className={classes.shareInput}
                          size="xs"
                          aria-label={t('settle_share_of', 'Share of {{name}}', { name })}
                          value={share}
                          onChange={(value) => settlement.setShare(id, Number(value) || 0)}
                          min={0}
                          max={100}
                          decimalScale={2}
                          suffix="%"
                          hideControls
                        />
                        {suggestion?.id === id && (
                          <Button variant="subtle" size="compact-xs" mt={4} onClick={settlement.takeRest}>
                            {t('settle_use_rest', 'Use the remaining {{share}}%', { share: suggestion.share })}
                          </Button>
                        )}
                      </>
                    )}
                  </Table.Td>
                  <Table.Td className="surmai-numbers" data-label={t('settle_should_pay', 'Should pay')}>
                    {complete ? format(due) : '–'}
                  </Table.Td>
                  <Table.Td className="surmai-numbers" data-label={t('settle_paid', 'Paid')}>
                    {format(paid)}
                  </Table.Td>
                  <Table.Td className={`${classes.balance} surmai-numbers`}>
                    {complete ? (
                      <Text span size="sm" fw={600} data-owes={balance < 0 || undefined} className={classes.amount}>
                        {balanceText(balance, format)}
                      </Text>
                    ) : (
                      '–'
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {ownSplits.length > 0 && (
            <Text size="xs" c="dimmed" mt="xs">
              {t('settle_keeps_split', 'Already split in the Expenses tab, and kept that way: {{names}}', {
                names: ownSplits.map(({ expense }) => expense.name).join(', '),
              })}
            </Text>
          )}
        </div>

        <section className={classes.payments} aria-live="polite">
          <h3 className={classes.heading}>{t('settle_who_pays', 'Who pays whom')}</h3>
          {!complete ? (
            <Text size="sm" c="red">
              {t('settle_not_100', 'The shares add up to {{total}}%. They need to be 100%.', {
                total: settlement.totalShare,
              })}
            </Text>
          ) : payments.length === 0 ? (
            <Text size="sm">{t('settle_nobody_owes', 'Nobody owes anything')}</Text>
          ) : (
            <ul>
              {payments.map(({ from, to, units }) => (
                <li key={`${from}-${to}`}>
                  <span>
                    {t('settle_pays', '{{from}} pays {{to}}', { from: nameOf(from), to: nameOf(to) })}
                  </span>
                  <b className="surmai-numbers">{format(units)}</b>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {unconverted.length > 0 && (
        <Alert color="yellow" variant="light" mt="md" py="xs">
          {t('settle_no_rate', 'Left out, because their amount in {{currency}} is not known: {{names}}', {
            currency,
            names: unconverted.map((expense) => expense.name).join(', '),
          })}
        </Alert>
      )}
      <MissingPayers
        trip={trip}
        settlement={settlement}
        tripTravellers={tripTravellers}
        saving={saving}
        saved={saved}
        onSave={() => void save()}
      />
    </Modal>
  );
};
