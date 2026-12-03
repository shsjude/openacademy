// C:\Users\otunb\openacademy\client\src\utils\cognitoLogout.js
export function logout() {
  const clientId =
    process.env.REACT_APP_COGNITO_CLIENT_ID;

  const domain = `https://${process.env.REACT_APP_COGNITO_DOMAIN}`;

  const redirect = encodeURIComponent(
    process.env.REACT_APP_COGNITO_LOGOUT_REDIRECT_URI ||
      "http://localhost:3000/login"
  );

  window.location.href = `${domain}/logout?client_id=${clientId}&logout_uri=${redirect}`;
}
