import express from 'express';
import {verifyCognitoTokenFromHeader} from '../middleware/authMiddleware.js';
import {demoEnabled,identityForClaims,loadDemoPersona,selectDemoPersona,endDemoSession,publicUser,roleLabels} from '../security/demoIdentity.js';
const router=express.Router();
export async function demoRequestContext(req,res,next){
 if(!demoEnabled()||(!req.headers.authorization&&!req.query.token))return next();
 try{
  const claims=await verifyCognitoTokenFromHeader(req);
  const identity=await identityForClaims(req.db,claims);
  req.authIdentity=identity;
  if(identity?.demo_visitor){
   req.publicDemo=true;
   if(/^\/superadmin(?:\/|$)/i.test(req.path))return res.status(403).json({error:'PRIVATE_ADMINISTRATION_ONLY',message:'Platform administration requires a privately authorized account.'});
   req.demoPersona=await loadDemoPersona(req,identity);
   const path=req.path;
   const sessionAction=['/auth/resolve-user','/demo/session','/demo/logout'].includes(path);
   if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!sessionAction)return res.status(403).json({error:'DEMO_READ_ONLY',message:'This public demonstration is read-only. Private institutional deployments support authorized editing.'});
   if(['force','regenerate','rebuild'].some(k=>['true','1'].includes(String(req.query[k]||''))))return res.status(403).json({error:'DEMO_READ_ONLY'});
  }
  return next();
 }catch(e){next(e);}
}
router.get('/config',(req,res)=>res.json({enabled:demoEnabled(),googleReady:process.env.GOOGLE_SSO_ENABLED==='true',school:'International School of Ninja',readOnly:true}));
router.use(async(req,res,next)=>{
 if(!demoEnabled())return res.status(404).json({error:'Public demonstration access is disabled'});
 try{
  const claims=await verifyCognitoTokenFromHeader(req);
  const identity=req.authIdentity||await identityForClaims(req.db,claims,{provision:true});
  if(!identity?.demo_visitor)return res.status(403).json({error:'DEMO_IDENTITY_REQUIRED',message:'Use Google for public demonstration access. Private school accounts retain their assigned portal.'});
  req.authIdentity=identity;req.publicDemo=true;next();
 }catch(e){next(e);}
});
router.get('/session',async(req,res,next)=>{
 try{const persona=await loadDemoPersona(req,req.authIdentity);res.json({user:persona?publicUser(persona,{demo:true}):null,roles:Object.entries(roleLabels).map(([role,label])=>({role,label})),school:'International School of Ninja',readOnly:true});}catch(e){next(e);}
});
router.post('/session',async(req,res,next)=>{
 try{const persona=await selectDemoPersona(req,res,req.authIdentity,String(req.body?.role||''));res.json(publicUser(persona,{demo:true}));}catch(e){next(e);}
});
router.post('/logout',async(req,res,next)=>{try{await endDemoSession(req,res);res.json({ok:true});}catch(e){next(e);}});
export default router;
