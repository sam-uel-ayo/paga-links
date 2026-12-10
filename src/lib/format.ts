export interface PaymentMethodEntry {
  name?: string;
  properties?: Record<string, string>;
}

export interface InvoiceRecord {
  id?: number;
  ref: string;
  item: string;
  amount: string | number;
  total_amount?: string | number | null;
  customer_phone?: string | null;
  customer_email?: string | null;
  status: string;
  paga_txn_id?: string | null;
  payment_methods?: PaymentMethodEntry[] | null;
  pay_link?: string | null;
  created_at: string;
  paid_at?: string | null;
}

export interface WebhookEventRecord {
  id: number;
  ref: string | null;
  step: string;
  detail: unknown;
  created_at: string;
}

export function formatNgn(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return "NGN 0.00";
  return `NGN ${num.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function extractBankTransfer(
  methods: PaymentMethodEntry[] | null | undefined
): { bankName: string; accountNumber: string } | null {
  if (!Array.isArray(methods)) return null;
  const entry = methods.find((m) => m.name === "BANK_TRANSFER");
  const accountNumber = entry?.properties?.AccountNumber;
  if (!accountNumber) return null;
  return {
    bankName: entry?.properties?.bankName || "Paga",
    accountNumber,
  };
}

export function extractWebPaymentLink(
  invoice: Pick<InvoiceRecord, "pay_link" | "payment_methods">
): string | null {
  if (invoice.pay_link) return invoice.pay_link;
  if (!Array.isArray(invoice.payment_methods)) return null;
  const rm = invoice.payment_methods.find((m) => m.name === "REQUEST_MONEY");
  return rm?.properties?.WebPaymentLink ?? null;
}

export function buildWhatsappUrl(invoice: InvoiceRecord, payUrl: string): string {
  const digits = (invoice.customer_phone || "").replace(/\D/g, "");
  const total = Number(invoice.total_amount ?? invoice.amount).toFixed(2);
  const text = `Pay for ${invoice.item} (Total: NGN ${total}): ${payUrl}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
