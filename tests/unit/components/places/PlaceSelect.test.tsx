import { MantineProvider } from '@mantine/core';
import { useForm } from '@mantine/form';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { UseFormReturnType } from '@mantine/form';
import type { Place } from '@src/types/trips';

const searchPlaces = vi.fn();
vi.mock('@src/lib/api', () => ({ searchPlaces: (...args: unknown[]) => searchPlaces(...args) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const { PlaceSelect } = await import('@src/components/places/PlaceSelect.tsx');

const tampa = { id: 'p0', name: 'Tampa' } as Place;

const Harness = ({ requirePick, onSubmit }: { requirePick?: boolean; onSubmit: (values: unknown) => void }) => {
  const form = useForm<{ place?: Place }>({ mode: 'uncontrolled', initialValues: { place: tampa } });
  return (
    <form onSubmit={form.onSubmit(onSubmit)}>
      <PlaceSelect
        form={form as unknown as UseFormReturnType<unknown>}
        propName="place"
        presetDestinations={[]}
        label="Place"
        description=""
        requirePick={requirePick}
        below={(place) => (place ? <span>note for {typeof place === 'string' ? place : place.name}</span> : null)}
        key={form.key('place')}
      />
      <button type="submit">Go</button>
    </form>
  );
};

const submitted = async (requirePick: boolean | undefined, typing: string) => {
  const onSubmit = vi.fn();
  render(
    <MantineProvider>
      <Harness requirePick={requirePick} onSubmit={onSubmit} />
    </MantineProvider>
  );
  await userEvent.type(screen.getByRole('textbox', { name: /Place/ }), typing);
  await userEvent.click(screen.getByRole('button', { name: 'Go' }));
  return onSubmit.mock.calls[0][0];
};

describe('PlaceSelect', () => {
  beforeEach(() => {
    searchPlaces.mockReset();
    searchPlaces.mockResolvedValue({ items: [], more: false });
  });

  it('keeps the place when its name is changed, unless asked to require a pick', async () => {
    expect(await submitted(undefined, ' Bay')).toEqual({ place: tampa });
  });

  it('drops the place when its name is changed and one has to be picked', async () => {
    expect(await submitted(true, ' Bay')).toEqual({ place: undefined });
  });

  it('keeps the place when its name is changed back', async () => {
    expect(await submitted(true, 'x{Backspace}')).toEqual({ place: tampa });
  });

  it('shows the note for the place in it, and none while one is being typed', async () => {
    render(
      <MantineProvider>
        <Harness requirePick onSubmit={vi.fn()} />
      </MantineProvider>
    );
    expect(screen.getByText('note for Tampa')).toBeDefined();
    await userEvent.type(screen.getByRole('textbox', { name: /Place/ }), ' Bay');
    expect(screen.queryByText('note for Tampa')).toBeNull();
  });
});
