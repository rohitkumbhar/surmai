import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Code,
  Container,
  CopyButton,
  Group,
  List,
  Spoiler,
  Stack,
  Table,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconCheck,
  IconChevronLeft,
  IconCopy,
  IconFlask,
  IconInfoCircle,
  IconLock,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';

import { Header } from '@src/components/nav/Header.tsx';
import { adminAuthRefresh, dryRunAssistantEmail, logoutCurrentUser } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import classes from '@src/pages/AssistantTest/AssistantTest.module.css';

import type { AssistantDryRun, BookingPlan, TimestampTrace } from '@src/types/assistant.ts';
import type { TFunction } from 'i18next';

const errorMessage = (error: unknown) => {
  const err = error as { response?: { message?: string }; message?: string } | undefined;
  return err?.response?.message || err?.message || String(error);
};

const prettyJson = (value: unknown) => JSON.stringify(value, null, 2);

// The model is asked for JSON, so show it indented when it is; otherwise show
// it exactly as it came.
const prettyRaw = (raw: string) => {
  try {
    return prettyJson(JSON.parse(raw));
  } catch {
    return raw;
  }
};

// Whether what Surmai read holds everything the model wrote. Reading the
// answer drops fields Surmai does not know and fills in the ones the model
// left out, so only the first counts as a difference.
const holds = (read: unknown, written: unknown): boolean => {
  if (written === null || written === undefined) {
    return true;
  }
  if (Array.isArray(written)) {
    return Array.isArray(read) && read.length === written.length && written.every((value, i) => holds(read[i], value));
  }
  if (typeof written === 'object') {
    if (typeof read !== 'object' || read === null) {
      return false;
    }
    const readFields = read as Record<string, unknown>;
    return Object.entries(written).every(([key, value]) => holds(readFields[key], value));
  }
  return read === written;
};

const readAsWritten = (result: AssistantDryRun) => {
  if (!result.extracted) {
    return false;
  }
  try {
    return holds(result.extracted, JSON.parse(result.rawResponse));
  } catch {
    return false;
  }
};

// Long blocks start folded, so the cards stay a similar height.
const Folded = ({ children, testId }: { children: string; testId?: string }) => {
  const { t } = useTranslation();
  return (
    <Spoiler
      maxHeight={240}
      showLabel={t('assistant_test_show_more', 'Show more')}
      hideLabel={t('assistant_test_show_less', 'Show less')}
    >
      <Code block data-testid={testId}>
        {children}
      </Code>
    </Spoiler>
  );
};

const ModelResponseCard = ({ result }: { result: AssistantDryRun }) => {
  const { t } = useTranslation();
  const asWritten = readAsWritten(result);

  return (
    <Card withBorder data-testid="model-response">
      <Title order={3} size="h5">{t('assistant_test_model_response', 'Model response')}</Title>
      <Text size="sm" c="dimmed" mb="sm">
        {t(
          'assistant_test_model_response_desc',
          'What the model returned, as Surmai read it into its booking format. Fields the model left out are empty.'
        )}
      </Text>
      <Stack gap="sm">
        {result.parseError && (
          <Alert
            color="red"
            icon={<IconAlertTriangle />}
            title={t('assistant_test_parse_error', 'The answer is not valid JSON')}
          >
            {result.parseError}
          </Alert>
        )}
        {result.extracted && <Folded testId="extracted-response">{prettyJson(result.extracted)}</Folded>}
        {!asWritten && (
          <>
            {result.extracted && (
              <Text size="sm" c="orange">
                {t(
                  'assistant_test_raw_differs',
                  'Surmai did not keep everything the model wrote, for example fields it does not know. The answer as the model wrote it:'
                )}
              </Text>
            )}
            <Folded testId="raw-response">{prettyRaw(result.rawResponse)}</Folded>
          </>
        )}
      </Stack>
    </Card>
  );
};

