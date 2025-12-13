//C:\Users\otunb\openacademy\client\src\utils\cognitoLogin.js
export function startCognitoLogin() {
  const clientId = "62ah9cldj8euklkvc444bt3r67";
  const redirect = encodeURIComponent("http://localhost:3000/callback");

  window.location.href =
    `https://af-south-1moh5awo44.auth.af-south-1.amazoncognito.com/login?` +
    `client_id=${clientId}` +
    `&response_type=code` +
    `&scope=openid+email+profile+phone` +
    `&redirect_uri=${redirect}`;
}
