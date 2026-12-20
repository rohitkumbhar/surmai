import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient.tsx';

import type { AssistantDryRun } from '@src/types/assistant.ts';
import type { ReactNode } from 'react';

vi.mock('@src/lib/api', () => ({
  adminAuthRefresh: vi.fn(),
  logoutCurrentUser: vi.fn(),
  dryRunAssistantEmail: vi.fn(),
}));

// The page title is portalled into the app shell, which is not rendered here.
vi.mock('@src/components/nav/Header.tsx', () => ({
  Header: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_: string, fallback: string, values?: Record<string, string>) =>
      fallback.replace(/{{(\w+)}}/g, (_match, name: string) => values?.[name] ?? ''),
  }),
}));

const api = await import('@src/lib/api');
const { default: AssistantTest } = await import('@src/pages/AssistantTest/AssistantTest.tsx');

const rawResponse =
  '{"category":"flight_reservation","flights":[{"flight_number":"AF007","departure_date":"2026-06-01T18:00:00-04:00","arrival_date":"2026-06-02T07:00:00Z"}]}';

const dryRun: AssistantDryRun = {
  dryRun: true,
  model: 'test-model',
  email: {
    format: 'eml',
    from: 'traveller@example.com',
    recipients: ['trips@example.com'],
    subject: 'Your flight to Paris',
    date: '2026-06-01T09:00:00Z',
    messageId: 'booking-1@example.com',
    hasText: true,
    hasHtml: false,
    attachments: [],
  },
  user: { email: 'traveller@example.com', source: 'from_header', found: true, id: 'u1', name: 'Traveller' },
  classification: { category: 'flight_reservation', isBooking: true, imported: true },
  modelInput: 'Subject: Your flight to Paris \n Body: Flight AF007',
  rawResponse,
  // Reading the answer fills in what the model left out.
  extracted: {
    category: 'flight_reservation',
    flights: [
      {
        flight_number: 'AF007',
        departure_date: '2026-06-01T18:00:00-04:00',
        arrival_date: '2026-06-02T07:00:00Z',
        seats: '',
      },
    ],
    hotels: null,
  },
  bookings: [
    {
      kind: 'flight',
      wouldSave: true,
      timestamps: [
        {
          field: 'departure_date',
          storedAs: 'departureTime',
          modelValue: '2026-06-01T18:00:00-04:00',
          parsed: '2026-06-01T18:00:00-04:00',
          stored: '2026-06-01 22:00:00.000Z',
          shownAs: '2026-06-01 22:00',
          offset: '-04:00',
          flag: 'offset',
          message: 'The model gave a UTC offset of -04:00.',
        },
        {
          field: 'arrival_date',
          storedAs: 'arrivalTime',
          modelValue: '2026-06-02T07:00:00Z',
          parsed: '2026-06-02T07:00:00Z',
          stored: '2026-06-02 07:00:00.000Z',
          shownAs: '2026-06-02 07:00',
          offset: 'Z',
          flag: '',
          message: '',
        },
      ],
      trip: {
        found: true,
        tripId: 'trip1',
        tripName: 'Paris in June',
        start: '2026-06-01 22:00:00.000Z',
        end: '2026-06-02 07:00:00.000Z',
        reason: '“Paris in June” is a trip of traveller@example.com that starts on or before …',
        candidates: [
          {
            id: 'trip1',
            name: 'Paris in June',
            startDate: '2026-06-01 00:00:00.000Z',
            endDate: '2026-06-30 00:00:00.000Z',
            covers: true,
            why: 'spans the booking',
          },
        ],
      },
    },
  ],
  notes: ["The email's Date header is Mon, 01 Jun 2026 09:00:00 +0000."],
};

const renderPage = () =>
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <AssistantTest />
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>
  );

