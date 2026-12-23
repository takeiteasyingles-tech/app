import { type FounderRow, foundersApi } from '@tie/shared/contracts/founders';
import { useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
import { fmtDateTime } from '../../format';
import { can } from '../../session';
import { usePaged } from '../../ui/async';
import { Button, Card, ErrorBox, Page } from '../../ui/kit';
import { confirmAction } from '../../ui/modal';
import type { ScreenProps } from '../registry';

export function Founders(_props: ScreenProps) {
  const list = usePaged<FounderRow>((cursor, signal) => call(foundersApi.list, { query: { cursor }, signal }), []);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [fallback, setFallback] = useState('');
  const items = list.items;
  const visible = items.filter((r) => `${r.fullName} ${r.email}`.toLowerCase().includes(query.toLowerCase()));
  const invite = async (r: FounderRow) => {
    if (!confirm(`Enviar convite para ${r.email}? Um convite anterior será substituído.`)) return;
    setBusy(r.id);
    setNotice('');
    setFallback('');
    try {
      const result = await call(foundersApi.invite, { params: { id: r.id }, body: {} });
      if (result.sent) setNotice(`Convite enviado para ${r.email}. Válido por 7 dias.`);
      else {
        setNotice(
          result.error
            ? `O e-mail não foi enviado. ${result.error}`
            : 'O e-mail não foi enviado. Confira Configurações → Notificações e tente novamente.',
        );
        setFallback(result.url ?? '');
      }
      list.reload();
    } catch (err) {
      setNotice(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const remove = (r: FounderRow) => {
    setNotice('');
    setFallback('');
    void confirmAction({
      title: `Remover ${r.fullName} da lista?`,
      body: `A inscrição de ${r.email} é apagada e não dá para desfazer.${r.invitedAt ? ' O convite atual deixa de funcionar.' : ''} A remoção fica registrada na auditoria.`,
      confirm: 'Remover',
      danger: true,
      run: () => call(foundersApi.remove, { params: { id: r.id } }),
    }).then((ok) => {
      if (!ok) return;
      setNotice(`${r.fullName} saiu da lista.`);
      list.reload();
    });
  };
  return (
    <Page title="Alunos Fundadores" kicker="Lista de espera">
      <Card
        title="Inscrições recebidas"
        sub={`${items.length}${list.hasMore ? '+' : ''} inscritos. Os primeiros da lista aparecem primeiro. O acesso é liberado somente após o convite.`}
      >
        <div class="stack" style={{ padding: '16px' }}>
          <input
            class="input"
            type="search"
            aria-label="Buscar fundador"
            placeholder="Buscar nome ou e-mail"
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          {notice && <p role="status">{notice}</p>}
          {fallback && can('settings.manage') && (
            <p class="sm">
              <a href="#/config?aba=notificacoes">Abrir configuração SMTP</a>
            </p>
          )}
          {fallback && (
            <p class="sm">
              Link para envio manual (uso único): <a href={fallback}>{fallback}</a>
            </p>
          )}
          {list.error && <ErrorBox error={list.error} retry={list.reload} />}
          {list.loading && <p>Carregando inscrições…</p>}
          {!list.loading && visible.length === 0 && <p>Nenhum inscrito encontrado.</p>}
          {visible.map((r) => (
            <div key={r.id} class="card" style={{ padding: '16px' }}>
              <div class="row" style={{ justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
                <div>
                  <strong>{r.fullName}</strong> ({r.name})<br />
                  <span class="sm">{r.email}</span>
                  <br />
                  <span class="xs">
                    Inscrição: {fmtDateTime(r.createdAt)} · Nascimento: {r.birth.split('-').reverse().join('/')}
                  </span>
                  <br />
                  {r.guardianEmail && (
                    <>
                      <span class="xs">
                        Menor de idade · responsável: {r.guardianName} ({r.guardianEmail}), que também recebe o convite
                      </span>
                      <br />
                    </>
                  )}
                  <span class="xs">
                    {r.registeredAt
                      ? `Conta criada em ${fmtDateTime(r.registeredAt)}`
                      : r.mailSentAt
                        ? `E-mail enviado em ${fmtDateTime(r.mailSentAt)}`
                        : r.invitedAt
                          ? `Convite preparado em ${fmtDateTime(r.invitedAt)} · envio pendente`
                          : 'Aguardando convite'}
                  </span>
                </div>
                {!r.registeredAt && (
                  <div class="row" style={{ '--gap': '8px', flexWrap: 'wrap' }}>
                    {can('users.delete') && (
                      <Button label="Remover" kind="light" disabled={busy !== null} onClick={() => remove(r)} />
                    )}
                    {can('users.reset_link') && (
                      <Button
                        label={r.invitedAt ? 'Reenviar convite' : 'Enviar convite'}
                        disabled={busy !== null}
                        busy={busy === r.id}
                        onClick={() => void invite(r)}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {list.hasMore && <Button label="Carregar mais" kind="light" busy={list.loadingMore} onClick={list.more} />}
        </div>
      </Card>
    </Page>
  );
}
