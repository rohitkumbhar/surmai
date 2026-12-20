import { Box, Card, Grid, Group, Progress, ScrollArea, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { BasicInfoMenu } from '@src/components/trip/basic/BasicInfoMenu.tsx';
import { CollaboratorButton } from '@src/components/trip/basic/collaborators/CollaboratorCard.tsx';
import { DestinationCard } from '@src/components/trip/basic/DestinationCard.tsx';
import { TravellerCard } from '@src/components/trip/basic/TravellerCard.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { useTripExpenses } from '@src/components/trip/expenses/useTripExpenses.ts';
import { listCollaborators, listTravellerProfiles } from '@src/lib/api';

import type { User } from '@src/types/auth.ts';
import type { Trip } from '@src/types/trips.ts';

export const BasicInfoView = ({ trip, refetch }: { trip: Trip; refetch: () => void }) => {
  const { t } = useTranslation();

  const { data: collaborators } = useQuery<User[]>({
    queryKey: ['listCollaborators', trip.id],
    queryFn: () => listCollaborators({ tripId: trip.id }),
  });

  const { data: allTravellerProfiles } = useQuery({
    queryKey: ['traveller_profiles'],
    queryFn: listTravellerProfiles,
  });

  const tripTravellerProfiles = (allTravellerProfiles || []).filter((p) => trip.travellers?.includes(p.id));
  const {
    totalConverted: totalExpenses,
    missingRates,
    summaryUnavailable,
    pendingExpenseChanges,
  } = useTripExpenses({
    trip: trip,
  });

  const budgetPercentage =
    trip.budget?.value && trip.budget?.value > 0 ? (totalExpenses / trip.budget?.value) * 100 : 0;

  const singleDay = dayjs(trip.endDate).startOf('day').isSame(trip.startDate);
  return (
    <>
      <Group justify="flex-end" align="center" wrap="wrap">
        <BasicInfoMenu trip={trip} refetch={refetch} />
      </Group>
      <Grid pt={'md'}>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <ScrollArea h={300} scrollbarSize={2} scrollHideDelay={500}>
            <Card withBorder radius="sm" p={'md'} h={300}>
              <Card.Section p={'sm'}>
                <Title order={2}>{trip.name}</Title>
              </Card.Section>

              <Card.Section p={'sm'}>
                <Text size={'sm'}>
                  {singleDay
                    ? `${dayjs(trip.startDate).format('ll')}`
                    : `${dayjs(trip.startDate).format('ll')} - ${dayjs(trip.endDate).format('ll')}`}
                </Text>
              </Card.Section>

              <Card.Section p={'sm'}>
                <Text>{trip.description}</Text>
              </Card.Section>
            </Card>
          </ScrollArea>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Card withBorder radius="sm" p={'md'} h={300}>
            <Title order={5}>{t('trip_destinations', 'Destinations')}</Title>
            <ScrollArea h={300} scrollbarSize={2} scrollHideDelay={500} pt={'md'}>
              <Stack>
                {(trip.destinations || []).map((destination) => {
                  return <DestinationCard key={destination.id} destination={destination} trip={trip} />;
                })}
              </Stack>
            </ScrollArea>
          </Card>
        </Grid.Col>
        <Grid.Col span={12}>
          <Title order={5}>{t('budget', 'Budget')}</Title>

          {trip.budget?.value && (
            <Card withBorder radius="sm" p={'md'} mt={'md'}>
              <Progress.Root size={42}>
                <Progress.Section value={budgetPercentage}>
                  <Progress.Label>
                    <Text size={'sm'}>
                      {t('budget_percent_spent', '{{ percentage }}% spent', {
                        percentage: budgetPercentage.toFixed(2),
                      })}
                    </Text>
                  </Progress.Label>
                </Progress.Section>
              </Progress.Root>

              <Group>
                <Box mt={'sm'}>
                  <Text tt="uppercase" fz="xs" c="dimmed" fw={700}>
                    {t('budget_total', 'Budget')}
                  </Text>

                  <Group gap={0}>
                    <Text fw={700}>{formatCost({value: trip.budget?.value, currency: trip.budget.currency})}</Text>
                  </Group>
                </Box>

                <Box mt={'sm'}>
                  <Text tt="uppercase" fz="xs" c="dimmed" fw={700}>
                    {t('budget_spent', 'Spent')}
                  </Text>

                  <Group gap={0}>
                    <Text fw={700}>{formatCost({value: totalExpenses, currency: trip.budget.currency})}</Text>
                  </Group>
                </Box>
              </Group>
              {summaryUnavailable && (
                <Text size="xs" c="dimmed" mt="xs">
                  {t(
                    'expenses_totals_unavailable',
                    'Expense totals are not available right now. They will show again once Surmai can reach the server.'
                  )}
                </Text>
              )}
              {!summaryUnavailable && pendingExpenseChanges > 0 && (
                <Text size="xs" c="dimmed" mt="xs">
                  {t(
                    'expenses_totals_pending',
                    "These totals are from your server and don't include {{count}} expense changes saved on this device. They update once the changes are synced.",
                    { count: pendingExpenseChanges }
                  )}
                </Text>
              )}
              {missingRates.length > 0 && (
                <Text size="xs" c="dimmed" mt="xs">
                  {t(
                    'expenses_missing_rates',
                    'There is no exchange rate for {{currencies}}, so expenses in it are left out of the totals in {{currency}}.',
                    { currencies: missingRates.join(', '), currency: trip.budget.currency }
                  )}
                </Text>
              )}
            </Card>
          )}
          {!trip.budget?.value && (
            <Card withBorder radius="md" p={'md'} mt={'md'}>
              <Text>{t('no_budget_set', 'No budget set')}</Text>
            </Card>
          )}
        </Grid.Col>
        <Grid.Col span={12}>
          <Title order={5}>{t('trip_travellers', 'Travelers')}</Title>
          {tripTravellerProfiles.length > 0 && (
            <Group mt={'md'}>
              {tripTravellerProfiles.map((profile) => (
                <TravellerCard key={profile.id} profile={profile} />
              ))}
            </Group>
          )}
          {tripTravellerProfiles.length === 0 && (
            <Card withBorder radius={'md'} p={'md'} mt={'md'}>
              <Text>
                {t(
                  'no_travellers_no_access',
                  'No travelers assigned to this trip or you do not have access to the assigned travelers.'
                )}
              </Text>
            </Card>
          )}
        </Grid.Col>

        <Grid.Col span={12}>
          <Title order={5}>{t('trip_collaborators', 'Collaborators')}</Title>
          {collaborators && (
            <Group mt={'sm'}>
              {(collaborators || []).map((person) => {
                return <CollaboratorButton key={person.id} user={person} trip={trip} onSave={() => refetch()} />;
              })}
            </Group>
          )}

          {!collaborators ||
            (collaborators?.length === 0 && (
              <Card withBorder radius={'md'} p={'md'} mt={'sm'}>
                <Text>{t('no_collaborators', 'No collaborators assigned to this trip.')}</Text>
              </Card>
            ))}
        </Grid.Col>
      </Grid>
    </>
  );
};
