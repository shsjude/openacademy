// C:\Users\otunb\openacademy\client\src\components\RichTextEditorLite.jsx
import React, { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { Box, Chip, Divider, IconButton, Stack, Tooltip, Typography } from "@mui/material";

import FormatBoldIcon from "@mui/icons-material/FormatBold";
import FormatItalicIcon from "@mui/icons-material/FormatItalic";
import FormatUnderlinedIcon from "@mui/icons-material/FormatUnderlined";
import FormatListBulletedIcon from "@mui/icons-material/FormatListBulleted";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import FormatIndentIncreaseIcon from "@mui/icons-material/FormatIndentIncrease";
import FormatIndentDecreaseIcon from "@mui/icons-material/FormatIndentDecrease";
import LinkIcon from "@mui/icons-material/Link";
import FormatClearIcon from "@mui/icons-material/FormatClear";

/**
 * RichTextEditorLite
 * - No deps
 * - Stores HTML in `value`
 * - Handles plain-text values by converting them into HTML (preserves newlines / lists)
 * - Prevents the “typing then it snaps back / clears” problem via lastHtmlRef + focus guard
 */
export default function RichTextEditorLite({
  value,
  onChange,
  placeholder = "Type here…",
  disabled = false,
  readOnly = false,
  minHeight = 160,
  pasteLinesAsBullets = true,
}) {
  const editorRef = useRef(null);

  // last HTML we emitted upward
  const lastHtmlRef = useRef("");
  // whether user is currently focused/typing (prevents clobber)
  const isFocusedRef = useRef(false);

  const normalizeForCompare = useCallback((html) => {
    const h = String(html || "");
    return h.replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
  }, []);

  const looksLikeHtml = useCallback((v) => {
    const s = String(v || "").trim();
    if (!s) return false;
    // "real" tag pattern
    return /<\/?[a-z][\s\S]*>/i.test(s);
  }, []);

  const sanitizeEmptyHtml = useCallback((html) => {
    const h = String(html || "").trim();
    if (!h) return "";

    // remove tags, keep text
    const textOnly = h.replace(/<\/?[^>]+(>|$)/g, "").replace(/\u00A0/g, " ").trim();
    if (!textOnly.length) return "";

    // common "empty" editor artifacts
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

  const incomingHtml = useMemo(() => {
    const raw = String(value ?? "");
    if (!raw.trim()) return "";
    if (looksLikeHtml(raw)) return raw;
    return plainTextToHtml(raw);
  }, [value, looksLikeHtml]);

  useLayoutEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const next = String(incomingHtml || "");
    const dom = String(el.innerHTML || "");
    const last = String(lastHtmlRef.current || "");

    const nNext = normalizeForCompare(next);
    const nDom = normalizeForCompare(dom);
    const nLast = normalizeForCompare(last);

    // While focused, do not overwrite what the user is typing.
    if (isFocusedRef.current) {
      // Only sync if parent truly changed value externally (load task / cancel / switch)
      if (nNext && nNext !== nLast && nNext !== nDom) {
        el.innerHTML = next;
        lastHtmlRef.current = next;
      }
      return;
    }

    // Not focused: normal controlled sync
    if (nNext !== nDom) {
      el.innerHTML = next;
    }
    lastHtmlRef.current = next;
  }, [incomingHtml, normalizeForCompare]);

  const emit = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;

    const raw = el.innerHTML || "";
    const cleaned = sanitizeEmptyHtml(raw);

    lastHtmlRef.current = cleaned;
    onChange?.(cleaned);
  }, [onChange, sanitizeEmptyHtml]);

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

      setTimeout(() => emit(), 0);
    },
    [disabled, readOnly, pasteLinesAsBullets, emit, insertHtml]
  );

  // READ-ONLY renderer
  if (readOnly) {
    const raw = String(value || "").trim();

    // If stored value is plain text, render it as HTML preserving breaks/lists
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

  return (
    <Box>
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
        }}
      >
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

        <Box sx={{ flexGrow: 1 }} />
        <Chip size="small" variant="outlined" label="Bullets + formatting" sx={{ borderRadius: 999 }} />
      </Stack>

      <Box
        ref={editorRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onFocus={() => {
          isFocusedRef.current = true;
        }}
        onInput={emit}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onBlur={() => {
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
        }}
      />
    </Box>
  );
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Converts plain text (with newlines) into decent HTML:
 * - blank lines => new paragraphs
 * - "-" "*" "•" lines => <ul><li>
 * - "1." "1)" lines => <ol><li>
 * - single line breaks inside a paragraph => <br/>
 */
function plainTextToHtml(text) {
  const raw = String(text || "");
  const lines = raw.replace(/\r/g, "").split("\n");

  const out = [];
  let i = 0;

  const isBullet = (l) => /^(\s*[-*•])\s+/.test(l);

  // ✅ fixed: no useless escapes
  const isNumbered = (l) => /^(\s*\d+[.)])\s+/.test(l);

  const stripBullet = (l) => l.replace(/^(\s*[-*•])\s+/, "");

  // ✅ fixed: no useless escapes
  const stripNumber = (l) => l.replace(/^(\s*\d+[.)])\s+/, "");

  while (i < lines.length) {
    if (lines[i].trim() === "") {
      i += 1;
      continue;
    }

    // UL run
    if (isBullet(lines[i])) {
      const items = [];
      while (i < lines.length && isBullet(lines[i])) {
        items.push(escapeHtml(stripBullet(lines[i]).trim()));
        i += 1;
      }
      out.push(`<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>`);
      continue;
    }

    // OL run
    if (isNumbered(lines[i])) {
      const items = [];
      while (i < lines.length && isNumbered(lines[i])) {
        items.push(escapeHtml(stripNumber(lines[i]).trim()));
        i += 1;
      }
      out.push(`<ol>${items.map((x) => `<li>${x}</li>`).join("")}</ol>`);
      continue;
    }

    // normal paragraph until blank line or list starts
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
