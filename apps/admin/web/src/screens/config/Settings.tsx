import { setQuery } from '../../router';
import { can } from '../../session';
import { useLoad } from '../../ui/async';
import { Async, Page, TabsNav } from '../../ui/kit';
import type { ScreenProps } from '../registry';

const panels = {
  flags: () => import('./Flags').then((m) => m.Flags),
  app: () => import('./AppSettings').then((m) => m.AppSettings),
  vozes: () => import('./Voices').then((m) => m.VoicesSettings),
  notificacoes: () => import('./MailSettings').then((m) => m.MailSettings),
  prompts: () => import('./Prompts').then((m) => m.Prompts),
  integracoes: () => import('./ApiTokens').then((m) => m.ApiTokens),
};

function Panel({ tab }: { tab: keyof typeof panels }) {
  const load = useLoad(panels[tab], [tab]);
  return <Async load={load}>{(View) => <View />}</Async>;
}

export function Settings({ q }: ScreenProps) {
  const tabs = [
    ...(can('flags.manage') ? ([['flags', 'Flags']] as const) : []),
    ...(can('settings.manage') ? ([['app', 'Valores do app']] as const) : []),
    ...(can('settings.manage') ? ([['vozes', 'Vozes']] as const) : []),
    ...(can('settings.manage') ? ([['notificacoes', 'Notificações']] as const) : []),
    ...(can('ai.prompts') ? ([['prompts', 'Prompts da IA']] as const) : []),
    ...(can('api_tokens.manage') ? ([['integracoes', 'Integrações']] as const) : []),
  ];
  const requestedTab = q.aba === 'email' ? 'notificacoes' : q.aba;
  const tab = tabs.find(([t]) => t === requestedTab)?.[0] ?? tabs[0]?.[0];
  if (!tab) return null;
  return (
    <Page
      title="Configurações"
      kicker="Operação"
      bar={
        tabs.length > 1 ? (
          <TabsNav label="Partes das configurações">
            {tabs.map(([t, l]) => (
              <a
                key={t}
                href={`#/config?aba=${t}`}
                class={`ad-tab${t === tab ? ' on' : ''}`}
                aria-current={t === tab ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  setQuery({ aba: t });
                }}
              >
                {l}
              </a>
            ))}
          </TabsNav>
        ) : undefined
      }
    >
      <Panel key={tab} tab={tab} />
    </Page>
  );
}
