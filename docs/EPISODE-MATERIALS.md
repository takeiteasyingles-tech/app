# Organização por episódio

## Materiais do episódio (2026-12)

Cada episódio tem um registro próprio de materiais (tabela `episode_materials`, ligada por
`episodes.materials_num`). Ele guarda o teste do episódio (Check Point) e os extras do fim do
episódio (Extras). Não há livro, material de leitura nem PDF no curso; só os certificados
da temporada são em PDF.

A migração `0025_episode_materials_rename.sql` deu esse nome às tabelas, à API, às ferramentas do MCP
e aos arquivos publicados. Publicações, backups e respostas gravadas com os nomes antigos continuam
sendo lidos (`packages/shared/src/legacy.ts`).

O admin usa Temporadas → Episódios. Dentro do episódio ficam a jornada de dez etapas (a última,
Check Point, é o teste do episódio), o extra e a avaliação da temporada. As rotas antigas
continuam válidas para links da auditoria e da biblioteca de mídia; não há menus separados.

Cada novo episódio recebe um extra em rascunho. O extra pode ser trocado por um material
existente ainda não vinculado a outro episódio. A avaliação da temporada e seus certificados
existentes continuam acessíveis dentro dos episódios.

## Check Point

O teste do episódio é a etapa 10, **Check Point**, no grupo Fechamento. As questões ficam no
registro de materiais do episódio. No admin, o botão **Check Point** do card de
materiais abre o editor: questões, teste ligado ou desligado e nota de corte. Não existe mais
regra de liberação: o aluno faz o teste ao chegar à etapa 10, e entregar o teste conclui o episódio.

O aluno responde **6 questões** por episódio. Se o editor tiver mais, a publicação escolhe seis:
primeiro as do próprio episódio (campo "Episódio" da questão), uma de cada parte por vez (Parte A,
B, C, D, A…), e completa com as de outros episódios se faltar. A nota de corte é ajustada na mesma
proporção (14 de 20 vira 5 de 6). Para escolher exatamente quais aparecem, deixe só seis no editor.

## Extras (fim de cada episódio)

Na tela de conclusão de **todo episódio** o aluno vê "Extras · opcionais": **Culture** (páginas
culturais), **Mic** (conversa com o personagem) e **FLIX** (histórias em desenho animado; abre o FLIX). Cada um tem o
botão "Abrir". Todos começam iguais. No admin, o botão **Extras** do card de materiais abre a aba
**Quais aparecem** (liga e desliga cada um) e as abas com o conteúdo de cada extra. Salvar já vale para os alunos.

## Vozes da lição

Em **Geral → Vozes desta lição** cada episódio escolhe a voz da ElevenLabs dos seus áudios: a
**Narração** (vocabulário visual, frases do Speak Up, Takeaways e áudios dos exercícios) e uma
voz para cada personagem da lista Personagens (as falas do Script). A lista mostra as vozes da
conta ElevenLabs (clonadas e as já adicionadas); **Biblioteca…** busca vozes compartilhadas, toca a
amostra e adiciona a escolhida à conta. **Ouvir** toca a voz lendo uma frase da própria lição. O que
ficar sem escolha usa a voz do curso, definida em **Configurações → Vozes** (Narração do curso e uma
voz por personagem). Vale para os alunos depois de publicar.

Detalhes em `docs/spec/05-foundation-notes.md`, linhas "Episode materials", "Step order",
"In this episode, Take a Look, Take the Test (0014)", "Take the Test: six questions", "Lesson voices (0016)" e
"Step names" (os nomes atuais das etapas).

## Migração e publicação

Aplique as migrações pendentes antes de publicar o código novo: `0012_presentation_step.sql`,
`0013` e `0014_test_step_look_audio.sql` mudam a ordem e o número das etapas e
acertam o progresso dos alunos; `0015_character_voices_default.sql` liga a voz dos personagens e
`0016_episode_voices.sql` cria as vozes da lição. Publique os Workers do admin e do aplicativo e gere uma
publicação de conteúdo pelo admin para atualizar a trilha. Não execute seed remoto.

Validação de navegador: `npx tsx tools/e2e/src/episodeSmoke.ts` usa o slot local 9, sem tocar
em produção. As capturas ficam em `tools/e2e/out/episodes/`.
