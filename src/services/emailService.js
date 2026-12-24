"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendPasswordResetEmail = sendPasswordResetEmail;
exports.sendTwoFactorOtpEmail = sendTwoFactorOtpEmail;
const nodemailer_1 = __importDefault(require("nodemailer"));
const env_1 = require("../config/env");

let cachedTransporter = null;
let cachedSignature = '';

function getTransporter() {
    if (!(0, env_1.isSmtpConfigured)()) {
        return null;
    }
    const sig = `${env_1.env.smtpHost}:${env_1.env.smtpPort}:${env_1.env.smtpSecure}:${env_1.env.smtpUser}`;
    if (!cachedTransporter || cachedSignature !== sig) {
        cachedTransporter = nodemailer_1.default.createTransport({
            host: env_1.env.smtpHost,
            port: env_1.env.smtpPort,
            secure: env_1.env.smtpSecure,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
            auth: {
                user: env_1.env.smtpUser,
                pass: env_1.env.smtpPass,
            },
        });
        cachedSignature = sig;
    }
    return cachedTransporter;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

async function sendPasswordResetEmail({ to, name, otp, resetUrl, expiresMinutes = 30 }) {
    const transporter = getTransporter();
    if (!transporter) {
        throw new Error('SMTP email service is not configured');
    }
    const safeName = escapeHtml(name || 'Customer');
    const safeOtp = escapeHtml(otp);
    const safeUrl = escapeHtml(resetUrl);
    const text = [
        `Hello ${name || 'Customer'},`,
        '',
        'We received a request to reset your Suddhanta Dairy account password.',
        '',
        `Your 6-digit Password Reset OTP is: ${otp}`,
        '',
        `Or open this link to set a new password directly:`,
        resetUrl,
        '',
        `This OTP and link will expire in ${expiresMinutes} minutes.`,
        'If you did not request a password reset, you can safely ignore this email.',
        '',
        '- Suddhanta Dairy',
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: #14532d; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 20px;">Suddhanta Dairy</h2>
          <p style="margin: 4px 0 0; font-size: 13px; color: #dcfce7;">Password Reset Verification</p>
        </div>
        <div style="padding: 24px; color: #1f2937; font-size: 14px; line-height: 1.6;">
          <p style="margin-top: 0;">Hello <strong>${safeName}</strong>,</p>
          <p>We received a request to reset the password for your Suddhanta Dairy account.</p>
          <div style="margin: 20px 0; padding: 16px; background: #f0fdf4; border: 1px dashed #16a34a; border-radius: 10px; text-align: center;">
            <div style="font-size: 12px; text-transform: uppercase; color: #166534; font-weight: bold; letter-spacing: 0.08em;">Your 6-Digit Reset OTP</div>
            <div style="margin-top: 6px; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #14532d; font-family: monospace;">${safeOtp}</div>
          </div>
          <p style="text-align: center; margin: 22px 0;">
            <a href="${safeUrl}" style="display: inline-block; background: #166534; color: #ffffff; text-decoration: none; font-weight: bold; padding: 11px 22px; border-radius: 8px;">Reset Password Now</a>
          </p>
          <p style="font-size: 12px; color: #64748b;">This OTP and link expire in <strong>${expiresMinutes} minutes</strong>. If you did not request a password reset, please ignore this email.</p>
        </div>
      </div>
    `;

    await transporter.sendMail({
        from: env_1.env.smtpFrom || env_1.env.smtpUser,
        to,
        subject: `${otp} is your Suddhanta Dairy Password Reset OTP`,
        text,
        html,
    });
}

async function sendTwoFactorOtpEmail({ to, name, otp, expiresMinutes = 10 }) {
    const transporter = getTransporter();
    if (!transporter) {
        throw new Error('SMTP email service is not configured');
    }
    const safeName = escapeHtml(name || 'Admin');
    const safeOtp = escapeHtml(otp);
    const text = [
        `Hello ${name || 'Admin'},`,
        '',
        'A login attempt was made to your Suddhanta Dairy admin account.',
        '',
        `Your 6-digit Two-Factor (2FA) Login OTP is: ${otp}`,
        '',
        `This OTP expires in ${expiresMinutes} minutes.`,
        'If this was NOT you, please change your password immediately!',
        '',
        '- Suddhanta Dairy Security',
    ].join('\n');
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: #14532d; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 20px;">Suddhanta Dairy</h2>
          <p style="margin: 4px 0 0; font-size: 13px; color: #dcfce7;">Two-Factor Login Verification (2FA)</p>
        </div>
        <div style="padding: 24px; color: #1f2937; font-size: 14px; line-height: 1.6;">
          <p style="margin-top: 0;">Hello <strong>${safeName}</strong>,</p>
          <p>Use this one-time code to complete your login:</p>
          <div style="margin: 20px 0; padding: 16px; background: #f0fdf4; border: 1px dashed #16a34a; border-radius: 10px; text-align: center;">
            <div style="font-size: 12px; text-transform: uppercase; color: #166534; font-weight: bold; letter-spacing: 0.08em;">Your 6-Digit 2FA OTP</div>
            <div style="margin-top: 6px; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #14532d; font-family: monospace;">${safeOtp}</div>
          </div>
          <p style="font-size: 12px; color: #64748b;">This OTP expires in <strong>${expiresMinutes} minutes</strong>. If you did not try to log in, change your password immediately.</p>
        </div>
      </div>
    `;
    await transporter.sendMail({
        from: env_1.env.smtpFrom || env_1.env.smtpUser,
        to,
        subject: `${otp} is your Suddhanta Dairy 2FA Login OTP`,
        text,
        html,
    });
}
