// Text of the Termos de Uso and the Política de Privacidade, read by the app (screens/entrada/legal.tsx)
// and by the landing (site/main.ts). The copy states what the platform actually does with the data.

export type LegalDoc = 'termos' | 'privacidade';

export const isLegalDoc = (v: string | undefined): v is LegalDoc => v === 'termos' || v === 'privacidade';

export interface LegalText {
  title: string;
  intro: string;
  items: { h: string; t: string }[];
}

export const LEGAL_DOCS: Record<LegalDoc, LegalText> = {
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
        t: 'Os 4 primeiros episódios são gratuitos para sempre. O seu plano de assinatura define quantos minutos de conversa no microfone você tem por mês. Os minutos são renovados a cada ciclo mensal e não são cumulativos.',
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
