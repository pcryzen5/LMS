import { config } from '../../config/index.js';
import { logger } from '../../utils/logger.js';

export interface EmailOptions {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailProvider {
  name: string;
  sendEmail(options: EmailOptions): Promise<{ success: boolean; messageId?: string }>;
}

/**
 * Local development console email adapter.
 * Logs delivery confirmation metadata cleanly via the structured redacting logger
 * without exposing raw email bodies, passwords, or single-use tokens in stdout logs.
 */
export class ConsoleEmailAdapter implements EmailProvider {
  public readonly name = 'console';

  async sendEmail(options: EmailOptions): Promise<{ success: boolean; messageId: string }> {
    const messageId = `console-${Date.now()}`;
    logger.info('email_dispatched_local_console', {
      provider: this.name,
      messageId,
      subject: options.subject,
      email: options.to,
    });
    return { success: true, messageId };
  }
}

export interface SentEmailRecord extends EmailOptions {
  sentAt: Date;
  messageId: string;
}

export class TestEmailAdapter implements EmailProvider {
  public readonly name = 'test';
  public sentEmails: SentEmailRecord[] = [];

  async sendEmail(options: EmailOptions): Promise<{ success: boolean; messageId: string }> {
    const messageId = `test-${this.sentEmails.length + 1}`;
    const record: SentEmailRecord = {
      ...options,
      sentAt: new Date(),
      messageId,
    };
    this.sentEmails.push(record);
    return { success: true, messageId };
  }

  clear(): void {
    this.sentEmails = [];
  }

  getLastEmail(): SentEmailRecord | undefined {
    return this.sentEmails[this.sentEmails.length - 1];
  }
}

let activeEmailProvider: EmailProvider;

if (config.EMAIL_PROVIDER === 'test' || config.NODE_ENV === 'test' || process.env.VITEST === 'true') {
  activeEmailProvider = new TestEmailAdapter();
} else {
  activeEmailProvider = new ConsoleEmailAdapter();
}

export function getEmailProvider(): EmailProvider {
  return activeEmailProvider;
}

export function setEmailProvider(provider: EmailProvider): void {
  activeEmailProvider = provider;
}

export function isLiveEmailConfigured(): boolean {
  return activeEmailProvider.name !== 'console' && activeEmailProvider.name !== 'test';
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendNotificationEmail(
  to: string,
  subject: string,
  message: string
): Promise<{ deliveredLive: boolean; loggedLocally: boolean; messageId?: string }> {
  const escaped = escapeHtml(message);
  const res = await activeEmailProvider.sendEmail({
    to,
    subject,
    text: message,
    html: `<p>${escaped}</p>`,
  });
  const live = isLiveEmailConfigured();
  return {
    deliveredLive: Boolean(live && res.success),
    loggedLocally: Boolean(!live && res.success),
    messageId: res.messageId,
  };
}

export async function sendVerificationEmail(to: string, token: string): Promise<void> {
  const verifyUrl = `${config.APP_URL}/verify-email?token=${token}`;
  await activeEmailProvider.sendEmail({
    to,
    subject: 'Verify your email address - Learning Platform',
    text: `Welcome! Please verify your email by clicking the following link: ${verifyUrl} (expires in 24 hours)`,
    html: `<p>Welcome!</p><p>Please verify your email by <a href="${verifyUrl}">clicking here</a> (expires in 24 hours).</p>`,
  });
}

export async function sendPasswordResetEmail(to: string, token: string): Promise<void> {
  const resetUrl = `${config.APP_URL}/reset-password?token=${token}`;
  await activeEmailProvider.sendEmail({
    to,
    subject: 'Password Reset Request - Learning Platform',
    text: `You requested a password reset. Use this link: ${resetUrl} (expires in 1 hour). If you did not request this, ignore this email.`,
    html: `<p>You requested a password reset.</p><p><a href="${resetUrl}">Click here to reset your password</a> (expires in 1 hour).</p>`,
  });
}

export async function sendTenantInvitationEmail(
  to: string,
  tenantName: string,
  role: string,
  token: string
): Promise<void> {
  const inviteUrl = `${config.APP_URL}/invitations/accept?token=${token}`;
  await activeEmailProvider.sendEmail({
    to,
    subject: `Invitation to join ${tenantName} as ${role}`,
    text: `You have been invited to join ${tenantName} as a ${role}. Click here to accept: ${inviteUrl} (expires in 7 days).`,
    html: `<p>You have been invited to join <strong>${escapeHtml(tenantName)}</strong> as a <strong>${escapeHtml(role)}</strong>.</p><p><a href="${inviteUrl}">Accept Invitation</a></p>`,
  });
}

export interface ClassEnrollmentEmailParams {
  to: string;
  studentFirstName: string;
  tenantName: string;
  className: string;
  section?: string | null;
  gradeName: string;
  classCode: string;
  temporaryPassword?: string | null;
}

export async function sendClassEnrollmentEmail(params: ClassEnrollmentEmailParams): Promise<{
  deliveredLive: boolean;
  loggedLocally: boolean;
  provider: string;
  messageId?: string;
}> {
  const loginUrl = `${config.APP_URL}/login`;
  const classDisplay = params.section
    ? `${params.className} (Section ${params.section})`
    : params.className;

  const credentialText = params.temporaryPassword
    ? `Login Email: ${params.to}\nTemporary Password: ${params.temporaryPassword}\n(You will be asked to update this password after your first sign-in.)`
    : `Login Email: ${params.to}\nSign in using your existing school account password.`;

  const credentialHtml = params.temporaryPassword
    ? `<p><strong>Login Email:</strong> ${escapeHtml(params.to)}<br/><strong>Temporary Password:</strong> <code>${escapeHtml(params.temporaryPassword)}</code><br/><em>You will be prompted to change your password after signing in.</em></p>`
    : `<p><strong>Login Email:</strong> ${escapeHtml(params.to)}<br/>Sign in using your existing school account password.</p>`;

  const text = [
    `Hello ${params.studentFirstName},`,
    ``,
    `You have been enrolled in ${classDisplay} (${params.gradeName}) at ${params.tenantName}.`,
    `Class Code: ${params.classCode}`,
    ``,
    credentialText,
    ``,
    `Sign in to your classroom here: ${loginUrl}`,
  ].join('\n');

  const html = [
    `<p>Hello <strong>${escapeHtml(params.studentFirstName)}</strong>,</p>`,
    `<p>You have been enrolled in <strong>${escapeHtml(classDisplay)}</strong> (${escapeHtml(params.gradeName)}) at <strong>${escapeHtml(params.tenantName)}</strong>.</p>`,
    `<p><strong>Class Code:</strong> <code>${escapeHtml(params.classCode)}</code></p>`,
    credentialHtml,
    `<p><a href="${loginUrl}">Sign in to LearnSphere Classroom</a></p>`,
  ].join('');

  const res = await activeEmailProvider.sendEmail({
    to: params.to,
    subject: `Joined Classroom: ${classDisplay} — ${params.tenantName}`,
    text,
    html,
  });

  const live = isLiveEmailConfigured();
  logger.info('class_enrollment_email_recorded', {
    provider: activeEmailProvider.name,
    deliveredLive: Boolean(live && res.success),
    loggedLocally: Boolean(!live && res.success),
    messageId: res.messageId,
    classCode: params.classCode,
  });

  return {
    deliveredLive: Boolean(live && res.success),
    loggedLocally: Boolean(!live && res.success),
    provider: activeEmailProvider.name,
    messageId: res.messageId,
  };
}
