// The thank-you e-mail of the course home's founder form (spec 05 "Founder welcome e-mail"). Copy and
// markup are the owner's approved model, verbatim; only the name and the logo address are filled in.
// The logo is a PNG because most e-mail clients do not show SVG (public/email, `npm run icons`).
import { escapeHtml, type RenderedEmail } from './resetEmail';

/** Public path of the logo; `public/_headers` lets other origins (webmail) load it. */
export const EMAIL_LOGO_PATH = '/email/tie-logo-email.png';

export interface FounderWelcomeInput {
  /** What the applicant asked to be called (founder_waitlist.name). */
  name: string;
  /** APP_ORIGIN, where the logo is served. */
  origin: string;
}

export function founderWelcomeEmail({ name, origin }: FounderWelcomeInput): RenderedEmail {
  const who = name.trim().replace(/\s+/g, ' ');
  const logo = `${origin.replace(/\/+$/, '')}${EMAIL_LOGO_PATH}`;
  const subject = 'Sua vaga de Aluno Fundador está guardada';

  const text = `Oi, ${who}.

Recebemos a sua inscrição, e a sua vaga de Aluno Fundador do Take It Easy está guardada. Obrigado por se inscrever e por confiar na gente antes mesmo de o curso abrir.

SEU CURSO COMEÇA EM JANEIRO
Nos primeiros dias do mês, você vai receber um e-mail nosso para começar. Até lá, não precisa fazer nada. Só fique de olho na caixa de entrada e, por garantia, no spam.

Por aqui, estamos trabalhando em ritmo acelerado para que tudo esteja pronto quando você chegar.

O que a gente quer é ver você evoluir no inglês com o nosso curso e a nossa metodologia, pensados do começo ao fim para quem fala português. No seu tempo e sem julgamento.

Até janeiro. Enquanto isso, take it easy.

Equipe Take It Easy

---
Você recebeu este e-mail porque se inscreveu como Aluno Fundador em takeiteasyingles.com.br.
Ficou com alguma dúvida? Escreva para contato@takeiteasyingles.com.br.`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>Sua vaga de Aluno Fundador está guardada</title>
<!--[if !mso]><!-->
<link href="https://fonts.googleapis.com/css2?family=Archivo:ital,wght@1,900&amp;family=Figtree:wght@400;700&amp;display=swap" rel="stylesheet">
<!--<![endif]-->
<style>
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  table { border-collapse:collapse; }
  img { border:0; display:block; }
  @media (max-width:620px) {
    .px { padding-left:24px !important; padding-right:24px !important; }
    .titulo { font-size:30px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#F8F5EB;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">Nos primeiros dias de janeiro, você recebe o e-mail para começar o seu curso.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F8F5EB" style="background-color:#F8F5EB;">
<tr><td align="center" style="padding:0 0 32px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">

  <tr><td class="px" style="padding:32px 40px 28px;">
    <img src="${escapeHtml(logo)}" width="240" alt="Take It Easy · Inglês para quem fala português" style="width:240px;height:auto;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;color:#0F2A55;">
  </td></tr>

  <tr><td class="px" bgcolor="#0F2A55" style="background-color:#0F2A55;padding:40px;">
    <p style="margin:0 0 14px;font-family:Figtree,'Segoe UI',Calibri,Arial,sans-serif;font-size:16px;line-height:1.4;font-weight:700;color:#F8F5EB;">Aluno Fundador</p>
    <h1 class="titulo" style="margin:0;font-family:Archivo,Montserrat,'Arial Black',Arial,sans-serif;font-size:38px;line-height:1.05;font-weight:900;font-style:italic;text-transform:uppercase;color:#FFFFFF;">Obrigado pela confiança.</h1>
  </td></tr>

  <tr><td class="px" bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:36px 40px 40px;font-family:Figtree,'Segoe UI',Calibri,Arial,sans-serif;font-size:17px;line-height:1.55;color:#1C1C1C;">
    <p style="margin:0 0 18px;">Oi, ${escapeHtml(who)}.</p>
    <p style="margin:0 0 28px;">Recebemos a sua inscrição, e a sua vaga de Aluno Fundador do Take It Easy está guardada. Obrigado por se inscrever e por confiar na gente antes mesmo de o curso abrir.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td bgcolor="#F8F5EB" style="background-color:#F8F5EB;padding:24px;font-family:Figtree,'Segoe UI',Calibri,Arial,sans-serif;font-size:17px;line-height:1.55;color:#0F2A55;">
        <p style="margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:700;">Seu curso começa em janeiro</p>
        <p style="margin:0;">Nos primeiros dias do mês, você vai receber um e-mail nosso para começar. Até lá, não precisa fazer nada. Só fique de olho na caixa de entrada e, por garantia, no spam.</p>
      </td>
    </tr></table>

    <p style="margin:28px 0 18px;">Por aqui, estamos trabalhando em ritmo acelerado para que tudo esteja pronto quando você chegar.</p>
    <p style="margin:0 0 28px;">O que a gente quer é ver você evoluir no inglês com o nosso curso e a nossa metodologia, pensados do começo ao fim para quem fala português. No seu tempo e sem julgamento.</p>
    <p style="margin:0;">Até janeiro. Enquanto isso, take it easy.</p>
    <p style="margin:18px 0 0;font-weight:700;color:#0F2A55;">Equipe Take It Easy</p>
  </td></tr>

  <tr><td class="px" style="padding:24px 40px 0;font-family:Figtree,'Segoe UI',Calibri,Arial,sans-serif;font-size:13px;line-height:1.55;color:#0F2A55;">
    <p style="margin:0 0 8px;">Você recebeu este e-mail porque se inscreveu como Aluno Fundador em takeiteasyingles.com.br.</p>
    <p style="margin:0;">Ficou com alguma dúvida? Escreva para <a href="mailto:contato@takeiteasyingles.com.br" style="color:#0F2A55;text-decoration:underline;">contato@takeiteasyingles.com.br</a>.</p>
  </td></tr>

</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  return { subject, html, text };
}
