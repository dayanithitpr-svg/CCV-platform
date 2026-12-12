const nodemailer = require("nodemailer");
const { getFrontendBaseUrl } = require("./qrService");

function resolveAppUrl(appUrl) {
  const configuredUrl = typeof appUrl === "string" ? appUrl.trim() : "";
  const baseUrl = configuredUrl || getFrontendBaseUrl();
  let parsedUrl;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new Error("Email application URL must be a valid absolute URL.");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol) ||
      parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new Error("Email application URL must be an HTTP(S) URL without credentials, query, or fragment.");
  }
  if (process.env.NODE_ENV === "production" && parsedUrl.protocol !== "https:") {
    throw new Error("Email application URL must use HTTPS in production.");
  }
  return parsedUrl.toString().replace(/\/+$/, "");
}

function getSmtpConfig() {
  const host = typeof process.env.SMTP_HOST === "string" ? process.env.SMTP_HOST.trim() : "";
  const user = typeof process.env.SMTP_USER === "string" ? process.env.SMTP_USER.trim() : "";
  const password = typeof process.env.SMTP_PASSWORD === "string" ? process.env.SMTP_PASSWORD : "";
  const configuredPort = typeof process.env.SMTP_PORT === "string" ? process.env.SMTP_PORT.trim() : "";
  const port = configuredPort ? Number(configuredPort) : 587;

  if (!host || host.length > 253 || /\s/.test(host) || !/^[A-Za-z0-9.-]+$/.test(host) ||
      !user || !password.trim() || !Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }

  return {
    host,
    port,
    user,
    password,
    secure: port === 465,
    requireTLS: port !== 465,
  };
}

function isSmtpConfigured() {
  const configuredFrom = typeof process.env.EMAIL_FROM === "string" ? process.env.EMAIL_FROM.trim() : "";
  if (configuredFrom && !isValidEmailFrom(configuredFrom)) return false;
  if (process.env.NODE_ENV === "production" && !configuredFrom) return false;
  return Boolean(getSmtpConfig());
}

function isValidEmailFrom(value) {
  if (typeof value !== "string" || value.length > 320 || /[\r\n\0]/.test(value)) return false;
  const trimmed = value.trim();
  const displayNameAddress = /<([^<>]+)>$/.exec(trimmed);
  const address = (displayNameAddress ? displayNameAddress[1] : trimmed).trim();
  return /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z]{2,63}$/i.test(address);
}

function getEmailFrom(fallback) {
  const configuredFrom = typeof process.env.EMAIL_FROM === "string" ? process.env.EMAIL_FROM.trim() : "";
  if (!configuredFrom) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("EMAIL_FROM is required in production.");
    }
    return fallback;
  }
  if (!isValidEmailFrom(configuredFrom)) throw new Error("EMAIL_FROM must contain one valid sender address.");
  return configuredFrom;
}

function getTransporter() {
  const config = getSmtpConfig();
  if (!config) return null;

  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user: config.user,
      pass: config.password,
    },
  });
}

async function sendMailWithRetry(transporter, mailOptions) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await transporter.sendMail(mailOptions);
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw lastError;
}

