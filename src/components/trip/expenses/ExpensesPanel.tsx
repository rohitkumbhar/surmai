import { Alert, Button, Group, Loader, Select, Table, Text, TextInput, UnstyledButton } from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowUp,
  IconArrowsExchange,
  IconArrowsSort,
  IconCloudUpload,
  IconDownload,
  IconPlus,
  IconSearch,
} from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { ExpenseFormModal } from '@src/components/trip/expenses/ExpenseFormModal.tsx';
import { ExpenseRow } from '@src/components/trip/expenses/ExpenseRow.tsx';
import classes from '@src/components/trip/expenses/Expenses.module.css';
import { ExpenseStatCards } from '@src/components/trip/expenses/ExpenseStatCards.tsx';
import { SettleUpModal } from '@src/components/trip/expenses/settle/SettleUpModal.tsx';
import { useTripExpenses } from '@src/components/trip/expenses/useTripExpenses.ts';

import type { Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

export const ExpensesPanel = ({
  trip,
  tripAttachments,
  tripTravellers = [],
}: {
  trip: Trip;
  tripAttachments?: Attachment[];
  tripTravellers?: TravellerProfile[];
}) => {
  const { t } = useTranslation();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [settling, setSettling] = useState(false);
  const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'category' | 'amount' | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const { isMobile } = useSurmaiContext();

  const EXPENSE_CATEGORY_DATA: Record<string, { label: string; color: string }> = {
    lodging: { label: t('expense_category_lodging', 'Lodging'), color: 'blue' },
    transportation: { label: t('expense_category_transportation', 'Transportation'), color: 'cyan' },
    food: { label: t('expense_category_food', 'Food'), color: 'teal' },
    entertainment: { label: t('expense_category_entertainment', 'Entertainment'), color: 'green' },
    shopping: { label: t('expense_category_shopping', 'Shopping'), color: 'lime' },
    activities: { label: t('expense_category_activities', 'Activities'), color: 'yellow' },
    healthcare: { label: t('expense_category_healthcare', 'Healthcare'), color: 'orange' },
    communication: { label: t('expense_category_communication', 'Communication'), color: 'red' },
    insurance: { label: t('expense_category_insurance', 'Insurance'), color: 'red' },
    visa_fees: { label: t('expense_category_visa_fees', 'Visa Fees'), color: 'pink' },
    souvenirs: { label: t('expense_category_souvenirs', 'Souvenirs'), color: 'grape' },
    tips: { label: t('expense_category_tips', 'Tips'), color: 'violet' },
    other: { label: t('expense_category_other', 'Other'), color: 'indigo' },
  };

  const {
    convertedExpenses,
    totalsByCurrency,
    targetCurrency,
    totalConverted,
    categoryTotals,
    missingRates,
    summaryUnavailable,
    pendingExpenseChanges,
    isLoading,
  } = useTripExpenses({ trip });

  const openModalForAdd = () => {
    setSelectedExpense(null);
    setIsModalOpen(true);
  };

  const openModalForEdit = (expense: Expense) => {
    setSelectedExpense(expense);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setSelectedExpense(null);
  };

  const needle = search.trim().toLowerCase();
  const filteredExpenses = (convertedExpenses || []).filter(
    (expense) =>
      (!categoryFilter || (expense.category || 'other') === categoryFilter) &&
      (!needle || `${expense.name} ${expense.notes || ''}`.toLowerCase().includes(needle))
  );
  const filtering = !!needle || !!categoryFilter;

  const sortedExpenses = [...filteredExpenses].sort((a, b) => {
    if (!sortBy) return 0;

    let comparison = 0;
    if (sortBy === 'date') {
      const dateA = a.occurredOn ? new Date(a.occurredOn).getTime() : 0;
      const dateB = b.occurredOn ? new Date(b.occurredOn).getTime() : 0;
      comparison = dateA - dateB;
    } else if (sortBy === 'name') {
      comparison = (a.name || '').localeCompare(b.name || '');
    } else if (sortBy === 'category') {
      const catA = a.category || '';
      const catB = b.category || '';
      comparison = catA.localeCompare(catB);
    } else if (sortBy === 'amount') {
      const amountA = a.convertedCost?.value || 0;
      const amountB = b.convertedCost?.value || 0;
      comparison = amountA - amountB;
    }

    return sortDirection === 'asc' ? comparison : -comparison;
  });

  const quoteCsvString = (value?: string | null) => `"${(value || '').replaceAll('"', '\\"')}"`;

  const downloadExpensesCsv = () => {
    const headers = [
      t('name', 'Name'),
      t('date', 'Date'),
      t('category', 'Category'),
      t('amount_value', 'Amount'),
      t('amount_currency', 'Currency'),
      t('notes', 'Notes'),
    ];
    const rows = (sortedExpenses || []).map((expense) => [
      quoteCsvString(expense.name),
      quoteCsvString(expense.occurredOn),
      quoteCsvString(EXPENSE_CATEGORY_DATA[expense.category || 'other']?.label || expense.category || ''),
      expense.cost?.value || '',
      quoteCsvString(expense.cost?.currency || ''),
      quoteCsvString(expense.notes),
    ]);

    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = downloadUrl;
    link.download = `trip-${trip.name}-expenses.csv`;
    link.click();

    window.URL.revokeObjectURL(downloadUrl);
  };

  const expenseAttachmentsMap: Record<string, Attachment[]> = {};
  (convertedExpenses || []).forEach((e: Expense) => {
    expenseAttachmentsMap[e.id] = (tripAttachments || []).filter(
      (a) => e.attachmentReferences && e.attachmentReferences.includes(a.id)
    );
  });

  // A column header sorts by it; another click turns the order round
  const sortHeader = (column: 'date' | 'name' | 'category' | 'amount', label: string, end = false) => {
    const active = sortBy === column;
    const Icon = !active ? IconArrowsSort : sortDirection === 'asc' ? IconArrowUp : IconArrowDown;
    return (
      <Table.Th
        aria-sort={active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
        style={end ? { textAlign: 'end' } : undefined}
      >
        <UnstyledButton
          className={classes.sort}
          data-active={active || undefined}
          onClick={() => {
            if (active) {
              setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
            } else {
              setSortBy(column);
              setSortDirection(column === 'name' || column === 'category' ? 'asc' : 'desc');
            }
          }}
        >
          {label}
          <Icon size={13} aria-hidden />
        </UnstyledButton>
      </Table.Th>
    );
  };

  const total = (convertedExpenses || []).length;

  return (
    <>
      <Group justify="space-between" align="center" mt="sm" mb="sm" gap="xs">
        <Group gap="xs" wrap="wrap">
          <TextInput
            size="sm"
            leftSection={<IconSearch size={15} />}
            placeholder={t('expenses_filter', 'Filter by name or notes')}
            aria-label={t('expenses_filter', 'Filter by name or notes')}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            w={{ base: 'calc(55% - 4px)', xs: 240 }}
          />
          <Select
            size="sm"
            placeholder={t('expenses_all_categories', 'All categories')}
            aria-label={t('category', 'Category')}
            value={categoryFilter}
            onChange={setCategoryFilter}
            clearable
            data={Object.entries(EXPENSE_CATEGORY_DATA).map(([value, { label }]) => ({ value, label }))}
            w={{ base: 'calc(45% - 4px)', xs: 190 }}
          />
          {filtering && (
            <Text size="xs" c="dimmed">
              {t('expenses_showing', '{{shown}} of {{total}}', { shown: sortedExpenses.length, total })}
            </Text>
          )}
        </Group>
        <Group gap="xs">
          <Button
            size="sm"
            leftSection={<IconDownload size={16} />}
            variant="default"
            onClick={downloadExpensesCsv}
            disabled={isLoading || !convertedExpenses?.length}
          >
            {t('download_csv', 'Download CSV')}
          </Button>
          {(trip.travellers?.length || 0) > 1 && (
            <Button
              size="sm"
              leftSection={<IconArrowsExchange size={16} />}
              variant="default"
              onClick={() => setSettling(true)}
              disabled={isLoading || !convertedExpenses?.length}
            >
              {t('settle_up', 'Settle up')}
            </Button>
          )}
          {trip.canUpdate && (
            <Button size="sm" leftSection={<IconPlus size={16} />} onClick={openModalForAdd}>
              {t('add_expense', 'Add Expense')}
            </Button>
          )}
        </Group>
      </Group>

      {!isLoading && summaryUnavailable && sortedExpenses.length > 0 && (
        <Alert icon={<IconAlertTriangle />} color="yellow" variant="light" mb="md">
          {t(
            'expenses_totals_unavailable',
            'Expense totals are not available right now. They will show again once Surmai can reach the server.'
          )}
        </Alert>
      )}

      {!isLoading && !summaryUnavailable && pendingExpenseChanges > 0 && (
        <Alert icon={<IconCloudUpload />} color="orange" variant="light" mb="md">
          {t(
            'expenses_totals_pending',
            "These totals are from your server and don't include {{count}} expense changes saved on this device. They update once the changes are synced.",
            { count: pendingExpenseChanges }
          )}
        </Alert>
      )}

      {!isLoading && missingRates.length > 0 && (
        <Alert icon={<IconAlertTriangle />} color="yellow" variant="light" mb="md">
          {t(
            'expenses_missing_rates',
            'There is no exchange rate for {{currencies}}, so expenses in it are left out of the totals in {{currency}}.',
            { currencies: missingRates.join(', '), currency: targetCurrency }
          )}
        </Alert>
      )}

      {!isLoading && !summaryUnavailable && sortedExpenses.length > 0 && (
        <ExpenseStatCards
          trip={trip}
          totalExpenses={totalConverted}
          categoryTotals={categoryTotals}
          totalsByCurrency={totalsByCurrency}
          categoryData={EXPENSE_CATEGORY_DATA}
          currency={targetCurrency}
        />
      )}

      {isLoading ? (
        <Group justify="center" p="xl">
          <Loader type="dots" />
        </Group>
      ) : total === 0 ? (
        <div className={classes.empty}>
          <Text c="dimmed" size="sm">
            {t('no_expenses', 'No expenses yet')}
          </Text>
          {trip.canUpdate && (
            <Button size="compact-sm" variant="light" leftSection={<IconPlus size={14} />} onClick={openModalForAdd}>
              {t('add_expense_first', 'Add the first one')}
            </Button>
          )}
        </div>
      ) : (
        <div className={classes.tableWrap}>
          <Table className={classes.table} verticalSpacing={6} highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                {sortHeader('date', t('date', 'Date'))}
                {sortHeader('name', t('name', 'Name'))}
                {sortHeader('category', t('category', 'Category'))}
                <Table.Th>{t('expense_details', 'Details')}</Table.Th>
                {sortHeader('amount', t('amount', 'Amount'), true)}
                <Table.Th>
                  <span className={classes.hidden}>{t('actions', 'Actions')}</span>
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {sortedExpenses.map((exp) => (
                <ExpenseRow
                  key={exp.id}
                  expense={exp}
                  attachments={expenseAttachmentsMap[exp.id] || []}
                  categoryData={EXPENSE_CATEGORY_DATA}
                  tripTravellers={tripTravellers}
                  onEdit={() => openModalForEdit(exp)}
                />
              ))}
              {sortedExpenses.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm" c="dimmed">
                      {t('expenses_none_match', 'No expenses match the filter.')}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </div>
      )}

      <ExpenseFormModal
        opened={isModalOpen}
        onClose={closeModal}
        trip={trip}
        expense={selectedExpense}
        tripAttachments={tripAttachments}
        tripTravellers={tripTravellers}
        isMobile={isMobile}
      />
      <SettleUpModal
        opened={settling}
        onClose={() => setSettling(false)}
        trip={trip}
        expenses={convertedExpenses}
        currency={targetCurrency}
        tripTravellers={tripTravellers}
        isMobile={isMobile}
      />
    </>
  );
};
