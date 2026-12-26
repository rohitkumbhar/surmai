// The English text written in the code for a text with a count is its plural: t('trip_nights', '{{count}} nights', { count }).
// The scanner on its own takes it for the singular too, so it adds "1 nights" and warns about every correct "1 night".
const addText = (parser) => (key, options) => {
  const { count, defaultValue, ...rest } = options;
  if (count === undefined) {
    parser.set(key, options);
    return;
  }

  parser.set(`${key}_other`, { ...rest, defaultValue });

  const singular = `${key}_one`;
  if (parser.get(singular, { lng: 'en-US' }) === undefined) {
    parser.set(singular, { ...rest, defaultValue });
    console.warn(`i18next-scanner: "${singular}" is new and has the plural text. Write its singular in en-US.`);
  }
};

module.exports = {
  input: ['src/**/*.{js,jsx,ts,tsx}'],
  output: './',
  options: {
    debug: true,
    sort: true,
    attr: {
      list: ['data-i18n'],
      extensions: ['.html', '.htm'],
    },
    func: {
      list: ['t', 'i18next.t', 'i18n.t'],
      // None here: transform below reads the calls
      extensions: [],
    },
    trans: {
      component: 'Trans',
      i18nKey: 'i18nKey',
      defaultsKey: 'defaults',
      extensions: [],
      fallbackKey: false,
    },
    lngs: ['en-US'],
    defaultLng: 'en-US',
    defaultValue: '',
    resource: {
      loadPath: './public/locales/{{lng}}/translation.json',
      savePath: './public/locales/{{lng}}/translation.json',
      jsonIndent: 2,
    },
    nsSeparator: ':',
    keySeparator: '.',
    pluralSeparator: '_',
    contextSeparator: '_',
    contextDefaultValues: [],
    interpolation: {
      prefix: '{{',
      suffix: '}}',
    },
  },
  transform(file, enc, done) {
    this.parser.parseFuncFromString(file.contents.toString(), addText(this.parser));
    done();
  },
};
