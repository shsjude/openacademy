// routes/mailer.js
import nodemailer from "nodemailer";

let _transporter = null;
let _verified = false;

function getBool(v) {
  if (v === true || v === false) return v;
  const s = String(v || "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes";
}

function getTransporter() {
  if (_transporter) return _transporter;

  const host = process.env.SMTP_HOST;
  // ✅ WorkMail uses 465 (SMTPS/TLS). Keep env-driven, but default to 465 to be safe.
  const port = Number(process.env.SMTP_PORT || "465");
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  // ✅ For WorkMail: secure should be true on 465 (implicit TLS). Keep env-driven, but default to true.
  let secure = getBool(process.env.SMTP_SECURE);
  if (process.env.SMTP_SECURE == null || String(process.env.SMTP_SECURE).trim() === "") {
    secure = true;
  }

  if (!host || !port || !user || !pass) {
    console.warn(
      "[mailer] SMTP not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (and optionally SMTP_SECURE). Emails will be skipped."
    );
    return null;
  }

  // Guardrail: if port is 465 but secure is false, fix it (WorkMail SMTP is implicit TLS).
  if (port === 465 && !secure) {
    console.warn("[mailer] SMTP_SECURE=false with port 465. For WorkMail SMTPS, forcing secure=true.");
    secure = true;
  }

  // Guardrail: if port is 587 and secure is true, warn (usually STARTTLS; WorkMail doesn’t use STARTTLS).
  if (port === 587 && secure) {
    console.warn(
      "[mailer] SMTP_SECURE=true with port 587. WorkMail SMTP is typically 465 with implicit TLS. Consider switching SMTP_PORT=465 and SMTP_SECURE=true."
    );
  }

  // ✅ debug (do not print password)
  console.log("[mailer] SMTP config:", {
    host,
    port,
    secure: !!secure,
    user,
    from: process.env.EMAIL_FROM || "(default fromAddress())",
    appUrl: process.env.APP_URL || "(default appUrl())",
  });

  _transporter = nodemailer.createTransport({
    host,
    port,
    secure: !!secure, // ✅ implicit TLS for 465

    auth: { user, pass },

    // ✅ Make network issues obvious (no hanging forever)
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 15000,

    // ✅ TLS settings for SMTPS
    tls: {
      servername: host,
    },
  });

  return _transporter;
}

function fromAddress() {
  return process.env.EMAIL_FROM || "SkoolHarbor Team <no-reply@skoolharbor.com>";
}

function appUrl() {
  return (process.env.APP_URL || "https://www.skoolharbor.com").replace(/\/$/, "");
}

function safeName(name, fallback) {
  const n = String(name || "").trim();
  if (n) return n;
  return String(fallback || "").trim() || "there";
}

/**
 * ✅ You do NOT currently have an image/logo URL in LandingPage.jsx.
 * The “logo” there is an icon inside a blue circle. For email, we embed a
 * small SVG logo as a data URI (no external file needed).
 */
function brandLogoDataUri() {
  const BRAND = "#2563eb";

  // Simple “SkoolHarbor” mark: blue circle + white "S" monogram.
  // (Email-safe: inline SVG as data URI)
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <defs>
    <filter id="ds" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="8" stdDeviation="8" flood-color="${BRAND}" flood-opacity="0.22"/>
    </filter>
  </defs>
  <circle cx="48" cy="48" r="44" fill="${BRAND}" filter="url(#ds)"/>
  <circle cx="48" cy="48" r="44" fill="${BRAND}"/>
  <text x="48" y="58"
        text-anchor="middle"
        font-family="Arial, Helvetica, sans-serif"
        font-size="44"
        font-weight="800"
        fill="#ffffff"
        letter-spacing="-1">S</text>
</svg>`;

  const b64 = Buffer.from(svg, "utf8").toString("base64");
  return `data:image/svg+xml;base64,${b64}`;
}

function wrapHtml(body, opts = {}) {
  const BRAND = "#2563eb";
  const brandName = String(opts.brandName || "SkoolHarbor");
  const subtitle = String(opts.subtitle || "School platform for guardians, teachers, and students");
  const preheader = String(opts.preheader || "").trim(); // short hidden preview text
  const logoSrc = brandLogoDataUri();

  // Hidden preheader (email clients preview line)
  const preheaderBlock = preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;visibility:hidden;mso-hide:all;">
        ${preheader.replace(/</g, "&lt;").replace(/>/g, "&gt;")}
      </div>`
    : "";

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="x-apple-disable-message-reformatting" />
    <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no" />
    <title>${brandName}</title>
  </head>
  <body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;">
    ${preheaderBlock}

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f6f7fb;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="640" style="width:640px;max-width:640px;">
            <tr>
              <td style="padding:0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
                  style="background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e6e8f0;box-shadow:0 16px 40px rgba(15,23,42,0.08);">
                  <!-- Header -->
                  <tr>
                    <td style="padding:18px 20px;background:linear-gradient(90deg, rgba(30,64,175,0.98), rgba(37,99,235,0.98));color:#ffffff;">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                        <tr>
                          <td valign="middle" style="padding:0;">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                              <tr>
                                <td valign="middle" style="padding-right:12px;">
                                  <img src="${logoSrc}" width="38" height="38" alt="${brandName}"
                                    style="display:block;border-radius:999px;outline:none;text-decoration:none;border:0;" />
                                </td>
                                <td valign="middle" style="padding:0;">
                                  <div style="font-size:16px;font-weight:800;letter-spacing:0.2px;line-height:1.2;">
                                    ${brandName}
                                  </div>
                                  <div style="font-size:12px;opacity:0.9;margin-top:4px;line-height:1.35;">
                                    ${subtitle}
                                  </div>
                                </td>
                              </tr>
                            </table>
                          </td>
                          <td align="right" valign="middle" style="padding:0;">
                            <div style="font-size:12px;opacity:0.9;line-height:1.2;">
                              <a href="${appUrl()}" style="color:#ffffff;text-decoration:none;font-weight:700;opacity:0.95;">
                                ${appUrl()}
                              </a>
                            </div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <!-- Body -->
                  <tr>
                    <td style="padding:22px 20px 10px 20px;color:#111827;font-size:14px;line-height:1.7;">
                      ${body}
                    </td>
                  </tr>

                  <!-- Footer -->
                  <tr>
                    <td style="padding:16px 20px;color:#6b7280;font-size:12px;border-top:1px solid #eef0f6;background:#fbfcff;">
                      <div style="font-weight:700;color:#4b5563;">— SkoolHarbor Team</div>
                      <div style="margin-top:8px;line-height:1.5;">
                        If you didn’t expect this email, you can ignore it.
                      </div>
                      <div style="margin-top:10px;">
                        <a href="${appUrl()}" style="color:${BRAND};text-decoration:none;font-weight:700;">
                          Visit ${brandName}
                        </a>
                      </div>
                    </td>
                  </tr>
                </table>

                <div style="text-align:center;color:#9ca3af;font-size:12px;line-height:1.5;margin-top:14px;">
                  © ${new Date().getFullYear()} ${brandName}. All rights reserved.
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendMail({ to, subject, html, text }) {
  if (process.env.EMAIL_DELIVERY_ENABLED !== "true") return { skipped: true, reason: "delivery-disabled" };
  const transporter = getTransporter();
  if (!transporter) {
    console.warn("[mailer] sendMail skipped: transporter not available");
    return { skipped: true };
  }

  const toAddr = String(to || "").trim();
  if (!toAddr) {
    console.warn("[mailer] sendMail skipped: missing recipient (to)");
    return { skipped: true };
  }

  // ✅ verify once (helps catch network/auth issues in App Runner logs)
  if (!_verified) {
    try {
      await transporter.verify();
      _verified = true;
      console.log("[mailer] transporter.verify() OK");
    } catch (err) {
      console.error("[mailer] transporter.verify() FAILED:", err?.message || err);
      // continue to attempt send; sendMail will log failure too
    }
  }

  console.log("[mailer] sending email:", {
    to: toAddr,
    subject: String(subject || ""),
  });

  try {
    const info = await transporter.sendMail({
      from: fromAddress(),
      to: toAddr,
      subject,
      text,
      html,
    });

    console.log("[mailer] sendMail OK:", {
      messageId: info?.messageId,
      accepted: info?.accepted,
      rejected: info?.rejected,
      response: info?.response,
    });

    return info;
  } catch (err) {
    console.error("[mailer] sendMail FAILED:", err?.message || err);
    throw err;
  }
}

export async function sendWelcomeEmail({ to, fullName, role }) {
  const name = safeName(fullName, "there");
  const subject = "Welcome to SkoolHarbor";

  const html = wrapHtml(
    `
    <p style="margin:0 0 12px 0;">Hi <b>${name}</b>,</p>

    <p style="margin:0 0 12px 0;">
      Welcome to <b>SkoolHarbor</b>. Your account has been created${
        role ? ` as <b>${String(role).toUpperCase()}</b>` : ""
      }.
    </p>

    <p style="margin:0 0 16px 0;">
      You can sign in anytime using your email address.
    </p>

    <div style="margin:18px 0 8px 0;">
      <a href="${appUrl()}/login"
        style="display:inline-block;padding:12px 16px;border-radius:12px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:800;">
        Sign in
      </a>
    </div>

    <p style="margin:14px 0 0 0;color:#6b7280;font-size:12px;line-height:1.6;">
      If the button doesn’t work, copy and paste this link:
      <br />
      <a href="${appUrl()}/login" style="color:#2563eb;text-decoration:none;font-weight:700;">${appUrl()}/login</a>
    </p>
  `,
    { preheader: "Your SkoolHarbor account is ready. Sign in to get started." }
  );

  const text = `Hi ${name},\n\nWelcome to SkoolHarbor. Your account has been created${
    role ? ` as ${String(role).toUpperCase()}` : ""
  }.\n\nSign in: ${appUrl()}/login\n\n— SkoolHarbor Team`;

  return sendMail({ to, subject, html, text });
}

export async function sendGoodbyeEmail({ to, fullName }) {
  const name = safeName(fullName, "there");
  const subject = "Your SkoolHarbor account has been removed";

  const html = wrapHtml(
    `
    <p style="margin:0 0 12px 0;">Hi <b>${name}</b>,</p>

    <p style="margin:0 0 12px 0;">
      This is to confirm your <b>SkoolHarbor</b> account has been removed.
    </p>

    <p style="margin:0;">
      If you believe this was a mistake, please reply to this email or contact your school administrator.
    </p>
  `,
    { preheader: "Confirmation: your SkoolHarbor account has been removed." }
  );

  const text = `Hi ${name},\n\nThis is to confirm your SkoolHarbor account has been removed.\n\nIf you believe this was a mistake, contact your school administrator.\n\n— SkoolHarbor Team`;

  return sendMail({ to, subject, html, text });
}

export async function sendAccountEmailChangedEmail({ oldEmail, newEmail, fullName }) {
  const name = safeName(fullName, "there");

  // Notify old email note
  const oldSubject = "Your SkoolHarbor account email was updated";

  const oldHtml = wrapHtml(
    `
    <p style="margin:0 0 12px 0;">Hi <b>${name}</b>,</p>

    <p style="margin:0 0 12px 0;">
      The email address on your <b>SkoolHarbor</b> account has been changed.
    </p>

    <div style="padding:12px 14px;border-radius:14px;border:1px solid #eef0f6;background:#fbfcff;margin:14px 0;">
      <div style="font-size:12px;color:#6b7280;font-weight:800;letter-spacing:0.2px;text-transform:uppercase;">New email</div>
      <div style="margin-top:4px;font-size:14px;color:#111827;font-weight:800;">
        ${String(newEmail || "").trim()}
      </div>
    </div>

    <p style="margin:0;">
      If you did not request this change, please contact your school administrator immediately.
    </p>
  `,
    { preheader: "Security notice: your SkoolHarbor email address was changed." }
  );

  const oldText = `Hi ${name},\n\nThe email address on your SkoolHarbor account has been changed.\nNew email: ${String(
    newEmail || ""
  ).trim()}\n\nIf you did not request this change, contact your school administrator.\n\n— SkoolHarbor Team`;

  await sendMail({ to: oldEmail, subject: oldSubject, html: oldHtml, text: oldText });

  // Welcome new email as confirmation
  await sendWelcomeEmail({ to: newEmail, fullName });
}
