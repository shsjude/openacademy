import { redactPublicDemo } from "../security/demoIdentity.js";
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
const bucket=process.env.AWS_AVATAR_BUCKET;
const s3=new S3Client({region:process.env.AWS_AVATAR_REGION||process.env.AWS_REGION});
async function hydrate(value) {
 if(!value||typeof value!=='object'||value instanceof Date||Buffer.isBuffer(value))return value;
 if(Array.isArray(value))return Promise.all(value.map(hydrate));
 const out={...value};
 await Promise.all(Object.entries(out).map(async([key,v])=>{
  if(key==='avatar_url'&&typeof v==='string'&&bucket&&v.startsWith(`s3://${bucket}/avatars/`)){
   out[key]=await getSignedUrl(s3,new GetObjectCommand({Bucket:bucket,Key:v.slice(`s3://${bucket}/`.length)}),{expiresIn:3600});
  }else if(v&&typeof v==='object')out[key]=await hydrate(v);
 }));
 return out;
}
// Sign only avatar fields already returned by authorized application routes.
export function privateAvatars(req,res,next){
 const send=res.json.bind(res);
 res.json=(body)=>{hydrate(body).then(value=>{if(req.publicDemo){res.setHeader('Cache-Control','no-store');res.vary('Cookie');res.vary('Authorization');}return send(req.publicDemo?redactPublicDemo(value):value);}).catch(next);return res;};next();
}
