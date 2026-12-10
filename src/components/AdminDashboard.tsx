"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatNgn,
  formatTime,
  InvoiceRecord,
  WebhookEventRecord,
} from "@/lib/format";
import { StatusBadge } from "./StatusBadge";

const SUCCESS_STEPS = new Set([
  "paga_request_ok",
  "details_backfilled",
  "hash_valid",
  "marked_paid",
  "status_confirmed",
]);

const WARNING_STEPS = new Set([
  "paga_request_failed",
  "paga_request_timeout",
  "hash_invalid",
  "duplicate_ignored",
  "status_mismatch",
  "callback_ip_unexpected",
  "unknown_ref",
]);

function stepTone(step: string) {
  if (SUCCESS_STEPS.has(step)) {
    return "border-emerald-200 bg-emerald-50/60 text-emerald-900";
  }
  if (WARNING_STEPS.has(step)) {
    return "border-amber-200 bg-amber-50/70 text-amber-900";
  }
  return "border-stone-200 bg-white text-zinc-900";
}

export function AdminDashboard() {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [events, setEvents] = useState<WebhookEventRecord[]>([]);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [recheckingRef, setRecheckingRef] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    try {
      const qs = selectedRef
        ? `?ref=${encodeURIComponent(selectedRef)}`
        : "";
      const res = await fetch(`/api/admin/overview${qs}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json();
      setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
      setEvents(Array.isArray(data.events) ? data.events : []);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch {
      // ignore transient polling errors
    }
  }, [selectedRef]);

  useEffect(() => {
    fetchOverview();
    if (!live) return;
    const id = setInterval(fetchOverview, 3000);
    return () => clearInterval(id);
  }, [fetchOverview, live]);

  async function handleRecheck(ref: string, e: React.MouseEvent) {
    e.stopPropagation();
    setRecheckingRef(ref);
    try {
      await fetch(`/api/invoices/${encodeURIComponent(ref)}/recheck`, {
        method: "POST",
      });
      await fetchOverview();
    } finally {
      setRecheckingRef(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#f8f7f4] text-zinc-900">
      <header className="border-b border-stone-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0f766e] font-mono text-sm font-semibold text-white">
              PL
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight">
                  PayLink Admin
                </h1>
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-[#0f766e]">
                  Paga Response Monitor
                </span>
              </div>
              <p className="text-xs text-stone-500">
                Your invoices &amp; raw Paga responses{" "}
                {lastUpdated ? `· updated ${lastUpdated}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedRef && (
              <button
                type="button"
                onClick={() => setSelectedRef(null)}
                className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Show all events
              </button>
            )}
            <button
              type="button"
              onClick={() => setLive((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                live
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-stone-200 bg-white text-stone-600"
              }`}
            >
              {live ? "Live (3s)" : "Paused"}
            </button>
            <button
              type="button"
              onClick={fetchOverview}
              className="rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* All Invoices */}
        <section className="rounded-xl border border-stone-200 bg-white shadow-xs lg:col-span-5">
          <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              All Invoices ({invoices.length})
            </h2>
            <span className="text-[11px] text-stone-400">
              Click row to filter events
            </span>
          </div>

          <div className="max-h-[75vh] divide-y divide-stone-100 overflow-y-auto">
            {invoices.map((inv) => {
              const isSelected = inv.ref === selectedRef;
              return (
                <div
                  key={inv.ref}
                  onClick={() =>
                    setSelectedRef((prev) =>
                      prev === inv.ref ? null : inv.ref
                    )
                  }
                  className={`cursor-pointer px-5 py-3.5 transition ${
                    isSelected ? "bg-teal-50/60" : "hover:bg-stone-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-zinc-900">
                        {inv.item}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-stone-500">
                        {inv.ref}
                      </div>
                    </div>
                    <StatusBadge status={inv.status} />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium text-zinc-800">
                      {formatNgn(inv.total_amount ?? inv.amount)}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-stone-400">
                        {formatTime(inv.created_at)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleRecheck(inv.ref, e)}
                        disabled={recheckingRef === inv.ref}
                        className="rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                      >
                        {recheckingRef === inv.ref ? "..." : "Re-check"}
                      </button>
                      <a
                        href={`/pay/${inv.ref}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-[11px] font-medium text-[#0f766e] hover:underline"
                      >
                        Pay page
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Paga Responses & Events Stream */}
        <section className="rounded-xl border border-stone-200 bg-white shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Paga Responses & Events ({events.length})
            </h2>
            <span className="font-mono text-xs text-stone-500">
              {selectedRef ? `Filter: ${selectedRef}` : "All references"}
            </span>
          </div>

          <div className="max-h-[75vh] space-y-3 overflow-y-auto p-5">
            {events.map((ev) => (
              <div
                key={ev.id}
                className={`rounded-lg border p-3.5 text-xs ${stepTone(ev.step)}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{ev.step}</span>
                    {ev.ref && (
                      <button
                        type="button"
                        onClick={() => setSelectedRef(ev.ref)}
                        className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[11px] hover:bg-black/10"
                      >
                        {ev.ref}
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] opacity-70">
                    {formatTime(ev.created_at)}
                  </span>
                </div>

                {ev.detail !== null && ev.detail !== undefined && (
                  <details className="mt-2" open={ev.step.startsWith("paga_") || ev.step === "callback_received" || ev.step === "status_checked"}>
                    <summary className="cursor-pointer select-none text-[11px] font-medium opacity-75 hover:opacity-100">
                      Response / detail JSON
                    </summary>
                    <pre className="mt-2 max-h-64 overflow-auto rounded bg-zinc-900 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-100">
                      {JSON.stringify(ev.detail, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
