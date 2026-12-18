// Termos de Uso / Política de Privacidade (PROD: replaces the prototype's "Protótipo: nenhum dado sai
// do seu navegador." footer). Opened by `?doc=termos|privacidade` on the auth routes, so the link is
// shareable and Back closes it. The copy states what the platform actually does with the data.
import { Icon } from '@tie/ui';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Overlay } from '../../frame';
import { replace } from '../../router';
import { authConfig } from './turnstile';

export type LegalDoc = 'termos' | 'privacidade';

export const isLegalDoc = (v: string | undefined): v is LegalDoc => v === 'termos' || v === 'privacidade';

interface LegalText {
  title: string;
  intro: string;
  items: { h: string; t: string }[];
}

const DOCS: Record<LegalDoc, LegalText> = {
  termos: {
    title: 'Termos de Uso',
    intro:
      'O Take It Easy é um curso de inglês em episódios, com conversas interativas via microfone com assistentes de IA.',
    items: [
      {
        h: '1. Sua Conta',
        t: 'A conta é pessoal e intransferível. Não compartilhe sua senha com ninguém.',
      },
      {
        h: '2. Acesso e Minutos no Mic',
        t: 'O primeiro episódio é gratuito para sempre. O seu plano de assinatura define quantos minutos de conversa no microfone você tem por mês. Os minutos são renovados a cada ciclo mensal e não são cumulativos.',
      },
      {
        h: '3. Respeito e Convivência',
        t: 'Respeito vale em todas as conversas e na foto do perfil. Conteúdos ou comportamentos que violem as regras de convivência serão revisados e podem ser removidos, podendo levar à suspensão da conta em casos graves.',
      },
      {
        h: '4. Correções e Aprendizado',
        t: 'Nossa IA foi treinada para te ajudar a praticar, mas ela pode cometer erros ocasionais. Use as correções como ferramenta de treino e, em caso de dúvida, a aula do episódio é sempre a sua referência oficial.',
      },
      {
        h: '5. Direitos e Uso do Conteúdo',
        t: 'Todo o conteúdo, áudios, vídeos e personagens são de propriedade exclusiva do Take It Easy e destinados apenas para o seu estudo pessoal.',
      },
    ],
  },
  privacidade: {
    title: 'Política de Privacidade',
    intro:
      'Sua privacidade é levada a sério no Take It Easy. Trancamos seus dados a sete chaves e usamos apenas o necessário para você aprender inglês com segurança.',
    items: [
      {
        h: '1. Quais dados guardamos',
        t: 'Guardamos o seu nome, data de nascimento, e-mail, respostas do cadastro e o seu progresso nas lições do curso.',
      },
      {
        h: '2. Áudio e Conversas no Microfone',
        t: 'O áudio que você grava serve exclusivamente para analisar e dar a nota da sua pronúncia no momento do exercício. Ele é processado e NÃO fica guardado. O texto das conversas no microfone é mantido por tempo limitado para gerar seus relatórios de desempenho e garantir a segurança do sistema, sendo apagado em seguida.',
      },
      {
        h: '3. Sua Foto e Seus Dados',
        t: 'A sua foto de perfil é privada: visível apenas para você e para a nossa equipe de moderação. Não vendemos, alugamos ou compartilhamos seus dados pessoais com anunciantes.',
      },
      {
        h: '4. Controle Total na Sua Mão',
        t: 'Atendendo à LGPD, você tem autonomia total: diretamente no seu perfil, você pode baixar uma cópia de todos os seus dados ou solicitar a exclusão definitiva da sua conta a qualquer momento.',
      },
      {
        h: '5. Fale Conosco',
        t: 'Se tiver qualquer dúvida sobre como tratamos seus dados, entre em contato com a nossa equipe pelo e-mail: contato@takeiteasyingles.com.br.',
      },
    ],
  },
};

/** The sheet container takes focus only so its name is announced; it is not a control, so no ring. */
export const SHEET_FOCUS = { outline: 'none' };

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard and screen-reader behaviour of a `.sheet` dialog (role=dialog, aria-modal): focus moves
 * into it on open (its first text field, else the sheet itself, so its name is read), Tab stays
 * inside it, Escape closes it, and focus goes back to the control that opened it on close.
 * Returns the ref for the `.sheet` element (give it tabIndex={-1}).
 */
export function useModal(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = ref.current;
    const items = (): HTMLElement[] =>
      el ? Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.getClientRects().length > 0) : [];
    const first = el?.querySelector<HTMLElement>('input:not([disabled])') ?? el;
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (!el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = items();
      const head = list[0];
      const tail = list[list.length - 1];
      if (!head || !tail) {
        e.preventDefault();
        el.focus();
        return;
      }
      const at = document.activeElement;
      const inside = at instanceof Node && el.contains(at);
      if (e.shiftKey && (!inside || at === head || at === el)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && (!inside || at === tail)) {
        e.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}

/** Bold and underlined, so the two documents stand out in the small legal line. */
const LINK = { whiteSpace: 'nowrap', fontWeight: '700', textDecoration: 'underline', textUnderlineOffset: '2px' };

/** Inline link that opens a document on the current auth route. */
export function LegalLink({ path, doc, children }: { path: string; doc: LegalDoc; children: ComponentChildren }) {
  return (
    <a href={`#/${path}?doc=${doc}`} style={LINK}>
      {children}
    </a>
  );
}

export function LegalSheet({ path, doc }: { path: string; doc: LegalDoc }) {
  const d = DOCS[doc];
  const [version, setVersion] = useState('');
  useEffect(() => {
    let alive = true;
    authConfig().then(
      (c) => alive && setVersion(c.termsVersion),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  const close = () => replace(path);
  const ref = useModal(close);
  return (
    <Overlay>
      <div class="overlay">
        <div class="scrim" onClick={close} aria-hidden="true" />
        <div
          class="sheet"
          role="dialog"
          aria-modal="true"
          aria-label={d.title}
          tabIndex={-1}
          ref={ref}
          style={SHEET_FOCUS}
        >
          <div class="grab" />
          <div class="row between top">
            <div>
              <div class="lbl">Take It Easy</div>
              <div class="h2 mt4">{d.title}</div>
            </div>
            <button type="button" class="iconbtn" aria-label="Fechar" onClick={close}>
              <Icon name="close" size={18} />
            </button>
          </div>
          <div class="stack mt12" style={{ '--gap': '10px' }}>
            <p class="p-read">{d.intro}</p>
            {d.items.map(({ h, t }) => (
              <section key={h}>
                <h3 class="h3">{h}</h3>
                <p class="p-read mt4">{t}</p>
              </section>
            ))}
            {version ? <p class="xs">Versão {version}</p> : null}
          </div>
        </div>
      </div>
    </Overlay>
  );
}
