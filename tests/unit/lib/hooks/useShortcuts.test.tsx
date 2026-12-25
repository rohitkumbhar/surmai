import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useShortcuts } from '@src/lib/hooks/useShortcuts';

const Page = ({ onKey, dialog = false }: { onKey: () => void; dialog?: boolean }) => {
  useShortcuts({ 'mod+k': onKey, n: onKey });
  return (
    <>
      <input aria-label="Field" />
      {dialog && <div role="dialog" aria-modal="true" />}
    </>
  );
};

describe('useShortcuts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves plain keys to a field, and takes Ctrl+K from it', () => {
    const onKey = vi.fn();
    render(<Page onKey={onKey} />);

    fireEvent.keyDown(screen.getByLabelText('Field'), { key: 'n' });
    expect(onKey).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText('Field'), { key: 'k', ctrlKey: true });
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('does nothing over a dialog, which may hold a half-filled form', () => {
    const onKey = vi.fn();
    render(<Page onKey={onKey} dialog />);

    fireEvent.keyDown(document.body, { key: 'n' });
    // still kept from the browser, whose own Ctrl+K would take the focus away
    expect(fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })).toBe(false);
    expect(onKey).not.toHaveBeenCalled();
  });

  it('leaves only the ones with Ctrl when single keys are turned off', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'off' });
    const onKey = vi.fn();
    render(<Page onKey={onKey} />);

    fireEvent.keyDown(document.body, { key: 'n' });
    expect(onKey).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(onKey).toHaveBeenCalledTimes(1);
  });
});
