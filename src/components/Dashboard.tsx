"use client";

import { useCallback, useEffect, useState } from "react";
import {
  buildWhatsappUrl,
  formatNgn,
  formatTime,
  InvoiceRecord,
  WebhookEventRecord,
} from "@/lib/format";
import { CopyButton } from "./CopyButton";
import { StatusBadge } from "./StatusBadge";

const SUCCESS_STEPS = new Set([
  "hash_valid",
  "marked_paid",
  "status_confirmed",
]);

const WARNING_STEPS = new Set([
  "hash_invalid",
  "duplicate_ignored",
  "status_mismatch",
  "callback_ip_unexpected",
  "paga_request_failed",
]);

function stepTone(step: string) {
  if (SUCCESS_STEPS.has(step)) {
    return {
      dot: "bg-emerald-600 ring-emerald-100",
      card: "border-emerald-200 bg-emerald-50/50",
      badge: "text-emerald-800",
    };
  }
  if (WARNING_STEPS.has(step)) {
    return {
      dot: "bg-amber-500 ring-amber-100",
      card: "border-amber-200 bg-amber-50/50",
      badge: "text-amber-800",
    };
  }
  return {
    dot: "bg-stone-400 ring-stone-100",
    card: "border-stone-200 bg-white",
    badge: "text-stone-800",
  };
}

