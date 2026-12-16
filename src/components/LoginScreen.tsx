import React, { useState, useEffect } from 'react';
import {
  Lock,
  User,
  Mail,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Sun,
  Moon,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  OFFICIAL_GSTIN,
  OFFICIAL_LOGO_URL,
  OFFICIAL_COMPANY_NAME,
} from '../types/safar';
import { adminApi, AdminProfile, formatErrorMessage } from '../lib/adminApi';

interface LoginScreenProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (admin: AdminProfile) => void;
}

function evaluatePasswordChecks(pw: string) {
  return {
    length: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}) => {
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);

  // Sign-In Form State (zero hardcoded credentials)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // 2FA Step State
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<{
    token: string;
    username: string;
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // First-Run One-Time Owner Claim State
  const [setupUsername, setSetupUsername] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupFullName, setSetupFullName] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    adminApi
      .getSetupStatus()
      .then((res) => {
        if (!active) return;
        setSetupRequired(Boolean(res.setupRequired));
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          formatErrorMessage(
            err,
            'Unable to reach the admin authentication server. Please ensure the backend server is running.'
          )
        );
      })
      .finally(() => {
        if (active) setCheckingSetup(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!identifier.trim() || !password) {
      setErrorMsg('Please enter both your Admin Login ID and Password.');
      return;
    }

    setLoading(true);
    try {
      const res = await adminApi.login({
        identifier: identifier.trim(),
        password,
      });

      if (res.requiresTwoFactor && res.challengeToken) {
        setTwoFactorChallenge({
          token: res.challengeToken,
          username: res.username || identifier.trim(),
        });
        setPassword('');
        setInfoMsg('Enter the 6-digit code from your Authenticator app or a recovery code.');
        return;
      }

      if (res.admin) {
        setPassword('');
        onAuthenticated(res.admin);
      }
    } catch (err) {
      setErrorMsg(formatErrorMessage(err, 'Authentication failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorChallenge) return;
    setErrorMsg(null);

    if (!totpCode.trim()) {
      setErrorMsg('Please enter your 6-digit authenticator code or recovery code.');
      return;
    }

    setLoading(true);
    try {
      const res = await adminApi.login({
        challengeToken: twoFactorChallenge.token,
        totpCode: totpCode.trim(),
      });
      if (res.admin) {
        setTotpCode('');
        onAuthenticated(res.admin);
      }
    } catch (err) {
      setErrorMsg(formatErrorMessage(err, 'Invalid verification code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (setupPassword !== setupConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    const checks = evaluatePasswordChecks(setupPassword);
    if (!checks.length || !checks.upper || !checks.lower || !checks.number || !checks.symbol) {
      setErrorMsg(
        'Password must be at least 10 characters and include uppercase, lowercase, number, and symbol.'
      );
      return;
    }

    setLoading(true);
    try {
      const res = await adminApi.bootstrapOwner({
        username: setupUsername.trim(),
        email: setupEmail.trim(),
        fullName: setupFullName.trim() || 'SafarIndiaCabs Owner',
        password: setupPassword,
      });
      setSetupPassword('');
      setSetupConfirmPassword('');
      onAuthenticated(res.admin);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err, 'Owner provisioning failed.'));
    } finally {
      setLoading(false);
    }
  };

  const pwChecks = evaluatePasswordChecks(setupPassword);

  return (
    <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1220] text-[#172033] dark:text-slate-100 flex flex-col justify-between">
      {/* Clean 3-Zone Top Bar */}
      <header className="flex items-center justify-between gap-8 px-6 py-4 bg-white dark:bg-[#111A2E] border-b border-[#E2E8F0] dark:border-slate-800">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img
            src={OFFICIAL_LOGO_URL}
            alt="SafarIndiaCabs Logo"
            className="w-8 h-8 object-contain rounded-md bg-white border border-slate-200 p-0.5"
          />
          <span className="text-base font-bold tracking-tight text-[#142B4A] dark:text-white font-display">
            SafarIndiaCabs Admin
          </span>
        </div>

        <div className="hidden md:flex items-center gap-6 text-xs font-medium text-[#64748B] dark:text-slate-400">
          <span>Restricted Owner & Operations Portal</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">GSTIN {OFFICIAL_GSTIN}</span>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          className="px-3 py-2 text-xs font-medium text-[#172033] dark:text-slate-200 bg-[#F5F7FB] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
        >
          {darkMode ? (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[#142B4A]" />
          )}
          <span>{darkMode ? 'Light' : 'Dark'}</span>
        </button>
      </header>

      {/* Main Centered Split Layout */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left: Enterprise Overview */}
        <div className="lg:col-span-6 space-y-6 order-2 lg:order-1">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#0F9D91] tracking-tight">
              {OFFICIAL_COMPANY_NAME} · Enterprise Mobility Management
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#142B4A] dark:text-white font-display leading-tight">
              Owner & Fleet Operations Control Center
            </h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
              Authorized access only. Manage live customer bookings, driver dispatch, Cashfree payment verification, outstation fare tariffs, GST invoicing, and role-based team permissions from one unified console.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E2E8F0] dark:border-slate-800">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#172033] dark:text-slate-100">
                Server-Verified Authentication
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                Salted scrypt password hashing, HttpOnly secure sessions, CSRF protection, rate limiting, and optional TOTP 2FA.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#172033] dark:text-slate-100">
                Role-Based Access Control
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                Server-enforced permissions for Owner, Admin, Booking Manager, Finance Manager, and Support Staff with full audit logging.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#172033] dark:text-slate-100">
                Cashfree Payment Verification
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                HMAC-SHA256 webhook validation and server-side order status lookups with zero exposed secret keys.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#172033] dark:text-slate-100">
                Real-Time Supabase Dispatch
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                Synchronized live with safarindiacabs.com bookings, abandoned search leads, and WhatsApp dispatch workflows.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Authentication / One-Time Owner Provisioning Card */}
        <div className="lg:col-span-6 order-1 lg:order-2">
          <div className="bg-white dark:bg-[#111A2E] border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 sm:p-8 shadow-xs space-y-6">
            {checkingSetup ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-6 h-6 border-2 border-[#2463EB] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Verifying administrator security status...
                </p>
              </div>
            ) : setupRequired ? (
              /* ONE-TIME OWNER PROVISIONING FORM */
              <div className="space-y-5">
                <div className="space-y-1.5 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-2 text-[#142B4A] dark:text-white">
                    <ShieldCheck className="w-5 h-5 text-[#0F9D91]" />
                    <h2 className="text-lg font-bold font-display">
                      One-Time Initial Owner Provisioning
                    </h2>
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                    No administrator account exists yet. Claim the primary <strong>OWNER</strong> account now. Once completed, this setup endpoint locks permanently and public registration remains disabled.
                  </p>
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form onSubmit={handleBootstrapOwner} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                        Owner Login ID / Username
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          autoComplete="username"
                          value={setupUsername}
                          onChange={(e) => setSetupUsername(e.target.value)}
                          placeholder="owner_safar"
                          className="w-full pl-9 pr-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={setupFullName}
                        onChange={(e) => setSetupFullName(e.target.value)}
                        placeholder="Aman Mishra"
                        className="w-full px-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                      Owner Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        placeholder="owner@safarindiacabs.com"
                        className="w-full pl-9 pr-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                        Strong Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          value={setupPassword}
                          onChange={(e) => setSetupPassword(e.target.value)}
                          placeholder="Min 10 characters"
                          className="w-full pl-9 pr-9 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          aria-label="Toggle password visibility"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                        Confirm Password
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                      />
                    </div>
                  </div>

                  {/* Live Password Policy Checklist */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px] text-[#64748B] dark:text-slate-400 pt-1">
                    <span className={pwChecks.length ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                      {pwChecks.length ? '✓' : '○'} 10+ characters
                    </span>
                    <span className={pwChecks.upper ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                      {pwChecks.upper ? '✓' : '○'} Uppercase (A-Z)
                    </span>
                    <span className={pwChecks.lower ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                      {pwChecks.lower ? '✓' : '○'} Lowercase (a-z)
                    </span>
                    <span className={pwChecks.number ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                      {pwChecks.number ? '✓' : '○'} Number (0-9)
                    </span>
                    <span className={pwChecks.symbol ? 'text-emerald-700 dark:text-emerald-400 font-medium' : ''}>
                      {pwChecks.symbol ? '✓' : '○'} Symbol (!@#$...)
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#142B4A] hover:bg-[#1D3B63] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{loading ? 'Provisioning Owner Account...' : 'Create Owner Account & Lock Setup'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </div>
            ) : twoFactorChallenge ? (
              /* TWO-FACTOR AUTHENTICATION VERIFICATION STEP */
              <div className="space-y-5">
                <div className="space-y-1 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-2 text-[#142B4A] dark:text-white">
                    <KeyRound className="w-5 h-5 text-[#2463EB]" />
                    <h2 className="text-lg font-bold font-display">
                      Two-Factor Verification
                    </h2>
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Signing in as <span className="font-mono font-semibold text-[#172033] dark:text-slate-200">{twoFactorChallenge.username}</span>
                  </p>
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {infoMsg && (
                  <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
                    <CheckCircle2 className="w-4 h-4 text-[#2463EB] shrink-0 mt-0.5" />
                    <span>{infoMsg}</span>
                  </div>
                )}

                <form onSubmit={handleVerify2fa} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#172033] dark:text-slate-300">
                      6-Digit Authenticator Code or Recovery Code
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="000000 or SIC-XXXX-XXXX"
                      className="w-full px-3.5 py-2.5 text-center font-mono text-base tracking-widest bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#2463EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{loading ? 'Verifying...' : 'Verify & Continue'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTwoFactorChallenge(null);
                      setTotpCode('');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="w-full py-2 text-xs font-medium text-[#64748B] hover:text-[#172033] dark:hover:text-white cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </form>
              </div>
            ) : (
              /* STANDARD OWNER / ADMIN SIGN-IN */
              <div className="space-y-5">
                <div className="space-y-1 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-2 text-[#142B4A] dark:text-white">
                    <ShieldCheck className="w-5 h-5 text-[#2463EB]" />
                    <h2 className="text-lg font-bold font-display">
                      Administrator Sign In
                    </h2>
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Authorized personnel only. All login attempts are monitored and recorded.
                  </p>
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-identifier"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300"
                    >
                      Admin Login ID or Email
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="admin-identifier"
                        type="text"
                        required
                        autoComplete="username"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="Enter your administrator username or email"
                        className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-password"
                      className="block text-xs font-semibold text-[#172033] dark:text-slate-300"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="admin-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full pl-10 pr-10 py-2.5 text-sm bg-[#F5F7FB] dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-lg text-[#172033] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2463EB]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        aria-label="Toggle password visibility"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#142B4A] hover:bg-[#1D3B63] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{loading ? 'Verifying Credentials...' : 'Sign In to Admin Console'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 text-[11px] text-[#64748B] dark:text-slate-400 leading-relaxed">
                  Public registration is disabled. Additional staff accounts can only be authorized by the Owner inside <strong>Admin Users & Roles</strong>. Password recovery requires Owner reset or server environment provisioning.
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Clean Footer */}
      <footer className="px-6 py-4 border-t border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-[#111A2E] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-400">
        <div>SafarIndiaCabs · Enterprise Fleet & Booking Operations</div>
        <div className="font-mono">GSTIN {OFFICIAL_GSTIN} · SAC 996412</div>
      </footer>
    </div>
  );
};
