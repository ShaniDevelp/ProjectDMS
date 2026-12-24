// Publish the current JS to installed apps (EAS Update, channel "production"), always against the live server.
// Usage: npm run ota -- "what changed"
import { spawnSync } from "node:child_process";

const message = process.argv.slice(2).join(" ") || "Update";
const r = spawnSync("npx", ["eas-cli@latest", "update", "--channel", "production", "--environment", "production", "--platform", "android", "--message", JSON.stringify(message)], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, EXPO_PUBLIC_API_URL: "https://project-dms-kappa.vercel.app" },
});
process.exit(r.status ?? 1);
