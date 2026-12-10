"use client";

import { createClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TvDashboardResponse } from "@/app/api/tv/dashboard/route";
import type { TvLiveResponse } from "@/app/api/tv/live/route";
import { initials, photoIdOrNull, photoUrl } from "@/lib/photo";
import styles from "./tv.module.css";

const STORE_KEY = "gg.tv.dashboard.v1";
/** Safety net: refresh even if a live event was missed. */
const POLL_LIVE_MS = 5 * 60 * 1000;
/** Without the live channel, refresh more often. */
const POLL_OFFLINE_MS = 60 * 1000;
/** After a check-in, refresh streaks and the month total once things settle. */
const AFTER_CHECK_IN_MS = 15 * 1000;
/** Realtime asks for the token often; reuse it for this long (tokens last 1 h). */
const TOKEN_REUSE_MS = 20 * 60 * 1000;

interface Welcome {
  id: number;
  name: string | null;
  founding: boolean;
  photo: string | null;
}

/** A member's photo on the TV, or their initials when they have none. */
function Face({ photo, name, className }: { photo: string | null; name: string; className: string }) {
  const [broken, setBroken] = useState(false);
  if (!photo || broken) {
    return (
      <span className={`${className} ${styles.faceInitials}`} aria-hidden>
        {initials(name)}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- private per-member image, already tiny
  return <img className={className} src={photoUrl(photo)} alt="" onError={() => setBroken(true)} />;
}

interface BoardRow {
  name: string;
  founding: boolean;
  photo: string | null;
  score: string;
  /** Small line under the name, e.g. "1,250 XP". */
  sub?: string | null;
}

/** A top 5 list: photo, name, founding star, and the number on the right. */
function Leaderboard({ title, rows, empty }: { title: string; rows: BoardRow[]; empty: string }) {
  return (
    <div className={`${styles.panel} ${styles.board}`}>
      <p className={styles.label}>{title}</p>
      {rows.length > 0 ? (
        <ol className={styles.streaks}>
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`}>
              <span className={styles.streakName}>
                <Face photo={r.photo ?? null} name={r.name} className={styles.streakFace} />
                <span className={styles.boardWho}>
                  <span className={styles.boardName}>
                    {r.name}
                    {r.founding && (
                      <span className={styles.foundingStar} title="Founding member" aria-label="Founding member">
                        {" "}★
                      </span>
                    )}
                  </span>
                  {r.sub && <span className={styles.boardSub}>{r.sub}</span>}
                </span>
              </span>
              <span className={styles.streakWeeks}>{r.score}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className={styles.small}>{empty}</p>
      )}
    </div>
  );
}

function loadCached(): TvDashboardResponse | null {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "null");
  } catch {
    return null;
  }
}

async function fetchLive(): Promise<TvLiveResponse | null> {
  try {
    const res = await fetch("/api/tv/live", { cache: "no-store" });
    return res.ok ? ((await res.json()) as TvLiveResponse) : null;
  } catch {
    return null;
  }
}

/**
 * The TV's live side panel: welcome banner, today's count, the monthly goal
 * and two top 5 lists side by side (visitors this week, streaks). A scan
 * reaches the TV through a private Realtime channel within a second or two; if that channel is down, the panel refreshes every
 * minute instead, and it keeps showing the last numbers when offline.
 */
export function TvDashboard({ clock }: { clock: React.ReactNode }) {
  const [dash, setDash] = useState<TvDashboardResponse | null>(null);
  const [today, setToday] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const [queue, setQueue] = useState<Welcome[]>([]);
  const nextId = useRef(1);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/tv/dashboard", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as TvDashboardResponse;
      localStorage.setItem(STORE_KEY, JSON.stringify(body));
      setDash(body);
      setToday(body.todayCount);
    } catch {
      // Offline: keep showing the last numbers.
    }
  }, []);

  const refreshSoon = useCallback(
    (ms: number) => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => void refresh(), ms);
    },
    [refresh],
  );

  // First paint from the last numbers, then fetch.
  useEffect(() => {
    const cached = loadCached();
    const first = setTimeout(() => {
      if (cached) {
        setDash(cached);
        setToday(cached.todayCount);
      }
      void refresh();
    }, 0);
    return () => clearTimeout(first);
  }, [refresh]);

  // Polling: slow while the live channel works, faster when it doesn't.
  useEffect(() => {
    const id = setInterval(() => void refresh(), live ? POLL_LIVE_MS : POLL_OFFLINE_MS);
    return () => clearInterval(id);
  }, [live, refresh]);

  // The live channel.
  useEffect(() => {
    let stopped = false;
    let cleanup = () => {};

    (async () => {
      const first = await fetchLive();
      if (!first || stopped) return;
      let token = first.accessToken;
      let tokenAt = Date.now();
      const client = createClient(first.url, first.anonKey, {
        accessToken: async () => {
          if (Date.now() - tokenAt > TOKEN_REUSE_MS) {
            const next = await fetchLive();
            if (next) {
              token = next.accessToken;
              tokenAt = Date.now();
            }
          }
          return token;
        },
      });
      const channel = client
        .channel(first.topic, { config: { private: true } })
        .on("broadcast", { event: "check_in" }, ({ payload }) => {
          const p = (payload ?? {}) as {
            name?: string | null;
            founding?: boolean;
            photo?: string | null;
            today_count?: number;
          };
          if (typeof p.today_count === "number") setToday(p.today_count);
          const name = typeof p.name === "string" && p.name.trim() ? p.name.trim() : null;
          const founding = name !== null && p.founding === true;
          const photo = name !== null ? photoIdOrNull(p.photo) : null;
          // Start loading the photo now so it is there when the banner shows.
          if (photo) new Image().src = photoUrl(photo);
          setQueue((q) => [...q, { id: nextId.current++, name, founding, photo }].slice(-10));
          refreshSoon(AFTER_CHECK_IN_MS);
        })
        .on("broadcast", { event: "refresh" }, ({ payload }) => {
          const p = (payload ?? {}) as { today_count?: number };
          if (typeof p.today_count === "number") setToday(p.today_count);
          refreshSoon(1000);
        })
        .subscribe((status) => {
          if (stopped) return;
          setLive(status === "SUBSCRIBED");
          // Catch up on anything missed while the channel was down.
          if (status === "SUBSCRIBED") refreshSoon(500);
        });
      cleanup = () => {
        void client.removeChannel(channel);
      };
      if (stopped) cleanup();
    })();

    return () => {
      stopped = true;
      cleanup();
    };
  }, [refreshSoon]);

  // Show each welcome for a few seconds; faster when people queue up.
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const ms = queue.length > 2 ? 2500 : current.name ? 6000 : 3500;
    const id = setTimeout(() => setQueue((q) => q.slice(1)), ms);
    return () => clearTimeout(id);
  }, [current, queue.length]);

  const goal = dash?.monthlyGoal ?? 0;

  return (
    <section className={styles.side}>
      <div className={styles.topLine}>
        {clock}
        {live && <span className={styles.liveDot}>LIVE</span>}
      </div>

      <div className={`${styles.banner} ${current ? styles.bannerOn : ""}`} aria-live="polite">
        {current ? (
          current.name ? (
            <span className={styles.welcome}>
              {current.photo && <Face key={current.id} photo={current.photo} name={current.name} className={styles.bannerFace} />}
              <span>
                Welcome, <b>{current.name}</b>! 💪
                {current.founding && <span className={styles.foundingTag}>★ Founding member</span>}
              </span>
            </span>
          ) : (
            <>Checked in! ✓</>
          )
        ) : (
          <span className={styles.bannerIdle}>Scan the code to check in</span>
        )}
      </div>

      <div className={`${styles.panel} ${styles.todayPanel}`}>
        <p className={styles.big}>{today ?? "–"}</p>
        <p className={styles.todayLabel}>{today === 1 ? "check-in" : "check-ins"} today</p>
      </div>

      <div className={styles.panel}>
        <p className={styles.label}>Monthly visits goal</p>
        {goal > 0 ? (
          <>
            <p className={styles.goalText}>
              <b>{dash?.monthCount ?? 0}</b> of {goal} visits{dash?.goalMet ? " 🎉 Goal reached!" : ""}
            </p>
            <div className={styles.goalBar}>
              <div style={{ width: `${dash?.goalPercent ?? 0}%` }} />
            </div>
          </>
        ) : (
          <p className={styles.goalText}>
            <b>{dash?.monthCount ?? 0}</b> visits this month
          </p>
        )}
      </div>

      <div className={styles.boards}>
        <Leaderboard
          title="Top visitors this week"
          rows={(dash?.topVisitors ?? []).map((v) => ({
            ...v,
            score: `✅ ${v.visits}`,
            sub: typeof v.xp === "number" ? `${v.xp.toLocaleString("en-PH")} XP` : null,
          }))}
          empty="Check in this week to get on this list."
        />
        <Leaderboard
          title="Top streaks (weeks)"
          rows={(dash?.topStreaks ?? []).map((s) => ({ ...s, score: `🔥 ${s.weeks}` }))}
          empty="Hit your weekly target to get on this list."
        />
      </div>
      {dash && dash.topStreaks.length === 0 && (dash.topVisitors ?? []).length === 0 && (
        <p className={styles.small}>Want your name here? Turn on “Show me on the TV” in your profile.</p>
      )}
    </section>
  );
}