describe('Assistant test page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.adminAuthRefresh).mockResolvedValue(undefined as never);
  });

  it('says the email goes to the AI provider and nothing is saved', () => {
    renderPage();

    expect(screen.getByText(/sent to the AI provider configured/)).toBeInTheDocument();
    expect(screen.getByText(/nothing is saved and no email is sent/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run test' })).toBeDisabled();
  });

  it('shows what the model returned and what would be stored', async () => {
    vi.mocked(api.dryRunAssistantEmail).mockResolvedValue(dryRun);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^Email/), 'Flight AF007');
    await user.type(screen.getByLabelText(/Match trips for user/), 'traveller@example.com');
    await user.click(screen.getByRole('button', { name: 'Run test' }));

    expect(await screen.findByTestId('dry-run-result')).toBeInTheDocument();
    expect(api.dryRunAssistantEmail).toHaveBeenCalledWith('Flight AF007', 'traveller@example.com');

    expect(screen.getByText('flight_reservation')).toBeInTheDocument();
    expect(screen.getByText('Would be imported')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Paris in June' })).toHaveAttribute('href', '/trips/trip1');

    // the model's value, the parsed value and the stored value side by side,
    // with the offset flagged
    const departure = within(screen.getByTestId('timestamp-table')).getByText('departure_date').closest('tr')!;
    const cells = within(departure);
    expect(cells.getAllByText('2026-06-01T18:00:00-04:00')).toHaveLength(2);
    expect(cells.getByText('2026-06-01 22:00:00.000Z')).toBeInTheDocument();
    expect(cells.getByText('2026-06-01 22:00')).toBeInTheDocument();
    expect(cells.getByText('UTC offset -04:00')).toBeInTheDocument();
    expect(screen.getByText(/The model gave a UTC offset of -04:00/)).toBeInTheDocument();

    const arrival = within(screen.getByTestId('timestamp-table')).getByText('arrival_date').closest('tr')!;
    expect(within(arrival).getByText('UTC')).toBeInTheDocument();

    // Surmai kept everything the model wrote, so the answer is shown once.
    expect(screen.getByTestId('extracted-response').textContent).toContain('"flight_number": "AF007"');
    expect(screen.queryByTestId('raw-response')).toBeNull();
    expect(screen.getByTestId('model-input').textContent).toContain('Flight AF007');
    expect(screen.queryByText('Records, as they would be stored')).toBeNull();
    expect(screen.queryByText('Instructions sent to the model')).toBeNull();
    expect(screen.getByText(/Date header is/)).toBeInTheDocument();
  });

  it('also shows the answer as written when Surmai dropped part of it', async () => {
    const written =
      '{"category":"flight_reservation","flights":[{"flight_number":"AF007","gate":"12"}],"confidence":0.9}';
    vi.mocked(api.dryRunAssistantEmail).mockResolvedValue({ ...dryRun, rawResponse: written });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^Email/), 'Flight AF007');
    await user.click(screen.getByRole('button', { name: 'Run test' }));

    expect(await screen.findByText(/Surmai did not keep everything the model wrote/)).toBeInTheDocument();
    expect(screen.getByTestId('extracted-response').textContent).not.toContain('gate');
    expect(screen.getByTestId('raw-response').textContent).toContain('"gate": "12"');
  });

  it('shows the answer as it came when it is not valid JSON', async () => {
    vi.mocked(api.dryRunAssistantEmail).mockResolvedValue({
      ...dryRun,
      rawResponse: 'Sorry, I cannot help with that.',
      parseError: 'invalid character S looking for beginning of value',
      extracted: null,
      bookings: [],
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^Email/), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Run test' }));

    const response = within(await screen.findByTestId('model-response'));
    expect(response.getByText('The answer is not valid JSON')).toBeInTheDocument();
    expect(response.getByText(/invalid character S/)).toBeInTheDocument();
    expect(response.getByTestId('raw-response').textContent).toBe('Sorry, I cannot help with that.');
    expect(response.queryByTestId('extracted-response')).toBeNull();
    expect(response.queryByText(/Surmai did not keep everything/)).toBeNull();
  });

  it('copies the whole result as JSON', async () => {
    vi.mocked(api.dryRunAssistantEmail).mockResolvedValue(dryRun);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^Email/), 'Flight AF007');
    await user.click(screen.getByRole('button', { name: 'Run test' }));
    await user.click(await screen.findByRole('button', { name: 'Copy as JSON' }));

    expect(JSON.parse(await navigator.clipboard.readText())).toEqual(dryRun);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('says when the assistant is not set up', async () => {
    vi.mocked(api.dryRunAssistantEmail).mockRejectedValue({
      response: { message: 'The AI assistant is not set up.' },
      message: 'Bad request',
    });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^Email/), 'Flight AF007');
    await user.click(screen.getByRole('button', { name: 'Run test' }));

    expect(await screen.findByText('The AI assistant is not set up.')).toBeInTheDocument();
    expect(screen.queryByTestId('dry-run-result')).not.toBeInTheDocument();
  });
});
