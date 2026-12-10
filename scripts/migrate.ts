import { sql } from "../src/lib/db";

async function main() {
  await sql`CREATE TABLE IF NOT EXISTS invoices (
    id SERIAL PRIMARY KEY,
    ref TEXT UNIQUE NOT NULL,
    item TEXT NOT NULL,
    amount NUMERIC(14,2) NOT NULL,
    customer_phone TEXT,
    customer_email TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    paga_txn_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at TIMESTAMPTZ
  )`;
  await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14,2)`;
  await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_methods JSONB`;
  await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS pay_link TEXT`;
  await sql`ALTER TABLE invoices ADD COLUMN IF NOT EXISTS visitor_id TEXT`;
  await sql`CREATE TABLE IF NOT EXISTS webhook_events (
    id SERIAL PRIMARY KEY,
    ref TEXT,
    step TEXT NOT NULL,
    detail JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`;
  console.log("migration done");
}
main().catch((e) => { console.error(e); process.exit(1); });
