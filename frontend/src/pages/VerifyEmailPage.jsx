import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { authApi } from '../services/api';
import { CheckCircle2, AlertCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { clearBearerLinkTokenFromAddressBar, getBearerLinkToken } from '../utils/linkToken';

export default function VerifyEmailPage() {
  const [token] = useState(() => getBearerLinkToken(window.location.search, window.location.hash));

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState({ success: false, message: '' });
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (token) {
      clearBearerLinkTokenFromAddressBar();
      handleVerification(token);
    } else {
      setLoading(false);
    }
  }, [token]);

  const handleVerification = async (verifyToken) => {
    try {
      const res = await authApi.verifyEmail({ token: verifyToken });
      setStatus({ success: true, message: res.message || 'Email verified successfully!' });
    } catch (err) {
      setStatus({ success: false, message: err.message || 'Verification failed.' });
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (event) => {
    event.preventDefault();
    setStatus({ success: false, message: '' });
    setNotice('');
    try {
      const result = await authApi.verifyOtp({ email, otp });
      setStatus({ success: true, message: result.message || 'Email verified successfully!' });
    } catch (err) {
      setStatus({ success: false, message: err.message || 'Verification failed.' });
    }
  };

  const handleResend = async () => {
    setNotice('');
    try {
      const result = await authApi.resendVerificationOtp({ email });
      setNotice(result.message);
    } catch (err) {
      setStatus({ success: false, message: err.message || 'Could not send a new code.' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar />

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full border border-slate-200 shadow-xl text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto shadow-lg shadow-indigo-600/20">
            <ShieldCheck className="w-8 h-8" />
          </div>

          <h1 className="text-2xl font-black text-slate-900">Email Verification</h1>

          {loading ? (
            <div className="space-y-3 py-4">
              <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin mx-auto" />
              <p className="text-xs text-slate-400 font-medium">Verifying your token with BlockCert backend...</p>
            </div>
          ) : status.success ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-emerald-800 text-xs space-y-4">
              <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto" />
              <div className="font-bold text-sm text-emerald-900">{status.message}</div>
              <Link
                to="/login"
                className="block w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl shadow-lg transition"
              >
                Proceed to Login
              </Link>
            </div>
          ) : token ? (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-200 text-xs space-y-4">
              <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
              <div className="font-bold text-sm text-rose-900">{status.message}</div>
              <Link
                to="/login"
                className="block w-full bg-slate-700 hover:bg-slate-600 text-white font-bold py-3 rounded-xl transition"
              >
                Back to Login
              </Link>
            </div>
          ) : (
            <div className="space-y-4 text-left">
              {status.message && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{status.message}</div>}
              {notice && <div role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800">{notice}</div>}
              <form onSubmit={handleOtpSubmit} className="space-y-3">
                <label htmlFor="verification-email" className="block text-sm font-semibold text-slate-700">Email address</label>
                <input id="verification-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required className="w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-900" />
                <label htmlFor="verification-otp" className="block text-sm font-semibold text-slate-700">Six-digit code</label>
                <input id="verification-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} required className="w-full rounded-xl border border-slate-300 px-4 py-3 text-center text-lg tracking-[0.35em] text-slate-900" />
                <button type="submit" className="w-full rounded-xl bg-indigo-600 py-3 font-bold text-white hover:bg-indigo-700">Verify code</button>
              </form>
              <button type="button" onClick={handleResend} disabled={!email} className="w-full py-2 font-semibold text-indigo-700 disabled:text-slate-400">Resend code</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
