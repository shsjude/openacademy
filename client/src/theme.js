// client/src/theme.js
import { createTheme } from "@mui/material/styles";

/**
 * Premium system font stack (fast, crisp everywhere).
 * NOTE: We are NOT changing your colors. Only typography + UI polish.
 */
const fontSans =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "Apple Color Emoji", "Segoe UI Emoji"';

const fontMono =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

const themeBase = createTheme({
  palette: {
    mode: "light",
    background: {
      default: "#f8fafc",
      paper: "#ffffff",
    },
    text: {
      primary: "#0f172a",
      secondary: "#475569",
    },
    primary: {
      main: "#2563eb", // blue-600 (KEEP)
    },
    secondary: {
      main: "#7c3aed", // violet-600 (KEEP)
    },
    success: { main: "#16a34a" },
    warning: { main: "#f59e0b" },
    error: { main: "#ef4444" },
    divider: "rgba(15, 23, 42, 0.12)", // KEEP
  },

  shape: { borderRadius: 12 },

  typography: {
    fontFamily: fontSans,

    // Better hierarchy + rhythm (Netflix/Apple-level)
    // Keep your bold headings, but refine sizing + line-height + letter spacing
    h1: {
      fontWeight: 900,
      letterSpacing: "-0.05em",
      fontSize: "2.15rem",
      lineHeight: 1.12,
    },
    h2: {
      fontWeight: 900,
      letterSpacing: "-0.045em",
      fontSize: "1.85rem",
      lineHeight: 1.14,
    },
    h3: {
      fontWeight: 850,
      letterSpacing: "-0.035em",
      fontSize: "1.55rem",
      lineHeight: 1.18,
    },
    h4: {
      fontWeight: 850,
      letterSpacing: "-0.03em",
      fontSize: "1.28rem",
      lineHeight: 1.22,
    },
    h5: {
      fontWeight: 800,
      letterSpacing: "-0.02em",
      fontSize: "1.08rem",
      lineHeight: 1.28,
    },
    h6: {
      fontWeight: 800,
      letterSpacing: "-0.015em",
      fontSize: "0.98rem",
      lineHeight: 1.32,
    },

    subtitle1: {
      fontWeight: 750,
      letterSpacing: "-0.01em",
      lineHeight: 1.35,
    },
    subtitle2: {
      fontWeight: 750,
      letterSpacing: "-0.01em",
      lineHeight: 1.35,
    },

    body1: {
      fontSize: "0.95rem",
      lineHeight: 1.7,
      letterSpacing: "-0.01em",
    },
    body2: {
      fontSize: "0.875rem",
      lineHeight: 1.7,
      letterSpacing: "-0.005em",
    },

    caption: {
      fontSize: "0.78rem",
      lineHeight: 1.5,
      letterSpacing: "-0.005em",
    },

    button: {
      textTransform: "none",
      fontWeight: 850,
      letterSpacing: "-0.01em",
    },

    // handy if you ever render code-ish strings
    fontFamilyMonospace: fontMono,
  },
});

