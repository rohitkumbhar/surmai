import { Button, NumberInput, Select, Textarea, TextInput } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/notes/Lists.module.css';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { dayString, toStoredDay } from '@src/lib/localTime.ts';
import { webLink } from '@src/lib/tripLists.ts';

import type { ListItemValues } from '@src/lib/api';
import type { TravellerProfile, TripListItem } from '@src/types/trips.ts';

/** Changes one entry in place, with only the fields its list has a use for. */
export const ListItemForm = ({
  item,
  travellers,
  travellerName,
  onSave,
  onCancel,
}: {
  item: TripListItem;
  travellers: TravellerProfile[];
  travellerName: (id: string | undefined) => string | undefined;
  onSave: (values: ListItemValues) => Promise<boolean>;
  onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const { kind } = item;

  const form = useForm({
    mode: 'uncontrolled',
    initialValues: {
      name: item.name,
      quantity: (item.quantity || '') as number | string,
      traveller: (item.traveller || null) as string | null,
      due: item.due ? dayString(item.due) : null,
      link: item.link || '',
      notes: item.notes || '',
    },
    validate: {
      name: (value) => (value.trim() ? null : t('list_name_required', 'Enter a name')),
      link: (value) =>
        !value.trim() || webLink(value.trim())
          ? null
          : t('list_link_invalid', 'Enter a full address, such as https://example.com'),
    },
  });

  // Someone whose profile is not shared with this person, or who left the trip, stays as they are
  const people = travellers.map((traveller) => ({ value: traveller.id, label: traveller.legalName }));
  if (item.traveller && !people.some((person) => person.value === item.traveller)) {
    people.push({ value: item.traveller, label: travellerName(item.traveller) || '' });
  }

  const submit = async (values: typeof form.values) => {
    setSaving(true);
    const saved = await onSave({
      name: values.name.trim(),
      ...(kind === 'packing' && { quantity: Number(values.quantity) || 0 }),
      ...(kind !== 'idea' && { traveller: values.traveller || '' }),
      ...(kind === 'todo' && { due: toStoredDay(values.due) || '' }),
      ...(kind === 'idea' && { link: values.link.trim() }),
      ...(kind !== 'packing' && { notes: values.notes.trim() }),
    });
    if (!saved) setSaving(false);
  };

  return (
    <form
      className={classes.form}
      aria-label={t('list_edit_entry', 'Edit {{name}}', { name: item.name })}
      onSubmit={form.onSubmit(submit)}
      onKeyDown={(event) => {
        // An open date picker or list of people closes first
        if (event.key === 'Escape' && !event.defaultPrevented) onCancel();
      }}
    >
      <div className={classes.formFields}>
        <TextInput
          label={t('name', 'Name')}
          required
          autoFocus
          maxLength={500}
          className={classes.wide}
          key={form.key('name')}
          {...form.getInputProps('name')}
        />
        {kind === 'packing' && (
          <NumberInput
            label={t('list_quantity', 'How many')}
            min={1}
            max={999}
            allowDecimal={false}
            allowNegative={false}
            key={form.key('quantity')}
            {...form.getInputProps('quantity')}
          />
        )}
        {kind !== 'idea' && people.length > 0 && (
          <Select
            label={kind === 'packing' ? t('list_packed_by', 'For') : t('list_done_by', 'Who')}
            placeholder={kind === 'packing' ? t('list_shared', 'Shared') : t('list_anyone', 'Anyone')}
            data={people}
            clearable
            key={form.key('traveller')}
            {...form.getInputProps('traveller')}
          />
        )}
        {kind === 'todo' && (
          <DateInput
            label={t('list_due', 'Due')}
            clearable
            key={form.key('due')}
            {...form.getInputProps('due')}
          />
        )}
        {kind === 'idea' && (
          <TextInput
            label={t('link', 'Link')}
            placeholder="https://example.com"
            inputMode="url"
            maxLength={2000}
            className={classes.wide}
            key={form.key('link')}
            {...form.getInputProps('link')}
          />
        )}
        {kind !== 'packing' && (
          <Textarea
            label={t('notes', 'Notes')}
            autosize
            minRows={1}
            maxLength={5000}
            className={classes.wide}
            key={form.key('notes')}
            {...form.getInputProps('notes')}
          />
        )}
      </div>
      <FormActions>
        <Button type="submit" size="compact-md" loading={saving}>
          {t('save', 'Save')}
        </Button>
        <Button type="button" size="compact-md" variant="default" onClick={onCancel}>
          {t('cancel', 'Cancel')}
        </Button>
      </FormActions>
    </form>
  );
};
