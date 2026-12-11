import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import { settingsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  Settings,
  ShieldCheck,
  Building,
  Save,
  CheckCircle,
} from 'lucide-react';

export default function SettingsPage() {
  const { user } = useAuth();
  const canEdit = ['admin', 'super_admin'].includes(user?.role);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [settings, setSettings] = useState({
    universityName: '',
    platformCode: '',
    contactEmail: '',
    supportPhone: '',
    autoAnchorEnabled: false,
    emailNotifications: false,
    verificationPublicAccess: false,
  });

  useEffect(() => {
    settingsApi.get()
      .then((res) => {
        if (res.success && res.data) {
          setSettings((current) => ({ ...current, ...res.data }));
          setSettingsLoaded(true);
        } else {
          setErrorMessage(res.message || 'Platform settings could not be loaded');
        }
      })
      .catch((err) => setErrorMessage(err.message || 'Failed to load platform settings'))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (!canEdit || !settingsLoaded) return;
    setSaving(true);
    setErrorMessage('');
    try {
      const res = await settingsApi.update({
        universityName: settings.universityName,
        platformCode: settings.platformCode,
        contactEmail: settings.contactEmail,
        supportPhone: settings.supportPhone,
      });
      if (res.success) {
        setSettings((current) => ({ ...current, ...res.data }));
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to save platform settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      <Navbar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} isSidebarOpen={sidebarOpen} />

      <div className="flex flex-1">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <main className="flex-1 min-w-0 p-4 md:p-8 max-w-5xl mx-auto w-full">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-2 text-indigo-700 font-semibold text-xs tracking-wider uppercase mb-1">
                <Settings className="w-4 h-4" /> Platform settings
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight">
                Platform profile
              </h1>
              <p className="text-slate-600 text-sm mt-1">
                Update the institutional contact and platform identity shown by BlockCert.
              </p>
            </div>

            <Button
              variant={canEdit ? 'primary' : 'outline'}
              icon={Save}
              onClick={handleSave}
              isLoading={saving}
              disabled={!canEdit || loading || !settingsLoaded || Boolean(errorMessage)}
              className="text-xs font-bold"
            >
              {!canEdit ? 'Read only' : saved ? 'Settings saved' : 'Save changes'}
            </Button>
          </div>

          {!canEdit && (
            <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              Your account can view platform settings. Only platform administrators can update them.
            </div>
          )}

          {saved && (
            <div role="status" className="p-4 rounded-xl mb-6 bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-3 text-sm">
              <CheckCircle className="w-5 h-5 shrink-0" />
              <span>Platform configuration updated successfully.</span>
            </div>
          )}
          {errorMessage && (
            <div role="alert" className="p-4 rounded-xl mb-6 bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {errorMessage}
            </div>
          )}

          <div className="space-y-6">
            {/* Institution Profile Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                <Building className="w-5 h-5 text-indigo-600" /> Institution identity and contacts
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Platform Identity Title"
                  value={settings.universityName}
                  disabled={!canEdit || loading || !settingsLoaded}
                  onChange={(e) => setSettings({ ...settings, universityName: e.target.value })}
                />
                <Input
                  label="Central Registry Code"
                  value={settings.platformCode}
                  disabled={!canEdit || loading || !settingsLoaded}
                  onChange={(e) => setSettings({ ...settings, platformCode: e.target.value })}
                  className="font-mono uppercase font-bold text-indigo-700"
                />
                <Input
                  label="Administrative Contact Email"
                  type="email"
                  value={settings.contactEmail}
                  disabled={!canEdit || loading || !settingsLoaded}
                  onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
                />
                <Input
                  label="Support Helpline"
                  value={settings.supportPhone}
                  disabled={!canEdit || loading || !settingsLoaded}
                  onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-5 text-sm text-blue-950">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" aria-hidden="true" />
              <div>
                <h2 className="font-semibold">Operational services</h2>
                <p className="mt-1 text-xs leading-5 text-blue-900/80">
                  Blockchain network, storage and email delivery configuration are managed by the deployment environment. This page does not report their live health or change those settings.
                </p>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
