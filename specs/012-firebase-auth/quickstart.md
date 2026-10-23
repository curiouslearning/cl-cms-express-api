# Quickstart: Firebase Authentication sign-in

1. **Mock** (default): `AUTH_PROVIDER=mock`. `POST /api/session {"role":"admin"}`.
2. **Dedicated project**: in the Firebase console of the CMS test project enable Authentication → Google, add the SPA
   origin to Authorized domains, then
   `AUTH_PROVIDER=firebase FIREBASE_PROJECT_ID=<project> FIREBASE_WEB_API_KEY=<web api key>
   FIREBASE_AUTH_DOMAIN=<project>.firebaseapp.com` (no `FIREBASE_TENANT_ID`).
3. **Common project** (Identity Platform, multi-tenancy on): create a tenant for the CMS with Google enabled, then the
   same variables with the shared project's values plus `FIREBASE_TENANT_ID=<cms tenant id>`.
4. `GET /api/me` shows `firebase` config; the SPA signs in and posts `{ "idToken" }`. The email must be on the
   allowlist (`CMS_DEPLOYMENT=test` adds the M23 admins).
