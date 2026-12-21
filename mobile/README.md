# Bayyan field app

React Native (Expo SDK 58) app for **salespeople** and **delivery men**. It is one app: the role you sign in with picks the screens. It talks to the Bayyan server (the Next.js app in the parent folder) through `/api/m/*`, using the same session as the website, sent as a bearer token.

## Requirements

- Node.js **22.13 or newer**. Expo SDK 58 does not support Node 20.
- The Bayyan server running and reachable from the phone.

## Setup

```bash
cd mobile
npm install
cp .env.example .env    # set EXPO_PUBLIC_API_URL to the server address
npx expo start
```

On a phone, `localhost` is the phone itself. Use your computer's LAN IP (e.g. `http://192.168.1.10:3001`) and run the server on all interfaces (`next dev -H 0.0.0.0 -p 3001`). In production, use the HTTPS address of the deployed site.

## Push notifications

Push needs a development or store build. Expo Go on Android cannot receive remote push.

1. `npx eas-cli@latest init`. This links the app to an EAS project and writes `extra.eas.projectId` into `app.json`.
2. Set up Android push credentials (FCM) in EAS: `npx eas-cli@latest credentials`.
3. Build with `npx eas-cli@latest build --profile development --platform android` (or `preview` / `production`).

Until then the app runs normally, without push. The server sends a push wherever it already creates an in-app notification, for example when a delivery is assigned.

## Checks

```bash
npx tsc --noEmit
npx eslint src
npx expo-doctor
```
