/**
 * Tell every phone with the app that a new version is out (after publishing a new APK and setting APK_VERSION).
 * Runs against the database in DATABASE_URL, so point it at production to reach real users.
 *
 * Usage: npm run app:announce -- 1.1.0
 */
import "dotenv/config";

const version = process.argv[2]?.replace(/^v/, "");
if (!version) {
  console.error("Usage: npm run app:announce -- <version>");
  process.exit(1);
}

const { authPool, pool } = await import("../src/db/index.ts");
const { pushToAllApps } = await import("../src/server/push.ts");

const n = await pushToAllApps({ title: "Bayyan update", body: `Version ${version} is ready`, href: "/download" });
console.log(`Sent to ${n} phone(s)`);
await Promise.all([authPool.end(), pool.end()]);
