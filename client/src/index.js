// client/src/index.js
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

import { AuthProvider } from "react-oidc-context";
import cognitoConfig from "./config/cognito";

import { ThemeProvider } from "@mui/material/styles";
import { CssBaseline } from "@mui/material";

//import { debugEnv } from "./debugEnv";

import "./index.css";
import { theme } from "./theme";

// ✅ DEBUG — safe, runs once at startup
//console.log("🔎 FRONTEND ENV DEBUG:", debugEnv());

const root = ReactDOM.createRoot(document.getElementById("root"));

root.render(
  <React.StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider {...cognitoConfig}>
        <App />
      </AuthProvider>
    </ThemeProvider>
  </React.StrictMode>
);
