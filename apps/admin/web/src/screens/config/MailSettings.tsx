// Configurações → E-mail. PROD (spec 05 "Own SMTP server"): the mail server of the school's own domain,
// used for the founder invitations and the password-reset e-mails. The password is write-only.
import {
  adminMailApi,
  type MailSettings as MailSettingsData,
  type SMTP_PORTS,
  type SmtpPort,
} from '@tie/shared/contracts/mail';
import { useEffect, useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
import { fmtAgo } from '../../format';
import { auth } from '../../session';
import { useLoad } from '../../ui/async';
import { Async, Button, Card, Field, Pill, Sel, Switch, TextIn } from '../../ui/kit';
import { confirmAction } from '../../ui/modal';
import { toast } from '../../ui/toast';

const PORT_LABEL: Record<SmtpPort, string> = {
  465: '465 · segurança TLS (a mais comum)',
  587: '587 · segurança STARTTLS',
  2465: '2465 · segurança TLS',
  2525: '2525 · segurança STARTTLS',
  2587: '2587 · segurança STARTTLS',
};
const PORTS = [465, 587, 2465, 2525, 2587] as const satisfies readonly (keyof typeof SMTP_PORTS)[];

function MailForm({ d, onSaved }: { d: MailSettingsData; onSaved: (d: MailSettingsData) => void }) {
  const s = d.smtp;
  const [enabled, setEnabled] = useState(true);
  const [host, setHost] = useState('');
  const [port, setPort] = useState<SmtpPort>(465);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [fromName, setFromName] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [to, setTo] = useState(auth.value?.user.email ?? '');
  const [busy, setBusy] = useState<'' | 'save' | 'test'>('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    setResult(null);
    setEnabled(s?.enabled ?? true);
    setHost(s?.host ?? '');
    setPort(s?.port ?? 465);
    setUser(s?.user ?? '');
    setFromName(s?.fromName ?? 'Take It Easy');
    setFromEmail(s?.fromEmail ?? '');
    setPassword('');
  }, [s]);

  // The server asks for the password again when it would go to another server or user.
  const needsPassword =
    !d.passwordSet || host.trim().toLowerCase() !== (s?.host ?? '') || user.trim() !== (s?.user ?? '');
  const changed =
    !s ||
    !!password ||
    enabled !== s.enabled ||
    host.trim().toLowerCase() !== s.host ||
    port !== s.port ||
    user.trim() !== s.user ||
    fromName.trim() !== s.fromName ||
    fromEmail.trim().toLowerCase() !== s.fromEmail;
  const complete =
    !!host.trim() && !!user.trim() && !!fromName.trim() && !!fromEmail.trim() && (!needsPassword || !!password);

  const save = async () => {
    setBusy('save');
    setResult(null);
    try {
      const r = await call(adminMailApi.put, {
        body: { enabled, host, port, user, fromName, fromEmail, ...(password ? { password } : {}) },
      });
      onSaved(r);
      toast(
        r.smtp?.enabled
          ? 'SMTP salvo. Envie um e-mail de teste para verificar a conexão.'
          : 'Servidor salvo, mas desligado.',
      );
    } catch (e) {
      toast(errorMessage(e), 'err');
    } finally {
      setBusy('');
    }
  };
  const test = async () => {
    setBusy('test');
    setResult(null);
    try {
      const r = await call(adminMailApi.test, { body: { to } });
      setResult(
        r.ok
          ? {
              ok: true,
              text: `E-mail de teste enviado para ${to.trim()}. Se não chegar, olhe a caixa de spam.${r.note ? ` ${r.note}` : ''}`,
            }
          : { ok: false, text: r.error ?? 'O teste não funcionou.' },
      );
    } catch (e) {
      setResult({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy('');
    }
  };
  const remove = () =>
    void confirmAction({
      title: 'Remover o servidor de e-mail?',
      body: 'O endereço e a senha são apagados. Sem ele, o painel mostra o link do convite para você enviar à mão, a não ser que o serviço de e-mail anterior esteja ativo.',
      confirm: 'Remover servidor',
      danger: true,
      run: () => call(adminMailApi.remove).then(onSaved),
    }).then((ok) => ok && toast('Servidor removido.'));

  return (
    <div class="stack" style={{ '--gap': '18px' }}>
      <div class="row wrapx" style={{ '--gap': '8px' }}>
        {s?.enabled && d.passwordSet ? (
          <Pill label="SMTP configurado" tone="bl" />
        ) : s && !d.passwordSet ? (
          <Pill label="Digite a senha de novo" tone="gold" />
        ) : s ? (
          <Pill label="Servidor salvo, mas desligado" tone="gold" />
        ) : (
          <Pill label="Sem servidor próprio" tone="gold" />
        )}
        {d.cloudflare ? (
          <Pill label={s?.enabled ? 'Reserva: envio da Cloudflare' : 'Enviando pela Cloudflare'} tone="bl" />
        ) : !s?.enabled && d.resend ? (
          <Pill label="Resend configurado" tone="bl" />
        ) : null}
        {busy === 'test' ? (
          <Pill label="Testando envio…" tone="bl" />
        ) : !changed && result ? (
          result.ok ? (
            <Pill label="Teste aceito pelo servidor" tone="gr" icon="check" />
          ) : (
            <Pill label="Falha no teste SMTP" tone="gold" />
          )
        ) : null}
        {d.updatedAt ? <span class="xs">Alterado {fmtAgo(d.updatedAt)}</span> : null}
      </div>
      <form
        class="stack"
        style={{ '--gap': '10px' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (complete && changed && !busy) void save();
        }}
      >
        <div class="row" style={{ '--gap': '10px' }}>
          <Switch id="mail-on" on={enabled} label="Enviar por este servidor" onChange={setEnabled} />
          <label for="mail-on">Enviar os e-mails por este servidor</label>
        </div>
        <div class="ad-grid">
          <Field id="mail-host" label="Servidor" hint="Seu provedor de e-mail informa. Ex.: smtp.seudominio.com.br">
            <TextIn
              id="mail-host"
              value={host}
              onValue={setHost}
              autocomplete="off"
              spellcheck={false}
              maxLength={253}
              placeholder="smtp.seudominio.com.br"
            />
          </Field>
          <Field id="mail-port" label="Porta e segurança" hint="A conexão é sempre protegida. A porta 25 não funciona.">
            <Sel
              id="mail-port"
              value={String(port)}
              onValue={(v) => setPort(Number(v) as SmtpPort)}
              options={PORTS.map((p) => [String(p), PORT_LABEL[p]] as const)}
            />
          </Field>
          <Field id="mail-user" label="Usuário" hint="Quase sempre é o endereço de e-mail completo.">
            <TextIn
              id="mail-user"
              value={user}
              onValue={setUser}
              autocomplete="off"
              spellcheck={false}
              maxLength={254}
            />
          </Field>
          <Field
            id="mail-pass"
            label="Senha"
            hint={
              d.passwordSet && !needsPassword
                ? 'Senha salva e mantida ao salvar. Digite outra só se quiser trocar.'
                : 'Fica cifrada e nunca é mostrada de novo.'
            }
          >
            <TextIn
              id="mail-pass"
              type="password"
              value={password}
              onValue={setPassword}
              // The stored password never comes back (write-only): the dots only say there is one.
              placeholder={d.passwordSet && !needsPassword ? '••••••••••••' : undefined}
              autocomplete="new-password"
              spellcheck={false}
              maxLength={256}
            />
          </Field>
          <Field id="mail-name" label="Nome do remetente" hint="O nome que aparece para quem recebe.">
            <TextIn id="mail-name" value={fromName} onValue={setFromName} maxLength={80} />
          </Field>
          <Field
            id="mail-from"
            label="E-mail do remetente"
            hint="Um endereço do seu domínio, aceito por esse servidor."
          >
            <TextIn
              id="mail-from"
              type="email"
              value={fromEmail}
              onValue={setFromEmail}
              autocomplete="off"
              maxLength={254}
              placeholder="contato@seudominio.com.br"
            />
          </Field>
        </div>
        <div class="row wrapx" style={{ '--gap': '8px' }}>
          <Button
            label="Salvar"
            icon="check"
            type="submit"
            busy={busy === 'save'}
            disabled={!complete || !changed || !!busy}
          />
          {s ? <Button label="Remover" icon="trash" kind="ghost" disabled={!!busy} onClick={remove} /> : null}
        </div>
      </form>
      <div class="ad-note bl">
        Para os convites não caírem no spam, o domínio precisa autorizar esse servidor. São dois registros, chamados SPF
        e DKIM: peça os valores ao seu provedor de e-mail e cadastre onde o domínio é administrado.
      </div>
      <form
        class="ad-grid"
        style={{ alignItems: 'end' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (d.passwordSet && !changed && to.trim() && !busy) void test();
        }}
      >
        <Field
          id="mail-to"
          label="Enviar e-mail de teste para"
          hint={changed ? 'Salve as mudanças antes de testar.' : 'O teste usa o servidor salvo, mesmo desligado.'}
        >
          <TextIn id="mail-to" type="email" value={to} onValue={setTo} maxLength={254} />
        </Field>
        <div class="row" style={{ '--gap': '8px', paddingBottom: '22px' }}>
          <Button
            label="Enviar e-mail de teste"
            icon="mail"
            kind="light"
            type="submit"
            busy={busy === 'test'}
            disabled={!d.passwordSet || changed || !to.trim() || !!busy}
          />
        </div>
      </form>
      <div role="status">
        {!changed && result ? <div class={result.ok ? 'ad-note bl' : 'ad-note'}>{result.text}</div> : null}
      </div>
    </div>
  );
}

export function MailSettings() {
  const load = useLoad((signal) => call(adminMailApi.get, { signal }), []);
  return (
    <Card
      title="Configuração SMTP"
      sub="Os convites de Aluno Fundador e a recuperação de senha saem por este servidor, com o seu domínio como remetente."
    >
      <Async load={load}>{(d) => <MailForm d={d} onSaved={(r) => load.setData(() => r)} />}</Async>
    </Card>
  );
}
