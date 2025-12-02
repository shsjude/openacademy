import React, { useState } from "react";
import { Box, Button, Card, TextField, Typography } from "@mui/material";
import SchoolIcon from "@mui/icons-material/School";
import LockIcon from "@mui/icons-material/Lock";
import { useAuth } from "react-oidc-context";

export default function Login() {
  const auth = useAuth();
  const [email, setEmail] = useState("");

  const handleLogin = () => {
    if (!email.trim()) {
      alert("Enter your email");
      return;
    }

    auth.signinRedirect({
      extraQueryParams: {
        login_hint: email
      }
    });
  };

  return (
    <Box
      sx={{
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      <Card sx={{ padding: 5, width: 420, textAlign: "center" }}>
        <SchoolIcon sx={{ fontSize: 60, color: "#1976d2", mb: 2 }} />

        <Typography variant="h5" gutterBottom fontWeight="bold">
          SchoolConnect
        </Typography>

        <Typography variant="body2" sx={{ mb: 3 }}>
          Enter your email
        </Typography>

        <TextField
          label="Email"
          fullWidth
          sx={{ mb: 2 }}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <Button
          variant="contained"
          size="large"
          startIcon={<LockIcon />}
          fullWidth
          sx={{ py: 1.3 }}
          onClick={handleLogin}
        >
          Sign In with Cognito
        </Button>
      </Card>
    </Box>
  );
}
