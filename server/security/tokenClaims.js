// Called only after signature, issuer, algorithm and expiry verification.
export function assertTokenClaims(claims, clientId = process.env.COGNITO_CLIENT_ID) {
  if (!clientId) throw Object.assign(new Error("COGNITO_CLIENT_ID not configured"), { statusCode: 500 });
  // Existing portals send Cognito ID tokens; access tokens bind via client_id.
  const valid = claims?.token_use === "id"
    ? claims.aud === clientId
    : claims?.token_use === "access" && claims.client_id === clientId;
  if (!valid || typeof claims.sub !== "string" || !claims.sub) {
    throw Object.assign(new Error("Invalid token audience or token use"), { statusCode: 401 });
  }
  return claims;
}
