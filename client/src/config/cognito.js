// client/src/config/cognito.js
import { WebStorageStateStore } from "oidc-client-ts";

const cognitoConfig = {
  authority:
    process.env.REACT_APP_COGNITO_AUTHORITY,
  client_id: process.env.REACT_APP_COGNITO_CLIENT_ID,
  redirect_uri:
    process.env.REACT_APP_COGNITO_REDIRECT_URI || "http://localhost:3000/callback",
  response_type: "code",
  scope: "openid email profile",
  disablePKCE: false,
  loadUserInfo: true,

  // ✅ CRITICAL: share login state across tabs (sessionStorage does NOT)
  userStore: new WebStorageStateStore({ store: window.localStorage }),

  // ✅ Recommended: makes multi-tab redirects/state handling more reliable
  stateStore: new WebStorageStateStore({ store: window.localStorage }),
};

export default cognitoConfig;
