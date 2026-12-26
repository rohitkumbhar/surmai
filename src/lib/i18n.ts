import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import Backend from 'i18next-http-backend';
import { initReactI18next } from 'react-i18next';

import { setDateLanguage } from '@src/lib/dateLanguage.ts';

export const supportedLanguages = [
  { label: 'Spanish (Mexico)', value: 'es-MX' },
  { label: 'English (USA)', value: 'en-US' },
  { label: 'French (France)', value: 'fr-FR' },
  { label: 'Japanese (Japan)', value: 'ja-JP' },
  { label: 'German (Germany)', value: 'de-DE' },
  { label: 'Czech (Czechia)', value: 'cs-CZ' },
];

export const configureI18next = async () => {
  // Also called for the language the app starts in. Listening before React does,
  // so whatever is drawn again for the new language has its dates in it.
  i18n.on('languageChanged', (language) => {
    // So a screen reader speaks the page in its own language
    document.documentElement.lang = language;
    setDateLanguage(language);
  });

  await i18n
    .use(Backend)
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      supportedLngs: supportedLanguages.map((entry) => entry.value),
      fallbackLng: 'en-US',
      debug: false,
      react: {
        // Avoid Suspense in tests and SSR to prevent empty renders
        useSuspense: false,
      },
      interpolation: {
        escapeValue: false,
      },
    });

  return i18n;
};

export default i18n;
