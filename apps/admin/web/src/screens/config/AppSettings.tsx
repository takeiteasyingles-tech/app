import { SETTINGS } from '@tie/shared/constants';
import { type AppSetting, adminOpsApi } from '@tie/shared/contracts/admin';
import { useEffect, useState } from 'preact/hooks';
import { call, errorMessage } from '../../api';
import { fmtAgo, fmtDateTime } from '../../format';
import { useLoad } from '../../ui/async';
import { Icon } from '../../ui/icons';
import { Async, Button, Card, Field, TextIn } from '../../ui/kit';
import { toast } from '../../ui/toast';
import { AiProviders } from './AiProviders';

const SETTING_INFO: readonly (readonly [string, string, string])[] = [
  [SETTINGS.retentionTranscriptsDays, 'Dias que as conversas do Mic ficam guardadas', 'Entre 1 e 3650. Padrão: 180.'],
  [SETTINGS.termsVersion, 'Versão dos termos de uso', 'Ex.: 2026-10. Quem aceitou outra versão aceita de novo.'],
  ['app.origin', 'Endereço do app dos alunos', 'Usado nos links de nova senha (https://…, sem barra no fim).'],
  [SETTINGS.modelGuard, 'Modelo de segurança', 'Llama Guard.'],
];

// ---------- Settings ----------

function SettingRow({
  k,
  label,
  hint,
  s,
  onSaved,
}: {
  k: string;
  label: string;
  hint: string;
  s?: AppSetting;
  onSaved: (s: AppSetting) => void;
}) {
  const [v, setV] = useState(s?.value ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(s?.value ?? ''), [s?.value]);
  const id = `set-${k.replace(/\W/g, '-')}`;
  const save = async () => {
    setBusy(true);
    try {
      onSaved((await call(adminOpsApi.setSetting, { params: { key: k }, body: { value: v.trim() } })).item);
      toast('Configuração salva.');
    } catch (e) {
      toast(errorMessage(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      class="ad-grid"
      style={{ alignItems: 'end' }}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field id={id} label={label} hint={`${hint}${s ? ` · mudou ${fmtAgo(s.updatedAt)}` : ' · usando o padrão'}`}>
        <TextIn id={id} class="ad-mono" value={v} onValue={setV} placeholder="(padrão)" />
      </Field>
      <div class="row" style={{ '--gap': '8px', paddingBottom: '22px' }}>
        <Button
          label="Salvar"
          icon="check"
          kind="light"
          type="submit"
          busy={busy}
          disabled={!v.trim() || v.trim() === (s?.value ?? '')}
        />
        <span class="xs ad-mono">{k}</span>
      </div>
    </form>
  );
}

export function AppSettings() {
  const load = useLoad((signal) => call(adminOpsApi.settings, { signal }), []);
  const current = load.data?.items.find((s) => s.key === SETTINGS.contentCurrent);
  const put = (s: AppSetting) =>
    load.setData((p) => ({ items: [...(p?.items ?? []).filter((x) => x.key !== s.key), s] }));
  return (
    <>
      <AiProviders settings={load.data?.items ?? []} onSetting={put} />
      <Card title="Valores do app" sub="O que o Worker lê a cada pedido. Vazio = o padrão do código.">
        {current ? (
          <div class="ad-note bl">
            <Icon name="rocket" size={18} /> Versão publicada: <code class="ad-mono">{current.value.slice(0, 12)}</code>{' '}
            desde {fmtDateTime(current.updatedAt)}. Ela muda sozinha a cada conteúdo salvo.
          </div>
        ) : null}
        <Async load={load}>
          {(d) => (
            <div class="stack" style={{ '--gap': '6px' }}>
              {SETTING_INFO.map(([k, label, hint]) => (
                <SettingRow
                  key={k}
                  k={k}
                  label={label}
                  hint={hint}
                  s={d.items.find((x) => x.key === k)}
                  onSaved={put}
                />
              ))}
            </div>
          )}
        </Async>
      </Card>
    </>
  );
}
