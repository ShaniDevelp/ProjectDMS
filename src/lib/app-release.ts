/**
 * The Android app shipped with the website (public/downloads). APK_URL / APK_VERSION / APK_SIZE in the environment
 * override it, e.g. to point at an EAS build. `url: null` means there is no APK yet.
 */
export const APP_RELEASE: { url: string | null; version: string; size: string } = {
  url: "/downloads/bayyan.apk",
  version: "1.0.0",
  size: "50 MB",
};
