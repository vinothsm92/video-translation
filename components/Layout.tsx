
import React, { useEffect, useState } from 'react';

type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'indic_theme';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const isDark = theme === 'dark';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200">
      <header className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 sticky top-0 z-50 transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-14 md:h-16 items-center gap-4">
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="w-8 h-8 md:w-10 md:h-10 bg-indigo-600 rounded-lg flex items-center justify-center shadow-sm shadow-indigo-600/30">
                <svg className="w-5 h-5 md:w-6 md:h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              </div>
              <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white tracking-tight">IndicTranslate</h1>
            </div>

            <div className="flex items-center gap-4 md:gap-8">
              <nav className="hidden md:flex items-center space-x-8">
                <a href="#" className="text-indigo-600 dark:text-indigo-400 font-medium transition-colors">Home</a>
                <a href="#" className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors">Supported Languages</a>
                <a href="#" className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors">Pricing</a>
              </nav>

              <button
                type="button"
                role="switch"
                aria-checked={isDark}
                aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                onClick={toggleTheme}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all shadow-sm shrink-0 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {isDark ? (
                  <>
                    <svg className="w-4 h-4 text-amber-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                    </svg>
                    <span>Light</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4 text-indigo-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                    </svg>
                    <span>Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-grow container mx-auto px-2 md:px-4 py-4 md:py-8 max-w-7xl">
        {children}
      </main>

      <footer className="bg-slate-900 dark:bg-slate-950 text-slate-400 border-t border-slate-800/80 py-8 md:py-12 mt-auto transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 text-center">
          <p className="text-xs md:text-sm mb-4">© 2026 IndicTranslate.</p>
          <div className="flex flex-wrap justify-center gap-4 text-[10px] md:text-sm uppercase tracking-widest font-bold opacity-75">
            <span>Tamil</span>
            <span>Hindi</span>
            <span>Telugu</span>
            <span>Kannada</span>
            <span>Malayalam</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
