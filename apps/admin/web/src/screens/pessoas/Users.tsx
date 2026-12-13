import type { Role } from '@tie/shared/authz';
import { type AdminUserRow, adminPlansApi, adminUsersApi } from '@tie/shared/contracts/admin';
import type { ComponentChildren } from 'preact';
import { call } from '../../api';
import { fmtAgo, fmtDate, fmtDateTime, fmtInt } from '../../format';
import { setQuery } from '../../router';
import { can, ROLE_LABEL } from '../../session';
import { useLoad, usePaged } from '../../ui/async';
import { Button, Empty, ErrorBox, MoreButton, Page, Pill, SearchBox, Sel, Skeleton } from '../../ui/kit';
import { type Col, Table } from '../../ui/table';
import type { ScreenProps } from '../registry';

export const STATUS_LABEL: Record<AdminUserRow['status'], string> = {
  active: 'Ativa',
  suspended: 'Suspensa',
  deleted: 'Excluída',
};
export const STATUS_TONE: Record<AdminUserRow['status'], string> = { active: 'gr', suspended: 'gold', deleted: '' };

export function RolePills({ roles }: { roles: readonly Role[] }) {
  if (!roles.length) return <Pill label="Aluno" />;
  return (
    <span class="ad-pills">
      {roles.map((r) => (
        <Pill key={r} label={ROLE_LABEL[r]} tone={r === 'super_admin' || r === 'admin' ? 'navy' : 'bl'} />
      ))}
    </span>
  );
}

const KNOWN_PLAN: Record<string, string> = { gratis: 'Grátis', free: 'Grátis', premium: 'Premium' };

/** A plan slug in words: the plan's own name when the list is at hand, else a readable fallback. */
export function planName(
  slug: string | null | undefined,
  plans?: readonly { slug: string; name: string }[] | null,
): string {
  if (!slug) return '—';
  return (
    plans?.find((p) => p.slug === slug)?.name ??
    KNOWN_PLAN[slug] ??
    (slug.charAt(0).toUpperCase() + slug.slice(1)).replace(/[-_]/g, ' ')
  );
}

const cols = (plans: readonly { slug: string; name: string }[] | null | undefined): Col<AdminUserRow>[] => [
  {
    key: 'who',
    label: 'Pessoa',
    // No profile name (staff accounts, learners before the onboarding): the e-mail is the name, never
    // a made-up one from its local part.
    cell: (u) =>
      u.name ? (
        <span class="ad-cell2">
          <span>{u.name}</span>
          <span class="xs">{u.email}</span>
        </span>
      ) : (
        <span class="ad-cell2">
          <span class="ad-break" style={{ wordBreak: 'normal' }}>
            {u.email}
          </span>
          <span class="xs">{u.roles.length ? 'Equipe · sem nome no perfil' : 'Sem nome no perfil'}</span>
        </span>
      ),
  },
  { key: 'roles', label: 'Papel', cell: (u) => <RolePills roles={u.roles} /> },
  { key: 'plan', label: 'Plano', cell: (u) => planName(u.planSlug, plans) },
  { key: 'pts', label: 'Pontos', cls: 'num', cell: (u) => fmtInt(u.points) },
  { key: 'status', label: 'Conta', cell: (u) => <Pill label={STATUS_LABEL[u.status]} tone={STATUS_TONE[u.status]} /> },
  {
    key: 'last',
    label: 'Último acesso',
    cell: (u) => <span title={fmtDateTime(u.lastLoginAt)}>{u.lastLoginAt ? fmtAgo(u.lastLoginAt) : 'nunca'}</span>,
  },
  { key: 'created', label: 'Criada em', cell: (u) => fmtDate(u.createdAt), desktopOnly: true },
];

export function PeopleList({
  q,
  students,
  actions,
}: Pick<ScreenProps, 'q'> & { students: boolean; actions?: ComponentChildren }) {
  const search = q.q ?? '';
  const status = (q.status ?? '') as AdminUserRow['status'] | '';
  const role = (students ? '' : (q.role ?? '')) as Role | '';
  const plan = q.plan ?? '';

  const plans = useLoad(
    async (signal) => (can('plans.manage') ? (await call(adminPlansApi.list, { signal })).items : []),
    [],
  );
  const page = usePaged(
    (cursor, signal) =>
      call(adminUsersApi.list, {
        query: {
          audience: students ? 'students' : 'staff',
          q: search || undefined,
          status: status || undefined,
          role: role || undefined,
          plan: plan || undefined,
          cursor,
          limit: 50,
        },
        signal,
      }),
    [search, status, role, plan, students],
  );
  const filtered = !!(search || status || role || plan);
  return (
    <Page
      title={students ? 'Alunos' : 'Usuários'}
      kicker="Pessoas"
      actions={actions}
      bar={
        <div class="ad-filters ad-filters-sel">
          <SearchBox
            value={search}
            onValue={(v) => setQuery({ q: v })}
            placeholder="Buscar por e-mail, nome ou id"
            id="users-q"
          />
          <Sel
            ariaLabel="Situação da conta"
            value={status}
            onValue={(v) => setQuery({ status: v })}
            options={[
              ['', 'Todas as contas'],
              ['active', 'Ativas'],
              ['suspended', 'Suspensas'],
            ]}
          />
          {!students ? (
            <Sel
              ariaLabel="Papel"
              value={role}
              onValue={(v) => setQuery({ role: v })}
              options={[
                ['', 'Todos os papéis'],
                ['super_admin', 'Super admin'],
                ['admin', 'Admin'],
                ['editor', 'Editor'],
                ['moderator', 'Moderador'],
              ]}
            />
          ) : null}
          {plans.data?.length ? (
            <Sel
              ariaLabel="Plano"
              value={plan}
              onValue={(v) => setQuery({ plan: v })}
              options={[['', 'Todos os planos'], ...plans.data.map((p) => [p.slug, p.name] as const)]}
            />
          ) : null}
          {filtered ? (
            <Button label="Limpar" kind="link" onClick={() => setQuery({ q: '', status: '', role: '', plan: '' })} />
          ) : null}
        </div>
      }
    >
      {page.error && !page.items.length ? (
        <ErrorBox error={page.error} retry={page.reload} />
      ) : page.loading ? (
        <Skeleton rows={8} />
      ) : !page.items.length ? (
        <Empty
          icon="users"
          title={
            filtered
              ? 'Ninguém com esses filtros.'
              : students
                ? 'Ainda não há alunos.'
                : 'Ainda não há usuários na equipe.'
          }
          body={
            filtered
              ? 'Tente outra busca ou limpe os filtros.'
              : students
                ? 'Os alunos aparecem aqui quando criam conta no app.'
                : 'Convide pessoas para administrar o conteúdo e o aplicativo.'
          }
        />
      ) : (
        <>
          <Table
            rows={page.items}
            cols={students ? cols(plans.data).filter((col) => col.key !== 'roles') : cols(plans.data)}
            rowKey={(u) => u.id}
            href={(u) => `${students ? 'alunos' : 'usuarios'}/${u.id}`}
            caption={students ? 'Alunos' : 'Usuários da equipe'}
          />
          {page.hasMore ? <MoreButton loading={page.loadingMore} onClick={page.more} /> : null}
          {page.error ? <ErrorBox error={page.error} retry={page.more} /> : null}
        </>
      )}
    </Page>
  );
}
