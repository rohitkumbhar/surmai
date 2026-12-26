import {
  Accordion,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  createTheme,
  Menu,
  Modal,
  Paper,
  Radio,
  Table,
  Tabs,
  Input,
  InputWrapper,
  Title,
  Tooltip,
  v8CssVariablesResolver,
} from '@mantine/core';

import classes from '@src/app/theme.module.css';
import { contrast, darken, readableShade } from '@src/lib/contrast.ts';
import { parseTypedDate } from '@src/lib/dateLanguage.ts';
import i18n from '@src/lib/i18n.ts';

import type { CSSVariablesResolver } from '@mantine/core';

export const availableColors: { [key: string]: string[] } = {
  shrimp: [
    '#f7f3f3',
    '#e6e4e4',
    '#cfc6c6',
    '#b9a5a5',
    '#a58988',
    '#9b7776',
    '#966d6d',
    '#835d5d',
    '#765252',
    '#694545',
  ],
  blueGray: [
    '#f2f4f7',
    '#e4e5e8',
    '#c5c9d2',
    '#a3abbc',
    '#8792a9',
    '#75829e',
    '#6b7a99',
    '#5b6886',
    '#4f5c78',
    '#41506c',
  ],
  pnw: ['#f3f6f5', '#e8e9e9', '#cdd2cf', '#afbab3', '#95a69c', '#849a8c', '#7b9484', '#688071', '#5b7264', '#4a6354'],
  sahara: [
    '#fff1e7',
    '#f7e3d7',
    '#e9c5b2',
    '#daa689',
    '#cf8b66',
    '#c87a50',
    '#c57143',
    '#ae5f35',
    '#9c542d',
    '#894622',
  ],
  caribbean: [
    '#e3fdfc',
    '#d5f5f4',
    '#b0e9e6',
    '#88dcd8',
    '#66d1cb',
    '#50cac4',
    '#41c7c0',
    '#2eb0a9',
    '#1d9d97',
    '#008883',
  ],
  potato: [
    '#f7f3f2',
    '#e8e6e5',
    '#d2c9c6',
    '#bdaaa4',
    '#ab9087',
    '#a17f74',
    '#9d766a',
    '#896459',
    '#7b594e',
    '#6d4b40',
  ],
};
// A deep navy-charcoal rather than Mantine's neutral grey, so dark mode has a
// colour of its own. Index 7 is the surface of cards, 8 the page behind them.
const dark = [
  '#e7e9ee',
  '#c1c6d1',
  '#9098aa',
  '#6b7385',
  '#474d5b',
  '#373c49',
  '#272b36',
  '#1a1d25',
  '#12141a',
  '#0c0e12',
];

// Fonts already on the device: nothing is downloaded, and nothing is fetched from a third party
const systemFonts =
  "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/**
 * What a palette is used for besides its ten shades. Each is worked out from
 * the palette, so a new or lighter one stays readable without extra care.
 */
export const paletteRoles = (palette: readonly string[]) => {
  const surface = readableShade(palette, 4.6);
  return {
    /** Text and links in the colour: a bit above AA's 4.5:1, so it holds on tinted backgrounds as well */
    strong: readableShade(palette, 5.5),
    /** The lightest that white text can sit on: the start of the gradients */
    surface,
    /** Where those gradients end */
    deep: contrast(palette[9], '#ffffff') > contrast(surface, '#ffffff') ? palette[9] : darken(surface, 0.25),
    /** The shade of filled buttons: white text on it reads well, or the palette is light enough for dark text */
    filled: ([7, 8, 9] as const).find((shade) => contrast(palette[shade], '#ffffff') >= 4.5) ?? (7 as const),
  };
};

/**
 * Mantine's own variables, with text dark enough to read: AA asks for 4.5:1,
 * and its dimmed grey is 3.3:1 on white, its placeholders 2:1.
 */
export const surmaiCssVariables: CSSVariablesResolver = (theme) => {
  const resolved = v8CssVariablesResolver(theme);
  const { strong, surface, deep } = paletteRoles(theme.colors[theme.primaryColor]);
  return {
    ...resolved,
    variables: {
      ...resolved.variables,
      '--surmai-primary-strong': strong,
      '--surmai-primary-surface': surface,
      '--surmai-primary-deep': deep,
    },
    light: {
      ...resolved.light,
      '--mantine-color-dimmed': '#5b6372',
      '--mantine-color-placeholder': '#697181',
      '--mantine-color-error': 'var(--mantine-color-red-9)',
      '--mantine-color-red-text': 'var(--mantine-color-red-9)',
      '--mantine-color-anchor': strong,
      [`--mantine-color-${theme.primaryColor}-light-color`]: strong,
    },
    dark: {
      ...resolved.dark,
      '--mantine-color-dimmed': '#a3abbb',
      '--mantine-color-placeholder': '#9098aa',
      '--mantine-color-error': 'var(--mantine-color-red-5)',
    },
  };
};

