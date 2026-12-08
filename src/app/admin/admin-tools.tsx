"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action-result";
import { setClosureWeek, setFoundingCutoff, setMonthlyGoal, voidCheckIn } from "./actions";

const VOID_REASONS = ["Not at the gym (scanned from outside)", "Wrong person", "Duplicate / test", "Other"];

export interface CheckInRow {
  id: string;
  member_id: string;
  name: string;
  checked_in_at: string;
  day_key: string;
  counted: boolean;
  method: "qr" | "manual";
  manual_reason: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

const timeFmt = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

const weekFmt = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

/** Runs a server action and keeps its message for the row. */
function useAction() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult>(null);
  const run = (fn: () => Promise<ActionResult>) => start(async () => setResult(await fn()));
  const message = result && (
    <div className={`${result.ok ? "success" : "error"} small`}>{result.message}</div>
  );
  return { pending, run, message };
}

function CheckInItem({ c }: { c: CheckInRow }) {
  const { pending, run, message } = useAction();
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState(VOID_REASONS[0]);
  const [other, setOther] = useState("");
  const why = reason === "Other" ? other.trim() : reason;
  const voided = c.voided_at !== null;

  return (
    <li className="member-row">
      <div>
        <strong style={voided ? { textDecoration: "line-through" } : undefined}>{c.name}</strong>
        <span className="muted"> · {timeFmt.format(new Date(c.checked_in_at))}</span>
        {c.method === "manual" && <span className="badge">by staff</span>}
        {!c.counted && <span className="badge">extra scan</span>}
        {voided && <span className="badge">voided</span>}
        {voided && c.void_reason && <div className="muted small">Voided: {c.void_reason}</div>}
        {c.method === "manual" && c.manual_reason && !voided && (
          <div className="muted small">{c.manual_reason}</div>
        )}
        {message}
        {picking && (
          <div className="manual">
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Why void it">
              {VOID_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            {reason === "Other" && (
              <input
                value={other}
                maxLength={120}
                onChange={(e) => setOther(e.target.value)}
                placeholder="Reason"
                aria-label="Reason"
              />
            )}
            <button
              className="button button-danger small-button"
              disabled={pending || !why}
              onClick={() => {
                setPicking(false);
                run(() => voidCheckIn(c.id, why));
              }}
            >
              Confirm void
            </button>
            <button className="link-button small" onClick={() => setPicking(false)}>
              Cancel
            </button>
          </div>
        )}
      </div>
      {!voided && !picking && (
        <div className="row-actions">
          <button className="link-button small" disabled={pending} onClick={() => setPicking(true)}>
            Void
          </button>
        </div>
      )}
    </li>
  );
}

/** Recent check-ins, newest first, with a Void button. */
export function CheckInList({ rows }: { rows: CheckInRow[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => !needle || r.name.toLowerCase().includes(needle));
  return (
    <div className="card">
      <p className="eyebrow">Recent check-ins (last 3 days)</p>
      <p className="muted small" style={{ marginTop: 0 }}>
        Void a check-in that shouldn&apos;t count. Its XP is taken back, and the row stays with your reason.
      </p>
      {rows.length > 8 && (
        <input
          className="search"
          type="search"
          placeholder="Filter by name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Filter check-ins by name"
        />
      )}
      {shown.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {rows.length === 0 ? "No check-ins yet." : "No match."}
        </p>
      ) : (
        <ul className="list">
          {shown.map((c) => (
            <CheckInItem key={c.id} c={c} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** The gym's shared monthly visits goal shown on the TV. */
export function MonthlyGoalForm({ goal, monthCount }: { goal: number; monthCount: number }) {
  const { pending, run, message } = useAction();
  const [value, setValue] = useState(String(goal));
  return (
    <div className="card">
      <p className="eyebrow">Monthly visits goal</p>
      <p className="muted small" style={{ marginTop: 0 }}>
        {monthCount} visits so far this month{goal > 0 ? ` of ${goal}` : ""}. Everyone fills one bar on the TV. Set 0
        to hide the bar.
      </p>
      <form
        className="manual"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setMonthlyGoal(Number(value)));
        }}
      >
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={100000}
          step={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Monthly visits goal"
          style={{ maxWidth: 140 }}
        />
        <button className="button small-button" disabled={pending || value === String(goal)}>
          Save goal
        </button>
      </form>
      {message}
    </div>
  );
}

export interface ClosureRow {
  week_start: string;
  reason: string;
}

/** Admin: weeks the gym is closed, so they don't break anyone's streak. */
export function ClosureWeeks({ rows }: { rows: ClosureRow[] }) {
  const { pending, run, message } = useAction();
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  return (
    <div className="card">
      <p className="eyebrow">Closure weeks</p>
      <p className="muted small" style={{ marginTop: 0 }}>
        Mark a week the gym is closed (Holy Week, Christmas). It won&apos;t break anyone&apos;s streak. Pick any day
        in that week; it covers Monday to Sunday.
      </p>
      {rows.length > 0 && (
        <ul className="list">
          {rows.map((r) => (
            <li key={r.week_start} className="member-row">
              <div>
                <strong>Week of {weekFmt.format(new Date(`${r.week_start}T00:00:00Z`))}</strong>
                {r.reason && <span className="muted"> · {r.reason}</span>}
              </div>
              <div className="row-actions">
                <button
                  className="link-button small"
                  disabled={pending}
                  onClick={() => run(() => setClosureWeek(r.week_start, false, ""))}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        className="manual"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const res = await setClosureWeek(day, true, reason);
            if (res?.ok) {
              setDay("");
              setReason("");
            }
            return res;
          });
        }}
      >
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="A day in the closed week" />
        <input
          value={reason}
          maxLength={80}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason (e.g. Holy Week)"
          aria-label="Reason"
        />
        <button className="button small-button" disabled={pending || !day}>
          Mark closed
        </button>
      </form>
      {message}
    </div>
  );
}

const dayFmt = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** Admin: when founding sign-ups close, and how many founders there are. */
export function FoundingCutoff({
  lastDay,
  open,
  founders,
}: {
  lastDay: string | null;
  open: boolean;
  founders: number;
}) {
  const { pending, run, message } = useAction();
  const [value, setValue] = useState(lastDay ?? "");
  return (
    <div className="card">
      <p className="eyebrow">Founding members</p>
      <p className="muted small" style={{ marginTop: 0 }}>
        <b>{founders}</b> founding {founders === 1 ? "member" : "members"}.{" "}
        {lastDay
          ? open
            ? `Everyone who signs up until ${dayFmt.format(new Date(`${lastDay}T00:00:00Z`))} gets the badge.`
            : `Closed after ${dayFmt.format(new Date(`${lastDay}T00:00:00Z`))}.`
          : "Closed."}{" "}
        The badge is permanent: moving this date never takes it away. To close it now, pick yesterday.
      </p>
      <form
        className="manual"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => setFoundingCutoff(value));
        }}
      >
        <input
          type="date"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Last day for founding sign-ups"
          style={{ maxWidth: 180 }}
        />
        <button className="button small-button" disabled={pending || !value || value === lastDay}>
          Save last day
        </button>
      </form>
      {message}
    </div>
  );
}
