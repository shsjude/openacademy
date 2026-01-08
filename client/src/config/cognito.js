// client/src/config/cognito.js
import { WebStorageStateStore } from "oidc-client-ts";

const cognitoConfig = {
  authority:
    process.env.REACT_APP_COGNITO_AUTHORITY ||
    "https://cognito-idp.af-south-1.amazonaws.com/af-south-1_Iz8NovKIk",
  client_id: process.env.REACT_APP_COGNITO_CLIENT_ID || "20ona6d57d8e8u12bluk4thfhl",
  redirect_uri:
    process.env.REACT_APP_COGNITO_REDIRECT_URI || "http://localhost:3000/callback",
  response_type: "code",
  scope: "openid email phone",
  loadUserInfo: true,

  // ✅ CRITICAL: share login state across tabs (sessionStorage does NOT)
  userStore: new WebStorageStateStore({ store: window.localStorage }),

  // ✅ Recommended: makes multi-tab redirects/state handling more reliable
  stateStore: new WebStorageStateStore({ store: window.localStorage }),
};

export default cognitoConfig;