export const buildTheme = (requestedColor: string = 'blueGray') => {
  const primaryColor = availableColors[requestedColor] ? requestedColor : 'blueGray';
  const { filled } = paletteRoles(availableColors[primaryColor]);
  return createTheme({
    fontFamily: systemFonts,
    black: '#1d2330',
    fontFamilyMonospace: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    headings: {
      fontFamily: systemFonts,
      fontWeight: '700',
      sizes: {
        h1: { fontSize: '1.75rem', lineHeight: '1.2' },
        h2: { fontSize: '1.375rem', lineHeight: '1.25' },
        h3: { fontSize: '1.125rem', lineHeight: '1.3' },
        h4: { fontSize: '1rem', lineHeight: '1.35' },
      },
    },
    // @ts-expect-error type not exposed
    colors: { ...availableColors, dark },
    primaryColor,
    // Keeps white text on filled buttons above 4.5:1; palettes too light for
    // white text get dark text instead
    primaryShade: { light: filled, dark: filled },
    autoContrast: true,
    respectReducedMotion: true,
    defaultRadius: 'md',
    radius: { xs: '4px', sm: '6px', md: '10px', lg: '14px', xl: '20px' },
    // A step tighter than Mantine's defaults, so pages hold more without crowding
    spacing: { xs: '8px', sm: '10px', md: '14px', lg: '18px', xl: '24px' },
    // 12, 13, 14, 16 and 18px at the standard text size. In rem, so they follow
    // the text size set in index.css and the browser's own setting
    fontSizes: { xs: '0.75rem', sm: '0.8125rem', md: '0.875rem', lg: '1rem', xl: '1.125rem' },
    lineHeights: { xs: '1.4', sm: '1.45', md: '1.5', lg: '1.55', xl: '1.6' },
    shadows: {
      xs: '0 1px 2px rgba(20, 25, 40, 0.06)',
      sm: '0 1px 2px rgba(20, 25, 40, 0.05), 0 4px 14px rgba(20, 25, 40, 0.05)',
      md: '0 2px 4px rgba(20, 25, 40, 0.06), 0 8px 24px rgba(20, 25, 40, 0.08)',
      lg: '0 4px 8px rgba(20, 25, 40, 0.08), 0 16px 40px rgba(20, 25, 40, 0.12)',
      xl: '0 8px 16px rgba(20, 25, 40, 0.1), 0 24px 56px rgba(20, 25, 40, 0.16)',
    },
    cursorType: 'pointer',
    components: {
      Card: Card.extend({ defaultProps: { radius: 'md', padding: 'md' }, classNames: { root: classes.card } }),
      Paper: Paper.extend({ defaultProps: { radius: 'md' }, classNames: { root: classes.paper } }),
      Button: Button.extend({ defaultProps: { radius: 'md' }, classNames: { root: classes.button } }),
      Avatar: Avatar.extend({ classNames: { placeholder: classes.avatar } }),
      Badge: Badge.extend({ defaultProps: { radius: 'xl' }, classNames: { root: classes.badge } }),
      Tabs: Tabs.extend({ classNames: { list: classes.tabsList, tab: classes.tab } }),
      Accordion: Accordion.extend({ classNames: { root: classes.accordion, item: classes.accordionItem } }),
      Title: Title.extend({ classNames: { root: classes.title } }),
      Modal: Modal.extend({
        defaultProps: {
          radius: 'lg',
          overlayProps: { backgroundOpacity: 0.45, blur: 2 },
          closeButtonProps: { 'aria-label': i18n.t('close', 'Close') },
        },
        classNames: { title: classes.modalTitle },
      }),
      Alert: Alert.extend({
        defaultProps: { radius: 'md' },
        classNames: { root: classes.alert, title: classes.alertTitle },
      }),
      DateInput: { defaultProps: { dateParser: parseTypedDate } },
      Menu: Menu.extend({ defaultProps: { radius: 'md', shadow: 'md' } }),
      Tooltip: Tooltip.extend({ defaultProps: { radius: 'sm' } }),
      Table: Table.extend({ classNames: { th: classes.th } }),
      Input: Input.extend({ classNames: { wrapper: classes.inputWrapper, input: classes.input } }),
      Checkbox: Checkbox.extend({ classNames: { input: classes.check } }),
      Radio: Radio.extend({ classNames: { radio: classes.check } }),
      PasswordInput: {
        defaultProps: {
          visibilityToggleButtonProps: {
            'aria-label': i18n.t('toggle_password_visibility', 'Toggle password visibility'),
          },
        },
      },
      InputClearButton: { defaultProps: { 'aria-label': i18n.t('clear', 'Clear') } },
      InputWrapper: InputWrapper.extend({
        classNames: { label: classes.inputLabel, description: classes.inputDescription },
      }),
    },
  });
};
