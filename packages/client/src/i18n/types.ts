export type Locale = 'en' | 'zh-CN' | 'zh-TW';

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'zh-CN', 'zh-TW'];

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
};

export type MessageParams = Record<string, string | number>;
