import React from 'react';
import {Box,Button,Container,Typography,Stack,Alert} from '@mui/material';
import {useAuth} from 'react-oidc-context';
import GoogleButton from '../components/public/GoogleButton';
import {enterDemo} from '../components/public/ProductChrome';
const googleEnabled=process.env.REACT_APP_GOOGLE_ENABLED==='true';
export default function Login(){
 const auth=useAuth();
 return <Container maxWidth="sm" sx={{py:{xs:6,md:12}}}><Typography component="a" href="/" sx={{fontSize:24,fontWeight:800,textDecoration:'none',color:'#172b45'}}>SkoolHarbor</Typography><Box sx={{mt:6,borderTop:'3px solid #2563eb',pt:4}}><Typography component="h1" variant="h3">Welcome to SkoolHarbor.</Typography><Typography sx={{mt:2,mb:4,color:'text.secondary'}}>Explore International School of Ninja, our fictional demonstration school, or sign in to an authorized private account.</Typography><Stack spacing={2}><GoogleButton disabled={!googleEnabled||auth.isLoading} onClick={()=>enterDemo(auth)}/><Button size="large" variant="outlined" onClick={()=>auth.signinRedirect({extraQueryParams:{identity_provider:'COGNITO'}})}>Continue with email and password</Button></Stack>{!googleEnabled&&<Alert severity="info" sx={{mt:2}}>Google sign-in configuration is being completed. Private school accounts remain available.</Alert>}<Typography variant="body2" sx={{mt:4,color:'text.secondary'}}>The public demo contains fictional records. Do not upload real school or student information.</Typography></Box></Container>;
}
