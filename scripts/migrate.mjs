import { readFileSync } from "node:fs";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const sql = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
  await client.query(sql);
  console.log("schema applied");
} finally {
  await client.end();
}
