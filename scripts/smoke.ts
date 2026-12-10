import { getBanks, getStatus } from "../src/lib/paga";

async function main() {
  const ref = "smoke" + Date.now();
  console.log("BANKS:", JSON.stringify((await getBanks(ref)), null, 2).slice(0, 800));
  console.log("STATUS (unknown ref, error expected):", JSON.stringify(await getStatus(ref), null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
