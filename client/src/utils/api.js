// client/src/utils/api.js
// Canonical API base URL helper.
// - Uses CRA build-time env: REACT_APP_API_URL
// - Never falls back to localhost
// - If REACT_APP_API_URL is missing, API_BASE becomes "" (relative requests)

export const API_BASE = (process.env.REACT_APP_API_URL || "").replace(/\/$/, "");

// The API-host-only cookie carries a server-authorized, opaque demo session.
if(typeof window!=="undefined"&&!window.__skoolharborApiCredentials){
 window.__skoolharborApiCredentials=true;
 const nativeFetch=window.fetch.bind(window);
 window.fetch=(input,init={})=>{
  const url=new URL(typeof input==='string'?input:input.url,window.location.origin);
  if(API_BASE&&url.origin===new URL(API_BASE,window.location.origin).origin)return nativeFetch(input,{...init,credentials:'include'});
  return nativeFetch(input,init);
 };
}
