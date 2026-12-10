import { sql } from "../src/lib/db";
async function main() {
  const ref = process.argv[2];
  const inv = await sql`SELECT ref, status, amount, total_amount, paid_at FROM invoices WHERE ref=${ref}`;
  console.log(inv);
  const ev = await sql`SELECT created_at, step FROM webhook_events WHERE ref=${ref} ORDER BY id`;
  console.table(ev);
}
main();
