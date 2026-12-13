// Lazy screen registry: each route loads its own chunk; `perm` is what the screen needs (any of the
// list), `nav` the sidebar item it lights.
import type { Permission } from '@tie/shared/authz';
import type { FunctionComponent } from 'preact';
import type { RouteName, RouteParams } from '../router';

export interface ScreenProps {
  params: RouteParams;
  q: Readonly<Record<string, string>>;
}

export interface ScreenDef {
  load: () => Promise<FunctionComponent<ScreenProps>>;
  perm?: Permission | readonly Permission[];
  nav: string;
}

const m =
  <K extends string>(imp: () => Promise<Record<K, FunctionComponent<ScreenProps>>>, name: K) =>
  () =>
    imp().then((mod) => mod[name]);

export const SCREENS: Partial<Record<RouteName, ScreenDef>> = {
  backups: { load: m(() => import('./backup/Backups'), 'Backups'), perm: 'backups.manage', nav: 'backup' },
  dashboard: { load: m(() => import('./painel/Dashboard'), 'Dashboard'), nav: 'painel' },
  users: { load: m(() => import('./usuarios/Users'), 'Users'), perm: 'users.read', nav: 'usuarios' },
  user: { load: m(() => import('./usuarios/UserDetail'), 'UserDetail'), perm: 'users.read', nav: 'usuarios' },
  students: { load: m(() => import('./alunos/Students'), 'Students'), perm: 'users.read', nav: 'alunos' },
  founders: { load: m(() => import('./fundadores/Founders'), 'Founders'), perm: 'users.read', nav: 'fundadores' },
  student: { load: m(() => import('./alunos/StudentDetail'), 'StudentDetail'), perm: 'users.read', nav: 'alunos' },
  plans: { load: m(() => import('./planos/Plans'), 'Plans'), perm: 'plans.manage', nav: 'planos' },
  episodes: {
    load: m(() => import('./temporadas/Episodes'), 'Episodes'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  episode: {
    load: m(() => import('./temporadas/EpisodeEdit'), 'EpisodeEdit'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  episodeExtra: {
    load: m(() => import('./temporadas/EpisodeMaterials'), 'EpisodeExtra'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  episodeTest: {
    load: m(() => import('./temporadas/EpisodeMaterials'), 'EpisodeTest'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  episodeExtras: {
    load: m(() => import('./temporadas/EpisodeMaterials'), 'EpisodeExtras'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  episodeSeasonTest: {
    load: m(() => import('./temporadas/EpisodeMaterials'), 'EpisodeSeasonTest'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  extras: { load: m(() => import('./extras/Extras'), 'Extras'), perm: 'content.edit', nav: 'conteudo/extras' },
  extra: { load: m(() => import('./extras/Extras'), 'ExtraEdit'), perm: 'content.edit', nav: 'conteudo/extras' },
  albums: { load: m(() => import('./albuns/Albums'), 'Albums'), perm: 'content.edit', nav: 'conteudo/albuns' },
  album: { load: m(() => import('./albuns/Albums'), 'AlbumEdit'), perm: 'content.edit', nav: 'conteudo/albuns' },
  assistants: {
    load: m(() => import('./assistentes/Assistants'), 'Assistants'),
    perm: 'content.edit',
    nav: 'conteudo/assistentes',
  },
  assistant: {
    load: m(() => import('./assistentes/Assistants'), 'AssistantEdit'),
    perm: 'content.edit',
    nav: 'conteudo/assistentes',
  },
  missions: { load: m(() => import('./missoes/Missions'), 'Missions'), perm: 'content.edit', nav: 'conteudo/missoes' },
  mission: {
    load: m(() => import('./missoes/Missions'), 'MissionEdit'),
    perm: 'content.edit',
    nav: 'conteudo/missoes',
  },
  onboarding: {
    load: m(() => import('./cadastro/Onboarding'), 'Onboarding'),
    perm: 'content.edit',
    nav: 'conteudo/cadastro',
  },
  gamification: {
    load: m(() => import('./gamificacao/Gamification'), 'Gamification'),
    perm: 'game.rules',
    nav: 'conteudo/gamificacao',
  },
  seasons: {
    load: m(() => import('./temporadas/Seasons'), 'Seasons'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  season: {
    load: m(() => import('./temporadas/Seasons'), 'SeasonEdit'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  media: { load: m(() => import('./midia/Media'), 'Media'), perm: 'media.manage', nav: 'midia' },
  moderation: {
    load: m(() => import('./moderacao/Moderation'), 'Moderation'),
    perm: 'moderation.manage',
    nav: 'moderacao',
  },
  feedbacks: { load: m(() => import('./feedbacks/Feedbacks'), 'Feedbacks'), perm: 'feedback.read', nav: 'feedbacks' },
  // v1 (spec 07, feature B).
  seasonTest: {
    load: m(() => import('./temporadas/SeasonTest'), 'SeasonTestEditor'),
    perm: 'content.edit',
    nav: 'conteudo/temporadas',
  },
  certificates: {
    load: m(() => import('./certificados/Certificates'), 'Certificates'),
    perm: 'users.read',
    nav: 'certificados',
  },
  audit: { load: m(() => import('./auditoria/Audit'), 'Audit'), perm: 'audit.read', nav: 'auditoria' },
  releases: {
    load: m(() => import('./publicacoes/Releases'), 'Releases'),
    perm: ['content.publish', 'releases.manage'],
    nav: 'publicacoes',
  },
  settings: {
    load: m(() => import('./config/Settings'), 'Settings'),
    perm: ['flags.manage', 'settings.manage', 'ai.prompts'],
    nav: 'config',
  },
  account: { load: m(() => import('./conta/Account'), 'Account'), nav: 'conta' },
};
