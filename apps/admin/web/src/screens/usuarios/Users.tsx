import type { Role } from '@tie/shared/authz';
import { adminUsersApi, type LinkRes } from '@tie/shared/contracts/admin';
import { useState } from 'preact/hooks';
import { ApiError, call, errorMessage } from '../../api';
import { can, ROLE_LABEL } from '../../session';
import { Button, Field, OneTimeLink, Sel, TextIn } from '../../ui/kit';
import { Modal } from '../../ui/modal';
import { PeopleList } from '../pessoas/Users';
import type { ScreenProps } from '../registry';

export function grantableRoles(): Role[] {
  const out: Role[] = [];
  if (can('roles.grant_admin')) out.push('admin');
  if (can('roles.grant_staff')) out.push('editor', 'moderator');
  return out;
}

function InviteModal({ onClose }: { onClose: () => void }) {
  const roles = grantableRoles();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>(roles.includes('editor') ? 'editor' : (roles[0] ?? 'editor'));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; userId?: string } | null>(null);
  const [link, setLink] = useState<LinkRes | null>(null);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setErr(null);
    setBusy(true);
    try {
      setLink(
        await call(adminUsersApi.invite, { body: { email: email.trim(), role: role as Exclude<Role, 'super_admin'> } }),
      );
    } catch (ex) {
      const userId =
        ex instanceof ApiError && ex.details && typeof ex.details === 'object' && 'userId' in ex.details
          ? String((ex.details as { userId: unknown }).userId)
          : undefined;
      setErr({ msg: errorMessage(ex), userId });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Convidar para a equipe"
      onClose={onClose}
      locked={busy}
      foot={
        link ? (
          <Button label="Pronto" onClick={onClose} />
        ) : (
          <>
            <Button label="Cancelar" kind="light" onClick={onClose} />
            <Button
              label="Gerar convite"
              icon="mail"
              type="submit"
              form="invite-form"
              busy={busy}
              disabled={!email.trim()}
            />
          </>
        )
      }
    >
      {link ? (
        <OneTimeLink
          url={link.url}
          expiresAt={link.expiresAt}
          note="Envie o link só para a pessoa convidada: ele cria a senha dela."
        />
      ) : (
        <form id="invite-form" class="stack" onSubmit={submit} noValidate>
          <p class="sm">
            O convite gera um link de uso único, válido por 7 dias. A pessoa cria a própria senha (pelo menos 10
            caracteres) e já entra com o papel escolhido.
          </p>
          <Field id="inv-email" label="E-mail">
            <TextIn id="inv-email" type="email" value={email} onValue={setEmail} autoComplete="off" data-autofocus />
          </Field>
          <Field
            id="inv-role"
            label="Papel"
            hint={
              role === 'editor'
                ? 'Edita e publica conteúdo e mídia.'
                : role === 'moderator'
                  ? 'Lê usuários, suspende contas e decide a moderação.'
                  : 'Tudo, menos dar o papel admin.'
            }
          >
            <Sel
              id="inv-role"
              value={role}
              onValue={(v) => setRole(v as Role)}
              options={roles.map((r) => [r, ROLE_LABEL[r]] as const)}
            />
          </Field>
          {err ? (
            <div class="fb err" role="alert">
              {err.msg}
              {err.userId ? (
                <>
                  {' '}
                  <a class="ad-linkbtn" href={`#/usuarios/${err.userId}`}>
                    Abrir a página dela
                  </a>
                </>
              ) : null}
            </div>
          ) : null}
        </form>
      )}
    </Modal>
  );
}

export function Users({ q }: ScreenProps) {
  const [inviting, setInviting] = useState(false);
  return (
    <>
      <PeopleList
        q={q}
        students={false}
        actions={
          can('roles.grant_staff') ? (
            <Button label="Convidar para a equipe" icon="mail" onClick={() => setInviting(true)} />
          ) : null
        }
      />
      {inviting ? <InviteModal onClose={() => setInviting(false)} /> : null}
    </>
  );
}
