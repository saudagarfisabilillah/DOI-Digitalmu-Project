import React, { useEffect, useState } from 'react';
import { Shield, UserCheck, UserX, Edit3, X } from 'lucide-react';
import { usePortal } from '../context/PortalContext';
import { extractReadableError } from '../lib/http';
import type { Division } from '../types/portal';
import { TeamAvailabilityWidget } from './TeamAvailabilityWidget';

const DIVISIONS: Division[] = ['Engineering', 'Design', 'Product', 'Marketing', 'Operations'];

export const TeamView: React.FC = () => {
  const { members, memberProfile, isAdmin, t, pushToast, updateMemberGovernance, updateOwnProfile } = usePortal();

  const [editingSelf, setEditingSelf] = useState(false);
  const [name, setName] = useState(memberProfile?.displayName || '');
  const [division, setDivision] = useState<Division>(memberProfile?.division || 'Engineering');
  const [jobTitle, setJobTitle] = useState(memberProfile?.jobTitle || '');
  const [savingSelf, setSavingSelf] = useState(false);

  useEffect(() => {
    if (!editingSelf) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingSelf(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingSelf]);

  const activeCount = members.filter((m) => m.status === 'active').length;
  const adminCount = members.filter((m) => m.role === 'admin').length;
  const suspendedCount = members.filter((m) => m.status === 'suspended').length;

  const openEditModal = () => {
    if (!memberProfile) return;
    setName(memberProfile.displayName);
    setDivision(memberProfile.division);
    setJobTitle(memberProfile.jobTitle);
    setEditingSelf(true);
  };

  const handleSaveSelf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || jobTitle.trim().length < 2 || savingSelf) return;
    setSavingSelf(true);
    try {
      await updateOwnProfile({ displayName: name, division, jobTitle });
      setEditingSelf(false);
    } catch (err) {
      pushToast(t.team.editProfile, extractReadableError(err), 'error');
    } finally {
      setSavingSelf(false);
    }
  };

  const handleGovernance = async (
    uid: string,
    updates: Parameters<typeof updateMemberGovernance>[1]
  ) => {
    try {
      await updateMemberGovernance(uid, updates);
    } catch (err) {
      pushToast(t.team.title, extractReadableError(err), 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {t.team.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t.team.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={openEditModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer self-start sm:self-auto"
        >
          <Edit3 className="w-4 h-4" />
          <span>{t.team.editProfile}</span>
        </button>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: t.team.activeMembers, value: activeCount },
          { label: t.team.adminsCount, value: adminCount },
          { label: t.team.suspendedCount, value: suspendedCount },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="mt-2 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Team Availability & Project Load Widget */}
      <TeamAvailabilityWidget />

      {/* Member Directory Table */}
      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t.analytics.memberCol}</th>
                <th className="py-3 px-4">{t.analytics.divisionCol}</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {members.map((m) => {
                const isSelf = m.uid === memberProfile?.uid;
                return (
                  <tr key={m.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        {m.photoURL ? (
                          <img
                            src={m.photoURL}
                            alt={m.displayName}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-lg object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-semibold shrink-0">
                            {m.displayName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {m.displayName}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{m.jobTitle}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{m.division}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium ${
                          m.role === 'admin'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m.role === 'admin' ? t.team.roleAdmin : t.team.roleMember}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-medium ${
                          m.status === 'active'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.status === 'active' ? t.team.statusActive : t.team.statusSuspended}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {!isSelf && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void handleGovernance(m.uid, {
                                  role: m.role === 'admin' ? 'member' : 'admin',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>{m.role === 'admin' ? t.team.demoteMember : t.team.promoteAdmin}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleGovernance(m.uid, {
                                  status: m.status === 'active' ? 'suspended' : 'active',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {m.status === 'active' ? (
                                <>
                                  <UserX className="w-3.5 h-3.5 text-red-500" />
                                  <span>{t.team.suspend}</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                                  <span>{t.team.reactivate}</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Own Profile Modal */}
      {editingSelf && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveSelf}
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">{t.team.editProfile}</h3>
              <button type="button" onClick={() => setEditingSelf(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t.fullName}</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t.division}</label>
                <select
                  value={division}
                  onChange={(e) => setDivision(e.target.value as Division)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                >
                  {DIVISIONS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t.jobTitle}</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090E1A] text-sm"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingSelf(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={savingSelf}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
              >
                {t.team.saveProfile}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
