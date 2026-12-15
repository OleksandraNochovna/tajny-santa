/* Tajny Santa: treść maili i wysyłka przez Gmail (SMTP z hasłem aplikacji). */
'use strict';

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const NEW_LINK = 'To jest nowy link. Poprzedni już nie działa.';

function invite(name, link, isNewLink) {
  const notes = [
    'Listę wysyła się tylko raz. Po wysłaniu nie da się jej zmienić.',
    'Ten link jest tylko dla Ciebie. Nie przesyłaj go nikomu.',
    'Gdy wszyscy wyślą listy, dostaniesz drugiego maila z wynikiem losowania.'
  ];
  const intro = 'Losujemy prezenty w rodzinie. Otwórz swój osobisty link i wpisz wish listę: co chcesz dostać, linki i zdjęcia.';
  return {
    subject: 'Tajny Santa: wpisz swoją wish listę',
    text: 'Cześć, ' + name + '!\n\n' + (isNewLink ? NEW_LINK + '\n\n' : '') + intro + '\n\n' + link + '\n\n' + notes.join('\n'),
    html: html('Cześć, ' + name + '!', (isNewLink ? [NEW_LINK] : []).concat([intro]), 'Wpisz swoją wish listę', link, notes)
  };
}

// Uwaga: w tym mailu NIE MOŻE być imienia wylosowanej osoby.
function result(name, link, isNewLink) {
  const intro = 'Wszyscy wysłali listy. Kliknij, wpisz swoje hasło i zobacz, komu przygotowujesz prezent.';
  return {
    subject: 'Tajny Santa: losowanie gotowe!',
    text: 'Cześć, ' + name + '!\n\n' + (isNewLink ? NEW_LINK + '\n\n' : '') + intro + '\n\n' + link + '\n\nNikomu nie mów, kogo masz!',
    html: html('Cześć, ' + name + '!', (isNewLink ? [NEW_LINK] : []).concat([intro]), 'Zobacz wynik', link, ['Nikomu nie mów, kogo masz!'])
  };
}

function html(title, paras, buttonText, link, notes) {
  const e = escapeHtml;
  const p = (t, color, size) =>
    '<p style="margin:0 0 14px;font-family:Helvetica,Arial,sans-serif;font-size:' + size + 'px;line-height:1.6;color:' + color + ';">' + e(t) + '</p>';
  return '<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0;padding:0;background:#1D221C;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#1D221C;"><tr><td align="center" style="padding:28px 12px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#2B3328;border:1px solid #67736C;border-radius:6px;">' +
    '<tr><td style="padding:30px 24px 26px;">' +
    '<p style="margin:0 0 18px;text-align:center;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:4px;text-transform:uppercase;color:#C2B49C;">Tajny Santa</p>' +
    '<p style="margin:0 0 6px;text-align:center;font-family:Georgia,\'Times New Roman\',serif;font-size:13px;letter-spacing:6px;color:#C2B49C;">✕ ✕ ✕</p>' +
    '<h1 style="margin:0 0 18px;text-align:center;font-family:Georgia,\'Times New Roman\',serif;font-weight:normal;font-size:30px;line-height:1.2;color:#E2E2D8;">' + e(title) + '</h1>' +
    paras.map((t) => p(t, '#E2E2D8', 16)).join('') +
    '<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:22px auto;"><tr>' +
    '<td style="background:#5F6239;border:1px solid #C2B49C;border-radius:999px;">' +
    '<a href="' + e(link) + '" style="display:inline-block;padding:14px 30px;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:bold;color:#E2E2D8;text-decoration:none;">' + e(buttonText) + '</a>' +
    '</td></tr></table>' +
    notes.map((t) => p(t, '#A3A58B', 14)).join('') +
    '</td></tr></table></td></tr></table></body></html>';
}

// Wysyłka z Gmaila. Hasło aplikacji: https://myaccount.google.com/apppasswords
function gmailMailer(gmail, appPassword, transportOverride) {
  const nodemailer = require('nodemailer');
  const transporter = transportOverride || nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: gmail, pass: String(appPassword).replace(/\s+/g, '') }
  });
  return {
    verify: () => transporter.verify(),
    send: (m) => transporter.sendMail({
      from: { name: 'Tajny Santa', address: gmail },
      to: m.to, subject: m.subject, text: m.text, html: m.html
    }),
    transporter
  };
}

module.exports = { invite, result, gmailMailer, escapeHtml };