const kindLabel = (t: TFunction, kind: BookingPlan['kind']) => {
  const labels: Record<BookingPlan['kind'], string> = {
    flight: t('assistant_test_kind_flight', 'Flight'),
    lodging: t('assistant_test_kind_lodging', 'Lodging'),
    activity: t('assistant_test_kind_activity', 'Activity'),
    car_rental: t('assistant_test_kind_car_rental', 'Car rental'),
    parking: t('assistant_test_kind_parking', 'Parking'),
    transportation: t('assistant_test_kind_transportation', 'Transportation'),
  };
  return labels[kind] || kind;
};

const flagBadge = (t: TFunction, trace: TimestampTrace) => {
  switch (trace.flag) {
    case 'offset':
      return (
        <Badge color="gray" variant="light">
          {t('assistant_test_flag_offset', 'UTC offset {{offset}}', { offset: trace.offset })}
        </Badge>
      );
    case 'zone_mismatch':
      return (
        <Badge color="orange" variant="light">
          {t('assistant_test_flag_zone_mismatch', 'UTC offset {{offset}} does not match the place', {
            offset: trace.offset,
          })}
        </Badge>
      );
    case 'unparseable':
      return (
        <Badge color="red" variant="light">
          {t('assistant_test_flag_unparseable', 'Not readable')}
        </Badge>
      );
    case 'missing':
      return (
        <Badge color="red" variant="light">
          {t('assistant_test_flag_missing', 'Missing')}
        </Badge>
      );
    case 'date_only':
      return (
        <Badge color="yellow" variant="light">
          {t('assistant_test_flag_date_only', 'No time')}
        </Badge>
      );
    default:
      return (
        <Badge color="green" variant="light">
          {trace.offset === 'Z' ? t('assistant_test_flag_utc', 'UTC') : t('assistant_test_flag_no_offset', 'No offset')}
        </Badge>
      );
  }
};

