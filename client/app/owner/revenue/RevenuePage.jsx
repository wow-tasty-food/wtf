"use client";

import { useEffect, useRef, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { formatINR } from "@/lib/format";
import OwnerShell from "@/components/owner/OwnerShell";
import { useMounted } from "@/lib/useMounted";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";

/**
 * Revenue: filter + calendar + a 4-column table, nothing else
 * (Amit, 2026-12-26). Date | Sell | Expenses | Revenue, where
 * Revenue = Sell - Expenses; Sell uses the same daily-income rule
 * as the History calendar (server-side). Total row at the bottom
 * for the selected range.
 */
const PRESETS = [
  { key: "today", label: "Today" },
  { key: "7", label: "Last 7 days" },
  { key: "14", label: "Last 14 days" },
  { key: "30", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "custom", label: "Custom" },
];
const MAX_DAYS = 366;

const istTodayKey = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
const keyToUTC = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const utcToKey = (t) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};
const addDaysKey = (key, delta) => utcToKey(keyToUTC(key) + delta * 86400e3);
const dayCount = (from, to) => Math.round((keyToUTC(to) - keyToUTC(from)) / 86400e3) + 1;
const presetRange = (preset, today) => {
  if (preset === "today") return { from: today, to: today };
  if (preset === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  const days = Number(preset) || 7;
  return { from: addDaysKey(today, -(days - 1)), to: today };
};
const shiftMonth = (month, delta) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthLabel = (month) => {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, 1)));
};
const dateLabel = (key) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short",
  }).format(new Date(`${key}T12:00:00+05:30`));
const fullDateLabel = (key) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
  }).format(new Date(`${key}T12:00:00+05:30`));
// formatINR puts the minus after ₹; revenue needs "-₹4,796" to read clear.
const money = (n) => (n < 0 ? `-${formatINR(-n)}` : formatINR(n));

