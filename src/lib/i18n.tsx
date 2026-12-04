import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ur } from './urdu';

type Lang = 'en' | 'ur';
type Theme = 'light' | 'dark';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

const Prefs = createContext<{ lang: Lang; theme: Theme; toggleLang: () => void; toggleTheme: () => void; t: (s: string) => string }>(null!);
export const usePrefs = () => useContext(Prefs);
export const useT = () => useContext(Prefs).t;

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => (read('lang') === 'ur' ? 'ur' : 'en'));
  const [theme, setTheme] = useState<Theme>(() => (read('theme') as Theme) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  useEffect(() => {
    const html = document.documentElement;
    html.lang = lang; html.dir = lang === 'ur' ? 'rtl' : 'ltr'; html.dataset.theme = theme;
    save('lang', lang); save('theme', theme);
  }, [lang, theme]);
  const t = (s: string) => (lang === 'ur' ? ur[s] ?? s : s);
  return (
    <Prefs.Provider value={{ lang, theme, t, toggleLang: () => setLang(lang === 'en' ? 'ur' : 'en'), toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') }}>
      {children}
    </Prefs.Provider>
  );
}
