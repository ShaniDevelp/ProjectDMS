// Firebase's google-services.json is kept out of git: EAS Build gets it from the secret file variable
// GOOGLE_SERVICES_JSON; local builds use mobile/google-services.json (gitignored).
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
  },
});
