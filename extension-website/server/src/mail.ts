import nodemailer from "nodemailer";
import { op } from "./db";

export type SyncError = { connection: string; message: string };

export async function adminEmails(): Promise<string[]> {
  const rows = await op`select mail from users where type = 'User' and admin = true and status = 1 and mail is not null and mail <> ''`;
  return rows.map((r: { mail: string }) => r.mail);
}

export async function mailAdminsAboutErrors(errors: SyncError[]) {
  const text =
    `Calendar sync finished with ${errors.length} error(s):\n\n` +
    errors.map((e, i) => `${i + 1}. [${e.connection}]\n   ${e.message}`).join("\n\n");

  const to = await adminEmails();
  const smtp = process.env.SMTP_URL;
  if (!smtp || to.length === 0) {
    console.error("Not emailing (no SMTP_URL or no admin emails):\n" + text);
    return;
  }
  await nodemailer.createTransport(smtp).sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: `Calendar sync: ${errors.length} error(s)`,
    text,
  });
}
