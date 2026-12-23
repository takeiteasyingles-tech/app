// pt-BR descriptions of audit_log actions (apps/admin/worker writes them; unknown ones show raw).
import { upgradeAuditAction, upgradeAuditName } from '@tie/shared/legacy';

const FIXED: Record<string, string> = {
  'admin.auth.login': 'Entrou no painel',
  'admin.auth.login_denied': 'Tentou entrar sem papel de equipe',
  'admin.auth.lockout': 'Conta bloqueada por tentativas',
  'admin.auth.password_change': 'Trocou a própria senha',
  'admin.auth.invite_accept': 'Aceitou um convite',
  'users.suspend': 'Suspendeu uma conta',
  'users.unsuspend': 'Reativou uma conta',
  'users.delete': 'Excluiu uma conta',
  'users.plan': 'Mudou o plano de alguém',
  'users.reset_link': 'Gerou link de nova senha',
  'users.progress_reset': 'Zerou o progresso de alguém',
  'founders.invite': 'Convidou um Aluno Fundador',
  'founders.has_account': 'Inscrição de Fundador com e-mail que já tem conta',
  'founders.delete': 'Removeu um Aluno Fundador da lista',
  'roles.grant': 'Deu um papel',
  'roles.revoke': 'Tirou um papel',
  'roles.invite': 'Convidou para a equipe',
  'transcripts.list': 'Listou conversas do Mic',
  'transcripts.read': 'Leu uma conversa do Mic',
  'moderation.excerpts_read': 'Viu trechos na moderação',
  'moderation.decide': 'Decidiu um item da moderação',
  'plans.create': 'Criou um plano',
  'plans.update': 'Editou um plano',
  'plans.deactivate': 'Desativou um plano',
  'content.materials.copy_extras': 'Copiou os Extras para todos os episódios',
  'content.publish': 'Publicou o conteúdo no app',
  'content.publish_failed': 'Salvou, mas o conteúdo não foi para o app (erro no conteúdo)',
  'content.rollback': 'Voltou a uma publicação anterior',
  'content.blobs.put': 'Editou um bloco de conteúdo',
  'content.option_lists.put': 'Editou uma lista do cadastro',
  'media.upload': 'Enviou um arquivo',
  'media.delete': 'Excluiu um arquivo',
  'ai.persona': 'Editou a persona de uma assistente',
  'ai.prompt': 'Editou um prompt da IA',
  'game.rules': 'Editou a gamificação',
  'flags.set': 'Mudou uma flag',
  'settings.set': 'Mudou uma configuração',
  'api_token.create': 'Criou um token de API',
  'api_token.revoke': 'Revogou um token de API',
  'season_test.question.create': 'Criou uma questão do teste da temporada',
  'season_test.question.update': 'Editou uma questão do teste da temporada',
  'season_test.question.delete': 'Apagou uma questão do teste da temporada',
  'season_test.question.review': 'Revisou questões do teste da temporada',
  'season_test.question.draft': 'Gerou rascunhos do teste da temporada',
  'season_test.publish': 'Abriu ou fechou o teste da temporada',
  'certificate.revoke': 'Revogou um certificado',
  'certificate.reinstate': 'Reativou um certificado',
  'backup.create': 'Fez um backup',
  'backup.delete': 'Excluiu um backup',
  'backup.restore': 'Restaurou o conteúdo de um backup',
  'backup.config': 'Mudou o backup automático',
  'voice.settings': 'Mudou a configuração de vozes',
  'voice.clone': 'Clonou a voz de uma assistente',
  'voice.library_add': 'Adicionou uma voz da biblioteca da ElevenLabs',
};

const ENTITY: Record<string, string> = {
  seasons: 'temporada',
  episodes: 'episódio',
  'mic-phrases': 'frase do Mic',
  exercises: 'exercício',
  items: 'questão de exercício',
  materials: 'teste e Extras',
  'test-questions': 'questão de teste',
  extras: 'Extra',
  albums: 'álbum',
  tracks: 'faixa',
  assistants: 'assistente',
  missions: 'missão do Mic',
};

const OP: Record<string, string> = { create: 'Criou', update: 'Editou', delete: 'Excluiu' };

export function auditLabel(written: string): string {
  const action = upgradeAuditAction(written);
  const fixed = FIXED[action];
  if (fixed) return fixed;
  const m = /^content\.([\w-]+)\.(create|update|delete)$/.exec(action);
  if (m?.[1] && m[2]) return `${OP[m[2]]} ${ENTITY[m[1]] ?? m[1]}`;
  return action;
}

