const cognitoConfig = {
  authority: "https://cognito-idp.af-south-1.amazonaws.com/af-south-1_Iz8NovKIk",
  client_id: "20ona6d57d8e8u12bluk4thfhl",
  redirect_uri: "http://localhost:3000/callback",
  response_type: "code",
  scope: "openid email phone",
  loadUserInfo: true
};

export default cognitoConfig;
