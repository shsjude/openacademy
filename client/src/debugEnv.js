// debugEnv.js
export function debugEnv() {
  // CRA replaces process.env at build-time
  return {
    NODE_ENV: process.env.NODE_ENV,
    REACT_APP_API_URL: process.env.REACT_APP_API_URL,
    REACT_APP_COGNITO_REDIRECT_URI: process.env.REACT_APP_COGNITO_REDIRECT_URI,
    REACT_APP_COGNITO_CLIENT_ID: process.env.REACT_APP_COGNITO_CLIENT_ID,
    REACT_APP_COGNITO_DOMAIN: process.env.REACT_APP_COGNITO_DOMAIN,
  };
}