const TARGET: Record<string, string> = {
  user: 'Usuário',
  founder: 'Aluno Fundador',
  plan: 'Plano',
  episode: 'Episódio',
  extra: 'Extra',
  album: 'Álbum',
  track: 'Faixa',
  assistant: 'Assistente',
  mic_mission: 'Missão do Mic',
  mic_phrase: 'Frase do Mic',
  mic_session: 'Conversa do Mic',
  exercise: 'Exercício',
  exercise_item: 'Questão de exercício',
  materials: 'Teste e Extras',
  test_question: 'Questão de teste',
  moderation_item: 'Item da moderação',
  content_release: 'Publicação',
  content_blob: 'Bloco de conteúdo',
  option_list: 'Lista do cadastro',
  media: 'Arquivo de mídia',
  flag: 'Flag',
  setting: 'Configuração',
  prompt: 'Prompt da IA',
  game_rules: 'Gamificação',
  season: 'Temporada',
  backup: 'Backup',
  app_setting: 'Configuração',
  api_token: 'Token de API',
  season_test_question: 'Questão do teste da temporada',
  certificate: 'Certificado',
};

/** A target type in words ("moderation_item" → "Item da moderação"). */
export function targetTypeLabel(type: string): string {
  return TARGET[upgradeAuditName(type)] ?? type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/**
 * A readable target: the type in words plus the id, with people shown by e-mail and long ids (release
 * hashes, generated ids) shortened. `full` is the untouched value for a tooltip.
 */
export function targetText(
  type: string | null | undefined,
  id: string | null | undefined,
  email?: (id: string) => string | undefined,
): { text: string; full: string } {
  if (!type) return { text: '—', full: '' };
  const full = `${upgradeAuditName(type)} ${id ?? ''}`.trim();
  if (!id) return { text: targetTypeLabel(type), full };
  const who = type === 'user' ? email?.(id) : undefined;
  const shown = who ?? (id.length > 18 ? `${id.slice(0, 10)}…` : id);
  return { text: `${targetTypeLabel(type)} · ${shown}`, full };
}

/** Icon for an action family. */
export function auditIcon(action: string): string {
  if (action.startsWith('admin.auth') || action.startsWith('api_token.')) return 'key';
  if (action.startsWith('users.') || action.startsWith('founders.') || action.startsWith('roles.')) return 'users';
  if (action.startsWith('transcripts.') || action.startsWith('moderation.')) return 'shield';
  if (action.startsWith('content.publish') || action.includes('rollback')) return 'rocket';
  if (action.startsWith('content.')) return 'pen';
  if (action.startsWith('media.')) return 'image';
  if (action.startsWith('plans.')) return 'coin';
  if (action.startsWith('flags.') || action.startsWith('settings.')) return 'settings';
  if (action.startsWith('ai.')) return 'mic';
  if (action.startsWith('game.') || action.startsWith('certificate.')) return 'trophy';
  if (action.startsWith('season_test.')) return 'pen';
  if (action.startsWith('backup.')) return 'database';
  if (action.startsWith('voice.')) return 'mic';
  return 'history';
}

/** Sensitive reads logged on every visit (opening the moderation queue, listing someone's Mic chats). */
const REPEATED_READS = new Set(['moderation.excerpts_read', 'transcripts.list']);

/** An audit row as listed: a run of the same repeated read by the same person counts as one line. */
export type AuditLine<E extends { action: string; actorUserId: string | null; at: number }> = E & {
  /** How many entries the line stands for (1 for every ordinary action). */
  n: number;
  /** When the oldest entry of the run happened (= at when n is 1). */
  firstAt: number;
};

/**
 * Collapses back-to-back repeated reads by the same person (newest first in, newest first out), so a
 * few visits to Moderação do not push the real decisions off the page. Nothing is hidden: the line
 * says how many reads it stands for.
 */
export function groupRepeatedReads<E extends { action: string; actorUserId: string | null; at: number }>(
  items: readonly E[],
): AuditLine<E>[] {
  const out: AuditLine<E>[] = [];
  for (const e of items) {
    const last = out[out.length - 1];
    if (last && REPEATED_READS.has(e.action) && last.action === e.action && last.actorUserId === e.actorUserId) {
      last.n += 1;
      last.firstAt = e.at;
      continue;
    }
    out.push({ ...e, n: 1, firstAt: e.at });
  }
  return out;
}

/** Action prefixes the audit filter offers. */
export const AUDIT_FAMILIES: readonly (readonly [string, string])[] = [
  ['', 'Todas as ações'],
  ['admin.auth.', 'Acesso ao painel'],
  ['users.', 'Contas de usuários'],
  ['founders.', 'Alunos Fundadores'],
  ['roles.', 'Papéis e convites'],
  ['transcripts.', 'Leitura de conversas'],
  ['moderation.', 'Moderação'],
  ['content.', 'Conteúdo'],
  ['media.', 'Mídia'],
  ['plans.', 'Planos'],
  ['ai.', 'IA'],
  ['game.', 'Gamificação'],
  ['flags.', 'Flags'],
  ['settings.', 'Configurações'],
  ['api_token.', 'Tokens de API'],
  ['season_test.', 'Teste da temporada'],
  ['certificate.', 'Certificados'],
];
