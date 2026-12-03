// C:\Users\otunb\openacademy\client\src\pages\teacher\PdfReviewCenterDialog.jsx
import React, { useCallback, useEffect, useRef, useState } from "react";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { PDFName, PDFArray, PDFString, PDFNumber } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist/webpack";

import {
  Alert,
  AppBar,
  Avatar,
  Badge,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";

import CloseIcon from "@mui/icons-material/Close";
import DownloadIcon from "@mui/icons-material/Download";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import BrushIcon from "@mui/icons-material/Brush";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import UndoIcon from "@mui/icons-material/Undo";
import DoneAllIcon from "@mui/icons-material/DoneAll";
import DeleteForeverIcon from "@mui/icons-material/DeleteForever";
import MyLocationIcon from "@mui/icons-material/MyLocation";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import ChatBubbleOutlineIcon from "@mui/icons-material/ChatBubbleOutline";
import NotesIcon from "@mui/icons-material/Notes";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";

/* =========================
   Debug helpers
   ========================= */
const DEBUG_PDF = true;
function dlog(...args) {
  // eslint-disable-next-line no-console
  if (DEBUG_PDF) console.log(...args);
}
function derr(...args) {
  // eslint-disable-next-line no-console
  if (DEBUG_PDF) console.error(...args);
}

/* =========================
   URL + open/download helpers
   ========================= */
function isAbsoluteUrl(u) {
  return /^https?:\/\//i.test(String(u || ""));
}
function officeDocViewerUrl(srcUrl) {
  if (!srcUrl) return "";
  return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(srcUrl)}`;
}
function openInNewTab(url) {
  if (!url) return;
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    window.location.href = url;
  }
}
function downloadSameTab(url) {
  if (!url) return;
  try {
    window.location.assign(url);
  } catch {
    window.location.href = url;
  }
}

/* =========================
   ✅ ArrayBuffer detachment fix helpers
   ========================= */
function toU8Copy(input) {
  if (!input) return null;
  try {
    if (input instanceof Uint8Array) return new Uint8Array(input);
    if (input instanceof ArrayBuffer) return new Uint8Array(input.slice(0));
    if (ArrayBuffer.isView(input) && input.buffer) return new Uint8Array(input.buffer.slice(0));
  } catch {
    // ignore
  }
  return null;
}

/* =========================
   Annotation model
   ========================= */
function uid() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Convert a rectangle drawn in overlay pixels into PDF points.
 * rectPx: {x,y,w,h} relative to top-left of page overlay
 * viewport: pdfjs viewport used to render (scale = zoom)
 * pagePdfHeight: PDF page height in points (from base viewport scale=1)
 */
function canvasRectToPdfRect({ rectPx, viewport, pagePdfHeight }) {
  const s = viewport?.scale || 1;
  const xPt = rectPx.x / s;
  const wPt = rectPx.w / s;
  const yTopPt = rectPx.y / s;
  const hPt = rectPx.h / s;
  const yPt = Math.max(0, pagePdfHeight - yTopPt - hPt);
  return { x: xPt, y: yPt, w: wPt, h: hPt };
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

/* =========================
   Brand + UI styles
   ========================= */
const BRAND = {
  name: "SkoolHarbor",
  ink: "#0F172A",
  paper: "#FFFFFF",
  bg: "#F8FAFC",
  line: "rgba(226,232,240,0.95)",
  accent: "#F59E0B", // amber
  accentSoft: "rgba(245,158,11,0.16)",
  hover: "rgba(15,23,42,0.04)",
};

const ICON_BTN_SX = {
  width: 36,
  height: 36,
  borderRadius: 999,
  border: `1px solid ${BRAND.line}`,
  backgroundColor: BRAND.paper,
  flex: "0 0 auto",
  "&:hover": { backgroundColor: BRAND.hover },
};

const TOOL_BTN_SX = {
  borderRadius: 999,
  textTransform: "none",
  fontWeight: 900,
  boxShadow: "none",
};

const CARD_SX = {
  border: `1px solid ${BRAND.line}`,
  borderRadius: 2,
  overflow: "hidden",
  backgroundColor: BRAND.paper,
};

const pulseKeyframes = `
@keyframes shsPulseOutline {
  0% { box-shadow: 0 0 0 0 rgba(245,158,11,0.0), 0 0 0 0 rgba(245,158,11,0.0); }
  20% { box-shadow: 0 0 0 3px rgba(245,158,11,0.20), 0 0 0 0 rgba(245,158,11,0.0); }
  60% { box-shadow: 0 0 0 6px rgba(245,158,11,0.12), 0 0 0 0 rgba(245,158,11,0.0); }
  100% { box-shadow: 0 0 0 0 rgba(245,158,11,0.0), 0 0 0 0 rgba(245,158,11,0.0); }
}
`;

/* =========================
   Text wrapping (for burning comment into the PDF page)
   ========================= */
function wrapText(font, text, fontSize, maxWidth) {
  const words = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

  if (!words.length) return [];

  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    const width = font.widthOfTextAtSize(test, fontSize);
    if (width <= maxWidth) {
      line = test;
      continue;
    }
    if (line) lines.push(line);

    if (font.widthOfTextAtSize(w, fontSize) > maxWidth) {
      let acc = "";
      for (const ch of w) {
        const t = acc + ch;
        if (font.widthOfTextAtSize(t, fontSize) > maxWidth && acc) {
          lines.push(acc);
          acc = ch;
        } else {
          acc = t;
        }
      }
      line = acc;
    } else {
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/* =========================================================
   ✅ Add a REAL PDF "Text annotation" object
   - This makes comments appear in PDF viewer annotation list
   ========================================================= */
function ensurePageAnnotsArray(pdfDoc, page) {
  const ctx = pdfDoc.context;
  const pageNode = page.node;

  const existing = pageNode.lookup(PDFName.of("Annots"));
  if (existing && existing instanceof PDFArray) return existing;

  const arr = ctx.obj([]);
  pageNode.set(PDFName.of("Annots"), arr);
  return arr;
}

function addTextAnnotation(pdfDoc, page, { rect, contents }) {
  const ctx = pdfDoc.context;
  const annots = ensurePageAnnotsArray(pdfDoc, page);

  const noteW = 16;
  const noteH = 16;

  const pageW = page.getWidth();
  const pageH = page.getHeight();

  const x = clamp(rect.x + rect.w + 4, 4, pageW - noteW - 4);
  const y = clamp(rect.y + rect.h - noteH, 4, pageH - noteH - 4);

  const rectArray = ctx.obj([
    PDFNumber.of(x),
    PDFNumber.of(y),
    PDFNumber.of(x + noteW),
    PDFNumber.of(y + noteH),
  ]);

  const dict = ctx.obj({
    Type: PDFName.of("Annot"),
    Subtype: PDFName.of("Text"),
    Rect: rectArray,
    Contents: PDFString.of(String(contents || "").trim()),
    Name: PDFName.of("Comment"),
    Open: ctx.obj(false),
  });

  const ref = ctx.register(dict);
  annots.push(ref);
}

/* =========================================================
   ✅ PDF Annotator
   ========================================================= */
function PdfAnnotator({ pdfBytes, sourceMeta, onUploadAnnotated, onError }) {
  const hostRef = useRef(null);
  const scrollRef = useRef(null);

  const [zoom, setZoom] = useState(1);
  const [rendering, setRendering] = useState(false);
  const [pageCount, setPageCount] = useState(0);

  const [tool, setTool] = useState("HIGHLIGHT");
  const [annotations, setAnnotations] = useState([]); // {id,page,rect:{x,y,w,h}, comment, created_at}
  const [saving, setSaving] = useState(false);

  // comment-after-draw modal
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [pendingAnno, setPendingAnno] = useState(null); // {id, page, rect}

  const toolRef = useRef(tool);
  const pendingRef = useRef(null);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  useEffect(() => {
    pendingRef.current = pendingAnno;
  }, [pendingAnno]);

  const pageMetaRef = useRef(new Map());
  const unbindRef = useRef(new Map());
  const renderTokenRef = useRef(0);
  const detachedRetryRef = useRef(0);

  const clearRender = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;

    for (const [, unbind] of unbindRef.current.entries()) {
      try {
        unbind?.();
      } catch {}
    }
    unbindRef.current.clear();

    while (host.firstChild) host.removeChild(host.firstChild);
    pageMetaRef.current.clear();
  }, []);

  const drawBoxesForPage = useCallback(
    (pageNumber) => {
      const meta = pageMetaRef.current.get(pageNumber);
      const boxesLayer = meta?.boxesLayerEl;
      if (!boxesLayer) return;

      while (boxesLayer.firstChild) boxesLayer.removeChild(boxesLayer.firstChild);

      const pageBoxes = annotations.filter((a) => a.page === pageNumber);
      if (!pageBoxes.length) return;

      const viewport = meta?.viewport;
      const s = viewport?.scale || 1;
      const pdfH = meta?.pagePdfHeight || 792;

      for (const a of pageBoxes) {
        const xPx = a.rect.x * s;
        const wPx = a.rect.w * s;

        const yTopPt = pdfH - a.rect.y - a.rect.h;
        const yPx = yTopPt * s;
        const hPx = a.rect.h * s;

        const box = document.createElement("div");
        box.setAttribute("data-anno-id", a.id);
        box.style.position = "absolute";
        box.style.left = `${xPx}px`;
        box.style.top = `${yPx}px`;
        box.style.width = `${wPx}px`;
        box.style.height = `${hPx}px`;
        box.style.background = "rgba(253,224,71,0.28)";
        box.style.border = `2px solid rgba(245,158,11,0.95)`;
        box.style.borderRadius = "10px";
        box.style.boxShadow = "0 10px 22px rgba(2,6,23,0.10)";
        box.style.pointerEvents = "none";
        boxesLayer.appendChild(box);

        const comment = String(a.comment || "").trim();
        if (comment) {
          const pill = document.createElement("div");
          pill.style.position = "absolute";
          pill.style.left = `${xPx + 8}px`;
          pill.style.top = `${yPx + 8}px`;
          pill.style.maxWidth = `${Math.max(140, Math.min(320, wPx - 16))}px`;
          pill.style.padding = "6px 10px";
          pill.style.borderRadius = "999px";
          pill.style.background = "rgba(15,23,42,0.82)";
          pill.style.color = "#fff";
          pill.style.fontSize = "12px";
          pill.style.fontWeight = "800";
          pill.style.lineHeight = "1.25";
          pill.style.pointerEvents = "none";
          pill.style.boxShadow = "0 12px 26px rgba(2,6,23,0.18)";
          pill.style.whiteSpace = "nowrap";
          pill.style.overflow = "hidden";
          pill.style.textOverflow = "ellipsis";
          pill.textContent = comment;
          boxesLayer.appendChild(pill);
        }
      }
    },
    [annotations]
  );

  const openCommentForRect = useCallback(({ pageNumber, rectPdf }) => {
    const id = uid();
    setPendingAnno({ id, page: pageNumber, rect: rectPdf });
    setCommentText("");
    setCommentOpen(true);
  }, []);

  const bindDrawLayerHandlers = useCallback(
    ({ drawLayer, pageNumber, viewport, pagePdfHeight }) => {
      if (!drawLayer) return () => {};

      const applyPointerMode = () => {
        const hasPending = !!pendingRef.current;
        const enabled = toolRef.current === "HIGHLIGHT" && !hasPending;
        drawLayer.style.pointerEvents = enabled ? "auto" : "none";
        drawLayer.style.touchAction = "none";
        drawLayer.style.cursor = enabled ? "crosshair" : "default";
      };

      applyPointerMode();

      let isDown = false;
      let start = null;
      let ghost = null;
      let activePointerId = null;

      const getPos = (evt) => {
        const rect = drawLayer.getBoundingClientRect();
        const x = evt.clientX - rect.left;
        const y = evt.clientY - rect.top;
        return {
          x: Math.max(0, Math.min(x, rect.width)),
          y: Math.max(0, Math.min(y, rect.height)),
        };
      };

      const cleanupGhost = () => {
        try {
          if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
        } catch {}
        ghost = null;
      };

      const onDown = (evt) => {
        applyPointerMode();
        if (toolRef.current !== "HIGHLIGHT") return;
        if (pendingRef.current) return;
        if (evt.button !== undefined && evt.button !== 0) return;

        evt.preventDefault();
        evt.stopPropagation();

        isDown = true;
        start = getPos(evt);
        activePointerId = evt.pointerId ?? null;

        try {
          if (activePointerId !== null) drawLayer.setPointerCapture(activePointerId);
        } catch {}

        ghost = document.createElement("div");
        ghost.style.position = "absolute";
        ghost.style.left = `${start.x}px`;
        ghost.style.top = `${start.y}px`;
        ghost.style.width = "1px";
        ghost.style.height = "1px";
        ghost.style.background = "rgba(253,224,71,0.22)";
        ghost.style.border = `2px solid rgba(245,158,11,0.95)`;
        ghost.style.borderRadius = "10px";
        ghost.style.boxShadow = "0 10px 22px rgba(2,6,23,0.10)";
        ghost.style.pointerEvents = "none";
        drawLayer.appendChild(ghost);
      };

      const onMove = (evt) => {
        if (!isDown || !start || !ghost) return;
        if (activePointerId !== null && evt.pointerId !== activePointerId) return;

        evt.preventDefault();
        evt.stopPropagation();

        const cur = getPos(evt);
        const x = Math.min(start.x, cur.x);
        const y = Math.min(start.y, cur.y);
        const w = Math.abs(cur.x - start.x);
        const h = Math.abs(cur.y - start.y);

        ghost.style.left = `${x}px`;
        ghost.style.top = `${y}px`;
        ghost.style.width = `${Math.max(1, w)}px`;
        ghost.style.height = `${Math.max(1, h)}px`;
      };

      const finalize = (evt) => {
        if (!isDown) return;
        if (activePointerId !== null && evt.pointerId !== activePointerId) return;

        evt.preventDefault();
        evt.stopPropagation();

        isDown = false;

        try {
          if (activePointerId !== null) drawLayer.releasePointerCapture(activePointerId);
        } catch {}
        activePointerId = null;

        const end = getPos(evt);
        const x = Math.min(start.x, end.x);
        const y = Math.min(start.y, end.y);
        const w = Math.abs(end.x - start.x);
        const h = Math.abs(end.y - start.y);

        cleanupGhost();
        start = null;

        if (w < 8 || h < 8) return;

        const rectPx = { x, y, w, h };
        const rectPdf = canvasRectToPdfRect({ rectPx, viewport, pagePdfHeight });

        openCommentForRect({ pageNumber, rectPdf });
        applyPointerMode();
      };

      const cancel = (evt) => {
        if (!isDown) return;
        if (activePointerId !== null && evt.pointerId !== activePointerId) return;

        evt.preventDefault();
        evt.stopPropagation();

        isDown = false;

        try {
          if (activePointerId !== null) drawLayer.releasePointerCapture(activePointerId);
        } catch {}
        activePointerId = null;

        cleanupGhost();
        start = null;
      };

      drawLayer.addEventListener("pointerdown", onDown, { passive: false });
      drawLayer.addEventListener("pointermove", onMove, { passive: false });
      drawLayer.addEventListener("pointerup", finalize, { passive: false });
      drawLayer.addEventListener("pointercancel", cancel, { passive: false });
      drawLayer.addEventListener("pointerleave", finalize, { passive: false });

      return () => {
        drawLayer.removeEventListener("pointerdown", onDown);
        drawLayer.removeEventListener("pointermove", onMove);
        drawLayer.removeEventListener("pointerup", finalize);
        drawLayer.removeEventListener("pointercancel", cancel);
        drawLayer.removeEventListener("pointerleave", finalize);
      };
    },
    [openCommentForRect]
  );

  const pulseAt = useCallback((pageNumber, annoId) => {
    const meta = pageMetaRef.current.get(pageNumber);
    const boxesLayer = meta?.boxesLayerEl;
    if (!boxesLayer) return;

    const el = boxesLayer.querySelector?.(`[data-anno-id="${annoId}"]`);
    if (!el) return;

    el.style.animation = "shsPulseOutline 900ms ease-out 1";
    window.setTimeout(() => {
      try {
        if (el) el.style.animation = "";
      } catch {}
    }, 1000);
  }, []);

  const scrollToAnnotation = useCallback(
    (a) => {
      if (!a) return;
      const pageNumber = a.page;
      const meta = pageMetaRef.current.get(pageNumber);
      const scroller = scrollRef.current;
      if (!meta || !scroller) return;

      const viewport = meta?.viewport;
      const s = viewport?.scale || 1;
      const pdfH = meta?.pagePdfHeight || 792;

      const yTopPt = pdfH - a.rect.y - a.rect.h;
      const yPx = yTopPt * s;
      const hPx = a.rect.h * s;

      const stage = meta?.stageEl;
      if (!stage) return;

      const scRect = scroller.getBoundingClientRect();
      const stageRect = stage.getBoundingClientRect();
      const stageTopWithinScroller = stageRect.top - scRect.top + scroller.scrollTop;

      const targetTop = stageTopWithinScroller + yPx;
      const targetCenter = targetTop + hPx / 2;
      const nextScrollTop = Math.max(0, targetCenter - scroller.clientHeight * 0.45);

      scroller.scrollTo({ top: nextScrollTop, behavior: "smooth" });

      window.setTimeout(() => {
        pulseAt(pageNumber, a.id);
      }, 250);

      dlog("[PDF][scrollToAnnotation]", { pageNumber, yPx, nextScrollTop });
    },
    [pulseAt]
  );

  const renderPdf = useCallback(
    async (bytesU8, z) => {
      const token = ++renderTokenRef.current;
      if (!bytesU8 || !hostRef.current) return;

      setRendering(true);
      try {
        clearRender();

        const data = toU8Copy(bytesU8);
        if (!data || !data.byteLength) throw new Error("Missing PDF bytes");

        const host = hostRef.current;

        const loadingTask = pdfjsLib.getDocument({ data, isEvalSupported: false });
        const doc = await loadingTask.promise;
        if (token !== renderTokenRef.current) return;

        const total = doc?.numPages || 1;
        setPageCount(total);

        const maxPages = Math.min(total, 50);
        const capNote = total > maxPages;

        for (let p = 1; p <= maxPages; p += 1) {
          if (token !== renderTokenRef.current) return;

          // eslint-disable-next-line no-await-in-loop
          const page = await doc.getPage(p);

          const baseViewport = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 1 * z });

          const wrap = document.createElement("div");
          wrap.style.display = "flex";
          wrap.style.justifyContent = "center";
          wrap.style.padding = "12px 0";
          wrap.style.position = "relative";
          wrap.setAttribute("data-page-wrap", String(p));

          const stage = document.createElement("div");
          stage.style.position = "relative";
          stage.style.width = `${Math.floor(viewport.width)}px`;
          stage.style.height = `${Math.floor(viewport.height)}px`;
          stage.setAttribute("data-page-stage", String(p));

          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d", { alpha: false });
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.background = "#fff";
          canvas.style.border = `1px solid ${BRAND.line}`;
          canvas.style.borderRadius = "14px";
          canvas.style.boxShadow = "0 10px 26px rgba(2,6,23,0.06)";
          canvas.style.display = "block";
          canvas.style.position = "relative";
          canvas.style.zIndex = "1";

          const overlayRoot = document.createElement("div");
          overlayRoot.style.position = "absolute";
          overlayRoot.style.left = "0";
          overlayRoot.style.top = "0";
          overlayRoot.style.width = "100%";
          overlayRoot.style.height = "100%";
          overlayRoot.style.zIndex = "5";
          overlayRoot.style.pointerEvents = "none";

          const boxesLayer = document.createElement("div");
          boxesLayer.style.position = "absolute";
          boxesLayer.style.left = "0";
          boxesLayer.style.top = "0";
          boxesLayer.style.width = "100%";
          boxesLayer.style.height = "100%";
          boxesLayer.style.zIndex = "1";
          boxesLayer.style.pointerEvents = "none";

          const drawLayer = document.createElement("div");
          drawLayer.style.position = "absolute";
          drawLayer.style.left = "0";
          drawLayer.style.top = "0";
          drawLayer.style.width = "100%";
          drawLayer.style.height = "100%";
          drawLayer.style.zIndex = "2";
          drawLayer.style.pointerEvents = toolRef.current === "HIGHLIGHT" ? "auto" : "none";
          drawLayer.style.touchAction = "none";
          drawLayer.style.cursor = toolRef.current === "HIGHLIGHT" ? "crosshair" : "default";
          drawLayer.style.background = "transparent";

          overlayRoot.appendChild(boxesLayer);
          overlayRoot.appendChild(drawLayer);

          const badge = document.createElement("div");
          badge.textContent = `Page ${p}`;
          badge.style.position = "absolute";
          badge.style.top = "10px";
          badge.style.left = "10px";
          badge.style.padding = "4px 10px";
          badge.style.fontSize = "12px";
          badge.style.fontWeight = "900";
          badge.style.borderRadius = "999px";
          badge.style.background = "rgba(255,255,255,0.90)";
          badge.style.border = `1px solid ${BRAND.line}`;
          badge.style.pointerEvents = "none";
          badge.style.zIndex = "6";

          stage.appendChild(canvas);
          stage.appendChild(overlayRoot);
          stage.appendChild(badge);
          wrap.appendChild(stage);
          host.appendChild(wrap);

          // eslint-disable-next-line no-await-in-loop
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (token !== renderTokenRef.current) return;

          pageMetaRef.current.set(p, {
            viewport,
            pagePdfHeight: baseViewport.height,
            boxesLayerEl: boxesLayer,
            drawLayerEl: drawLayer,
            stageEl: stage,
            pageWrapEl: wrap,
          });

          const unbind = bindDrawLayerHandlers({
            drawLayer,
            pageNumber: p,
            viewport,
            pagePdfHeight: baseViewport.height,
          });
          unbindRef.current.set(p, unbind);

          drawBoxesForPage(p);

          if (p !== maxPages) {
            const sep = document.createElement("div");
            sep.style.height = "12px";
            host.appendChild(sep);
          }
        }

        if (capNote) {
          const note = document.createElement("div");
          note.style.margin = "10px 0 4px";
          note.style.fontSize = "12px";
          note.style.color = "rgba(100,116,139,0.95)";
          note.style.textAlign = "center";
          note.textContent = `Showing first ${maxPages} pages (PDF has ${total} pages).`;
          host.appendChild(note);
        }
      } catch (e) {
        const msg = e?.message || "Failed to render PDF.";
        derr("[PDF][renderPdf] error:", e);

        const isDetached =
          String(msg).toLowerCase().includes("detached arraybuffer") ||
          String(msg).toLowerCase().includes("construct on a detached");

        if (isDetached && detachedRetryRef.current < 1) {
          detachedRetryRef.current += 1;
          try {
            clearRender();
            await new Promise((r) => setTimeout(r, 0));
            return renderPdf(toU8Copy(bytesU8), z);
          } catch (retryErr) {
            derr("[PDF][renderPdf] retry failed:", retryErr);
          }
        }

        onError?.(msg);
      } finally {
        setRendering(false);
      }
    },
    [bindDrawLayerHandlers, clearRender, drawBoxesForPage, onError]
  );

  useEffect(() => {
    if (!pdfBytes) return;
    detachedRetryRef.current = 0;
    let raf = 0;
    const doRender = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => renderPdf(pdfBytes, zoom));
    };
    doRender();
    return () => cancelAnimationFrame(raf);
  }, [pdfBytes, zoom, renderPdf]);

  useEffect(() => {
    for (const [pageNumber] of pageMetaRef.current.entries()) drawBoxesForPage(pageNumber);
  }, [annotations, drawBoxesForPage]);

  useEffect(() => {
    for (const [, meta] of pageMetaRef.current.entries()) {
      const drawLayer = meta?.drawLayerEl;
      if (!drawLayer) continue;

      const enabled = tool === "HIGHLIGHT" && !pendingAnno;
      drawLayer.style.pointerEvents = enabled ? "auto" : "none";
      drawLayer.style.cursor = enabled ? "crosshair" : "default";
    }
  }, [tool, pendingAnno]);

  const undoLast = useCallback(() => setAnnotations((prev) => prev.slice(0, -1)), []);
  const removeAnno = useCallback((id) => setAnnotations((prev) => prev.filter((a) => a.id !== id)), []);
  const clearAll = useCallback(() => setAnnotations([]), []);

  const confirmComment = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;

    const text = String(commentText || "").trim();
    setAnnotations((prev) => [
      ...prev,
      { id: p.id, page: p.page, rect: p.rect, comment: text, created_at: new Date().toISOString() },
    ]);

    setPendingAnno(null);
    setCommentText("");
    setCommentOpen(false);
  }, [commentText]);

  const cancelComment = useCallback(() => {
    setPendingAnno(null);
    setCommentText("");
    setCommentOpen(false);
  }, []);

  const burnIntoPdf = useCallback(async () => {
    if (!pdfBytes) throw new Error("Missing PDF bytes");

    const u8 = toU8Copy(pdfBytes);
    if (!u8?.byteLength) throw new Error("Missing PDF bytes");

    const pdfDoc = await PDFDocument.load(u8);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pages = pdfDoc.getPages();

    const grouped = new Map();
    for (const a of annotations) {
      if (!grouped.has(a.page)) grouped.set(a.page, []);
      grouped.get(a.page).push(a);
    }

    for (const [pageNo, list] of grouped.entries()) {
      const idx = pageNo - 1;
      const page = pages[idx];
      if (!page) continue;

      const pageW = page.getWidth();
      const pageH = page.getHeight();

      for (const a of list) {
        page.drawRectangle({
          x: a.rect.x,
          y: a.rect.y,
          width: a.rect.w,
          height: a.rect.h,
          color: rgb(0.99, 0.87, 0.2),
          opacity: 0.35,
          borderColor: rgb(0.96, 0.62, 0.11),
          borderWidth: 1.25,
        });

        const comment = String(a.comment || "").trim();
        if (comment) {
          const fontSize = 10;
          const pad = 6;
          const lineH = 12;

          const preferredMaxWidth = Math.max(160, Math.min(340, a.rect.w + 160));
          const maxWidth = clamp(preferredMaxWidth, 160, pageW - 16);

          const lines = wrapText(font, comment, fontSize, maxWidth - pad * 2);
          const maxLines = 6;
          const clipped =
            lines.length > maxLines ? [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1]}…`] : lines;

          const boxW = maxWidth;
          const boxH = pad * 2 + clipped.length * lineH;

          const aboveY = a.rect.y + a.rect.h + 6;
          const belowY = a.rect.y - boxH - 6;

          let boxX = clamp(a.rect.x, 8, pageW - boxW - 8);
          let boxY = aboveY;

          if (boxY + boxH > pageH - 8) boxY = belowY;
          if (boxY < 8) boxY = clamp(a.rect.y + 6, 8, pageH - boxH - 8);

          page.drawRectangle({
            x: boxX,
            y: boxY,
            width: boxW,
            height: boxH,
            color: rgb(0.06, 0.09, 0.16),
            opacity: 0.86,
            borderColor: rgb(0.96, 0.62, 0.11),
            borderWidth: 1,
          });

          const title = "Teacher comment";
          page.drawText(title, {
            x: boxX + pad,
            y: boxY + boxH - pad - fontSize,
            size: fontSize,
            font,
            color: rgb(1, 1, 1),
          });

          page.drawLine({
            start: { x: boxX + pad, y: boxY + boxH - pad - fontSize - 4 },
            end: { x: boxX + boxW - pad, y: boxY + boxH - pad - fontSize - 4 },
            thickness: 1,
            color: rgb(0.96, 0.62, 0.11),
            opacity: 0.65,
          });

          const startY = boxY + boxH - pad - fontSize - 4 - 10;
          for (let i = 0; i < clipped.length; i += 1) {
            const y = startY - i * lineH;
            if (y < boxY + pad) break;
            page.drawText(clipped[i], {
              x: boxX + pad,
              y,
              size: fontSize,
              font,
              color: rgb(1, 1, 1),
            });
          }

          // ✅ Real PDF comment annotation (viewer sidebar jump)
          try {
            addTextAnnotation(pdfDoc, page, { rect: a.rect, contents: comment });
          } catch (e) {
            derr("[PDF][addTextAnnotation] failed:", e);
          }
        }
      }
    }

    try {
      pdfDoc.setProducer("SkoolHarbor PDF Annotator");
      pdfDoc.setCreator("SkoolHarbor Teacher Review");
      pdfDoc.setModificationDate(new Date());
    } catch {}

    const out = await pdfDoc.save({ useObjectStreams: false });
    return new Uint8Array(out);
  }, [annotations, pdfBytes]);

  const handleSave = useCallback(async () => {
    if (!onUploadAnnotated) return;
    if (!pdfBytes) return;

    try {
      setSaving(true);
      const outBytes = await burnIntoPdf();
      dlog("[PDF][SAVE] bytes", { in: pdfBytes?.byteLength, out: outBytes?.byteLength });

      await onUploadAnnotated({
        bytes: outBytes,
        submissionId: sourceMeta?.submissionId,
        content_type: "application/pdf",
      });
    } catch (e) {
      const msg = e?.message || "Failed to save annotated PDF.";
      derr("[PDF][SAVE] error", e);
      onError?.(msg);
    } finally {
      setSaving(false);
    }
  }, [burnIntoPdf, onError, onUploadAnnotated, pdfBytes, sourceMeta?.submissionId]);

  // Responsive sidebar (drawer on mobile, fixed on desktop)
  const isMdUp = useMediaQuery("(min-width: 900px)");
  const [rightOpen, setRightOpen] = useState(false);
  useEffect(() => {
    if (isMdUp) setRightOpen(false);
  }, [isMdUp]);

  const SidebarContent = (
    <Box sx={{ width: 360, maxWidth: 360, height: "100%", display: "flex", flexDirection: "column" }}>
      <Box
        sx={{
          px: 1.5,
          py: 1.25,
          borderBottom: `1px solid ${BRAND.line}`,
          backgroundColor: BRAND.paper,
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Avatar
            sx={{
              width: 28,
              height: 28,
              bgcolor: BRAND.accentSoft,
              color: BRAND.ink,
              border: `1px solid ${BRAND.line}`,
            }}
            variant="rounded"
          >
            <NotesIcon fontSize="small" />
          </Avatar>

          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 950, lineHeight: 1.1 }}>Annotations</Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Click an item to jump to its highlight.
            </Typography>
          </Box>

          <Box sx={{ flex: 1 }} />

          <Chip
            label={pageCount ? `${pageCount} pages` : "PDF"}
            size="small"
            variant="outlined"
            sx={{ borderRadius: 999, fontWeight: 900, bgcolor: BRAND.paper }}
          />
        </Stack>
      </Box>

      <Box sx={{ p: 1.25, borderBottom: `1px solid ${BRAND.line}`, backgroundColor: "rgba(248,250,252,0.75)" }}>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          Comments are saved <b>inside the PDF</b> when you click “Save to PDF”.
        </Typography>
      </Box>

      <Box sx={{ flex: 1, overflow: "auto", backgroundColor: BRAND.paper }}>
        {!annotations.length ? (
          <Box sx={{ p: 1.5 }}>
            <Alert
              severity="info"
              icon={<MyLocationIcon />}
              sx={{
                borderRadius: 2,
                border: `1px solid ${BRAND.line}`,
                backgroundColor: "rgba(59,130,246,0.06)",
              }}
            >
              Draw a rectangle to add a highlight. You’ll be prompted for a comment.
            </Alert>
          </Box>
        ) : (
          <List dense disablePadding>
            {annotations
              .slice()
              .sort((a, b) => (a.page !== b.page ? a.page - b.page : 0))
              .map((a, idx) => {
                const label = String(a.comment || "").trim() || "Highlight (no comment)";
                return (
                  <React.Fragment key={a.id}>
                    <ListItemButton
                      onClick={() => {
                        scrollToAnnotation(a);
                        if (!isMdUp) setRightOpen(false);
                      }}
                      sx={{
                        py: 1.1,
                        px: 1.25,
                        alignItems: "flex-start",
                        "&:hover": { backgroundColor: BRAND.hover },
                      }}
                    >
                      <ListItemText
                        primary={
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                            <Chip
                              size="small"
                              label={`Page ${a.page}`}
                              sx={{
                                borderRadius: 999,
                                fontWeight: 900,
                                bgcolor: BRAND.accentSoft,
                                border: `1px solid ${BRAND.line}`,
                              }}
                            />
                            <Typography sx={{ fontWeight: 900 }} noWrap title={label}>
                              {label}
                            </Typography>
                          </Stack>
                        }
                        secondary={
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                            <Chip
                              size="small"
                              variant="outlined"
                              label={`#${idx + 1}`}
                              sx={{ borderRadius: 999, fontWeight: 900 }}
                            />
                            <Box sx={{ flex: 1 }} />
                            <Tooltip title="Remove">
                              <span>
                                <IconButton
                                  size="small"
                                  sx={{
                                    width: 32,
                                    height: 32,
                                    borderRadius: 999,
                                    border: `1px solid ${BRAND.line}`,
                                  }}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    removeAnno(a.id);
                                  }}
                                >
                                  <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </Stack>
                        }
                      />
                    </ListItemButton>
                    <Divider />
                  </React.Fragment>
                );
              })}
          </List>
        )}
      </Box>

      <Box
        sx={{
          p: 1.25,
          borderTop: `1px solid ${BRAND.line}`,
          backgroundColor: "rgba(248,250,252,0.85)",
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip
            label={`${annotations.length} mark${annotations.length === 1 ? "" : "s"}`}
            variant="outlined"
            sx={{ borderRadius: 999, fontWeight: 900, bgcolor: BRAND.paper }}
          />
          <Box sx={{ flex: 1 }} />
          <Tooltip title="Clear all (this session)">
            <span>
              <IconButton
                size="small"
                sx={ICON_BTN_SX}
                onClick={clearAll}
                disabled={!annotations.length || saving}
              >
                <DeleteForeverIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Box>
    </Box>
  );

  return (
    <Box
      sx={{
        display: "flex",
        gap: 2,
        height: "72vh",
        minHeight: 580,
        alignItems: "stretch",
      }}
    >
      <style>{pulseKeyframes}</style>

      {/* Left: PDF viewport */}
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          borderRadius: 2,
          border: `1px solid ${BRAND.line}`,
          backgroundColor: "rgba(248,250,252,0.70)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Toolbar */}
        <Box
          sx={{
            px: 1,
            py: 0.9,
            display: "flex",
            alignItems: "center",
            gap: 1,
            borderBottom: `1px solid ${BRAND.line}`,
            backgroundColor: BRAND.paper,
          }}
        >
          <Chip
            icon={<BrushIcon fontSize="small" />}
            label={tool === "HIGHLIGHT" ? "Annotate: ON" : "Annotate: OFF"}
            variant={tool === "HIGHLIGHT" ? "filled" : "outlined"}
            onClick={() => setTool((t) => (t === "HIGHLIGHT" ? "NONE" : "HIGHLIGHT"))}
            sx={{
              borderRadius: 999,
              fontWeight: 950,
              cursor: "pointer",
              bgcolor: tool === "HIGHLIGHT" ? BRAND.accentSoft : BRAND.paper,
              borderColor: BRAND.line,
              "& .MuiChip-icon": { color: BRAND.ink },
            }}
          />

          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

          <Tooltip title="Zoom out">
            <span>
              <IconButton
                size="small"
                sx={ICON_BTN_SX}
                onClick={() => setZoom((z) => clamp(Number(z || 1) - 0.15, 0.5, 2.2))}
                disabled={rendering || saving}
              >
                <ZoomOutIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Chip
            label={`${Math.round(zoom * 100)}%`}
            variant="outlined"
            sx={{ borderRadius: 999, fontWeight: 950, bgcolor: BRAND.paper, borderColor: BRAND.line }}
          />

          <Tooltip title="Zoom in">
            <span>
              <IconButton
                size="small"
                sx={ICON_BTN_SX}
                onClick={() => setZoom((z) => clamp(Number(z || 1) + 0.15, 0.5, 2.2))}
                disabled={rendering || saving}
              >
                <ZoomInIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

          <Tooltip title="Undo last annotation">
            <span>
              <IconButton size="small" sx={ICON_BTN_SX} onClick={undoLast} disabled={!annotations.length || saving}>
                <UndoIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Box sx={{ flex: 1 }} />

          {!isMdUp ? (
            <Tooltip title="Annotations">
              <span>
                <IconButton
                  size="small"
                  sx={ICON_BTN_SX}
                  onClick={() => setRightOpen(true)}
                  disabled={rendering}
                >
                  <Badge badgeContent={annotations.length} color="warning">
                    <ChatBubbleOutlineIcon fontSize="small" />
                  </Badge>
                </IconButton>
              </span>
            </Tooltip>
          ) : null}

          <Button
            variant="contained"
            startIcon={saving ? <CircularProgress size={16} /> : <DoneAllIcon />}
            onClick={handleSave}
            disabled={saving || rendering}
            sx={{
              ...TOOL_BTN_SX,
              px: 1.5,
              bgcolor: BRAND.ink,
              "&:hover": { bgcolor: "rgba(15,23,42,0.92)" },
            }}
          >
            {saving ? "Saving…" : "Save to PDF"}
          </Button>
        </Box>

        {/* Hint bar */}
        <Box
          sx={{
            px: 1.5,
            py: 0.9,
            borderBottom: `1px solid ${BRAND.line}`,
            backgroundColor: "rgba(245,158,11,0.06)",
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <PictureAsPdfIcon fontSize="small" />
            <Typography variant="body2" sx={{ fontWeight: 800, color: BRAND.ink }}>
              Draw a rectangle to highlight, then add a comment.
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Saved annotations are embedded in the PDF.
            </Typography>
          </Stack>
        </Box>

        {/* Scroll viewport */}
        <Box ref={scrollRef} sx={{ flex: 1, overflow: "auto", p: 1.75 }}>
          {rendering ? (
            <Paper
              elevation={0}
              sx={{
                mb: 1.5,
                p: 1.25,
                borderRadius: 2,
                border: `1px solid ${BRAND.line}`,
                backgroundColor: BRAND.paper,
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <CircularProgress size={18} />
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  Rendering PDF…
                </Typography>
              </Stack>
            </Paper>
          ) : null}

          <Box ref={hostRef} />
        </Box>
      </Box>

      {/* Right: Fixed sidebar on desktop */}
      {isMdUp ? (
        <Box sx={{ width: 360, maxWidth: 360, display: "block" }}>
          <Box sx={CARD_SX}>{SidebarContent}</Box>
        </Box>
      ) : (
        <Drawer
          anchor="right"
          open={rightOpen}
          onClose={() => setRightOpen(false)}
          PaperProps={{
            sx: {
              width: 360,
              maxWidth: "92vw",
              borderLeft: `1px solid ${BRAND.line}`,
              backgroundColor: BRAND.paper,
            },
          }}
        >
          <Box sx={{ height: "100%" }}>{SidebarContent}</Box>
        </Drawer>
      )}

      {/* Comment modal */}
      <Dialog open={commentOpen} onClose={cancelComment} maxWidth="sm" fullWidth>
        <DialogTitle
          sx={{
            fontWeight: 950,
            borderBottom: `1px solid ${BRAND.line}`,
            backgroundColor: BRAND.paper,
          }}
        >
          Add comment
        </DialogTitle>
        <DialogContent sx={{ pt: 2, backgroundColor: "rgba(248,250,252,0.65)" }}>
          <Paper
            elevation={0}
            sx={{
              p: 1.25,
              borderRadius: 2,
              border: `1px solid ${BRAND.line}`,
              backgroundColor: BRAND.paper,
              mb: 1.25,
            }}
          >
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              This will be embedded inside the PDF (visible text + PDF comment annotation).
            </Typography>
          </Paper>

          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={4}
            maxRows={10}
            placeholder="Type your comment…"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            sx={{
              "& .MuiOutlinedInput-root": {
                borderRadius: 2,
                backgroundColor: BRAND.paper,
              },
            }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 2, pt: 1.25, borderTop: `1px solid ${BRAND.line}` }}>
          <Button onClick={cancelComment} sx={{ textTransform: "none", fontWeight: 900 }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={confirmComment}
            sx={{
              ...TOOL_BTN_SX,
              borderRadius: 2,
              px: 1.5,
              bgcolor: BRAND.ink,
              "&:hover": { bgcolor: "rgba(15,23,42,0.92)" },
            }}
          >
            Save comment
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

/* =========================================================
   Main dialog
   ========================================================= */
export default function PdfReviewCenterDialog({
  open,
  onClose,
  meta,
  pdfBytes,
  loading,
  error,
  onPdfRenderError,
  onUploadAnnotated,
}) {
  const mode = meta?.mode || "unsupported";
  const title = meta?.fileName || "Review";

  const canOpen = !!meta?.openUrl && isAbsoluteUrl(meta.openUrl);
  const canDownload = !!meta?.fileUrl && isAbsoluteUrl(meta.fileUrl);

  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (!open) setLocalError("");
  }, [open]);

  const showError = localError || error || "";

  const handleOpenExternal = useCallback(() => {
    const url = meta?.openUrl || meta?.fileUrl || "";
    if (url) openInNewTab(url);
  }, [meta?.fileUrl, meta?.openUrl]);

  const handleDownload = useCallback(() => {
    const url = meta?.fileUrl || meta?.openUrl || "";
    if (url) downloadSameTab(url);
  }, [meta?.fileUrl, meta?.openUrl]);

  const handleAnnotatorError = useCallback(
    (msg) => {
      setLocalError(String(msg || "PDF error"));
      onPdfRenderError?.(String(msg || "PDF error"));
    },
    [onPdfRenderError]
  );

  const subtitle =
    mode === "pdf"
      ? "Highlight & comment directly on the PDF. Saving embeds everything into the file."
      : mode === "docx"
      ? "DOCX preview (Office viewer)."
      : "Preview not available for this file type.";

  const fileIcon = mode === "pdf" ? <PictureAsPdfIcon fontSize="small" /> : <InsertDriveFileOutlinedIcon fontSize="small" />;

  return (
    <Dialog open={open} onClose={onClose} fullScreen maxWidth={false}>
      {/* Top App Bar (keeps your brand even inside preview) */}
      <AppBar
        position="static"
        elevation={0}
        sx={{
          bgcolor: BRAND.paper,
          color: BRAND.ink,
          borderBottom: `1px solid ${BRAND.line}`,
        }}
      >
        <Box sx={{ px: 2, py: 1.25, display: "flex", alignItems: "center", gap: 1.25 }}>
          <Avatar
            variant="rounded"
            sx={{
              width: 34,
              height: 34,
              bgcolor: BRAND.accentSoft,
              color: BRAND.ink,
              border: `1px solid ${BRAND.line}`,
            }}
          >
            {fileIcon}
          </Avatar>

          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontWeight: 980 }} noWrap title={title}>
              {title}
            </Typography>
            <Typography variant="caption" sx={{ color: "text.secondary" }} noWrap>
              {subtitle}
            </Typography>
          </Box>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Tooltip title="Open in new tab">
              <span>
                <IconButton size="small" sx={ICON_BTN_SX} onClick={handleOpenExternal} disabled={!canOpen}>
                  <OpenInNewIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>

            <Tooltip title="Download">
              <span>
                <IconButton size="small" sx={ICON_BTN_SX} onClick={handleDownload} disabled={!canDownload}>
                  <DownloadIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>

            <Tooltip title="Close">
              <IconButton size="small" sx={ICON_BTN_SX} onClick={onClose}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        </Box>
      </AppBar>

      <DialogContent sx={{ p: 2, backgroundColor: BRAND.bg }}>
        {showError ? (
          <Alert severity="error" icon={<ErrorOutlineIcon />} sx={{ mb: 2, borderRadius: 2 }}>
            {showError}
          </Alert>
        ) : null}

        {loading ? (
          <Paper
            elevation={0}
            sx={{
              mb: 2,
              p: 1.25,
              borderRadius: 2,
              border: `1px solid ${BRAND.line}`,
              backgroundColor: BRAND.paper,
            }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <CircularProgress size={18} />
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Preparing preview…
              </Typography>
            </Stack>
          </Paper>
        ) : null}

        {mode === "docx" ? (
          <Box
            sx={{
              height: "76vh",
              borderRadius: 2,
              border: `1px solid ${BRAND.line}`,
              overflow: "hidden",
              backgroundColor: BRAND.paper,
              boxShadow: "0 10px 26px rgba(2,6,23,0.05)",
            }}
          >
            {meta?.fileUrl && isAbsoluteUrl(meta.fileUrl) ? (
              <iframe
                title="docx-preview"
                src={officeDocViewerUrl(meta.fileUrl)}
                style={{ width: "100%", height: "100%", border: 0 }}
              />
            ) : (
              <Box sx={{ p: 2 }}>
                <Alert severity="warning" sx={{ borderRadius: 2 }}>
                  DOCX preview requires a signed URL. Use Open/Download if preview is blank.
                </Alert>
              </Box>
            )}
          </Box>
        ) : mode === "pdf" ? (
          <PdfAnnotator
            pdfBytes={pdfBytes}
            sourceMeta={meta}
            onUploadAnnotated={onUploadAnnotated}
            onError={handleAnnotatorError}
          />
        ) : (
          <Alert severity="info" sx={{ borderRadius: 2 }}>
            This file type can’t be previewed here. Use “Open in new tab” or “Download”.
          </Alert>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 2, py: 1.25, borderTop: `1px solid ${BRAND.line}`, backgroundColor: BRAND.paper }}>
        <Button onClick={onClose} sx={{ textTransform: "none", fontWeight: 900 }}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
