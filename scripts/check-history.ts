import { pagaPost } from "../src/lib/paga";
const ref = process.argv[2];
const fmt = (d: Date) => d.toISOString().slice(0, 19);
const start = fmt(new Date(Date.now() - 3 * 24 * 3600 * 1000));
const end = fmt(new Date(Date.now() + 3600 * 1000));
pagaPost("/history", { referenceNumber: ref, startDateTimeUTC: start, endDateTimeUTC: end }, [ref])
  .then((r) => console.log(JSON.stringify(r, null, 2)));
