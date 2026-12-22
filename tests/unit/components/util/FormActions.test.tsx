import { Button, MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FormActions } from '@src/components/util/FormActions';

const renderForm = (onSubmit: () => void) => {
  const Form = () => {
    const [saving, setSaving] = useState(false);
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSaving(true);
          onSubmit();
        }}
      >
        <input aria-label="Name" />
        <FormActions>
          <Button type="submit" loading={saving}>
            Save
          </Button>
        </FormActions>
      </form>
    );
  };
  render(
    <MantineProvider>
      <Form />
    </MantineProvider>
  );
  return screen.getByLabelText('Name');
};

describe('FormActions', () => {
  it('saves once, however often Ctrl+Enter is pressed while saving', () => {
    const onSubmit = vi.fn();
    const field = renderForm(onSubmit);

    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true });

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('does not save again while the keys are held down', () => {
    const onSubmit = vi.fn();
    fireEvent.keyDown(renderForm(onSubmit), { key: 'Enter', ctrlKey: true, repeat: true });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
