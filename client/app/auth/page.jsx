"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import ErrorText from "@/components/ui/ErrorText";
import GoogleButton from "@/components/auth/GoogleButton";

export default function AuthPage() {
  const router = useRouter();
  const { login, signup, verifyOTP } = useAuth();
  const [mode, setMode] = useState("login");
  const [step, setStep] = useState("form");
  const [form, setForm] = useState({
    email: "",
    firstName: "",
    lastName: "",
    whatsappNumber: "",
    ageVerified: false,
  });
  const [otp, setOtp] = useState("");
  const [purpose, setPurpose] = useState("login");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const handleChange = (e) => {
    const { name, value, checked, type } = e.target;
    setForm((prev) => ({ ...prev, [name]: type === "checkbox" ? checked : value }));
  };

  const afterLogin = (customer) => {
    router.push(customer.isOwner ? "/owner" : customer.profileComplete ? "/menu" : "/profile");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");
    try {
      if (mode === "signup") {
        if (!form.ageVerified) throw new Error("Please confirm that you are 18 or older.");
        await signup(form);
        setPurpose("signup");
      } else {
        await login(form.email);
        setPurpose("login");
      }
      setStep("otp");
      setMessage("Check your email for the 6-digit OTP.");
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const customer = await verifyOTP(form.email, otp, purpose);
      afterLogin(customer);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute -left-24 top-0 h-80 w-80 rounded-full bg-flame/15 blur-3xl" aria-hidden />
      <div className="relative mx-auto flex min-h-[75dvh] max-w-md flex-col justify-center px-4 py-12">
        <div className="rounded-[2rem] border border-ink/10 bg-paper p-6 shadow-[0_24px_50px_-24px_rgba(23,19,16,0.45)] sm:p-8">
          <p className="text-center text-5xl" aria-hidden>🥟</p>
          <h1 className="mt-3 text-center font-display text-3xl font-extrabold">
            Welcome to <span className="text-flame">WTF</span>
          </h1>
          <p className="mt-1.5 text-center text-ink/60">
            {step === "otp" ? "Enter the OTP from your email" : "Login or create your account"}
          </p>

          <div className="mt-5 space-y-3">
            <ErrorText>{error}</ErrorText>
            {error.includes("No account found") && mode === "login" && (
              <button type="button" onClick={() => { setMode("signup"); setError(""); }} className="w-full rounded-xl bg-flame/10 px-4 py-2.5 text-sm font-bold text-flame hover:bg-flame/15">
                Create an account with this email →
              </button>
            )}
            {error.includes("already registered") && mode === "signup" && (
              <button type="button" onClick={() => { setMode("login"); setError(""); }} className="w-full rounded-xl bg-flame/10 px-4 py-2.5 text-sm font-bold text-flame hover:bg-flame/15">
                Sign in with this email →
              </button>
            )}
            {message && (
              <p className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
                {message}
              </p>
            )}
          </div>

          {step === "form" ? (
            <>
              <div className="mt-6 grid grid-cols-2 gap-1 rounded-full bg-ink/5 p-1" role="tablist" aria-label="Login or signup">
                {["login", "signup"].map((m) => (
                  <button
                    key={m}
                    role="tab"
                    aria-selected={mode === m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`rounded-full py-2.5 font-bold capitalize transition ${
                      mode === m ? "bg-ink text-cream shadow" : "text-ink/60 hover:text-ink"
                    }`}
                  >
                    {m === "login" ? "Login" : "Sign up"}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                {mode === "signup" && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <Input label="First name" name="firstName" placeholder="Amit" value={form.firstName} onChange={handleChange} required />
                      <Input label="Last name" name="lastName" placeholder="Kumar" value={form.lastName} onChange={handleChange} required />
                    </div>
                    <Input
                      label="WhatsApp number"
                      name="whatsappNumber"
                      placeholder="+91 98765 43210"
                      value={form.whatsappNumber}
                      onChange={handleChange}
                      required
                    />
                    <label className="flex items-start gap-2.5 text-sm font-medium">
                      <input
                        type="checkbox"
                        name="ageVerified"
                        checked={form.ageVerified}
                        onChange={handleChange}
                        required
                        className="mt-0.5 h-4 w-4 accent-[#f04e12]"
                      />
                      I confirm that I am 18 years or older.
                    </label>
                  </>
                )}
                <Input
                  label="Email address"
                  type="email"
                  name="email"
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={handleChange}
                  required
                />
                <Button type="submit" loading={loading} className="w-full py-3.5 text-base">
                  {mode === "signup" ? "Create account & send OTP" : "Send me an OTP"}
                </Button>
              </form>

              <div className="mt-5">
                <GoogleButton onSuccess={afterLogin} onError={setError} />
              </div>
            </>
          ) : (
            <form onSubmit={handleVerify} className="mt-6 space-y-4">
              <Input
                label={`OTP sent to ${form.email}`}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="••••••"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                required
                className="text-center font-display text-2xl font-extrabold tracking-[0.5em]"
              />
              <Button type="submit" loading={loading} className="w-full py-3.5 text-base">
                Verify &amp; dig in 🍽️
              </Button>
              <button
                type="button"
                onClick={() => {
                  setStep("form");
                  setOtp("");
                  setMessage("");
                  setError("");
                }}
                className="w-full text-sm font-semibold text-ink/55 hover:text-flame"
              >
                ← Use a different email
              </button>
            </form>
          )}
        </div>
        <p className="mt-4 text-center text-sm text-ink/50">
          Big flavour, small prices — everything ₹100 or less.
        </p>
      </div>
    </div>
  );
}
