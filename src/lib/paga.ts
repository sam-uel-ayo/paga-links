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

export async function pagaPost(path: string, body: object, hashFields: Field[]) {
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