const TimestampTable = ({ timestamps }: { timestamps: TimestampTrace[] }) => {
  const { t } = useTranslation();

  return (
    <Table.ScrollContainer minWidth={700}>
      <Table withTableBorder data-testid="timestamp-table">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{t('assistant_test_field', 'Field')}</Table.Th>
            <Table.Th>{t('assistant_test_model_value', 'Model returned')}</Table.Th>
            <Table.Th>{t('assistant_test_parsed_value', 'Parsed')}</Table.Th>
            <Table.Th>{t('assistant_test_stored_value', 'Stored')}</Table.Th>
            <Table.Th>{t('assistant_test_shown_as', 'Shown in Surmai')}</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {timestamps.map((trace) => (
            <Table.Tr
              key={trace.field}
              bg={
                trace.flag === 'zone_mismatch'
                  ? 'var(--mantine-color-orange-light)'
                  : trace.flag === 'unparseable' || trace.flag === 'missing'
                    ? 'var(--mantine-color-red-light)'
                    : undefined
              }
            >
              <Table.Td>
                <Text size="sm">{trace.field}</Text>
                <Text size="xs" c="dimmed">
                  → {trace.storedAs}
                </Text>
              </Table.Td>
              <Table.Td>
                <Code>{trace.modelValue || '—'}</Code>
              </Table.Td>
              <Table.Td>
                <Code>{trace.parsed || '—'}</Code>
              </Table.Td>
              <Table.Td>
                <Code>{trace.stored || '—'}</Code>
              </Table.Td>
              <Table.Td>
                <Code>{trace.shownAs || '—'}</Code>
              </Table.Td>
              <Table.Td>{flagBadge(t, trace)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {timestamps
        .filter((trace) => trace.message)
        .map((trace) => (
          <Text
            key={trace.field}
            size="sm"
            mt="xs"
            c={trace.flag === 'date_only' || trace.flag === 'offset' ? 'dimmed' : 'orange'}
          >
            <b>{trace.field}:</b> {trace.message}
          </Text>
        ))}
    </Table.ScrollContainer>
  );
};

const BookingCard = ({ booking, index }: { booking: BookingPlan; index: number }) => {
  const { t } = useTranslation();

  return (
    <Card withBorder data-testid={`booking-${index}`}>
      <Group justify="space-between" mb="sm">
        <Title order={3} size="h5">
          {kindLabel(t, booking.kind)} {index + 1}
        </Title>
        {booking.wouldSave ? (
          <Badge color="green">{t('assistant_test_would_save', 'Would be imported')}</Badge>
        ) : (
          <Badge color="gray">{t('assistant_test_would_not_save', 'Would not be imported')}</Badge>
        )}
      </Group>

      <Stack gap="md">
        <div>
          <Text fw={500}>{t('assistant_test_dates', 'Dates and times')}</Text>
          <Text size="xs" c="dimmed" mb="xs">
            {t(
              'assistant_test_dates_desc',
              "Surmai stores the local time the email gives, written as if it were UTC, whatever UTC offset the model adds. An offset is only checked against the time zone of the booking's place. If a time still differs from the email, the model converted it itself."
            )}
          </Text>
          <TimestampTable timestamps={booking.timestamps} />
        </div>

        <div>
          <Text fw={500}>{t('assistant_test_trip', 'Trip')}</Text>
          {booking.trip.found ? (
            <Text size="sm">
              <Anchor component={Link} to={`/trips/${booking.trip.tripId}`}>
                {booking.trip.tripName}
              </Anchor>
            </Text>
          ) : (
            <Text size="sm" c="red">
              {t('assistant_test_no_trip', 'No matching trip')}
            </Text>
          )}
          <Text size="sm" c="dimmed">
            {booking.trip.reason}
          </Text>
          {booking.trip.candidates.length > 0 && (
            <Table.ScrollContainer minWidth={600}>
              <Table mt="xs" withTableBorder>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('assistant_test_users_trips', "The user's trips")}</Table.Th>
                    <Table.Th>{t('assistant_test_trip_start', 'Start')}</Table.Th>
                    <Table.Th>{t('assistant_test_trip_end', 'End')}</Table.Th>
                    <Table.Th>{t('assistant_test_trip_covers', 'Spans the booking?')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {booking.trip.candidates.map((candidate) => (
                    <Table.Tr key={candidate.id}>
                      <Table.Td>{candidate.name}</Table.Td>
                      <Table.Td>
                        <Code>{candidate.startDate}</Code>
                      </Table.Td>
                      <Table.Td>
                        <Code>{candidate.endDate}</Code>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" c={candidate.covers ? 'green' : 'dimmed'}>
                          {candidate.covers ? t('assistant_test_yes', 'Yes') : candidate.why}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </div>
      </Stack>
    </Card>
  );
};

const DryRunResult = ({ result }: { result: AssistantDryRun }) => {
  const { t } = useTranslation();
  const json = prettyJson(result);

  return (
    <Stack data-testid="dry-run-result">
      <Card withBorder>
        <Group justify="space-between" align="flex-start">
          <Stack gap={4}>
            <Group gap="xs">
              <Text fw={500}>{t('assistant_test_classification', 'Classification')}:</Text>
              {result.parseError ? (
                <Badge color="red">{t('assistant_test_unreadable_answer', 'Unreadable answer')}</Badge>
              ) : result.classification.isBooking ? (
                <Badge>{result.classification.category}</Badge>
              ) : (
                <Badge color="gray">{t('assistant_test_not_a_booking', 'Not a booking')}</Badge>
              )}
            </Group>
            <Text size="sm">
              {t('assistant_test_user', 'User')}:{' '}
              {result.user.source === 'none'
                ? t('assistant_test_no_user', 'none')
                : `${result.user.email} ${result.user.found ? '' : t('assistant_test_user_not_found', '(no such user)')}`}
            </Text>
            <Text size="sm" c="dimmed">
              {t('assistant_test_email_summary', 'Read as {{format}}. Subject: {{subject}}', {
                format: result.email.format,
                subject: result.email.subject || '—',
              })}
            </Text>
            {result.email.attachments.length > 0 && (
              <Text size="sm" c="dimmed">
                {t('assistant_test_attachments', 'Attachments')}:{' '}
                {result.email.attachments.map((a) => `${a.name} (${a.size} B)`).join(', ')}
              </Text>
            )}
            <Text size="xs" c="dimmed">
              {t('assistant_test_model', 'Model')}: {result.model}
            </Text>
          </Stack>
          <CopyButton value={json} timeout={2000}>
            {({ copied, copy }) => (
              <Button
                variant="light"
                color={copied ? 'teal' : undefined}
                leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                onClick={copy}
              >
                {copied ? t('assistant_test_copied', 'Copied') : t('assistant_test_copy_json', 'Copy as JSON')}
              </Button>
            )}
          </CopyButton>
        </Group>
      </Card>

      {result.notes.length > 0 && (
        <Alert variant="light" color="blue" icon={<IconInfoCircle />} title={t('assistant_test_notes', 'Notes')}>
          <List size="sm">
            {result.notes.map((note) => (
              <List.Item key={note}>{note}</List.Item>
            ))}
          </List>
        </Alert>
      )}

      {result.bookings.map((booking, index) => (
        <BookingCard key={index} booking={booking} index={index} />
      ))}

      <ModelResponseCard result={result} />

      <Card withBorder>
        <Title order={3} size="h5">{t('assistant_test_model_input', 'Text sent to the model')}</Title>
        <Text size="sm" c="dimmed" mb="sm">
          {t(
            'assistant_test_model_input_desc',
            'The subject and body of the email, as the import passes them to the model.'
          )}
        </Text>
        <Folded testId="model-input">{result.modelInput}</Folded>
      </Card>
    </Stack>
  );
};

const AssistantTest = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [userEmail, setUserEmail] = useState('');
  usePageTitle(t('assistant_test', 'Assistant test'));

  useEffect(() => {
    adminAuthRefresh().catch(() => {
      logoutCurrentUser().then(() => {
        navigate(0);
      });
    });
  }, [navigate]);

  const dryRun = useMutation({
    mutationFn: () => dryRunAssistantEmail(email, userEmail.trim()),
  });

  return (
    <Container size={'xl'}>
      <Header>
        <Text size={'md'} fw={650}>
          {t('assistant_test', 'Assistant test')}
        </Text>
      </Header>

      <Stack>
        <div>
          <Anchor component={Link} to="/settings#assistant" size="sm" fw={600} className={classes.back}>
            <IconChevronLeft size={16} />
            {t('assistant_test_back', 'Back to assistant settings')}
          </Anchor>
          <Title order={2} size="h3">
            {t('assistant_test', 'Assistant test')}
          </Title>
          <Text size="sm" c="dimmed">
            {t(
              'assistant_test_desc',
              'Paste an email to see what the email import assistant would extract from it and import. This is a dry run: nothing is saved and no email is sent.'
            )}
          </Text>
        </div>

        <Card withBorder>
          <Alert variant="light" color="yellow" icon={<IconLock />} mb="md">
            {t(
              'assistant_test_privacy',
              'The email you paste is sent to the AI provider configured in the assistant settings, as it would be during an import.'
            )}
          </Alert>

          <Stack>
            <Textarea
              label={t('assistant_test_email', 'Email')}
              description={t(
                'assistant_test_email_desc',
                'Plain text, HTML, or the raw message (.eml) with its headers. With headers, the sender picks the user, as it does in an import.'
              )}
              rows={12}
              resize="vertical"
              styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)' } }}
              value={email}
              onChange={(event) => setEmail(event.currentTarget.value)}
            />
            <TextInput
              label={t('assistant_test_user_email', 'Match trips for user (optional)')}
              description={t(
                'assistant_test_user_email_desc',
                "The email address of the Surmai user whose trips to match. Leave it empty to use the email's sender."
              )}
              placeholder="traveller@example.com"
              value={userEmail}
              onChange={(event) => setUserEmail(event.currentTarget.value)}
            />
            <Group justify="flex-end">
              <Button
                leftSection={<IconFlask size={14} />}
                loading={dryRun.isPending}
                disabled={email.trim() === ''}
                onClick={() => dryRun.mutate()}
              >
                {t('assistant_test_run', 'Run test')}
              </Button>
            </Group>
          </Stack>
        </Card>

        {dryRun.isError && (
          <Alert color="red" icon={<IconAlertTriangle />} title={t('assistant_test_failed', 'The test could not run')}>
            {errorMessage(dryRun.error)}
          </Alert>
        )}

        {dryRun.data && !dryRun.isPending && <DryRunResult result={dryRun.data} />}
      </Stack>
    </Container>
  );
};

export default AssistantTest;
