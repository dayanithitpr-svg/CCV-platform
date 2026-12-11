import React, { useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import { ArrowRight, Lock, Mail, ShieldCheck, ArrowUpRight, Building2, GraduationCap } from 'lucide-react';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionExpired = searchParams.get('reason') === 'session-expired';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('Please enter your email address and password');
      return;
    }

    setLoading(true);

    try {
      const user = await login({ email, password });
      const roleHome = {
        super_admin: '/admin/colleges',
        admin: '/admin/dashboard',
        college_admin: '/admin/dashboard',
        department_admin: '/admin/dashboard',
        department_staff: '/admin/dashboard',
        student: '/student/dashboard',
      };
      navigate(roleHome[user.role] || '/');
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar />

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid w-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl shadow-slate-900/5 lg:grid-cols-[1fr_.92fr]">
          <section className="relative hidden flex-col justify-between overflow-hidden bg-blue-700 p-10 text-white lg:flex xl:p-14">
            <div className="absolute -right-28 -top-32 h-80 w-80 rounded-full border-[48px] border-white/10" aria-hidden="true" />
            <div className="absolute -bottom-44 -left-24 h-96 w-96 rounded-full border-[54px] border-white/10" aria-hidden="true" />
            <div className="relative">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20"><ShieldCheck className="h-6 w-6" aria-hidden="true" /></span>
              <p className="mt-10 text-xs font-bold uppercase tracking-[0.16em] text-blue-100">Academic credentials, made verifiable</p>
              <h1 className="mt-4 max-w-md text-4xl font-bold leading-tight tracking-tight">A trusted workspace for every credential.</h1>
              <p className="mt-4 max-w-md text-sm leading-6 text-blue-100">Sign in to manage institutional records or view your issued certificates.</p>
            </div>
            <div className="relative grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur">
                <Building2 className="h-5 w-5 text-blue-100" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold">Institution workspace</p>
                <p className="mt-1 text-xs leading-5 text-blue-100">Manage academic records and certificate issuance.</p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur">
                <GraduationCap className="h-5 w-5 text-blue-100" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold">Student access</p>
                <p className="mt-1 text-xs leading-5 text-blue-100">View certificates linked to your account.</p>
              </div>
            </div>
          </section>

          <section className="flex items-center justify-center p-6 sm:p-10 lg:p-12">
            <div className="w-full max-w-md space-y-7">
              <div className="text-center lg:text-left">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 lg:mx-0">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-5 text-2xl font-bold tracking-tight text-slate-950">Welcome back</h2>
                <p className="mt-2 text-sm text-slate-600">Sign in to continue to your BlockCert workspace.</p>
              </div>

              {sessionExpired && (
                <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-medium text-amber-900">
                  Your session expired. Sign in again to continue.
                </div>
              )}

              {error && (
                <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <Input
                  label="Email address"
                  type="email"
                  icon={Mail}
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@university.edu"
                  required
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="password" className="font-semibold text-slate-700">Password</label>
                    <Link to="/forgot-password" className="font-semibold text-blue-700 hover:text-blue-800 hover:underline">Forgot password?</Link>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    icon={Lock}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  isLoading={loading}
                  icon={ArrowRight}
                  iconPosition="right"
                  className="mt-1 w-full"
                >
                  Sign in
                </Button>
              </form>

              <div className="border-t border-slate-100 pt-5 text-center text-xs text-slate-500 lg:text-left">
                New to BlockCert?{' '}
                <Link to="/register" className="font-bold text-blue-700 hover:text-blue-800 hover:underline">Create an account <ArrowUpRight className="inline h-3 w-3" aria-hidden="true" /></Link>
              </div>
            </div>
        </section>
        </div>
      </main>
    </div>
  );
}
