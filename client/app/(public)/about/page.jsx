import ShopHoursText from "@/components/layout/ShopHoursText";

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="font-display text-4xl font-extrabold sm:text-5xl">
        WTF? <span className="text-flame">Wow Tasty Food.</span>
      </h1>
      <p className="mt-6 text-lg leading-relaxed text-ink/75">
        We started WTF with one simple idea: the food Kolkata loves — flaky egg
        rolls, juicy momo, wok-fired noodles, cold coffee on a hot afternoon —
        should never cost a fortune. So every item on our menu is ₹100 or less,
        made fresh, and delivered hot.
      </p>
      <div className="mt-10 grid gap-4 sm:grid-cols-3">
        {[
          ["🥟", "Made fresh", "Steamed, fried and wok-tossed to order."],
          ["💸", "Honest prices", "19 items, all ₹100 or less. Free delivery within 1.5 km, cash on delivery."],
          ["🕚", "Open daily", null],
        ].map(([emoji, title, text]) => (
          <div key={title} className="rounded-3xl border border-ink/10 bg-paper p-5">
            <p className="text-4xl" aria-hidden>{emoji}</p>
            <h2 className="mt-3 font-display text-lg font-bold">{title}</h2>
            <p className="mt-1 text-ink/65">{text ?? <><ShopHoursText />, every single day.</>}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
