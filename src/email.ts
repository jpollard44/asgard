// Email delivery via Resend.
//
// Every message includes a working unsubscribe link, a List-Unsubscribe header
// (one-click, per RFC 8058), and a CAN-SPAM compliant footer with a physical
// mailing address. These are legal requirements for commercial email, not
// optional niceties.

import { Resend } from "resend";

let client: Resend | null = null;
function getResend(): Resend {
  if (client) return client;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("Missing RESEND_API_KEY environment variable.");
  client = new Resend(apiKey);
  return client;
}

function fromAddress(): string {
  return process.env.EMAIL_FROM ?? "Asgard <briefs@asgard.example>";
}

function appUrl(): string {
  return process.env.APP_URL ?? "http://localhost:3000";
}

// Physical mailing address required by CAN-SPAM. Configurable via env.
function mailingAddress(): string {
  return process.env.MAILING_ADDRESS ?? "Asgard, PO Box 0000, Corona, CA 92879";
}

export function unsubscribeUrl(token: string): string {
  return `${appUrl()}/api/subscribe?action=unsubscribe&token=${encodeURIComponent(token)}`;
}

// Append the legally required footer to an HTML body.
function withFooter(html: string, token: string): string {
  const url = unsubscribeUrl(token);
  return `${html}
<hr style="margin-top:32px;border:none;border-top:1px solid #e5e7eb" />
<p style="font-size:12px;color:#6b7280;line-height:1.5">
  You are receiving this email because you subscribed to Asgard local-government
  briefs for Corona, CA.<br />
  <a href="${url}">Unsubscribe</a> at any time.<br />
  ${mailingAddress()}
</p>`;
}

export interface SendArgs {
  to: string;
  subject: string;
  html: string;
  unsubscribeToken: string;
}

// Send a single email. Returns the Resend message id on success; throws on
// failure so the caller can isolate per-recipient errors.
export async function sendEmail(args: SendArgs): Promise<string> {
  const url = unsubscribeUrl(args.unsubscribeToken);

  const { data, error } = await getResend().emails.send({
    from: fromAddress(),
    to: args.to,
    subject: args.subject,
    html: withFooter(args.html, args.unsubscribeToken),
    headers: {
      // One-click unsubscribe (RFC 8058) + mailto fallback.
      "List-Unsubscribe": `<${url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });

  if (error) throw new Error(`sendEmail to ${args.to}: ${error.message}`);
  if (!data) throw new Error(`sendEmail to ${args.to}: no data returned`);
  return data.id;
}
