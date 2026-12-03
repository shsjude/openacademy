import React from 'react';
export default function GoogleButton({onClick,disabled=false,label='Sign in with Google'}){return <button className="google-signin" type="button" onClick={onClick} disabled={disabled}><img src="/brand/google-g.png" width="18" height="18" alt="" aria-hidden="true"/><span>{label}</span></button>;}
