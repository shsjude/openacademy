import React, { useState } from "react";
import {
  Box,
  Button,
  Card,
  TextField,
  Typography,
  Divider,
  Stack,
} from "@mui/material";
import SchoolIcon from "@mui/icons-material/School";
import LockIcon from "@mui/icons-material/Lock";
import { useAuth } from "react-oidc-context";

export default function Login() {
  const auth = useAuth();
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLogin = async () => {
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      // Keep existing behavior so nothing breaks
      alert("Enter your email");
      return;
    }

    setIsSubmitting(true);

    
// ✅ Preflight: if email is NOT in our DB, do NOT redirect to Cognito (prevents OTP being sent)
try {
  const API_BASE = (process.env.REACT_APP_API_URL || "").replace(/\/$/, "");
  const resp = await fetch(`${API_BASE}/auth/preflight-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: trimmedEmail }),
  });

  if (resp.status === 404) {
    setIsSubmitting(false);
    alert("User not found. Please contact your school administrator.");
    return;
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    console.error("Preflight login failed:", resp.status, text);
    setIsSubmitting(false);
    alert("Unable to start sign-in. Please try again.");
    return;
  }
} catch (e) {
  console.error("Preflight login error:", e);
  setIsSubmitting(false);
  alert("Unable to start sign-in. Please try again.");
  return;
}

auth
      .signinRedirect({
        extraQueryParams: {
          login_hint: trimmedEmail,
        },
      })
      .catch((err) => {
        console.error("Login error", err);
        alert("There was a problem starting the sign-in. Please try again.");
        setIsSubmitting(false);
      });
  };

  const handleKeyPress = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleLogin();
    }
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        px: 2,
        background: (theme) =>
          `linear-gradient(135deg, ${theme.palette.grey[100]}, ${theme.palette.grey[200]})`,
      }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: 960,
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1.1fr 1fr" },
          gap: 4,
          alignItems: "stretch",
        }}
      >
        {/* LEFT: LOGIN CARD */}
        <Card
          elevation={6}
          sx={{
            p: { xs: 3, md: 4 },
            borderRadius: 3,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
          }}
        >
          <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 3 }}>
            <Box
              sx={{
                width: 52,
                height: 52,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: (theme) => theme.palette.primary.light + "33",
              }}
            >
              <SchoolIcon sx={{ fontSize: 32, color: "primary.main" }} />
            </Box>
            <Box>
              <Typography variant="h5" fontWeight="bold">
                SkoolHarbor
              </Typography>
              <Typography variant="body2" sx={{ opacity: 0.7 }}>
                Secure portal for school leaders, teachers,
                guardians, and students.
              </Typography>
            </Box>
          </Stack>

          <Divider sx={{ mb: 3 }} />

          <Box sx={{ mb: 3 }}>
            <Typography variant="h6" sx={{ mb: 0.5 }}>
              Sign in to your account
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.7 }}>
              Use your school email address to access attendance, grades,
              communication, and more.
            </Typography>
          </Box>

          <Box sx={{ mb: 3 }}>
            <TextField
              label="School email"
              type="email"
              fullWidth
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyPress={handleKeyPress}
              sx={{ mb: 1.5 }}
            />
            <Typography variant="caption" sx={{ opacity: 0.7 }}>
              This is the same email your school uses for SchoolConnect
              notifications.
            </Typography>
          </Box>

          <Button
            variant="contained"
            size="large"
            startIcon={<LockIcon />}
            fullWidth
            sx={{
              py: 1.4,
              textTransform: "none",
              fontWeight: 600,
              fontSize: 15,
              borderRadius: 2,
            }}
            onClick={handleLogin}
            disabled={isSubmitting}
          >
            {isSubmitting ? "Redirecting to Cognito..." : "Sign in"}
          </Button>

          <Typography
            variant="caption"
            sx={{ mt: 2, opacity: 0.7, textAlign: "center" }}
          >
            Having trouble signing in? Contact your school&apos;s IT
            or administration team.
          </Typography>
        </Card>

        {/* RIGHT: BRAND PANEL (DESKTOP ONLY) */}
        <Box
          sx={{
            display: { xs: "none", md: "flex" },
            flexDirection: "column",
            justifyContent: "center",
            px: 3,
          }}
        >
          <Typography
            variant="overline"
            sx={{ letterSpacing: 1.2, opacity: 0.7 }}
          >
           {/* SCHOOLCONNECT LMS */}
          </Typography>

          <Typography
            variant="h4"
            fontWeight="bold"
            sx={{ mt: 1, mb: 2, lineHeight: 1.2 }}
          >
            Student-centered LMS Built for K–12 schools 
          </Typography>

          <Typography variant="body1" sx={{ opacity: 0.8, mb: 2 }}>
            Move beyond paper records with a context-aware LMS that unifies attendance, grades, curriculum, reporting, and communication in one place. Built for school leaders, teachers, families, and students. Our platform documents every step of each learner’s journey. We provide a secure, permanent record that can stand the test of time.
          </Typography>

          <Typography variant="body2" sx={{ opacity: 0.7 }}>
            Secure, cloud-based, and mobile-friendly so that every
            learner&apos;s story is documented and accessible over time.
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
