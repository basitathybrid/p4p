const sgMail = require('@sendgrid/mail');

async function sendPasswordCodeEmail({ email, code, minutes }) {
  if (!process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) {
    throw new Error('SendGrid is not configured. Set SENDGRID_API_KEY and SENDGRID_FROM_EMAIL.');
  }
  sgMail.setApiKey(process.env.SENDGRID_API_KEY);

  const ignore = "If you didn't ask for this, you can ignore this email. Your password has not changed. Never share this code; our staff will not ask for it.";
  try {
    await sgMail.send({
      to: email,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: 'Play4Perks' },
      subject: 'Your Play4Perks password code',
      text: `Your Play4Perks code is ${code}\n\nEnter it on the Reset Password page to choose a new password. It works for ${minutes} minutes.\n\n${ignore}`,
      html: `<div style="margin:0;padding:24px 12px;background:#14021f;font-family:Arial,sans-serif;color:#ffffff">
  <div style="max-width:440px;margin:0 auto;padding:28px 22px;border:1px solid #f5c542;border-radius:16px;background:#2a1145;text-align:center">
    <div style="font-size:22px;font-weight:bold;color:#ffd95a">Play4Perks</div>
    <p style="margin:18px 0 10px;font-size:16px;line-height:1.5;color:#ffffff">Your code to choose a new password:</p>
    <div style="font-size:34px;font-weight:bold;letter-spacing:8px;color:#ffffff">${code}</div>
    <p style="margin:14px 0 0;font-size:14px;line-height:1.5;color:#e3cfff">It works for ${minutes} minutes.</p>
    <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#cdb7e6">${ignore}</p>
  </div>
</div>`,
    });
  } catch (error) {
    // SendGrid's own words only; the full error holds the address.
    throw new Error(error.response?.body?.errors?.map((item) => item.message).filter(Boolean).join(' ') || 'SendGrid did not accept the email.');
  }
}

module.exports = { sendPasswordCodeEmail };
