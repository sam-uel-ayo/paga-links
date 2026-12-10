import { getStatus } from "../src/lib/paga";
getStatus(process.argv[2]).then((r) => console.log(JSON.stringify(r, null, 2)));
