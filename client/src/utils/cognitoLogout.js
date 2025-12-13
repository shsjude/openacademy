//C:\Users\otunb\openacademy\client\src\utils\cognitoLogout.js
export function logout() {
  const clientId = "20ona6d57d8e8u12bluk4thfhl";
  const domain = "https://af-south-1iz8novkik.auth.af-south-1.amazonaws.com";
  const redirect = encodeURIComponent("http://localhost:3000/login");

  window.location.href = `${domain}/logout?client_id=${clientId}&logout_uri=${redirect}`;
}