export const theme = createTheme(themeBase, {
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        html: {
          WebkitFontSmoothing: "antialiased",
          MozOsxFontSmoothing: "grayscale",
          textRendering: "geometricPrecision",
          textSizeAdjust: "100%",
        },
        body: {
          fontFamily: fontSans,
        },

        // Premium selection (uses your primary blue, so still aligned)
        "::selection": {
          background: "rgba(37, 99, 235, 0.18)",
        },
      },
    },

    // Buttons: consistent sizing, better hover/active micro-interactions
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 999,
          fontWeight: 850,
          letterSpacing: "-0.01em",
          paddingLeft: 16,
          paddingRight: 16,
          paddingTop: 9,
          paddingBottom: 9,
          lineHeight: 1.2,
          transition:
            "transform 120ms ease, box-shadow 140ms ease, background-color 140ms ease, border-color 140ms ease",
        },

        contained: {
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.10)",
          "&:hover": {
            boxShadow: "0 10px 26px rgba(15, 23, 42, 0.14)",
            transform: "translateY(-1px)",
          },
          "&:active": {
            transform: "translateY(0px)",
            boxShadow: "0 1px 2px rgba(15, 23, 42, 0.10)",
          },
        },

        outlined: {
          borderColor: "rgba(15, 23, 42, 0.14)",
          backgroundColor: "rgba(255, 255, 255, 0.65)",
          backdropFilter: "saturate(180%) blur(8px)",
          "&:hover": {
            borderColor: "rgba(15, 23, 42, 0.22)",
            backgroundColor: "rgba(255, 255, 255, 0.78)",
          },
        },

        text: {
          "&:hover": {
            backgroundColor: "rgba(37, 99, 235, 0.06)",
          },
        },
      },
    },

    // IconButton: subtle hover (again uses primary blue tint)
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 14,
          transition: "background-color 140ms ease, transform 120ms ease",
          "&:hover": {
            backgroundColor: "rgba(37, 99, 235, 0.06)",
            transform: "translateY(-1px)",
          },
          "&:active": {
            transform: "translateY(0px)",
          },
        },
      },
    },

    // Paper/Card: add borders + nicer shadows for depth consistency
    MuiPaper: {
      styleOverrides: {
        root: {
          borderRadius: 16,
          border: "1px solid rgba(15, 23, 42, 0.08)",
          backgroundImage: "none",
        },
        elevation1: {
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
        },
        elevation2: {
          boxShadow: "0 10px 26px rgba(15, 23, 42, 0.10)",
        },
        elevation3: {
          boxShadow: "0 14px 34px rgba(15, 23, 42, 0.12)",
        },
      },
    },

    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 18,
          border: "1px solid rgba(15, 23, 42, 0.08)",
          boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
        },
      },
    },

    // Chips: consistent weight + soft border
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 999,
          fontWeight: 750,
          border: "1px solid rgba(15, 23, 42, 0.10)",
        },
      },
    },

    // Inputs: improved focus ring + hover border + consistent padding
    MuiTextField: {
      defaultProps: {
        variant: "outlined",
        size: "small",
      },
    },

    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 14,
          backgroundColor: "rgba(255,255,255,0.92)",
          transition: "box-shadow 120ms ease, border-color 120ms ease",
          "&:hover .MuiOutlinedInput-notchedOutline": {
            borderColor: "rgba(15, 23, 42, 0.20)",
          },
          "&.Mui-focused": {
            boxShadow: "0 0 0 4px rgba(37, 99, 235, 0.18)",
          },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
            borderColor: themeBase.palette.primary.main,
          },
        },
        notchedOutline: {
          borderColor: "rgba(15, 23, 42, 0.12)",
        },
        input: {
          paddingTop: 10,
          paddingBottom: 10,
        },
      },
    },

    MuiInputLabel: {
      styleOverrides: {
        root: {
          fontWeight: 750,
          letterSpacing: "-0.01em",
        },
      },
    },

    // Tables: cleaner head + row hover + consistent borders
    MuiTableHead: {
      styleOverrides: {
        root: {
          backgroundColor: "#f8fafc", // KEEP
        },
      },
    },

    MuiTableCell: {
      styleOverrides: {
        head: {
          fontWeight: 900,
          letterSpacing: "-0.01em",
          color: "#0f172a",
          borderBottom: "1px solid rgba(15, 23, 42, 0.10)",
        },
        body: {
          borderBottom: "1px solid rgba(15, 23, 42, 0.08)",
        },
      },
    },

    MuiTableRow: {
      styleOverrides: {
        root: {
          transition: "background-color 120ms ease",
          "&:hover": {
            backgroundColor: "rgba(37, 99, 235, 0.035)",
          },
        },
      },
    },

    // Divider: slightly softer
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: "rgba(15, 23, 42, 0.10)",
        },
      },
    },

    // Tooltip: nicer typography + radius
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          borderRadius: 12,
          fontWeight: 750,
          padding: "10px 12px",
          backgroundColor: "rgba(15, 23, 42, 0.92)",
        },
      },
    },

    // Dialog: feels more premium
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 20,
          border: "1px solid rgba(15, 23, 42, 0.10)",
          boxShadow: "0 18px 48px rgba(15, 23, 42, 0.18)",
        },
      },
    },

    // Menu: consistent with dialogs/cards
    MuiMenu: {
      styleOverrides: {
        paper: {
          borderRadius: 16,
          border: "1px solid rgba(15, 23, 42, 0.10)",
          boxShadow: "0 14px 34px rgba(15, 23, 42, 0.14)",
        },
      },
    },

    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          fontWeight: 750,
          "&:hover": {
            backgroundColor: "rgba(37, 99, 235, 0.045)",
          },
        },
      },
    },

    // Alerts: cleaner rounding, better weight
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 16,
          fontWeight: 750,
          border: "1px solid rgba(15, 23, 42, 0.10)",
        },
      },
    },
  },
});
