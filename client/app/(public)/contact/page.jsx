import Link from "next/link";

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="font-display text-4xl font-extrabold sm:text-5xl">Talk to us 💬</h1>
      <p className="mt-5 text-lg text-ink/75">
        Questions about an order, feedback, or just want to say the momo was
        great? We&apos;re around every day from 11 AM to 10 PM.
      </p>
      <div className="mt-8 space-y-3">
        <p className="rounded-2xl border border-ink/10 bg-paper px-5 py-4">
          📦 <b>Order help:</b> check{" "}
          <Link href="/orders" className="font-semibold text-flame hover:underline">My orders</Link>{" "}
          for live tracking, or reorder in one tap.
        </p>
        <p className="rounded-2xl border border-ink/10 bg-paper px-5 py-4">
          🕚 <b>Hours:</b> 11 AM – 10 PM, every day. Ordering pauses outside these hours.
        </p>
        <p className="rounded-2xl border border-ink/10 bg-paper px-5 py-4">
          📍 <b>Where:</b> Kolkata. Set your delivery spot on the map from your profile.
        </p>
      </div>
    </div>
  );
}
