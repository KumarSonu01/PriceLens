import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Eye, EyeOff, Lock, Mail, ArrowRight, ShieldCheck, KeyRound } from "lucide-react";
import toast from "react-hot-toast";
import api from "../api/axios";
import { setCredentials } from "../features/auth/authSlice";
import SplineHero from "../components/ui/SplineHero";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import FormField from "../components/ui/FormField";

const LoginPage = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // MFA challenge state
  const [mfaToken, setMfaToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { userInfo } = useSelector((state) => state.auth);

  const navigateForUser = useCallback((user) => {
    if (user.role === "local_seller") {
      navigate("/seller/dashboard");
    } else if (user.role === "admin") {
      if (user.mfaSetupRequired || !user.mfaEnabled) {
        navigate("/profile?mfaSetup=required");
      } else {
        navigate("/admin/dashboard");
      }
    } else {
      navigate("/");
    }
  }, [navigate]);

  useEffect(() => {
    if (userInfo) {
      navigateForUser(userInfo);
    }
  }, [navigateForUser, userInfo]);

  const submitHandler = async (e) => {
    e.preventDefault();

    if (!email || !password) {
      toast.error("Please enter email and password");
      return;
    }

    try {
      setLoading(true);

      const { data } = await api.post("/auth/login", {
        email,
        password,
      });

      if (data?.mfaRequired && data?.mfaToken) {
        setMfaToken(data.mfaToken);
        toast("Enter your authenticator code to complete sign in", { icon: "🔐" });
        return;
      }

      dispatch(setCredentials(data));
      toast.success("Welcome back to PriceLens");
      navigateForUser(data);
    } catch (error) {
      toast.error(error?.response?.data?.message || "Invalid credentials provided");
    } finally {
      setLoading(false);
    }
  };

  const submitMfaHandler = async (e) => {
    e.preventDefault();
    if (!mfaCode.trim()) {
      toast.error("Please enter your verification code");
      return;
    }

    try {
      setLoading(true);
      const payload = useRecovery
        ? { mfaToken, recoveryCode: mfaCode.trim() }
        : { mfaToken, code: mfaCode.trim() };

      const { data } = await api.post("/auth/mfa/verify-login", payload);
      dispatch(setCredentials(data));
      toast.success("MFA verified. Welcome back to PriceLens");
      navigateForUser(data);
    } catch (error) {
      const message =
        error?.response?.data?.code === "INVALID_MFA_CODE"
          ? "Invalid code, try again"
          : error?.response?.data?.message || "Invalid MFA code";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] grid lg:grid-cols-12 items-stretch">
      {/* Left Form Panel */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12 lg:p-16">
        <div className="w-full max-w-md space-y-8">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-2 border border-line text-[11px] font-mono text-signal uppercase tracking-wider mb-4">
              <ShieldCheck className="w-3.5 h-3.5" />
              AUTHENTICATION GATE
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-text">
              {mfaToken ? "Two-Factor Verification" : "Sign In to Your Terminal"}
            </h1>
            <p className="text-xs sm:text-sm text-muted mt-2">
              {mfaToken
                ? "Enter the 6-digit code from your authenticator app or a recovery code."
                : "Access saved SKU monitors, personalized alert feeds, and merchant tools."}
            </p>
          </div>

          {!mfaToken ? (
            <form onSubmit={submitHandler} className="space-y-5">
              <FormField label="Email Coordinate" required>
                <Input
                  type="email"
                  icon={Mail}
                  placeholder="developer@pricelens.io"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </FormField>

              <FormField label="Security Key / Password" required>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    icon={Lock}
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-text cursor-pointer p-1"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </FormField>

              <Button
                type="submit"
                variant="signal"
                size="lg"
                loading={loading}
                className="w-full"
              >
                <span>Authenticate Session</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>
          ) : (
            <form onSubmit={submitMfaHandler} className="space-y-5">
              <FormField
                label={useRecovery ? "Recovery Code" : "6-Digit Authenticator Code"}
                required
              >
                <Input
                  type="text"
                  icon={KeyRound}
                  placeholder={useRecovery ? "ABCDE-12345" : "123456"}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  required
                  autoComplete="one-time-code"
                />
              </FormField>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setUseRecovery((prev) => !prev);
                    setMfaCode("");
                  }}
                  className="text-signal hover:underline font-mono"
                >
                  {useRecovery ? "Use authenticator app code" : "Use a recovery code instead"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaToken("");
                    setMfaCode("");
                  }}
                  className="text-muted hover:text-text"
                >
                  Back to login
                </button>
              </div>

              <Button
                type="submit"
                variant="signal"
                size="lg"
                loading={loading}
                className="w-full"
              >
                <span>Verify &amp; Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>
          )}

          <div className="pt-4 border-t border-line flex items-center justify-between text-xs">
            <span className="text-muted">Unregistered user?</span>
            <Link
              to="/register"
              className="font-bold text-signal hover:underline"
            >
              Create Account →
            </Link>
          </div>
        </div>
      </div>

      {/* Right Brand Panel (Spline / Fallback) */}
      <div className="hidden lg:flex lg:col-span-6 bg-surface-2/40 border-l border-line p-12 flex-col justify-between relative overflow-hidden">
        <div className="space-y-2 relative z-10">
          <span className="text-xs font-mono text-muted uppercase tracking-widest">
            PRICELENS SURVEILLANCE
          </span>
          <h2 className="text-2xl font-bold tracking-tight text-text">
            Zero speculation. True landed costs.
          </h2>
        </div>

        <div className="my-auto py-12">
          <SplineHero />
        </div>

        <div className="text-xs font-mono text-muted relative z-10 border-t border-line/60 pt-4 flex justify-between">
          <span>SECURE END-TO-END TLS</span>
          <span>EST. 2026</span>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
