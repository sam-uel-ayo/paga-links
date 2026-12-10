"use client";

import { useEffect, useState } from "react";
import {
  extractBankTransfer,
  extractWebPaymentLink,
  formatNgn,
  formatTime,
  InvoiceRecord,
} from "@/lib/format";
import { CopyButton } from "./CopyButton";
import { StatusBadge } from "./StatusBadge";

export function PayView({ initialInvoice }: { initialInvoice: InvoiceRecord }) {
  const [invoice, setInvoice] = useState<InvoiceRecord>(initialInvoice);

  useEffect(() => {
    if (invoice.status !== "PENDING") return;

    const id = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/invoices/${encodeURIComponent(invoice.ref)}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data.invoice) {
          setInvoice(data.invoice);
        }
      } catch {
        // ignore transient polling errors
      }
    }, 2000);

    return () => clearInterval(id);
  }, [invoice.ref, invoice.status]);

  const quotedTotalNumber = Number(invoice.total_amount ?? invoice.amount);
  const quotedTotalPlain = Number.isFinite(quotedTotalNumber)
    ? quotedTotalNumber.toFixed(2)
    : String(invoice.amount);

  const bankTransfer = extractBankTransfer(invoice.payment_methods);
  const webPaymentLink = extractWebPaymentLink(invoice);
  const hasDetails = Boolean(bankTransfer || webPaymentLink);

  return (
    <div className="min-h-screen bg-[#f8f7f4] px-4 py-8 text-zinc-900">
      <div className="mx-auto max-w-md space-y-5">
        {/* Brand */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0f766e] font-mono text-xs font-semibold text-white">
              PL
            </div>
            <span className="text-sm font-semibold tracking-tight">
              PayLink
            </span>
          </div>
          <StatusBadge status={invoice.status} />
        </div>

        {/* Main Card */}
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">
            Payment Request
          </p>
          <h1 className="mt-1 text-xl font-semibold text-zinc-900">
            {invoice.item}
          </h1>
          <p className="mt-1 font-mono text-xs text-stone-500">{invoice.ref}</p>

          <div className="mt-5 rounded-xl bg-stone-50 px-4 py-4">
            <div className="text-xs text-stone-500">Total to pay</div>
            <div className="mt-1 font-mono text-3xl font-semibold tracking-tight text-zinc-900">
              {formatNgn(quotedTotalNumber)}
            </div>
          </div>

          {invoice.status === "PAID" ? (
            <div className="animate-paid-pop mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600 text-lg text-white">
                ✓
              </div>
              <h2 className="mt-3 text-base font-semibold text-emerald-900">
                Payment Received
              </h2>
              <p className="mt-1 text-xs text-emerald-800">
                Paid on {formatTime(invoice.paid_at)}
              </p>
              {invoice.paga_txn_id && (
                <p className="mt-2 font-mono text-[11px] text-emerald-700">
                  Txn: {invoice.paga_txn_id}
                </p>
              )}
            </div>
          ) : invoice.status === "EXPIRED" ? (
            <div className="mt-6 rounded-xl border border-stone-200 bg-stone-50 p-5 text-center text-sm text-stone-600">
              This payment link has expired. Please ask the merchant for a new
              link.
            </div>
          ) : invoice.status === "FAILED" ? (
            <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-5 text-center text-sm text-red-700">
              This payment could not be completed. Please ask the merchant for
              a new link.
            </div>
          ) : !hasDetails ? (
            <div className="mt-6 rounded-xl border border-stone-200 bg-stone-50 p-5 text-center">
              <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-stone-300 border-t-[#0f766e]" />
              <p className="mt-3 text-sm font-medium text-zinc-800">
                Getting your payment details...
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Retrying automatically every 2s
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              {/* Bank Transfer Details */}
              {bankTransfer && (
                <div className="rounded-xl border border-stone-200 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Pay by Bank Transfer
                  </div>
                  <div className="mt-3 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-stone-500">Bank</span>
                      <span className="font-medium text-zinc-900">
                        {bankTransfer.bankName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-stone-500">Account Number</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-base font-semibold text-zinc-900">
                          {bankTransfer.accountNumber}
                        </span>
                        <CopyButton value={bankTransfer.accountNumber} />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Paga Hosted Web Payment Link */}
              {webPaymentLink && (
                <a
                  href={webPaymentLink}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-center rounded-xl bg-[#0f766e] px-4 py-3 text-sm font-medium text-white transition hover:bg-teal-800"
                >
                  Pay on Paga Web Checkout
                </a>
              )}

              <p className="text-center text-xs text-stone-400">
                Waiting for payment confirmation · auto-refreshing every 2s
              </p>
            </div>
          )}
        </div>

        {/* Sandbox Simulator Guide */}
        {invoice.status === "PENDING" && hasDetails && (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              How to pay in the sandbox
            </h2>

            <div className="mt-3 space-y-2 rounded-lg bg-stone-50 p-3 text-xs">
              {bankTransfer && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-stone-500">Account number</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-zinc-900">
                      {bankTransfer.accountNumber}
                    </span>
                    <CopyButton value={bankTransfer.accountNumber} />
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-500">Exact amount</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-zinc-900">
                    {quotedTotalPlain}
                  </span>
                  <CopyButton value={quotedTotalPlain} />
                </div>
              </div>
            </div>

            <ol className="mt-4 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-stone-600">
              <li>
                Open the{" "}
                <a
                  href="https://qa-developer-portal.paga.com/simulate/inbound-bank-deposit"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-[#0f766e] underline underline-offset-2"
                >
                  Paga bank transfer simulator
                </a>
                .
              </li>
              <li>Enter this account number and exact amount above.</li>
              <li>
                Set currency to <span className="font-mono">NGN</span> and
                sender bank to <span className="font-medium">Access Bank</span>.
              </li>
              <li>
                Select <span className="font-medium">Trigger Deposit</span> —
                this page updates by itself.
              </li>
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