export default function RevenuePage() {
  const mounted = useMounted();
  const today = mounted ? istTodayKey() : null;
  const [preset, setPreset] = useState("7");
  const [custom, setCustom] = useState(null); // { from, to }
  const range = today
    ? preset === "custom" && custom
      ? custom
      : presetRange(preset === "custom" ? "7" : preset, today)
    : null;
  const rangeDays = range ? dayCount(range.from, range.to) : 0;
  const rangeError = !range
    ? ""
    : rangeDays < 1
      ? "From date must be on or before To date."
      : rangeDays > MAX_DAYS
        ? `Range too large — pick at most ${MAX_DAYS} days.`
        : "";

  const [data, setData] = useState(null); // { days, totals }
  const [loadedRange, setLoadedRange] = useState(""); // "from|to" of data
  const [error, setError] = useState("");
  const [selectedDate, setSelectedDate] = useState(null);
  const scrollTargetRef = useRef(null);
  const requestRef = useRef(0);
  const loading = !!range && !rangeError && loadedRange !== `${range.from}|${range.to}`;

  // Calendar month is independent of the filter range.
  const [monthOverride, setMonth] = useState(null);
  const month = monthOverride || (today ? today.slice(0, 7) : null);
  const [calendar, setCalendar] = useState({ days: [], totals: null });
  const calendarReqRef = useRef(0);

  useEffect(() => {
    if (!range || rangeError) return undefined;
    const req = ++requestRef.current;
    const rangeKey = `${range.from}|${range.to}`;
    ownerAPI.getRevenue(range.from, range.to)
      .then(({ data: res }) => {
        if (requestRef.current !== req) return;
        setData(res);
        setLoadedRange(rangeKey);
        setError("");
      })
      .catch((err) => {
        if (requestRef.current !== req) return;
        setLoadedRange(rangeKey);
        setError(err.message || "Could not load revenue.");
      });
    return undefined;
    // rangeError is derived from range; from/to are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range?.from, range?.to]);

  useEffect(() => {
    if (!month) return undefined;
    const req = ++calendarReqRef.current;
    const [y, m] = month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    ownerAPI.getRevenue(`${month}-01`, `${month}-${String(lastDay).padStart(2, "0")}`)
      .then(({ data: res }) => {
        if (calendarReqRef.current === req) setCalendar(res);
      })
      .catch(() => {
        if (calendarReqRef.current === req) setCalendar({ days: [], totals: null });
      });
    return undefined;
  }, [month]);

  // After a calendar tap that changed the range, scroll to the row
  // once its data has landed.
  useEffect(() => {
    const target = scrollTargetRef.current;
    if (!target || !data?.days?.some((d) => d.date === target)) return;
    document.getElementById(`revenue-row-${target}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    scrollTargetRef.current = null;
  }, [data]);

  if (!mounted || !today || !range || !month) {
    return (
      <OwnerShell title="Revenue 📈" subtitle="Sell minus expenses, day by day.">
        <Spinner label="Loading revenue…" />
      </OwnerShell>
    );
  }

  const pickPreset = (key) => {
    if (key === "custom" && !custom) setCustom(range);
    setPreset(key);
  };
  const pickCalendarDate = (key) => {
    setSelectedDate(key);
    if (key < range.from || key > range.to) {
      // Row isn't in the table yet: switch to that single day, the
      // effect above scrolls once its data lands.
      scrollTargetRef.current = key;
      setCustom({ from: key, to: key });
      setPreset("custom");
    } else {
      document.getElementById(`revenue-row-${key}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const revenueByDate = Object.fromEntries((calendar.days || []).map((d) => [d.date, d]));
  const maxRevenue = Math.max(1, ...(calendar.days || []).map((d) => d.revenue || 0));
  const [calYear, calMonth] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(calYear, calMonth - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(calYear, calMonth, 0)).getUTCDate();
  const totals = data?.totals || { sell: 0, expenses: 0, revenue: 0 };

  return (
    <OwnerShell title="Revenue 📈" subtitle="Sell minus expenses, day by day.">
      {/* Filter */}
      <div className="mt-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Revenue range">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={preset === p.key}
            onClick={() => pickPreset(p.key)}
            className={`shrink-0 rounded-full px-4 py-2 font-semibold transition ${
              preset === p.key
                ? "bg-flame text-white shadow-[0_8px_18px_-8px_rgba(240,78,18,0.9)]"
                : "border-2 border-ink/15 bg-paper text-ink/75 hover:border-flame hover:text-ink"
            }`}
          >
            {p.label}
          </button>
        ))}
        {preset === "custom" && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm font-semibold text-ink/70">
              From
              <input
                type="date"
                value={range.from}
                max={range.to}
                onChange={(e) => e.target.value && setCustom({ from: e.target.value, to: range.to })}
                className="rounded-xl border-2 border-ink/15 bg-paper px-2.5 py-1.5 font-semibold text-ink"
              />
            </label>
            <label className="flex items-center gap-1.5 text-sm font-semibold text-ink/70">
              To
              <input
                type="date"
                value={range.to}
                min={range.from}
                onChange={(e) => e.target.value && setCustom({ from: range.from, to: e.target.value })}
                className="rounded-xl border-2 border-ink/15 bg-paper px-2.5 py-1.5 font-semibold text-ink"
              />
            </label>
          </div>
        )}
      </div>
      <div className="mt-2"><ErrorText>{rangeError || error}</ErrorText></div>

      {/* Calendar */}
      <section
        aria-label="Daily revenue calendar"
        className="mt-4 rounded-3xl border border-ink/10 bg-paper p-4 shadow-sm sm:p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}
            className="rounded-full border-2 border-ink/15 px-3 py-1 font-extrabold hover:border-flame">‹</button>
          <h2 className="text-center font-display text-lg font-extrabold">
            {monthLabel(month)}
            <span className="block text-sm font-bold text-ink/55">
              Revenue {money(calendar.totals?.revenue || 0)}
            </span>
          </h2>
          <button type="button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}
            className="rounded-full border-2 border-ink/15 px-3 py-1 font-extrabold hover:border-flame">›</button>
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-extrabold uppercase tracking-wide text-ink/45">
          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d}>{d}</span>)}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: firstWeekday }).map((_, i) => <span key={`blank-${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
            const key = `${month}-${String(day).padStart(2, "0")}`;
            const info = revenueByDate[key];
            const revenue = info?.revenue || 0;
            const heat = revenue > 0 ? 0.12 + 0.55 * (revenue / maxRevenue) : 0;
            const selected = selectedDate === key;
            return (
              <button key={key} type="button" onClick={() => pickCalendarDate(key)}
                aria-pressed={selected}
                aria-label={`${key} revenue ${money(revenue)}`}
                className={`min-h-14 rounded-2xl px-1 py-1.5 text-center transition ${
                  selected ? "bg-flame text-white" : "hover:outline hover:outline-2 hover:outline-flame"
                } ${key === today && !selected ? "outline outline-2 outline-ink/40" : ""}`}
                style={selected ? undefined : { backgroundColor: `rgba(240,78,18,${heat})` }}>
                <span className="block font-display text-sm font-extrabold">{day}</span>
                {info && revenue !== 0 && (
                  <span className={`block truncate text-[11px] font-bold ${
                    selected ? "text-white" : revenue < 0 ? "text-red-600" : "text-ink/70"
                  }`}>
                    {money(revenue)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-center text-sm text-ink/55">
          Tap a date to jump to its row in the table.
        </p>
      </section>

      {/* Table: Date | Sell | Expenses | Revenue */}
      <section
        aria-label="Daily revenue table"
        className="mt-5 overflow-hidden rounded-3xl border border-ink/10 bg-paper shadow-sm"
      >
        <p className="px-4 pt-4 text-sm font-semibold text-ink/55 sm:px-5">
          {fullDateLabel(range.from)} – {fullDateLabel(range.to)}
          {rangeDays > 0 ? ` · ${rangeDays} ${rangeDays === 1 ? "day" : "days"}` : ""}
        </p>
        {loading && !data ? (
          <Spinner label="Loading revenue…" />
        ) : (
          <table className="mt-2 w-full text-sm sm:text-base">
            <thead>
              <tr className="border-b border-ink/10 text-left text-xs font-extrabold uppercase tracking-wide text-ink/50">
                <th scope="col" className="px-3 py-2.5 sm:px-5">Date</th>
                <th scope="col" className="px-2 py-2.5 text-right sm:px-4">Sell</th>
                <th scope="col" className="px-2 py-2.5 text-right sm:px-4">Expenses</th>
                <th scope="col" className="px-3 py-2.5 text-right sm:px-5">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {(data?.days || []).map((d) => (
                <tr
                  key={d.date}
                  id={`revenue-row-${d.date}`}
                  className={`border-b border-ink/5 tabular-nums ${
                    selectedDate === d.date ? "bg-flame/10" : ""
                  } ${d.date === today ? "font-bold" : ""}`}
                >
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold sm:px-5">
                    {dateLabel(d.date)}
                  </td>
                  <td className="px-2 py-2.5 text-right sm:px-4">{money(d.sell)}</td>
                  <td className="px-2 py-2.5 text-right text-ink/70 sm:px-4">
                    {d.expenses > 0 ? `-${formatINR(d.expenses)}` : formatINR(0)}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-bold sm:px-5 ${
                    d.revenue < 0 ? "text-red-600" : ""
                  }`}>
                    {money(d.revenue)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-ink font-display font-extrabold text-cream tabular-nums">
                <td className="px-3 py-3 sm:px-5">Total</td>
                <td className="px-2 py-3 text-right sm:px-4">{money(totals.sell)}</td>
                <td className="px-2 py-3 text-right sm:px-4">
                  {totals.expenses > 0 ? `-${formatINR(totals.expenses)}` : formatINR(0)}
                </td>
                <td className={`px-3 py-3 text-right sm:px-5 ${
                  totals.revenue < 0 ? "text-red-300" : "text-amber-glow"
                }`}>
                  {money(totals.revenue)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>
    </OwnerShell>
  );
}
