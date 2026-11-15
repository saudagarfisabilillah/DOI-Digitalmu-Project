import React, { useState } from 'react';
import { LogOut, Moon, ShieldCheck, Sun } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError } from '../lib/http';
import type { Division } from '../types/portal';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ProjectCore3D } from './ProjectCore3D';

const DIVISIONS: Division[] = ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'];

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    authReady,
    firebaseUser,
    memberProfile,
    needsOnboarding,
    authBusy,
    authError,
    theme,
    toggleTheme,
    t,
    signInWithGoogle,
    logout,
    registerMember,
  } = usePortal();

  const [displayName, setDisplayName] = useState<string | null>(null);
  const [division, setDivision] = useState<Division>('Engineering');
  const [jobTitle, setJobTitle] = useState('');
  const [onboardError, setOnboardError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-[#090E1A] px-6">
        <div className="w-8 h-8 rounded-lg border-2 border-blue-600 border-t-amber-400 animate-spin" />
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">{t.common.loading}</p>
      </div>
    );
  }

  // Top utility controls shared by Gate states
  const renderUtilityBar = () => (
    <header className="relative z-10 flex items-center justify-between w-full max-w-6xl mx-auto px-6 py-5">
      <div className="flex items-center gap-3">
        <img src="/icon.svg" alt="DOI Digitalmu" className="w-8 h-8 rounded-lg" />
        <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          {t.brand}
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <LanguageSwitcher />
        <button
          type="button"
          onClick={() => void toggleTheme()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#111827]/95 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#162033] transition-colors cursor-pointer"
          aria-label="Toggle Theme"
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-blue-600" />
          )}
          <span className="hidden sm:inline">
            {theme === 'dark' ? t.topbar.themeLight : t.topbar.themeDark}
          </span>
        </button>
      </div>
    </header>
  );

  // 1. Unauthenticated Sign-In Screen
  if (!firebaseUser) {
    return (
      <div className="relative min-h-screen flex flex-col bg-[#EEF2F7] dark:bg-[#090E1A] text-slate-900 dark:text-slate-100 overflow-hidden">
        <div className="fixed inset-0 z-0">
          <ProjectCore3D theme={theme} completionRate={72} variant="auth" />
        </div>

        {renderUtilityBar()}

        <main className="relative z-10 flex-1 flex items-center justify-center lg:justify-end w-full max-w-6xl mx-auto px-6 py-10 pointer-events-none">
          <div className="pointer-events-auto w-full max-w-md rounded-xl bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-800 shadow-2xl p-8 sm:p-10">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-blue-600 dark:text-amber-400">
              <span>{t.memberPortal}</span>
            </div>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {t.signInTitle}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {t.signInSubtitle}
            </p>

            {authError && (
              <div className="mt-5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                {authError}
              </div>
            )}

            <button
              type="button"
              disabled={authBusy}
              onClick={() => void signInWithGoogle()}
              className="mt-7 w-full inline-flex items-center justify-center gap-3 px-5 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1H12v3.2h5.35c-.45 2.45-2.6 4.15-5.35 4.15a5.85 5.85 0 1 1 0-11.7c1.45 0 2.75.5 3.75 1.45l2.3-2.3A9.15 9.15 0 0 0 12 3a9 9 0 1 0 0 18c5.2 0 8.8-3.65 8.8-8.8 0-.4-.05-.75-.1-1.1h.65z"
                />
              </svg>
              <span>{authBusy ? t.signingIn : t.signInGoogle}</span>
            </button>

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
              <span>{t.securityNote}</span>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // 2. New Member Onboarding Screen
  if (needsOnboarding || !memberProfile) {
    const currentDisplayName = displayName ?? firebaseUser.displayName ?? '';

    const handleOnboard = async (e: React.FormEvent) => {
      e.preventDefault();
      const nameToUse = currentDisplayName.trim();
      const titleToUse = jobTitle.trim();
      if (nameToUse.length < 2 || titleToUse.length < 2) return;
      setOnboardError(null);
      setSubmitting(true);
      try {
        await registerMember({
          displayName: nameToUse,
          division,
          jobTitle: titleToUse,
        });
      } catch (err) {
        setOnboardError(extractReadableError(err));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="relative min-h-screen flex flex-col bg-[#EEF2F7] dark:bg-[#090E1A] text-slate-900 dark:text-slate-100 overflow-hidden">
        <div className="fixed inset-0 z-0">
          <ProjectCore3D theme={theme} completionRate={85} variant="auth" />
        </div>

        {renderUtilityBar()}

        <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-10">
          <form
            onSubmit={handleOnboard}
            className="w-full max-w-lg rounded-xl bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-800 shadow-2xl p-8"
          >
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {t.onboardingTitle}
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t.onboardingSubtitle}</p>

            <div className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.fullName}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={currentDisplayName}
                  onChange={(e) => {
                    setOnboardError(null);
                    setDisplayName(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.division}
                </label>
                <select
                  value={division}
                  onChange={(e) => setDivision(e.target.value as Division)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {DIVISIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.jobTitle}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Frontend Developer / UI Designer"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {onboardError && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
                {onboardError}
              </div>
            )}

            <div className="mt-7 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t.signOut}</span>
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {t.completeRegistration}
              </button>
            </div>
          </form>
        </main>
      </div>
    );
  }

  // 3. Suspended Member Guard
  if (memberProfile.status === 'suspended') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#090E1A] text-slate-900 dark:text-slate-100">
        {renderUtilityBar()}
        <main className="flex-1 flex items-center justify-center px-6 py-10">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#111827] border border-red-200 dark:border-red-900/60 p-8 text-center">
            <h1 className="font-display text-xl font-bold text-red-600 dark:text-red-400">
              {t.suspendedTitle}
            </h1>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{t.suspendedBody}</p>
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{t.signOut}</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  return <>{children}</>;
};
