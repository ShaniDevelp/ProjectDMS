/**
 * The current Android app. APK_URL / APK_VERSION / APK_SIZE / APK_MIN_VERSION in the environment override it,
 * so a new APK needs no code change. Releases live on GitHub Releases, not in the repo. `url: null` means there is no APK yet.
 * `min` is the oldest version still allowed to run: older apps are told they must update.
 */
export const APP_RELEASE: { url: string | null; version: string; size: string; min: string } = {
  url: "https://github.com/ShaniDevelp/ProjectDMS/releases/download/v1.1.0/bayyan-1.1.0.apk",
  version: "1.1.0",
  size: "35 MB",
  min: "1.0.0",
};

const clean = (v: string | undefined) => v?.trim().replace(/^v/, "") || undefined;

/** The release to offer, read from the environment at call time (call after `connection()` in pages). */
export function currentRelease() {
  const url = process.env.APK_URL?.trim();
  if (!url) return APP_RELEASE;
  const version = clean(process.env.APK_VERSION) ?? APP_RELEASE.version;
  return {
    url,
    version,
    size: process.env.APK_SIZE?.trim() ?? "",
    min: clean(process.env.APK_MIN_VERSION) ?? APP_RELEASE.min,
  };
}

/** Compare dotted versions: negative when a < b. */
export function compareVersions(a: string, b: string) {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
