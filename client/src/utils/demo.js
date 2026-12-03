import { API_BASE } from './api';
export async function clearDemoSession(token){
 if(localStorage.getItem('demo_active')!=='1')return;
 try{await fetch(`${API_BASE}/demo/logout`,{method:'POST',credentials:'include',headers:{Authorization:`Bearer ${token||''}`}});}catch{}
 localStorage.removeItem('demo_active');
}
export async function chooseDemoPortal(role,token){
 const r=await fetch(`${API_BASE}/demo/session`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({role})});
 const data=await r.json();if(!r.ok)throw new Error(data.message||data.error||'Unable to select this portal');
 localStorage.setItem('app_user',JSON.stringify(data));localStorage.setItem('demo_active','1');
 window.location.assign(data.dashboard);
}
export async function leaveDemo(auth){
 await clearDemoSession(auth.user?.id_token);await auth.removeUser();localStorage.removeItem('app_user');
 const domain=process.env.REACT_APP_COGNITO_DOMAIN;
 window.location.assign(`https://${domain}/logout?client_id=${encodeURIComponent(process.env.REACT_APP_COGNITO_CLIENT_ID)}&logout_uri=${encodeURIComponent(window.location.origin+'/login')}`);
}
