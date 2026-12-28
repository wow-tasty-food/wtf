// src/services/mail.service.js
import nodemailer from "nodemailer";

let transporter;
const getTransporter = () => {
  if (!transporter) {
    // Test hook: MAIL_TRANSPORT=json captures mail in-memory instead of
    // sending (used by the smoke test; never set in production).
    transporter =
      process.env.MAIL_TRANSPORT === "json"
        ? nodemailer.createTransport({ jsonTransport: true })
        : nodemailer.createTransport({
            service: "gmail",
            auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
          });
  }
  return transporter;
};

// Populated only under MAIL_TRANSPORT=json, for tests.
export const capturedMail = [];

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch]);

// Email-safe OTP template: table layout + inline CSS only. No JavaScript
// (Gmail and other clients strip it), so there is no copy button — the code
// is rendered big and selectable for manual copy / long-press.
// Colours match the client theme (client/app/globals.css).
export function buildOtpEmail(code, action) {
  const safeCode = escapeHtml(code);
  const digits = String(code)
    .split("")
    .map(
      (digit) =>
        `<td align="center" style="width:44px;height:56px;background-color:#221c17;border-radius:10px;font-family:Arial,Helvetica,sans-serif;font-size:30px;font-weight:bold;color:#fff6ea;">${escapeHtml(digit)}</td>` +
        `<td style="width:8px;font-size:0;line-height:0;">&nbsp;</td>`
    )
    .join("");

  const text = [
    "WTF — Wow Tasty Food",
    "",
    `Use this code to ${action}:`,
    "",
    `    ${code}`,
    "",
    "It expires in 10 minutes. Do not share it with anyone.",
    "If you did not request this code, you can safely ignore this email.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#fff6ea;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">Your WTF verification code expires in 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#fff6ea;padding:24px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background-color:#fffdf8;border-radius:16px;overflow:hidden;border:1px solid #f3e2cc;">
      <tr>
        <td align="center" style="background-color:#f04e12;padding:28px 24px 24px;">
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:34px;font-weight:bold;color:#ffffff;letter-spacing:1px;">&#128293; WTF</div>
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#ffe3d3;padding-top:4px;">Wow Tasty Food</div>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:28px 28px 8px;font-family:Arial,Helvetica,sans-serif;">
          <div style="font-size:20px;font-weight:bold;color:#171310;">Your verification code</div>
          <p style="margin:10px 0 0;font-size:15px;line-height:22px;color:#5b4a3a;">Use this code to ${escapeHtml(action)}:</p>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:20px 16px 6px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>${digits}</tr></table>
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#8a7460;padding-top:12px;">Tap and hold the code to copy it: <span style="font-weight:bold;color:#171310;letter-spacing:2px;">${safeCode}</span></div>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:14px 28px 28px;font-family:Arial,Helvetica,sans-serif;">
          <p style="margin:0;font-size:14px;line-height:21px;color:#5b4a3a;">This code expires in <strong style="color:#c93a08;">10 minutes</strong>. Do not share it with anyone.</p>
          <p style="margin:12px 0 0;font-size:13px;line-height:19px;color:#8a7460;">If you did not request this code, you can safely ignore this email.</p>
        </td>
      </tr>
      <tr>
        <td align="center" style="background-color:#221c17;padding:16px 24px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#cbb9a6;">WTF — Wow Tasty Food &middot; Hot, tasty, delivered fast</td>
      </tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  return { text, html };
}

export async function sendOtpMail(to, code, purpose) {
  const action =
    purpose === "signup"
      ? "verify your email"
      : purpose === "whatsapp_change"
        ? "confirm your WhatsApp number change"
        : "log in";
  const { text, html } = buildOtpEmail(code, action);
  const info = await getTransporter().sendMail({
    from: `"WTF — Wow Tasty Food" <${process.env.GMAIL_USER || "no-reply@localhost"}>`,
    to,
    // Code only in the body — subjects show in lock-screen previews.
    subject: "Your WTF verification code",
    text,
    html,
  });
  if (process.env.MAIL_TRANSPORT === "json") {
    capturedMail.push({ to, code, purpose, message: info.message });
  }
  return info;
}
