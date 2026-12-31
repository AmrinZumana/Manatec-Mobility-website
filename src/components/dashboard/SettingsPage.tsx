import { useEffect, useState, type FormEvent } from 'react';
import { Building2, Mail, RefreshCw, Save, Trash2, User } from 'lucide-react';
import {
  deleteManagerContact,
  getManagerContacts,
  getOrgDetails,
  getOrgInvites,
  getOrgMembers,
  removeOrgMember,
  resendOrgManagerInvite,
  saveManagerContact,
  sendOrgManagerInvite,
  updateMyProfile,
  updateOrgName,
  type AuthSessionUser,
  type ManagerContactItem,
  type OrgDetails,
  type OrgInvite,
  type OrgMember,
} from '../../lib/dashboardApi';
import { ConfirmDialog, EmptyState, LoadingRows } from './DashboardPrimitives';

export default function SettingsPage({
  user,
  onUserUpdated,
  onNotify,
}: {
  user: AuthSessionUser;
  onUserUpdated: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isOwner = user.role === 'owner';
  const [subTab, setSubTab] = useState<'profile' | 'org' | 'managers'>('profile');

  // Profile form
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Org form
  const [org, setOrg] = useState<OrgDetails | null>(null);
  const [orgName, setOrgName] = useState(user.organisationName);
  const [savingOrg, setSavingOrg] = useState(false);

  // Managers / Invites / Contacts (Owner only)
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [invites, setInvites] = useState<OrgInvite[]>([]);
  const [contacts, setContacts] = useState<ManagerContactItem[]>([]);
  const [loadingMgr, setLoadingMgr] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', phone: '', email: '', notify: true });
  const [removingMember, setRemovingMember] = useState<OrgMember | null>(null);

  const loadOrgData = async () => {
    setLoadingMgr(true);
    const [orgRes, memRes] = await Promise.all([
      getOrgDetails(user.organisationId),
      getOrgMembers(user.organisationId),
    ]);
    if (orgRes.ok) {
      setOrg(orgRes.data);
      setOrgName(orgRes.data.name);
    }
    if (memRes.ok) setMembers(memRes.data);

    if (isOwner) {
      const [invRes, cntRes] = await Promise.all([
        getOrgInvites(user.organisationId),
        getManagerContacts(user.organisationId),
      ]);
      if (invRes.ok) setInvites(invRes.data);
      if (cntRes.ok) setContacts(cntRes.data);
    }
    setLoadingMgr(false);
  };

  useEffect(() => {
    if (subTab === 'org' || subTab === 'managers') {
      loadOrgData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, user.organisationId]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      onNotify('error', 'Name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await updateMyProfile({ fullName: fullName.trim(), phone: phone.trim() || null });
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', 'Profile updated.');
      await onUserUpdated();
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveOrg = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner || orgName.trim().length < 2) return;
    setSavingOrg(true);
    try {
      const res = await updateOrgName(user.organisationId, orgName.trim());
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      onNotify('success', 'Organisation updated.');
      await onUserUpdated();
      await loadOrgData();
    } finally {
      setSavingOrg(false);
    }
  };

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setSendingInvite(true);
    try {
      const res = await sendOrgManagerInvite(
        user.organisationId,
        inviteEmail.trim().toLowerCase(),
        inviteName.trim() || 'Manager'
      );
      if (!res.ok) {
        onNotify('error', res.error);
        return;
      }
      if (res.data.sent) {
        onNotify('success', 'Manager invitation email sent.');
      } else {
        onNotify('info', res.data.emailError || 'Invitation created in DB, but email delivery failed.');
      }
      setInviteEmail('');
      setInviteName('');
      await loadOrgData();
    } finally {
      setSendingInvite(false);
    }
  };

  const handleResendInvite = async (inv: OrgInvite) => {
    if (!inv.email) return;
    const res = await resendOrgManagerInvite(user.organisationId, inv.email, 'Manager');
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    onNotify(
      res.data.sent ? 'success' : 'info',
      res.data.sent
        ? 'Previous link revoked and a fresh invitation was emailed.'
        : res.data.emailError || 'Invite rotated, but email delivery failed.'
    );
    await loadOrgData();
  };

  const handleAddContact = async (e: FormEvent) => {
    e.preventDefault();
    const res = await saveManagerContact(user.organisationId, {
      name: contactForm.name.trim(),
      phone: contactForm.phone.trim(),
      email: contactForm.email.trim().toLowerCase(),
      sendNotification: contactForm.notify,
    });
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    onNotify('success', 'Manager contact saved.');
    setContactForm({ name: '', phone: '', email: '', notify: true });
    await loadOrgData();
  };

  const handleRemoveMember = async () => {
    if (!removingMember) return;
    const res = await removeOrgMember(user.organisationId, removingMember.user_id);
    if (!res.ok) {
      onNotify('error', res.error);
      return;
    }
    onNotify('success', `${removingMember.full_name} removed from organisation.`);
    setRemovingMember(null);
    await loadOrgData();
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your account profile{isOwner ? ', organisation, and Manager invitations.' : '.'}
        </p>
      </div>

      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setSubTab('profile')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 ${
            subTab === 'profile'
              ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <User className="h-3.5 w-3.5" /> Profile
        </button>
        <button
          type="button"
          onClick={() => setSubTab('org')}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 ${
            subTab === 'org'
              ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" /> Organisation
        </button>
        {isOwner && (
          <button
            type="button"
            onClick={() => setSubTab('managers')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 ${
              subTab === 'managers'
                ? 'bg-sky-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Mail className="h-3.5 w-3.5" /> Managers &amp; Invites
          </button>
        )}
      </div>

      {subTab === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Full Name
            </label>
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Email Address
            </label>
            <input value={user.email} disabled className={`${inputCls} cursor-not-allowed opacity-70`} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Phone Number
            </label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
          </div>
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
            Role: <strong className="capitalize text-slate-900 dark:text-white">{user.role}</strong> · Last login:{' '}
            {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'Current session'}
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 dark:bg-cyan-500 dark:text-slate-950"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingProfile ? 'Saving…' : 'Save Profile'}</span>
          </button>
        </form>
      )}

      {subTab === 'org' && (
        <div className="max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleSaveOrg} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Organisation Name
              </label>
              <input
                value={orgName}
                disabled={!isOwner}
                onChange={(e) => setOrgName(e.target.value)}
                className={`${inputCls} ${!isOwner ? 'cursor-not-allowed opacity-70' : ''}`}
              />
            </div>
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
              Slug: <code className="font-mono">{org?.slug ?? '—'}</code> · Members:{' '}
              <strong className="text-slate-900 dark:text-white">{org?.memberCount ?? members.length}</strong>
            </div>
            {isOwner && (
              <button
                type="submit"
                disabled={savingOrg}
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 dark:bg-cyan-500 dark:text-slate-950"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingOrg ? 'Saving…' : 'Save Organisation'}</span>
              </button>
            )}
          </form>
        </div>
      )}

      {subTab === 'managers' && isOwner && (
        <div className="space-y-6">
          {/* Invite a Manager */}
          <form
            onSubmit={handleSendInvite}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Invite Manager by Email
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Sends a secure, single-use, 7-day hashed invitation link. Only Owners may invite Managers.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Manager name"
                className={inputCls}
              />
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="manager@company.com"
                className={inputCls}
              />
              <button
                type="submit"
                disabled={sendingInvite}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60 dark:bg-cyan-500 dark:text-slate-950"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>{sendingInvite ? 'Sending…' : 'Send Invitation'}</span>
              </button>
            </div>
          </form>

          {/* Active Members */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
              Organisation Members ({members.length})
            </h2>
            {loadingMgr ? (
              <LoadingRows rows={3} />
            ) : (
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {members.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{m.full_name}</p>
                      <p className="text-slate-500 dark:text-slate-400">{m.email}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {m.role}
                      </span>
                      {m.role === 'manager' && (
                        <button
                          type="button"
                          onClick={() => setRemovingMember(m)}
                          className="cursor-pointer rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                          aria-label={`Remove ${m.full_name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pending / Past Invitations */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
              Manager Invitations
            </h2>
            {invites.length === 0 ? (
              <EmptyState
                icon={<Mail className="h-5 w-5" />}
                title="No invitations issued"
                description="Invitations sent above will appear here."
              />
            ) : (
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {invites.map((inv) => {
                  const status = inv.used_at
                    ? 'Accepted'
                    : inv.revoked_at
                      ? 'Revoked'
                      : new Date(inv.expires_at) <= new Date()
                        ? 'Expired'
                        : 'Pending';
                  return (
                    <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {inv.email || '—'}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {status} · Expires {new Date(inv.expires_at).toLocaleDateString()}
                        </p>
                      </div>
                      {!inv.used_at && inv.email && (
                        <button
                          type="button"
                          onClick={() => handleResendInvite(inv)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <RefreshCw className="h-3 w-3" /> Resend
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Manager Contact Directory */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
              Manager Contact Directory
            </h2>
            <form onSubmit={handleAddContact} className="mb-4 grid gap-3 sm:grid-cols-4">
              <input
                required
                placeholder="Name"
                value={contactForm.name}
                onChange={(e) => setContactForm((c) => ({ ...c, name: e.target.value }))}
                className={inputCls}
              />
              <input
                required
                placeholder="Phone"
                value={contactForm.phone}
                onChange={(e) => setContactForm((c) => ({ ...c, phone: e.target.value }))}
                className={inputCls}
              />
              <input
                required
                type="email"
                placeholder="Email"
                value={contactForm.email}
                onChange={(e) => setContactForm((c) => ({ ...c, email: e.target.value }))}
                className={inputCls}
              />
              <button
                type="submit"
                className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Save Contact
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {contacts.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{c.name}</p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {c.email} · {c.phone}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteManagerContact(user.organisationId, c.id);
                      await loadOrgData();
                    }}
                    className="cursor-pointer rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                    aria-label={`Delete contact ${c.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removingMember)}
        title="Remove Manager"
        message={`Revoke ${removingMember?.full_name}'s access to ${user.organisationName}?`}
        confirmLabel="Remove"
        onConfirm={handleRemoveMember}
        onCancel={() => setRemovingMember(null)}
      />
    </div>
  );
}
