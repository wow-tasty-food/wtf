"use client";

export default function Input({ label, error, className = "", ...props }) {
  return (
    <div className="w-full space-y-1">
      {label && <label className="block text-sm font-semibold text-ink">{label}</label>}
      <input {...props}
        className={`w-full rounded-xl border-2 bg-paper px-3.5 py-2.5 text-ink placeholder:text-ink/40 outline-none transition focus:border-flame ${error ? "border-red-500" : "border-ink/15"} ${className}`} />
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
