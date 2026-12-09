"use client";

import { useState, useTransition } from "react";
import { Avatar } from "@/components/avatar";
import type { Member } from "@/lib/auth";
import { manualCheckIn, setMemberRole, setMemberStatus } from "./actions";

const MANUAL_REASONS = ["Phone dead or no data", "No smartphone", "Forgot to scan", "TV code not working"];

type Row = Pick<Member, "id" | "full_name" | "nickname" | "role" | "status" | "founding_member" | "photo_id" | "created_at">;

function joinedOn(iso: string) {
  return new Date(iso).toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
  });
}

function MemberRow({ m, myId, isAdmin, inToday }: { m: Row; myId: string; isAdmin: boolean; inToday: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState(MANUAL_REASONS[0]);
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>) =>
    start(async () => {
      const res = await fn();
      setError(res && !res.ok ? res.message : "");
      setNote(res && res.ok ? res.message : "");
    });
  const canCheckIn = m.status === "active" && m.role !== "display";

  const isMe = m.id === myId;
  const canChange = !isMe && m.role !== "admin" && m.role !== "display" && (isAdmin || m.role === "member");

  return (
    <li className="member-row">
      <div>
        {m.role !== "display" && (
          <Avatar photoId={m.photo_id} name={m.full_name} size={40} className="avatar-inline" />
        )}
        <strong>{m.full_name || "(no name)"}</strong>
        {m.nickname && <span className="muted"> · {m.nickname}</span>}
        {m.role !== "member" && <span className="badge">{m.role}</span>}
        {m.founding_member && m.role !== "display" && <span className="badge badge-founding">★ founding</span>}
        {isMe && <span className="badge">you</span>}
        {inToday && <span className="badge badge-good">in today</span>}
        <div className="muted small">Joined {joinedOn(m.created_at)}</div>
        {error && <div className="error small">{error}</div>}
        {note && <div className="success small">{note}</div>}
        {picking && (
          <div className="manual">
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason">
              {MANUAL_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button
              className="button small-button"
              disabled={pending}
              onClick={() => {
                setPicking(false);
                run(() => manualCheckIn(m.id, reason));
              }}
            >
              Confirm check-in
            </button>
            <button className="link-button small" onClick={() => setPicking(false)}>
              Cancel
            </button>
          </div>
        )}
      </div>
      {(canChange || canCheckIn) && (
        <div className="row-actions">
          {canCheckIn && !picking && (
            <button className="button small-button" disabled={pending} onClick={() => setPicking(true)}>
              Check in
            </button>
          )}
          {canChange && m.status === "pending" && (
            <button className="button small-button" disabled={pending} onClick={() => run(() => setMemberStatus(m.id, "active"))}>
              Approve
            </button>
          )}
          {canChange && m.status === "pending" && (
            <button className="link-button small" disabled={pending} onClick={() => run(() => setMemberStatus(m.id, "deactivated"))}>
              Not a member
            </button>
          )}
          {canChange && m.status === "active" && (
            <button className="button button-secondary small-button" disabled={pending} onClick={() => run(() => setMemberStatus(m.id, "deactivated"))}>
              Deactivate
            </button>
          )}
          {canChange && m.status === "deactivated" && (
            <button className="button button-secondary small-button" disabled={pending} onClick={() => run(() => setMemberStatus(m.id, "active"))}>
              Reactivate
            </button>
          )}
          {canChange && isAdmin && m.status === "active" && (
            <button
              className="link-button small"
              disabled={pending}
              onClick={() => run(() => setMemberRole(m.id, m.role === "staff" ? "member" : "staff"))}
            >
              {m.role === "staff" ? "Remove staff" : "Make staff"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export function MemberList({
  members,
  myId,
  isAdmin,
  inToday,
}: {
  members: Row[];
  myId: string;
  isAdmin: boolean;
  /** ids of members with a counted check-in today */
  inToday: string[];
}) {
  const today = new Set(inToday);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const match = (m: Row) =>
    !needle || m.full_name.toLowerCase().includes(needle) || (m.nickname ?? "").toLowerCase().includes(needle);

  const pending = members.filter((m) => m.status === "pending");
  const others = members.filter((m) => m.status !== "pending" && match(m));
  const active = others.filter((m) => m.status === "active");
  const off = others.filter((m) => m.status === "deactivated");

  const section = (title: string, rows: Row[], empty: string) => (
    <div className="card">
      <p className="eyebrow">
        {title} ({rows.length})
      </p>
      {rows.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>{empty}</p>
      ) : (
        <ul className="list">
          {rows.map((m) => (
            <MemberRow key={m.id} m={m} myId={myId} isAdmin={isAdmin} inToday={today.has(m.id)} />
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <>
      {section("Waiting for approval", pending, "No one is waiting. New sign-ups show up here.")}
      <input
        className="search"
        type="search"
        placeholder="Search members by name"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Search members by name"
      />
      {section("Active", active, needle ? "No match." : "No active members yet.")}
      {off.length > 0 && section("Deactivated", off, "")}
    </>
  );
}
