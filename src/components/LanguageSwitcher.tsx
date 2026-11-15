import React from 'react';
import { Globe } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import type { LanguageCode } from '../types/portal';

interface LanguageSwitcherProps {
  compact?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ compact = false }) => {
  const { language, setLanguage, t } = usePortal();

  const options: Array<{ code: LanguageCode; label: string }> = [
    { code: 'id', label: 'ID' },
    { code: 'en', label: 'EN' },
  ];

  return (
    <div
      role="group"
      aria-label={t.topbar.switchLanguage}
      className="inline-flex items-center gap-1 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-[#0E1525] shrink-0"
    >
      {!compact && (
        <span className="pl-2 pr-0.5 text-slate-500 dark:text-slate-400 hidden sm:inline-flex items-center">
          <Globe className="w-3.5 h-3.5" />
        </span>
      )}
      {options.map((opt) => {
        const active = language === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => void setLanguage(opt.code)}
            aria-pressed={active}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
};
