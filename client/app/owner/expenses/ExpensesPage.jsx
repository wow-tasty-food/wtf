"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { formatINR } from "@/lib/format";
import OwnerShell from "@/components/owner/OwnerShell";
import { useMounted } from "@/lib/useMounted";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

/**
 * Expenses: item + rate + optional note, nothing else (Amit,
 * 2026-12-26). Adding records today's spending (IST, set by the
 * server). No history list — the calendar below shows daily totals,
 * and clicking a date shows only that date's expenses.
 */
const istTodayKey = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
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
const dayLabel = (dateKey) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", year: "numeric",
  }).format(new Date(`${dateKey}T12:00:00+05:30`));

export default function ExpensesPage() {
  const mounted = useMounted();
  const [item, setItem] = useState("");
  const [rate, setRate] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState("");
  // Reading "today" during prerender bails out of static rendering
  // (cacheComponents), so derive the current month only after mount.
  const [monthOverride, setMonth] = useState(null);
  const month = monthOverride || (mounted ? istTodayKey().slice(0, 7) : null);
  const [calendar, setCalendar] = useState({ days: [], monthTotal: 0 });
  const [selectedDate, setSelectedDate] = useState(null);
  const [dayExpenses, setDayExpenses] = useState(null); // { expenses, total }
  const [dayLoading, setDayLoading] = useState(false);
  const calendarReqRef = useRef(0);
  const dayReqRef = useRef(0);

  const loadCalendar = useCallback(async (forMonth) => {
    const req = ++calendarReqRef.current;
    try {
      const { data } = await ownerAPI.getExpenseCalendar(forMonth);
      if (calendarReqRef.current === req) setCalendar(data);
    } catch {
      if (calendarReqRef.current === req) setCalendar({ days: [], monthTotal: 0 });
    }
  }, []);

  const loadDay = useCallback(async (date) => {
    const req = ++dayReqRef.current;
    setDayLoading(true);
    try {
      const { data } = await ownerAPI.getExpenses(date);
      if (dayReqRef.current === req) setDayExpenses(data);
    } catch (err) {
      if (dayReqRef.current === req) {
        setDayExpenses(null);
        setError(err.message || "Could not load that day's expenses.");
      }
    } finally {
      if (dayReqRef.current === req) setDayLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!month) return undefined;
    let live = true;
    ownerAPI.getExpenseCalendar(month)
      .then(({ data }) => { if (live) setCalendar(data); })
      .catch(() => { if (live) setCalendar({ days: [], monthTotal: 0 }); });
    return () => { live = false; };
  }, [month]);

  const pickDate = (key) => {
    if (selectedDate === key) {
      setSelectedDate(null);
      setDayExpenses(null);
      return;
    }
    setSelectedDate(key);
    setDayExpenses(null);
    loadDay(key);
  };

  const addExpense = async (e) => {
    e.preventDefault();
    const amount = Number(rate);
    if (!item.trim()) return setError("Write what you bought — e.g. 5 kg chicken.");
    if (!Number.isFinite(amount) || amount <= 0) {
      return setError("Rate must be more than ₹0.");
    }
    setSaving(true);
    setError("");
    setAdded("");
    try {
      const { data } = await ownerAPI.createExpense({
        item: item.trim(),
        rate: amount,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      const today = data.expense?.date || istTodayKey();
      setItem("");
      setRate("");
      setNote("");
      setAdded(`Added ${formatINR(amount)} for today.`);
      // Show today's updated calendar total; refresh the open day list
      // when today is the selected date.
      setMonth(today.slice(0, 7));
      loadCalendar(today.slice(0, 7));
      if (selectedDate === today) loadDay(today);
      else if (selectedDate) {
        setSelectedDate(null);
        setDayExpenses(null);
      }
    } catch (err) {
      setError(err.message || "Could not add the expense.");
    } finally {
      setSaving(false);
    }
  };

  if (!mounted || !month) {
    return (
      <OwnerShell title="Expenses 💸" subtitle="Item, rate, note — that's it.">
        <Spinner label="Loading expenses…" />
      </OwnerShell>
    );
  }

  const totalByDate = Object.fromEntries((calendar.days || []).map((d) => [d.date, d]));
  const maxTotal = Math.max(1, ...(calendar.days || []).map((d) => d.total || 0));
  const [calYear, calMonth] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(calYear, calMonth - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(calYear, calMonth, 0)).getUTCDate();
  const todayKey = istTodayKey();

  return (
    <OwnerShell
      title="Expenses 💸"
      subtitle="What you spent today — item, rate, and a note if you want."
    >
      <form
        onSubmit={addExpense}
        className="mt-5 rounded-3xl border border-ink/10 bg-paper p-4 shadow-sm sm:p-5"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Item"
            value={item}
            onChange={(e) => setItem(e.target.value)}
            placeholder="e.g. 5 kg chicken"
            maxLength={80}
            required
          />
          <Input
            label="Rate (₹)"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="any"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            placeholder="e.g. 900"
            required
          />
        </div>
        <div className="mt-3">
          <Input
            label="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything to remember?"
            maxLength={300}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="submit" loading={saving}>Add expense</Button>
          {added && <p className="text-sm font-semibold text-leaf" role="status">{added}</p>}
        </div>
        <div className="mt-3"><ErrorText>{error}</ErrorText></div>
      </form>

      <section
        aria-label="Daily expenses calendar"
        className="mt-5 rounded-3xl border border-ink/10 bg-paper p-4 shadow-sm sm:p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}
            className="rounded-full border-2 border-ink/15 px-3 py-1 font-extrabold hover:border-flame">‹</button>
          <h2 className="text-center font-display text-lg font-extrabold">
            {monthLabel(month)}
            <span className="block text-sm font-bold text-ink/55">
              Spent {formatINR(calendar.monthTotal || 0)}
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
            const info = totalByDate[key];
            const heat = info ? 0.12 + 0.55 * (info.total / maxTotal) : 0;
            const selected = selectedDate === key;
            return (
              <button key={key} type="button" onClick={() => pickDate(key)}
                aria-pressed={selected}
                aria-label={`${key}${info ? ` spent ${formatINR(info.total)}` : ""}`}
                className={`min-h-14 rounded-2xl px-1 py-1.5 text-center transition ${
                  selected ? "bg-flame text-white" : "hover:outline hover:outline-2 hover:outline-flame"
                } ${key === todayKey && !selected ? "outline outline-2 outline-ink/40" : ""}`}
                style={selected ? undefined : { backgroundColor: `rgba(240,78,18,${heat})` }}>
                <span className="block font-display text-sm font-extrabold">{day}</span>
                {info && (
                  <span className={`block truncate text-[11px] font-bold ${selected ? "text-white" : "text-ink/70"}`}>
                    {formatINR(info.total)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {!selectedDate && (
          <p className="mt-3 text-center text-sm text-ink/55">
            Tap a date to see that day&apos;s expenses.
          </p>
        )}
      </section>

      {selectedDate && (
        <section
          aria-label={`Expenses on ${selectedDate}`}
          className="mt-5 rounded-3xl border border-ink/10 bg-paper p-4 shadow-sm sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold">{dayLabel(selectedDate)}</h2>
            {dayExpenses && (
              <p className="font-display text-lg font-extrabold">
                Total {formatINR(dayExpenses.total || 0)}
              </p>
            )}
          </div>
          {dayLoading ? (
            <Spinner label="Loading that day…" />
          ) : !dayExpenses || dayExpenses.expenses.length === 0 ? (
            <p className="mt-3 text-ink/60">No expenses on this date.</p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/8">
              {dayExpenses.expenses.map((e) => (
                <li key={e._id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="font-semibold">{e.item}</p>
                    {e.note && <p className="text-sm text-ink/60">{e.note}</p>}
                  </div>
                  <span className="shrink-0 font-bold">{formatINR(e.rate)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </OwnerShell>
  );
}
