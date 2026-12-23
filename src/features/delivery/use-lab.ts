"use client";
import { useCallback, useState, useEffect, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LabView, LabJob } from "./lab";
export type LabRole = "admin" | "driver" | "guest";
export type LabRoute = {
  driver?: string;
  job: string;
  path: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
  provider: string;
};
export async function requestLab(
  body: Record<string, unknown>,
  token?: string,
) {
  const response = await fetch("/api/v1/driver/lab", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(16000),
  });
  const payload = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(payload.error?.message ?? "Sin conexión"), {
      status: response.status,
    });
  return payload.data;
}
export function useLab(role: LabRole, db?: SupabaseClient, token?: string) {
  const [view, set] = useState<LabView | null>(null),
    [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [route, draw] = useState<LabRoute>(),
    [latency, ping] = useState(0);
  const auth = useRef<Record<string, unknown>>({}),
    latest = useRef(0),
    reading = useRef(false),
    pending = useRef(false);
  const run = useCallback(
    async (action: string, fields: Record<string, unknown> = {}) => {
      if (action === "read" && reading.current) return;
      const quiet = ["read", "seen", "ack"].includes(action);
      if (!quiet && pending.current) return;
      if (!quiet) {
        pending.current = true;
        lock(true);
      }
      if (action === "read") reading.current = true;
      const id = ++latest.current;
      const start = performance.now();
      try {
        const data = await requestLab(
          { role, action, ...auth.current, ...fields },
          token,
        );
        if (action === "route") {
          draw({ ...data, job: fields.job, driver: fields.driver });
          return true;
        }
        if (action === "read" && id < latest.current) return;
        if (!data || data.ended) {
          latest.current++;
          auth.current = {};
          set(null);
          draw(undefined);
          return true;
        }
        if (action === "join" || action === "create" || action === "resume")
          auth.current = {
            lab: data.id,
            code: data.code,
            invitation: fields.invitation,
          };
        if (action === "read") ping(Math.round(performance.now() - start));
        set((old) =>
          old && old.id === data.id && old.version > data.version ? old : data,
        );
        fail((old) =>
          action === "read" && !old.startsWith("Sin conexión") ? old : "",
        );
        return true;
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status === 410 || status === 403) {
          auth.current = {};
          set(null);
          draw(undefined);
        }
        fail(
          status && e instanceof Error
            ? e.message
            : "Sin conexión · reintentando",
        );
        return false;
      } finally {
        if (!quiet) {
          pending.current = false;
          lock(false);
        }
        if (action === "read") reading.current = false;
      }
    },
    [role, token],
  );
  const session = view?.id;
  const monitoring = role==="admin" && !!view && Object.keys(view.drivers).length>0;
  useEffect(() => {
    if (!session) return;
    const load = () => {
      if (!document.hidden) void run("read");
    };
    const channel = db
      ?.channel("lab-" + session)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "dispatch_lab_signals",
          filter: "lab=eq." + session,
        },
        load,
      )
      .subscribe((s) => {
        if (s === "SUBSCRIBED") load();
      });
    const timer = setInterval(
      load,
      monitoring ? 1000 : role === "admin" ? 2500 : role === "guest" ? 4000 : 6000,
    );
    window.addEventListener("online", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", load);
      document.removeEventListener("visibilitychange", load);
      if (channel && db) void db.removeChannel(channel);
    };
  }, [run, session, db, role, monitoring]);
  const act = (
    action: string,
    j: LabJob,
    fields: Record<string, unknown> = {},
  ) => run(action, { job: j.id, rev: j.rev, driver: j.driver, ...fields });
  return { view, run, act, route, hideRoute: () => draw(undefined), latency, error, busy };
}
