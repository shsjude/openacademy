// C:\Users\otunb\openacademy\client\src\components\RichTextEditorLite.jsx
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Chip,
  Divider,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";

import FormatBoldIcon from "@mui/icons-material/FormatBold";
import FormatItalicIcon from "@mui/icons-material/FormatItalic";
import FormatUnderlinedIcon from "@mui/icons-material/FormatUnderlined";
import FormatListBulletedIcon from "@mui/icons-material/FormatListBulleted";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import FormatIndentIncreaseIcon from "@mui/icons-material/FormatIndentIncrease";
import FormatIndentDecreaseIcon from "@mui/icons-material/FormatIndentDecrease";
import LinkIcon from "@mui/icons-material/Link";
import FormatClearIcon from "@mui/icons-material/FormatClear";
import HorizontalRuleIcon from "@mui/icons-material/HorizontalRule";

/* ========================================================================== */
/*  RichTextEditorLite                                                        */
/* ========================================================================== */
export default function RichTextEditorLite({
  value,
  onChange,
  placeholder = "Type here…",
  disabled = false,
  readOnly = false,
  minHeight = 160,
  pasteLinesAsBullets = true,
}) {
  /* ------------------------------------------------------------------------ */
  /*  Refs                                                                     */
  /* ------------------------------------------------------------------------ */
  const editorRef = useRef(null);
  const lastHtmlRef = useRef("");
  const isFocusedRef = useRef(false);

  /* ------------------------------------------------------------------------ */
  /*  Toolbar state                                                            */
  /* ------------------------------------------------------------------------ */
  const [fontMenuAnchor, setFontMenuAnchor] = useState(null);
  const [headingMenuAnchor, setHeadingMenuAnchor] = useState(null);

  const FONT_SIZES = useMemo(() => [10, 12, 14, 16, 18, 20, 24, 28], []);
  const HEADINGS = useMemo(
    () => [
      { label: "Paragraph", tag: "P" },
      { label: "Heading 1", tag: "H1" },
      { label: "Heading 2", tag: "H2" },
      { label: "Heading 3", tag: "H3" },
    ],
    []
  );

  /* ------------------------------------------------------------------------ */
  /*  Helpers                                                                   */
  /* ------------------------------------------------------------------------ */
  const normalizeForCompare = useCallback((html) => {
    const h = String(html || "");
    return h.replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
  }, []);

  const looksLikeHtml = useCallback((v) => {
    const s = String(v || "").trim();
    if (!s) return false;
    return /<\/?[a-z][\s\S]*>/i.test(s);
  }, []);

  const sanitizeEmptyHtml = useCallback((html) => {
    const h = String(html || "").trim();
    if (!h) return "";

    const textOnly = h.replace(/<\/?[^>]+(>|$)/g, "").replace(/\u00A0/g, " ").trim();
    if (!textOnly.length) return "";

    const normalized = h
      .replace(/\u00A0/g, " ")
      .replace(/<p>\s*<br\s*\/?>\s*<\/p>/gi, "")
      .replace(/<div>\s*<br\s*\/?>\s*<\/div>/gi, "")
      .trim();

    const normalizedText = normalized
      .replace(/<\/?[^>]+(>|$)/g, "")
      .replace(/\u00A0/g, " ")
      .trim();

    if (!normalizedText.length) return "";

    return h;
  }, []);

  /* ------------------------------------------------------------------------ */
  /*  Incoming value normalization                                              */
  /* ------------------------------------------------------------------------ */
  const incomingHtml = useMemo(() => {
    const raw = String(value ?? "");
    if (!raw.trim()) return "";
    if (looksLikeHtml(raw)) return raw;
    return plainTextToHtml(raw);
  }, [value, looksLikeHtml]);

  /* ------------------------------------------------------------------------ */
  /*  Controlled sync                                                           */
  /* ------------------------------------------------------------------------ */
  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const next = String(incomingHtml || "");
    const dom = String(el.innerHTML || "");
    const last = String(lastHtmlRef.current || "");

    const nNext = normalizeForCompare(next);
    const nDom = normalizeForCompare(dom);
    const nLast = normalizeForCompare(last);

    if (isFocusedRef.current) {
      if (nNext && nNext !== nLast && nNext !== nDom) {
        el.innerHTML = next;
        lastHtmlRef.current = next;
      }
      return;
    }

    if (nNext !== nDom) {
      el.innerHTML = next;
    }
    lastHtmlRef.current = next;
  }, [incomingHtml, normalizeForCompare]);

  /* ------------------------------------------------------------------------ */
  /*  Emit                                                                      */
  /* ------------------------------------------------------------------------ */
  const emit = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;

    const raw = el.innerHTML || "";
    const cleaned = sanitizeEmptyHtml(raw);

    lastHtmlRef.current = cleaned;
    onChange?.(cleaned);
  }, [onChange, sanitizeEmptyHtml]);

  /* ------------------------------------------------------------------------ */
  /*  Commands                                                                  */
  /* ------------------------------------------------------------------------ */
  const focusEditor = useCallback(() => {
    if (editorRef.current) editorRef.current.focus();
  }, []);

  const exec = useCallback(
    (command, arg) => {
      if (disabled || readOnly) return;
      focusEditor();
      try {
        document.execCommand(command, false, arg);
      } catch (e) {
        console.warn("execCommand failed:", command, e);
      }
      emit();
    },
    [disabled, readOnly, focusEditor, emit]
  );

  const insertHtml = useCallback(
    (html) => {
      if (disabled || readOnly) return;
      focusEditor();
      try {
        document.execCommand("insertHTML", false, html);
      } catch (e) {
        const el = editorRef.current;
        if (el) el.innerHTML = (el.innerHTML || "") + html;
      }
      emit();
    },
    [disabled, readOnly, focusEditor, emit]
  );

  // ✅ Insert horizontal divider inside content
  const insertDivider = useCallback(() => {
    if (disabled || readOnly) return;
    focusEditor();
    try {
      document.execCommand("insertHorizontalRule");
    } catch (e) {
      insertHtml("<hr/>");
      return;
    }
    emit();
  }, [disabled, readOnly, focusEditor, emit, insertHtml]);

  /* ------------------------------------------------------------------------ */
  /*  Font size + headings (safe execCommand-based implementation)              */
  /* ------------------------------------------------------------------------ */
  const replaceFontTagsWithSpan = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;

    // Convert legacy <font> tags to <span> while preserving children/styles.
    // We only *need* to replace those created by execCommand('fontSize', ...)
    // but doing all <font> makes output cleaner.
    const fonts = root.querySelectorAll("font");
    fonts.forEach((f) => {
      const span = document.createElement("span");

      // Preserve existing inline styles if any
      const existingStyle = f.getAttribute("style");
      if (existingStyle) span.setAttribute("style", existingStyle);

      // Preserve color/face/size attributes if present (optional)
      const color = f.getAttribute("color");
      const face = f.getAttribute("face");
      if (color) span.style.color = color;
      if (face) span.style.fontFamily = face;

      // Move children
      while (f.firstChild) span.appendChild(f.firstChild);

      f.replaceWith(span);
    });
  }, []);

  const setSelectionFontSizePx = useCallback(
    (px) => {
      if (disabled || readOnly) return;
      focusEditor();

      try {
        // Helps some browsers produce inline CSS instead of tags (not universally supported)
        document.execCommand("styleWithCSS", false, true);
      } catch (e) {
        // ignore
      }

      try {
        // execCommand fontSize only accepts 1..7. Use 7 then replace.
        document.execCommand("fontSize", false, "7");
      } catch (e) {
        console.warn("fontSize failed:", e);
        return;
      }

      const root = editorRef.current;
      if (!root) return;

      // Replace ONLY the new size=7 <font> nodes with a span font-size in px
      const fonts = root.querySelectorAll('font[size="7"]');
      fonts.forEach((f) => {
        const span = document.createElement("span");
        span.style.fontSize = `${px}px`;

        // Preserve other presentational attrs (rare but safe)
        const color = f.getAttribute("color");
        const face = f.getAttribute("face");
        if (color) span.style.color = color;
        if (face) span.style.fontFamily = face;

        while (f.firstChild) span.appendChild(f.firstChild);
        f.replaceWith(span);
      });

      // Clean any remaining <font> tags (optional but keeps HTML clean)
      replaceFontTagsWithSpan();

      emit();
    },
    [disabled, readOnly, focusEditor, emit, replaceFontTagsWithSpan]
  );

  const setHeading = useCallback(
    (tag) => {
      if (disabled || readOnly) return;
      focusEditor();

      // formatBlock expects a block tag like "H1" / "P"
      // Some browsers prefer "<H1>" format; both are commonly accepted.
      try {
        document.execCommand("formatBlock", false, tag);
      } catch (e) {
        try {
          document.execCommand("formatBlock", false, `<${tag}>`);
        } catch (e2) {
          console.warn("formatBlock failed:", tag, e2);
        }
      }

      emit();
    },
    [disabled, readOnly, focusEditor, emit]
  );

  /* ------------------------------------------------------------------------ */
  /*  Events                                                                    */
  /* ------------------------------------------------------------------------ */
  const onKeyDown = useCallback(
    (e) => {
      if (disabled || readOnly) return;
      if (e.key === "Tab") {
        e.preventDefault();
        if (e.shiftKey) exec("outdent");
        else exec("indent");
      }
    },
    [disabled, readOnly, exec]
  );

  const addLink = useCallback(() => {
    if (disabled || readOnly) return;
    const url = window.prompt("Enter link URL (https://...)");
    if (!url) return;
    exec("createLink", url);
  }, [disabled, readOnly, exec]);

  const onPaste = useCallback(
    (e) => {
      if (disabled || readOnly) return;

      // block image paste blobs
      const items = e.clipboardData?.items || [];
      for (const it of items) {
        if (it.type && it.type.startsWith("image/")) {
          e.preventDefault();
          return;
        }
      }

      const plain = e.clipboardData?.getData("text/plain") || "";
      const html = e.clipboardData?.getData("text/html") || "";
      const looksPlainOnly = plain && !html;

      if (pasteLinesAsBullets && looksPlainOnly && plain.includes("\n")) {
        const lines = plain
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);

        if (lines.length >= 2) {
          e.preventDefault();
          const ul = `<ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`;
          insertHtml(ul);
          return;
        }
      }

      // Let browser paste, then emit + cleanup <font> tags if any were introduced
      setTimeout(() => {
        replaceFontTagsWithSpan();
        emit();
      }, 0);
    },
    [disabled, readOnly, pasteLinesAsBullets, emit, insertHtml, replaceFontTagsWithSpan]
  );

  /* ------------------------------------------------------------------------ */
  /*  READ-ONLY renderer                                                        */
  /* ------------------------------------------------------------------------ */
  if (readOnly) {
    const raw = String(value || "").trim();
    const html = looksLikeHtml(raw) ? raw : raw ? plainTextToHtml(raw) : "";
    const textOnly = html.replace(/<\/?[^>]+(>|$)/g, "").replace(/\u00A0/g, " ").trim();

    return (
      <Box
        sx={{
          minHeight,
          px: 1.5,
          py: 1.25,
          border: "1px solid rgba(226,232,240,0.9)",
          borderRadius: 2,
          backgroundColor: "#ffffff",
          fontSize: 14,
          lineHeight: 1.7,
          color: "text.primary",
          "& ul": { paddingLeft: "1.25rem", margin: "0.25rem 0" },
          "& ol": { paddingLeft: "1.25rem", margin: "0.25rem 0" },
          "& p": { margin: "0.25rem 0" },
          "& li": { margin: "0.15rem 0" },
          "& a": { color: "#2563eb" },

          // Headings spacing (keeps output nice)
          "& h1, & h2, & h3": { margin: "0.5rem 0 0.25rem" },

          // ✅ thicker divider
          "& hr": {
            border: 0,
            borderTop: "2px solid rgba(148,163,184,0.9)",
            margin: "14px 0",
          },
        }}
      >
        {textOnly.length ? (
          <Box dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            No description provided.
          </Typography>
        )}
      </Box>
    );
  }

  /* ------------------------------------------------------------------------ */
  /*  EDIT MODE UI                                                              */
  /* ------------------------------------------------------------------------ */
  return (
    <Box>
      {/* =============================== Toolbar ============================== */}
      <Stack
        direction="row"
        spacing={0.5}
        alignItems="center"
        sx={{
          px: 1,
          py: 0.75,
          border: "1px solid rgba(226,232,240,0.9)",
          borderBottom: "none",
          borderTopLeftRadius: 12,
          borderTopRightRadius: 12,
          backgroundColor: "#ffffff",
          opacity: disabled ? 0.7 : 1,

          // ✅ floating toolbar (stays visible on page scroll)
          position: "sticky",
          zIndex: 20,
          top: (theme) => {
            const mh = theme?.mixins?.toolbar?.minHeight;
            const base = typeof mh === "number" ? mh : 64;
            return base + 8; // sits nicely under a fixed app bar
          },
          boxShadow: "0 6px 18px rgba(15,23,42,0.08)",
        }}
      >
        {/* Headings */}
        <Tooltip title="Headings">
          <span>
            <Chip
              size="small"
              variant="outlined"
              label="Headings"
              onClick={(e) => setHeadingMenuAnchor(e.currentTarget)}
              disabled={disabled}
              sx={{ borderRadius: 999, cursor: disabled ? "not-allowed" : "pointer" }}
            />
          </span>
        </Tooltip>

        <Menu
          anchorEl={headingMenuAnchor}
          open={Boolean(headingMenuAnchor)}
          onClose={() => setHeadingMenuAnchor(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
          transformOrigin={{ vertical: "top", horizontal: "left" }}
        >
          {HEADINGS.map((h) => (
            <MenuItem
              key={h.tag}
              onClick={() => {
                setHeading(h.tag);
                setHeadingMenuAnchor(null);
              }}
              disabled={disabled}
            >
              {h.label}
            </MenuItem>
          ))}
        </Menu>

        {/* Font sizes */}
        <Tooltip title="Font size">
          <span>
            <Chip
              size="small"
              variant="outlined"
              label="Font"
              onClick={(e) => setFontMenuAnchor(e.currentTarget)}
              disabled={disabled}
              sx={{ borderRadius: 999, cursor: disabled ? "not-allowed" : "pointer" }}
            />
          </span>
        </Tooltip>

        <Menu
          anchorEl={fontMenuAnchor}
          open={Boolean(fontMenuAnchor)}
          onClose={() => setFontMenuAnchor(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
          transformOrigin={{ vertical: "top", horizontal: "left" }}
        >
          {FONT_SIZES.map((px) => (
            <MenuItem
              key={px}
              onClick={() => {
                setSelectionFontSizePx(px);
                setFontMenuAnchor(null);
              }}
              disabled={disabled}
              sx={{ fontSize: px }}
            >
              {px}px
            </MenuItem>
          ))}
        </Menu>

        <Divider flexItem orientation="vertical" sx={{ mx: 0.5 }} />

        <Tooltip title="Bold">
          <span>
            <IconButton size="small" onClick={() => exec("bold")} disabled={disabled}>
              <FormatBoldIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Italic">
          <span>
            <IconButton size="small" onClick={() => exec("italic")} disabled={disabled}>
              <FormatItalicIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Underline">
          <span>
            <IconButton size="small" onClick={() => exec("underline")} disabled={disabled}>
              <FormatUnderlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Divider flexItem orientation="vertical" sx={{ mx: 0.5 }} />

        <Tooltip title="Bulleted list">
          <span>
            <IconButton size="small" onClick={() => exec("insertUnorderedList")} disabled={disabled}>
              <FormatListBulletedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Numbered list">
          <span>
            <IconButton size="small" onClick={() => exec("insertOrderedList")} disabled={disabled}>
              <FormatListNumberedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Divider flexItem orientation="vertical" sx={{ mx: 0.5 }} />

        <Tooltip title="Indent">
          <span>
            <IconButton size="small" onClick={() => exec("indent")} disabled={disabled}>
              <FormatIndentIncreaseIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Outdent">
          <span>
            <IconButton size="small" onClick={() => exec("outdent")} disabled={disabled}>
              <FormatIndentDecreaseIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Divider flexItem orientation="vertical" sx={{ mx: 0.5 }} />

        <Tooltip title="Insert link">
          <span>
            <IconButton size="small" onClick={addLink} disabled={disabled}>
              <LinkIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Clear formatting">
          <span>
            <IconButton size="small" onClick={() => exec("removeFormat")} disabled={disabled}>
              <FormatClearIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Divider flexItem orientation="vertical" sx={{ mx: 0.5 }} />

        <Tooltip title="Insert divider line">
          <span>
            <IconButton size="small" onClick={insertDivider} disabled={disabled}>
              <HorizontalRuleIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>

        <Box sx={{ flexGrow: 1 }} />
        <Chip size="small" variant="outlined" label="Bullets + formatting" sx={{ borderRadius: 999 }} />
      </Stack>

      {/* =============================== Editor =============================== */}
      <Box
        ref={editorRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onInput={() => {
          // keep HTML clean if browser injects <font>
          replaceFontTagsWithSpan();
          emit();
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={() => {
          replaceFontTagsWithSpan();
          emit();
          isFocusedRef.current = false;
        }}
        data-placeholder={placeholder}
        sx={{
          minHeight,
          px: 1.5,
          py: 1.25,
          border: "1px solid rgba(226,232,240,0.9)",
          borderBottomLeftRadius: 12,
          borderBottomRightRadius: 12,
          backgroundColor: "#ffffff",
          outline: "none",
          fontSize: 14,
          lineHeight: 1.7,
          color: "text.primary",
          ...(disabled ? { backgroundColor: "rgba(248,250,252,0.8)" } : {}),
          "&:empty:before": {
            content: "attr(data-placeholder)",
            color: "rgba(100, 116, 139, 0.9)",
          },

          "& ul": { paddingLeft: "1.25rem", margin: "0.25rem 0" },
          "& ol": { paddingLeft: "1.25rem", margin: "0.25rem 0" },
          "& p": { margin: "0.25rem 0" },
          "& li": { margin: "0.15rem 0" },
          "& a": { color: "#2563eb" },

          // Headings spacing (keeps typing nice)
          "& h1, & h2, & h3": { margin: "0.5rem 0 0.25rem" },

          // ✅ thicker divider
          "& hr": {
            border: 0,
            borderTop: "2px solid rgba(148,163,184,0.9)",
            margin: "14px 0",
          },
        }}
      />
    </Box>
  );
}

/* ========================================================================== */
/*  Utilities                                                                  */
/* ========================================================================== */
function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function plainTextToHtml(text) {
  const raw = String(text || "");
  const lines = raw.replace(/\r/g, "").split("\n");

  const out = [];
  let i = 0;

  const isBullet = (l) => /^(\s*[-*•])\s+/.test(l);
  const isNumbered = (l) => /^(\s*\d+[.)])\s+/.test(l);

  const stripBullet = (l) => l.replace(/^(\s*[-*•])\s+/, "");
  const stripNumber = (l) => l.replace(/^(\s*\d+[.)])\s+/, "");

  while (i < lines.length) {
    if (lines[i].trim() === "") {
      i += 1;
      continue;
    }

    if (isBullet(lines[i])) {
      const items = [];
      while (i < lines.length && isBullet(lines[i])) {
        items.push(escapeHtml(stripBullet(lines[i]).trim()));
        i += 1;
      }
      out.push(`<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>`);
      continue;
    }

    if (isNumbered(lines[i])) {
      const items = [];
      while (i < lines.length && isNumbered(lines[i])) {
        items.push(escapeHtml(stripNumber(lines[i]).trim()));
        i += 1;
      }
      out.push(`<ol>${items.map((x) => `<li>${x}</li>`).join("")}</ol>`);
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() !== "" && !isBullet(lines[i]) && !isNumbered(lines[i])) {
      para.push(escapeHtml(lines[i]));
      i += 1;
    }

    const html = para.join("<br/>").trim();
    if (html) out.push(`<p>${html}</p>`);
  }

  return out.join("");
}
