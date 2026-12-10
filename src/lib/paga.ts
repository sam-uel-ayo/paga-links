import crypto from "crypto";

const BASE = "https://beta-collect.paga.com"; // sandbox

type Field = string | number | null | undefined;

// SHA-512 hex of fields (in the order Paga specifies) + hash key
export function pagaHash(fields: Field[]): string {
  const joined =
    fields.filter((f) => f !== null && f !== undefined).join("") +
    process.env.PAGA_HASH_KEY!;
  return crypto.createHash("sha512").update(joined).digest("hex");
}

export async function pagaPost(
  path: string,
  body: object,
  hashFields: Field[],
  signal?: AbortSignal
) {
  const auth = Buffer.from(
    `${process.env.PAGA_PUBLIC_KEY}:${process.env.PAGA_SECRET_KEY}`
  ).toString("base64");
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Accept-Language": "en",
      Authorization: `Basic ${auth}`,
      hash: pagaHash(hashFields),
    },
    body: JSON.stringify(body),
    signal,
  });
  const text = await res.text();
  try {
    return { httpStatus: res.status, data: JSON.parse(text) };
  } catch {
    return { httpStatus: res.status, data: text };
  }
}

export const getStatus = (ref: string) =>
  pagaPost("/status", { referenceNumber: ref }, [ref]);

export const getBanks = (ref: string) =>
  pagaPost("/banks", { referenceNumber: ref }, [ref]);

export interface InvoiceInput {
  ref: string;
  amount: number | string;
  customer_phone?: string | null;
  customer_email?: string | null;
  customer_name?: string | null;
}

export async function createPaymentRequest(
  invoice: InvoiceInput,
  signal?: AbortSignal
) {
  const amount = Number(invoice.amount);
  const currency = "NGN";
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

  const payer: { name: string; phoneNumber?: string; email?: string } = {
    name: invoice.customer_name || "PayLink Customer",
  };
  if (invoice.customer_phone) payer.phoneNumber = invoice.customer_phone;
  if (invoice.customer_email) payer.email = invoice.customer_email;

  const expiryDateTimeUTC = new Date(Date.now() + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19);

  const body = {
    referenceNumber: invoice.ref,
    amount,
    currency,
    payer,
    payee: { name: "PayLink Demo" },
    isSuppressMessages: true,
    payerCollectionFeeShare: 1.0,
    payeeCollectionFeeShare: 0.0,
    callBackUrl:
      process.env.CALLBACK_URL_OVERRIDE || `${appUrl}/api/paga/callback`,
    paymentMethods: ["BANK_TRANSFER", "REQUEST_MONEY"],
    expiryDateTimeUTC,
  };

  // Hash order per Paga /paymentRequest spec; skip unsent payer/payee fields
  return pagaPost(
    "/paymentRequest",
    body,
    [invoice.ref, amount, currency, payer.phoneNumber, payer.email],
    signal
  );
}

export interface PagaCallbackBody {
  event?: string;
  notificationId?: string;
  statusCode?: string | number;
  statusMessage?: string;
  externalReferenceNumber?: string;
  state?: string;
  outstandingBalance?: number | string | null;
  paymentAmount?: number | string;
  cumulativePaymentAmount?: number | string;
  collectionFee?: number | string;
  fundingDetails?: Record<string, unknown>;
  hash?: string;
}

export function verifyCallbackHash(body: PagaCallbackBody): boolean {
  if (!body || typeof body.hash !== "string" || !body.hash) return false;

  // Paga omits outstandingBalance when null; otherwise format with 2 decimals and no commas
  const outstanding =
    body.outstandingBalance === null ||
    body.outstandingBalance === undefined ||
    body.outstandingBalance === ""
      ? undefined
      : Number(body.outstandingBalance).toFixed(2);

  const expected = pagaHash([
    body.notificationId,
    body.statusCode,
    body.externalReferenceNumber,
    body.state,
    outstanding,
  ]);

  const actualBuf = Buffer.from(body.hash.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expected.toLowerCase(), "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