const sendVerificationEmail = async (email, token, appUrl) => {
  const verifyLink = `${resolveAppUrl(appUrl)}/verify-email#token=${encodeURIComponent(token)}`;

  if (!isSmtpConfigured()) {
    console.warn("[Email Service] SMTP is not configured; verification email was not sent.");
    return {
      success: false,
      configured: false,
      message: "Email service is not configured in .env. Please set SMTP_HOST, SMTP_USER, and SMTP_PASSWORD.",
    };
  }

  try {
    const transporter = getTransporter();
    const mailOptions = {
      from: getEmailFrom('"BlockCert Verification" <no-reply@blockcert.io>'),
      to: email,
      subject: "Verify your BlockCert Account",
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #0f172a; color: #f8fafc; border-radius: 16px;">
          <h2 style="color: #6366f1;">Welcome to BlockCert Platform!</h2>
          <p>Please verify your email address to activate your account and start using the academic document verification platform.</p>
          <div style="margin: 25px 0;">
            <a href="${verifyLink}" style="background-color: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 12px; font-weight: bold; display: inline-block;">
              Verify Email Address
            </a>
          </div>
          <p style="font-size: 12px; color: #94a3b8;">Or copy and paste this link in your browser:<br/><a href="${verifyLink}" style="color: #818cf8;">${verifyLink}</a></p>
        </div>
      `,
    };

    const info = await sendMailWithRetry(transporter, mailOptions);
    console.log("[Email Service] Verification email sent.");
    return { success: true, configured: true, messageId: info.messageId };
  } catch {
    console.error("[Email Service] Verification email delivery failed.");
    return { success: false, configured: true, error: "Email delivery failed." };
  }
};

const sendVerificationOtpEmail = async (email, otp) => {
  if (!isSmtpConfigured()) {
    console.warn("[Email Service] SMTP is not configured; verification email was not sent.");
    return { success: false, configured: false };
  }

  try {
    const transporter = getTransporter();
    await sendMailWithRetry(transporter, {
      from: getEmailFrom('"BlockCert Verification" <no-reply@blockcert.io>'),
      to: email,
      subject: "Your BlockCert verification code",
      text: `Your BlockCert verification code is ${otp}. It expires in 5 minutes.`,
      html: `<p>Your BlockCert verification code is <strong>${otp}</strong>.</p><p>It expires in 5 minutes. If you did not request this code, ignore this email.</p>`,
    });
    console.log("[Email Service] Verification email sent.");
    return { success: true, configured: true };
  } catch {
    console.error("[Email Service] Verification email delivery failed.");
    return { success: false, configured: true, error: "Email delivery failed." };
  }
};

const sendAdminInvitationEmail = async (email, collegeName, token, appUrl) => {
  const setupLink = `${resolveAppUrl(appUrl)}/setup-password#token=${encodeURIComponent(token)}`;

  if (!isSmtpConfigured()) {
    console.warn("[Email Service] SMTP is not configured; administrator invitation email was not sent.");
    return {
      success: false,
      configured: false,
      message: "Email service is not configured in .env. Please set SMTP_HOST, SMTP_USER, and SMTP_PASSWORD.",
    };
  }

  try {
    const transporter = getTransporter();
    const mailOptions = {
      from: getEmailFrom('"BlockCert Platform" <no-reply@blockcert.io>'),
      to: email,
      subject: `Invitation: College Administrator Access for ${collegeName}`,
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #0f172a; color: #f8fafc; border-radius: 16px;">
          <h2 style="color: #10b981;">College Admin Account Created</h2>
          <p>You have been onboarded as a College Administrator for <strong>${collegeName}</strong> on the BlockCert platform.</p>
          <p>Click the link below to set your password and access your institution dashboard:</p>
          <div style="margin: 25px 0;">
            <a href="${setupLink}" style="background-color: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 12px; font-weight: bold; display: inline-block;">
              Set Account Password
            </a>
          </div>
          <p style="font-size: 12px; color: #94a3b8;">Link: <a href="${setupLink}" style="color: #34d399;">${setupLink}</a></p>
        </div>
      `,
    };

    const info = await sendMailWithRetry(transporter, mailOptions);
    console.log("[Email Service] Administrator invitation email sent.");
    return { success: true, configured: true, messageId: info.messageId };
  } catch {
    console.error("[Email Service] Administrator invitation delivery failed.");
    return { success: false, configured: true, error: "Email delivery failed." };
  }
};

const sendStudentInvitationEmail = async (email, token, appUrl) => {
  const setupLink = `${resolveAppUrl(appUrl)}/setup-password#token=${encodeURIComponent(token)}`;

  if (!isSmtpConfigured()) {
    console.warn("[Email Service] SMTP is not configured; student invitation email was not sent.");
    return { success: false, configured: false };
  }

  try {
    const transporter = getTransporter();
    const mailOptions = {
      from: getEmailFrom('"BlockCert Platform" <no-reply@blockcert.io>'),
      to: email,
      subject: "Set up your BlockCert student account",
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #0f172a; color: #f8fafc; border-radius: 16px;">
          <h2 style="color: #10b981;">Welcome to BlockCert</h2>
          <p>Your student account has been created. Set a password to access your academic credentials.</p>
          <p>This invitation link expires in 7 days.</p>
          <div style="margin: 25px 0;">
            <a href="${setupLink}" style="background-color: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 12px; font-weight: bold; display: inline-block;">
              Set Account Password
            </a>
          </div>
          <p style="font-size: 12px; color: #94a3b8;">Link: <a href="${setupLink}" style="color: #34d399;">${setupLink}</a></p>
        </div>
      `,
    };

    const info = await sendMailWithRetry(transporter, mailOptions);
    console.log("[Email Service] Student invitation email sent.");
    return { success: true, configured: true, messageId: info.messageId };
  } catch {
    console.error("[Email Service] Student invitation delivery failed.");
    return { success: false, configured: true, error: "Email delivery failed." };
  }
};

const sendDepartmentInvitationEmail = async (email, departmentName, role, token, appUrl) => {
  if (!isSmtpConfigured()) {
    console.warn("[Email Service] SMTP is not configured; department invitation email was not sent.");
    return { success: false, configured: false };
  }

  const setupLink = `${resolveAppUrl(appUrl)}/setup-password#token=${encodeURIComponent(token)}`;
  const roleLabel = role === "department_admin" ? "Department Admin" : "Department Staff";
  try {
    const transporter = getTransporter();
    await sendMailWithRetry(transporter, {
      from: getEmailFrom('"BlockCert Platform" <no-reply@blockcert.io>'),
      to: email,
      subject: `BlockCert ${roleLabel} invitation`,
      html: `<p>You have been invited as ${roleLabel} for ${departmentName}.</p><p><a href="${setupLink}">Set your password</a></p><p>This invitation expires in 7 days.</p>`,
    });
    console.log("[Email Service] Department invitation email sent.");
    return { success: true, configured: true };
  } catch {
    console.error("[Email Service] Department invitation delivery failed.");
    return { success: false, configured: true, error: "Email delivery failed." };
  }
};

const sendPasswordResetEmail = async (email, token, appUrl) => {
  const resetLink = `${resolveAppUrl(appUrl)}/reset-password#token=${encodeURIComponent(token)}`;

  if (!isSmtpConfigured()) {
    console.warn("[Email Service] SMTP is not configured; password reset email was not sent.");
    return {
      success: false,
      configured: false,
      message: "Email service is not configured in .env. Please set SMTP_HOST, SMTP_USER, and SMTP_PASSWORD.",
    };
  }

  try {
    const transporter = getTransporter();
    const mailOptions = {
      from: getEmailFrom('"BlockCert Security" <security@blockcert.io>'),
      to: email,
      subject: "Password Reset Request for your BlockCert Account",
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #0f172a; color: #f8fafc; border-radius: 16px;">
          <h2 style="color: #f43f5e;">Password Reset Request</h2>
          <p>We received a request to reset your BlockCert account password.</p>
          <p>Click below to choose a new password. This link will expire in 1 hour.</p>
          <div style="margin: 25px 0;">
            <a href="${resetLink}" style="background-color: #f43f5e; color: white; padding: 12px 24px; text-decoration: none; border-radius: 12px; font-weight: bold; display: inline-block;">
              Reset Password
            </a>
          </div>
          <p style="font-size: 12px; color: #94a3b8;">Link: <a href="${resetLink}" style="color: #fb7185;">${resetLink}</a></p>
        </div>
      `,
    };

    const info = await sendMailWithRetry(transporter, mailOptions);
    console.log("[Email Service] Password reset email sent.");
    return { success: true, configured: true, messageId: info.messageId };
  } catch {
    console.error("[Email Service] Password reset email delivery failed.");
    return { success: false, configured: true, error: "Email delivery failed." };
  }
};

module.exports = {
  getSmtpConfig,
  isSmtpConfigured,
  sendVerificationEmail,
  sendVerificationOtpEmail,
  sendAdminInvitationEmail,
  sendStudentInvitationEmail,
  sendDepartmentInvitationEmail,
  sendPasswordResetEmail,
};
