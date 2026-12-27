import type { TFunction } from 'i18next';

export const passwordRequirements = [
  { re: /[0-9]/, label: (t: TFunction) => t('password_includes_number', 'Includes number') },
  { re: /[a-z]/, label: (t: TFunction) => t('password_includes_lowercase', 'Includes lowercase letter') },
  { re: /[A-Z]/, label: (t: TFunction) => t('password_includes_uppercase', 'Includes uppercase letter') },
  { re: /[$&+,:;=?@#|'<>.^*()%!-]/, label: (t: TFunction) => t('password_includes_symbol', 'Includes special symbol') },
];

export const getStrength = (password: string) => {
  let multiplier = password.length > 5 ? 0 : 1;

  passwordRequirements.forEach((requirement) => {
    if (!requirement.re.test(password)) {
      multiplier += 1;
    }
  });

  return Math.max(100 - (100 / (passwordRequirements.length + 1)) * multiplier, 10);
};
