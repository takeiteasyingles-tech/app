import { FLAGS } from '@tie/shared/constants';
import { adminOpsApi, type FeatureFlag } from '@tie/shared/contracts/admin';
import { useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
import { fmtAgo } from '../../format';
import { useEmails } from '../../people';
import { useLoad } from '../../ui/async';
import { Area, Async, Button, Card, Field, Switch, TextIn } from '../../ui/kit';
import { Modal } from '../../ui/modal';
import { toast } from '../../ui/toast';

const FLAG_INFO: Record<string, string> = {
  [FLAGS.aiEnabled]:
    'IA ligada: conversa, pronúncia e voz pelos modelos de Provedores de IA (Workers AI, Claude ou OpenAI). Desligada, o app usa o modo demo.',
  [FLAGS.freeSteps]:
    'Modo Dev: libera o botão de avançar sem concluir vídeos, áudios, gravações ou exercícios. Vale para os alunos definidos nas regras, sem ativação adicional no perfil.',
  [FLAGS.stepFeedback]:
    'Feedback da plataforma: exige uma avaliação da experiência antes de avançar em cada etapa do episódio, inclusive ao concluir. Pergunta sobre dificuldades e sugestões de melhoria da tela.',
  [FLAGS.storeRecordings]: 'Guardar as gravações do Mic (para moderação).',
};

// ---------- Flags ----------

function RulesModal({
  flag,
  onClose,
  onSaved,
}: {
  flag: FeatureFlag;
  onClose: () => void;
  onSaved: (f: FeatureFlag) => void;
}) {
  const r = (flag.rules ?? {}) as { users?: string[]; plans?: string[]; roles?: string[] };
  const [users, setUsers] = useState((r.users ?? []).join('\n'));
  const [plans, setPlans] = useState((r.plans ?? []).join('\n'));
  const [roles, setRoles] = useState((r.roles ?? []).join('\n'));
  const [pct, setPct] = useState(String(flag.rolloutPct));
  const [busy, setBusy] = useState(false);
  const lines = (s: string) =>
    s
      .split(/[\n,]/)
      .map((x) => x.trim())
      .filter(Boolean);
  const save = async () => {
    setBusy(true);
    try {
      const rules = { users: lines(users), plans: lines(plans), roles: lines(roles) };
      const empty = !rules.users.length && !rules.plans.length && !rules.roles.length;
      const res = await call(adminOpsApi.setFlag, {
        params: { key: flag.key },
        body: {
          enabled: flag.enabled,
          rolloutPct: Math.max(0, Math.min(100, Number.parseInt(pct || '0', 10))),
          rules: empty ? null : rules,
        },
      });
      onSaved(res.item);
      toast('Flag salva.');
    } catch (e) {
      toast(errorMessage(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Regras de ${flag.key}`}
      onClose={onClose}
      locked={busy}
      foot={
        <>
          <Button label="Cancelar" kind="light" onClick={onClose} />
          <Button label="Salvar" icon="check" busy={busy} onClick={() => void save()} />
        </>
      }
    >
      <Field
        id="fl-pct"
        label="Liberação gradual (%)"
        hint="Percentual de alunos que recebem a flag ligada. As listas abaixo recebem sempre."
      >
        <TextIn id="fl-pct" type="number" min={0} max={100} value={pct} onValue={setPct} />
      </Field>
      <Field id="fl-users" label="Ids de usuários" opt hint="Um por linha.">
        <Area id="fl-users" value={users} onValue={setUsers} rows={3} mono />
      </Field>
      <Field id="fl-plans" label="Planos (slug)" opt>
        <Area id="fl-plans" value={plans} onValue={setPlans} rows={2} mono />
      </Field>
      <Field id="fl-roles" label="Papéis" opt hint="super_admin, admin, editor, moderator.">
        <Area id="fl-roles" value={roles} onValue={setRoles} rows={2} mono />
      </Field>
    </Modal>
  );
}

export function Flags() {
  const load = useLoad((signal) => call(adminOpsApi.flags, { signal }), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [rules, setRules] = useState<FeatureFlag | null>(null);
  const [newKey, setNewKey] = useState('');
  const email = useEmails(load.data?.items.map((f) => f.updatedBy) ?? []);
  const put = (f: FeatureFlag) =>
    load.setData((p) => ({
      items: [...(p?.items ?? []).filter((x) => x.key !== f.key), f].sort((a, b) => a.key.localeCompare(b.key)),
    }));
  const toggle = async (key: string, enabled: boolean) => {
    setBusy(key);
    try {
      put((await call(adminOpsApi.setFlag, { params: { key }, body: { enabled } })).item);
      toast(enabled ? `${key} ligada.` : `${key} desligada.`);
    } catch (e) {
      toast(errorMessage(e), 'err');
    } finally {
      setBusy(null);
    }
  };
  const known = Object.values(FLAGS) as string[];
  return (
    <Card
      title="Flags"
      sub="Mudam o comportamento do app sem nova versão. Cada isolate do Worker vê a mudança em até 30 s."
    >
      <Async load={load}>
        {(d) => {
          const keys = [...new Set([...known, ...d.items.map((f) => f.key)])];
          return (
            <ul class="ad-flags">
              {keys.map((key) => {
                const f = d.items.find((x) => x.key === key);
                const r = (f?.rules ?? null) as { users?: string[]; plans?: string[]; roles?: string[] } | null;
                const nRules = (r?.users?.length ?? 0) + (r?.plans?.length ?? 0) + (r?.roles?.length ?? 0);
                return (
                  <li key={key} class="ad-flag">
                    <Switch
                      id={`flag-${key}`}
                      on={!!f?.enabled}
                      label={key}
                      disabled={busy === key}
                      onChange={(v) => void toggle(key, v)}
                    />
                    <label for={`flag-${key}`} class="ad-flag-t">
                      <span class="ad-bool-l ad-mono">{key}</span>
                      <span class="sm">{FLAG_INFO[key] ?? 'Flag personalizada.'}</span>
                      <span class="xs">
                        {f
                          ? `${f.rolloutPct}% dos alunos${nRules ? ` + ${nRules} na lista` : ''} · mudou ${fmtAgo(f.updatedAt)}${f.updatedBy ? ` por ${email(f.updatedBy) ?? 'alguém'}` : ''}`
                          : 'Ainda não criada (desligada)'}
                      </span>
                    </label>
                    {f ? (
                      <span class="ad-flag-a">
                        <Button label="Regras" icon="sliders" kind="light" onClick={() => setRules(f)} />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Async>
      <form
        class="ad-inlineform"
        onSubmit={(e) => {
          e.preventDefault();
          if (/^[a-z][a-z0-9_.-]{0,79}$/.test(newKey)) {
            void toggle(newKey, false);
            setNewKey('');
          }
        }}
      >
        <Field id="flag-new" label="Nova flag">
          <TextIn
            id="flag-new"
            class="ad-mono"
            value={newKey}
            onValue={(v) => setNewKey(v.toLowerCase())}
            placeholder="ex.: mic.novo_modo"
            aria-describedby="flag-new-hint"
          />
        </Field>
        <Button
          label="Criar flag"
          icon="plus"
          kind="light"
          type="submit"
          disabled={!/^[a-z][a-z0-9_.-]{0,79}$/.test(newKey)}
        />
      </form>
      <p class="xs" id="flag-new-hint">
        Minúsculas, números, ponto, hífen ou _. A flag nova nasce desligada.
      </p>
      {rules ? (
        <RulesModal
          flag={rules}
          onClose={() => setRules(null)}
          onSaved={(f) => {
            put(f);
            setRules(null);
          }}
        />
      ) : null}
    </Card>
  );
}
