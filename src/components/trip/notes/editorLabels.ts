import type { RichTextEditorLabels } from '@mantine/tiptap';
import type { TFunction } from 'i18next';

/** What the toolbar's buttons are called: their tooltips, and what a screen reader says. */
export const editorLabels = (t: TFunction): Partial<RichTextEditorLabels> => {
  const heading = (level: number) => t('editor_heading', 'Heading {{level}}', { level });
  const setTextColor = (color: string) => t('editor_set_text_color', 'Set text color {{color}}', { color });

  return {
    boldControlLabel: t('editor_bold', 'Bold'),
    italicControlLabel: t('editor_italic', 'Italic'),
    underlineControlLabel: t('editor_underline', 'Underline'),
    strikeControlLabel: t('editor_strikethrough', 'Strikethrough'),
    clearFormattingControlLabel: t('editor_clear_formatting', 'Clear formatting'),
    highlightControlLabel: t('editor_highlight', 'Highlight text'),
    h1ControlLabel: heading(1),
    h2ControlLabel: heading(2),
    h3ControlLabel: heading(3),
    h4ControlLabel: heading(4),
    hrControlLabel: t('editor_horizontal_line', 'Horizontal line'),
    bulletListControlLabel: t('editor_bullet_list', 'Bullet list'),
    orderedListControlLabel: t('editor_ordered_list', 'Ordered list'),
    subscriptControlLabel: t('editor_subscript', 'Subscript'),
    superscriptControlLabel: t('editor_superscript', 'Superscript'),
    alignLeftControlLabel: t('editor_align_left', 'Align text: left'),
    alignCenterControlLabel: t('editor_align_center', 'Align text: center'),
    alignJustifyControlLabel: t('editor_align_justify', 'Align text: justify'),
    alignRightControlLabel: t('editor_align_right', 'Align text: right'),
    tasksControlLabel: t('editor_task_list', 'Task list'),
    tasksSinkLabel: t('editor_task_decrease', 'Decrease task level'),
    tasksLiftLabel: t('editor_task_increase', 'Increase task level'),
    undoControlLabel: t('undo', 'Undo'),
    redoControlLabel: t('editor_redo', 'Redo'),
    linkControlLabel: t('link', 'Link'),
    unlinkControlLabel: t('editor_remove_link', 'Remove link'),
    linkEditorInputLabel: t('editor_enter_url', 'Enter URL'),
    linkEditorExternalLink: t('editor_link_new_tab', 'Open link in a new tab'),
    linkEditorInternalLink: t('editor_link_same_tab', 'Open link in the same tab'),
    linkEditorSave: t('save', 'Save'),
    colorPickerControlLabel: t('editor_text_color', 'Text color'),
    colorControlLabel: setTextColor,
    colorPickerColorLabel: setTextColor,
    colorPickerColorPicker: t('editor_color_picker', 'Color picker'),
    colorPickerPalette: t('editor_color_palette', 'Color palette'),
    colorPickerClear: t('editor_clear_color', 'Clear color'),
    colorPickerCancel: t('cancel', 'Cancel'),
    colorPickerSave: t('save', 'Save'),
  };
};