export function Dashboard({ publicBaseUrl }: { publicBaseUrl: string }) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [events, setEvents] = useState<WebhookEventRecord[]>([]);

  const [item, setItem] = useState("");
  const [amount, setAmount] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [replaying, setReplaying] = useState(false);

  const getBaseUrl = useCallback(() => {
    if (publicBaseUrl) return publicBaseUrl.replace(/\/$/, "");
    if (typeof window !== "undefined") return window.location.origin;
    return "";
  }, [publicBaseUrl]);

  const fetchInvoices = useCallback(async () => {
    try {
      const res = await fetch("/api/invoices", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const list: InvoiceRecord[] = Array.isArray(data.invoices)
        ? data.invoices
        : [];
      setInvoices(list);
      setSelectedRef((prev) => {
        if (prev && list.some((inv) => inv.ref === prev)) return prev;
        return list[0]?.ref ?? null;
      });
    } catch {
      // ignore transient polling errors
    }
  }, []);

  const fetchEvents = useCallback(async (ref: string | null) => {
    if (!ref) {
      setEvents([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/events?ref=${encodeURIComponent(ref)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      setEvents(Array.isArray(data.events) ? data.events : []);
    } catch {
      // ignore transient polling errors
    }
  }, []);

  useEffect(() => {
    fetchInvoices();
    const id = setInterval(fetchInvoices, 2000);
    return () => clearInterval(id);
  }, [fetchInvoices]);

  useEffect(() => {
    fetchEvents(selectedRef);
    if (!selectedRef) return;
    const id = setInterval(() => fetchEvents(selectedRef), 2000);
    return () => clearInterval(id);
  }, [selectedRef, fetchEvents]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setActionMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item,
          amount: Number(amount),
          customer_name: customerName,
          customer_phone: customerPhone,
          customer_email: customerEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Failed to create invoice");
        return;
      }

      setItem("");
      setAmount("");
      setCustomerName("");
      setCustomerPhone("");
      setCustomerEmail("");
      setSelectedRef(data.ref);
      await fetchInvoices();
      await fetchEvents(data.ref);
    } catch {
      setFormError("Network error while creating invoice");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecheck() {
    if (!selectedRef) return;
    setRechecking(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/invoices/${encodeURIComponent(selectedRef)}/recheck`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionMsg(data.error || "Recheck failed");
      } else {
        setActionMsg(`Status rechecked: ${data.invoice?.status ?? "updated"}`);
      }
      await Promise.all([fetchInvoices(), fetchEvents(selectedRef)]);
    } catch {
      setActionMsg("Network error during recheck");
    } finally {
      setRechecking(false);
    }
  }

  async function handleReplay() {
    if (!selectedRef) return;
    setReplaying(true);
    setActionMsg(null);
    try {
      const res = await fetch(
        `/api/invoices/${encodeURIComponent(selectedRef)}/replay`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionMsg(data.error || "Replay failed");
      } else {
        setActionMsg(`Callback replayed (HTTP ${data.status})`);
      }
      await Promise.all([fetchInvoices(), fetchEvents(selectedRef)]);
    } catch {
      setActionMsg("Network error during replay");
    } finally {
      setReplaying(false);
    }
  }

  const baseUrl = getBaseUrl();

  return (
    <div className="min-h-screen bg-[#f8f7f4] text-zinc-900">
      <header className="border-b border-stone-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0f766e] font-mono text-sm font-semibold text-white">
              PL
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-semibold tracking-tight text-zinc-900">
                  PayLink
                </h1>
                <span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-[#0f766e]">
                  Paga Collect Sandbox
                </span>
              </div>
              <p className="text-xs text-stone-500">
                SME payment links with webhook auto-reconciliation
              </p>
            </div>
          </div>
          <p className="text-xs text-stone-500">
            About this demo: Paga sandbox only, no real money.{" "}
            <a
              href="https://github.com/sam-uel-ayo/paga-links"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[#0f766e] underline underline-offset-2 hover:text-teal-900"
            >
              View repo
            </a>
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        {/* Create Invoice Form */}
        <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-xs">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500">
            Create Payment Link
          </h2>
          <form
            onSubmit={handleCreate}
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6"
          >
            <div className="lg:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-600">
                Item (max 60 chars)
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={item}
                onChange={(e) => setItem(e.target.value)}
                placeholder="Leather Tote Bag"
                className="w-full rounded-lg border border-stone-200 bg-stone-50/50 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-[#0f766e] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">
                Amount (100–50,000 NGN)
              </label>
              <input
                type="number"
                required
                min={100}
                max={50000}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="1000"
                className="w-full rounded-lg border border-stone-200 bg-stone-50/50 px-3 py-2 font-mono text-sm text-zinc-900 outline-none transition focus:border-[#0f766e] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">
                Customer Name
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ada"
                className="w-full rounded-lg border border-stone-200 bg-stone-50/50 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-[#0f766e] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">
                Phone (for WhatsApp)
              </label>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+2348031234567"
                className="w-full rounded-lg border border-stone-200 bg-stone-50/50 px-3 py-2 font-mono text-sm text-zinc-900 outline-none transition focus:border-[#0f766e] focus:bg-white"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">
                Email (optional)
              </label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="ada@example.com"
                className="w-full rounded-lg border border-stone-200 bg-stone-50/50 px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-[#0f766e] focus:bg-white"
              />
            </div>

            <div className="flex items-end sm:col-span-2 lg:col-span-6">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center rounded-lg bg-[#0f766e] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Creating link..." : "Create Payment Link"}
              </button>
              {formError && (
                <p className="ml-4 text-sm text-red-600">{formError}</p>
              )}
            </div>
          </form>
        </section>

        {/* Invoices Table + Live Inspector */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Invoices */}
          <section className="rounded-xl border border-stone-200 bg-white shadow-xs lg:col-span-7">
            <div className="flex items-center justify-between border-b border-stone-200 px-6 py-4">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500">
                  Invoices
                </h2>
                <p className="text-xs text-stone-400">
                  Scoped to your browser · polling every 2s
                </p>
              </div>
              <span className="font-mono text-xs text-stone-500">
                {invoices.length} total
              </span>
            </div>

            {invoices.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-stone-500">
                No invoices yet. Create one above to generate a Paga payment
                link.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-stone-200 bg-stone-50/70 text-xs font-medium uppercase tracking-wider text-stone-500">
                    <tr>
                      <th className="px-4 py-3">Item / Ref</th>
                      <th className="px-4 py-3">Quoted Total</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {invoices.map((inv) => {
                      const isSelected = inv.ref === selectedRef;
                      const payUrl = `${baseUrl}/pay/${inv.ref}`;
                      const waUrl = buildWhatsappUrl(inv, payUrl);
                      return (
                        <tr
                          key={inv.ref}
                          onClick={() => setSelectedRef(inv.ref)}
                          className={`cursor-pointer transition ${
                            isSelected
                              ? "bg-teal-50/50"
                              : "hover:bg-stone-50/80"
                          }`}
                        >
                          <td className="px-4 py-3.5">
                            <div className="font-medium text-zinc-900">
                              {inv.item}
                            </div>
                            <div className="mt-0.5 font-mono text-xs text-stone-500">
                              {inv.ref}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs font-medium text-zinc-900">
                            {formatNgn(inv.total_amount ?? inv.amount)}
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <CopyButton value={payUrl} label="Copy link" />
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center justify-center rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-[#0f766e] transition hover:bg-teal-100"
                              >
                                WhatsApp
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Live Inspector */}
          <section className="rounded-xl border border-stone-200 bg-white shadow-xs lg:col-span-5">
            <div className="border-b border-stone-200 px-6 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-500">
                    Live Inspector
                  </h2>
                  <p className="mt-0.5 font-mono text-xs text-stone-500">
                    {selectedRef ?? "Select an invoice"}
                  </p>
                </div>

                {selectedRef && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRecheck}
                      disabled={rechecking}
                      className="rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
                    >
                      {rechecking ? "Checking..." : "Re-check status"}
                    </button>
                    <button
                      type="button"
                      onClick={handleReplay}
                      disabled={replaying}
                      className="rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
                    >
                      {replaying ? "Replaying..." : "Replay callback"}
                    </button>
                  </div>
                )}
              </div>

              {actionMsg && (
                <p className="mt-2 rounded-md bg-stone-100 px-2.5 py-1.5 text-xs text-stone-700">
                  {actionMsg}
                </p>
              )}
            </div>

            <div className="max-h-[540px] overflow-y-auto px-6 py-5">
              {!selectedRef ? (
                <p className="py-8 text-center text-sm text-stone-400">
                  Select an invoice row to inspect its webhook and status
                  timeline.
                </p>
              ) : events.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-400">
                  No events recorded for this invoice yet.
                </p>
              ) : (
                <ol className="relative space-y-4 border-l border-stone-200 pl-5">
                  {events.map((ev) => {
                    const tone = stepTone(ev.step);
                    return (
                      <li key={ev.id} className="relative">
                        <span
                          className={`absolute -left-[25px] top-2.5 h-2.5 w-2.5 rounded-full ring-4 ${tone.dot}`}
                        />
                        <div
                          className={`rounded-lg border p-3 text-xs ${tone.card}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-mono font-semibold ${tone.badge}`}
                            >
                              {ev.step}
                            </span>
                            <span className="text-[11px] text-stone-500">
                              {formatTime(ev.created_at)}
                            </span>
                          </div>
                          {ev.detail !== null && ev.detail !== undefined && (
                            <details className="mt-2">
                              <summary className="cursor-pointer select-none text-[11px] font-medium text-stone-500 hover:text-stone-800">
                                View detail JSON
                              </summary>
                              <pre className="mt-2 max-h-56 overflow-auto rounded bg-zinc-900 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-100">
                                {JSON.stringify(ev.detail, null, 2)}
                              </pre>
                            </details>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
