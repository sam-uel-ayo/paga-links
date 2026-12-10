import { notFound } from "next/navigation";
import { Suspense } from "react";
import { sql } from "@/lib/db";
import type { InvoiceRecord } from "@/lib/format";
import { PayView } from "@/components/PayView";

async function PayPageContent({
  params,
}: {
  params: Promise<{ ref: string }>;
}) {
  const { ref } = await params;

  const rows = await sql`
    SELECT ref, item, amount, total_amount, status, payment_methods, pay_link, paga_txn_id, created_at, paid_at
    FROM invoices
    WHERE ref = ${ref}
  `;

  if (rows.length === 0) {
    notFound();
  }

  const invoice = rows[0] as InvoiceRecord;
  return <PayView initialInvoice={invoice} />;
}

export default function PayPage({
  params,
}: {
  params: Promise<{ ref: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f8f7f4] px-4 py-8 text-center text-sm text-stone-500">
          Loading payment link...
        </div>
      }
    >
      <PayPageContent params={params} />
    </Suspense>
  );
}
