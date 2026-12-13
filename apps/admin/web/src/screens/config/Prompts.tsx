import { adminAiApi, type PromptRow } from '@tie/shared/contracts/admin';
import { useEffect, useState } from 'preact/hooks';
import { call, errorMessage, isCode } from '../../api';
import { fmtAgo } from '../../format';
import { useEmails } from '../../people';
import { useLoad } from '../../ui/async';
import { Area, Async, Button, Card, Empty, Field, Pill, Sel } from '../../ui/kit';
import { toast } from '../../ui/toast';

const PROMPT_INFO: Record<string, string> = {
  tutor_system: 'Instruções da conversa (todas as assistentes)',
  report_system: 'Instruções do relatório no fim da conversa',
};

// ---------- Prompts ----------

export function Prompts() {
  const load = useLoad((signal) => call(adminAiApi.prompts, { signal }), []);
  const [sel, setSel] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const email = useEmails(load.data?.items.map((p) => p.updatedBy) ?? []);
  const items = load.data?.items ?? [];
  const cur: PromptRow | undefined = items.find((p) => p.key === sel) ?? items[0];
  useEffect(() => {
    if (cur) {
      setSel(cur.key);
      setText(cur.template);
    }
  }, [cur?.key, cur?.version]);
  const save = async () => {
    if (!cur) return;
    setBusy(true);
    try {
      const res = await call(adminAiApi.setPrompt, {
        params: { key: cur.key },
        body: { template: text, expectedVersion: cur.version },
      });
      load.setData((p) => ({ items: (p?.items ?? []).map((x) => (x.key === res.item.key ? res.item : x)) }));
      toast(`Prompt salvo (versão ${res.item.version}).`);
    } catch (e) {
      toast(
        isCode(e, 'conflict') ? 'Alguém salvou este prompt antes. Recarregue para ver a versão nova.' : errorMessage(e),
        'err',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Prompts da IA" sub="Modelos das instruções. Valem na hora para as próximas chamadas.">
      <Async load={load}>
        {() =>
          !cur ? (
            <Empty icon="chat" title="Nenhum prompt." />
          ) : (
            <>
              <div class="row wrapx" style={{ '--gap': '10px' }}>
                <Sel
                  ariaLabel="Prompt"
                  value={cur.key}
                  onValue={setSel}
                  options={items.map((p) => [p.key, PROMPT_INFO[p.key] ?? p.key] as const)}
                  cls="ad-grow"
                />
                <Pill label={`versão ${cur.version}`} tone="navy" />
                <span class="xs">
                  {fmtAgo(cur.updatedAt)}
                  {cur.updatedBy ? ` por ${email(cur.updatedBy) ?? 'alguém'}` : ''}
                </span>
              </div>
              <Field
                id="prompt-t"
                label="Modelo"
                hint={`${text.length} caracteres. As variáveis entre chaves são preenchidas pelo servidor.`}
              >
                <Area id="prompt-t" value={text} onValue={setText} rows={16} mono maxLength={20000} />
              </Field>
              <div class="row" style={{ '--gap': '8px' }}>
                <Button
                  label="Salvar nova versão"
                  icon="check"
                  busy={busy}
                  disabled={text === cur.template || !text.trim()}
                  onClick={() => void save()}
                />
                <Button
                  label="Descartar"
                  kind="light"
                  disabled={text === cur.template || busy}
                  onClick={() => setText(cur.template)}
                />
                <Button label="Recarregar" kind="link" onClick={load.reload} />
              </div>
            </>
          )
        }
      </Async>
    </Card>
  );
}
