import { LOGO_DATA_URL } from "@/lib/brand-logo";
import { GYM_FB_HANDLE } from "@/lib/config";
import { XP_PER_LEVEL } from "@/lib/rules";

/** Portrait 4:5: fits Facebook, Instagram and Messenger without cropping. */
export const SHARE_CARD_SIZE = { width: 1080, height: 1350 } as const;

export interface ShareCardData {
  gymName: string | null;
  /** Nickname or first name; null when the member hides it. */
  name: string | null;
  /** Their profile photo as a JPEG data URL; null when none or the name is hidden. */
  photo: string | null;
  level: number;
  xp: number;
  xpIntoLevel: number;
  streak: number;
  weekDone: number;
  weekTarget: number;
  founding: boolean;
  /** e.g. "Dec 8, 2026" (Manila). */
  dateLabel: string;
}

const C = {
  bg: "#0f1115",
  surface: "#181b22",
  surface2: "#20242d",
  border: "#2c313c",
  text: "#f3f4f6",
  muted: "#9aa3b2",
  accent: "#f5b83d",
  ink: "#1a1405",
};

function Star({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path
        fill={color}
        d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"
      />
    </svg>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "26px 0",
        borderRadius: 32,
        background: C.surface,
        border: `2px solid ${C.border}`,
      }}
    >
      <div style={{ fontSize: 96, fontWeight: 800, lineHeight: 1 }}>{value}</div>
      <div style={{ fontSize: 34, color: C.muted, marginTop: 12 }}>{label}</div>
    </div>
  );
}

/**
 * The share card as Satori JSX (flexbox only, inline styles). Shows only what
 * the member already sees on their home page, plus a name they can hide.
 */
export function ShareCard(d: ShareCardData) {
  const pct = Math.max(0, Math.min(100, (d.xpIntoLevel / XP_PER_LEVEL) * 100));
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding: "56px 80px 64px",
        background: `linear-gradient(160deg, ${C.surface2} 0%, ${C.bg} 55%)`,
        color: C.text,
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginLeft: -12 }}>
        {/* The logo already spells the gym's name; the footer repeats it. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws plain <img> */}
        <img src={LOGO_DATA_URL} width={190} height={190} alt="" />
        <div style={{ fontSize: 30, color: C.muted, marginTop: 24 }}>{d.dateLabel}</div>
      </div>

      {/* Badge, name and this week on the left; the member's photo on the right. */}
      <div style={{ display: "flex", alignItems: "center", marginTop: d.founding ? 0 : 24 }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
          {d.founding && (
            <div style={{ display: "flex", marginTop: 24 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "14px 32px",
                  borderRadius: 999,
                  background: C.accent,
                  color: C.ink,
                  fontSize: 34,
                  fontWeight: 800,
                  letterSpacing: 3,
                  textTransform: "uppercase",
                }}
              >
                <Star size={40} color={C.ink} />
                <div style={{ marginLeft: 12 }}>Founding member</div>
              </div>
            </div>
          )}
          <div
            style={{
              display: "flex",
              // Beside the photo a long name gets smaller so it stays on one or two lines.
              fontSize: !d.name ? 80 : d.photo && d.name.length > 9 ? 72 : 96,
              fontWeight: 800,
              lineHeight: 1.05,
              marginTop: d.founding ? 32 : 24,
            }}
          >
            {d.name ? d.name : "Showing up."}
          </div>
          <div style={{ display: "flex", fontSize: 40, color: C.muted, marginTop: 16 }}>
            {d.streak === 0
              ? "Building my first streak"
              : d.weekDone >= d.weekTarget
                ? `Weekly target hit: ${d.weekDone} of ${d.weekTarget} sessions`
                : `${d.weekDone} of ${d.weekTarget} sessions this week`}
          </div>
        </div>
        {d.photo && (
          // eslint-disable-next-line @next/next/no-img-element -- Satori draws plain <img>
          <img
            src={d.photo}
            width={250}
            height={250}
            alt=""
            style={{
              borderRadius: 125,
              border: `8px solid ${C.accent}`,
              marginLeft: 32,
              objectFit: "cover",
            }}
          />
        )}
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          marginTop: 44,
          padding: "36px 0",
          borderRadius: 40,
          background: C.accent,
          color: C.ink,
        }}
      >
        {/* No streak yet: show this week's sessions instead of a sad zero. */}
        <div style={{ fontSize: 176, fontWeight: 900, lineHeight: 1 }}>
          {d.streak > 0 ? String(d.streak) : `${d.weekDone}/${d.weekTarget}`}
        </div>
        <div style={{ fontSize: 44, fontWeight: 700, marginTop: 8 }}>
          {d.streak > 0 ? "week streak" : "sessions this week"}
        </div>
      </div>

      <div style={{ display: "flex", gap: 32, marginTop: 32 }}>
        <Stat value={String(d.level)} label="level" />
        <Stat value={d.xp.toLocaleString("en-PH")} label="XP" />
      </div>

      <div
        style={{
          display: "flex",
          height: 20,
          marginTop: 32,
          borderRadius: 10,
          background: C.surface2,
          overflow: "hidden",
        }}
      >
        <div style={{ width: `${pct}%`, height: "100%", background: C.accent }} />
      </div>

      <div
        style={{
          display: "flex",
          marginTop: "auto",
          justifyContent: "space-between",
          alignItems: "flex-end",
          fontSize: 32,
          color: C.muted,
        }}
      >
        <div>Scan in. Keep your streak.</div>
        <div style={{ color: C.text, fontWeight: 700 }}>{GYM_FB_HANDLE}</div>
      </div>
    </div>
  );
}
