<!-- claude-projects-attribution: {"github_login":"marceloavf"} -->
_Requested by **Marcelo Augusto** · [project thread](https://claude.ai/code/project/chan_01Ki99iALYecmRYYWAcAXbiG?thread=cmsg_01Ki99iALYecmRYYWAcAXbiGAjfpGDjM4MJonQk3fhozZN)_

`npm run atlas:trees` parava com erro 404: o poe2db tirou o `data_pt.json` da Gênese e agora só atualiza o `data_br.json`. Com o script andando de novo, as árvores do atlas voltam a ter os dados da versão atual do jogo.

- **Árvores:** mudam 15 passivas. As que mudam de verdade:
  - Armamentos do Mal agora tem três opções: modificador profanado, 10% de chance de dois, ou o máximo de encaixes.
  - No Vento ganhou uma terceira opção.
  - Perito do Deserto trocou dois bônus, e Segredos dos Antigos ganhou uma linha.
  - Origens Distantes estava em inglês e agora está em português.
- **Ícones:** a folha de ícones é salva junto com os dados, porque as posições só servem para a folha do mesmo dia.
- **Gênese:** o poe2db agora tem uma folha de ícones só dessa árvore, que o app não usa. O script ignora as posições dela, senão quase toda a Gênese sairia com o ícone errado.

### Muda ou remove algo que já existe

- **Armamentos do Mal na árvore.** Aparece maior, com a moldura de pedra-chave, e o clique abre as três opções em vez de já marcar o ponto.
- **Modelo de Abismo.** Antes, Armamentos do Mal não tinha opção. Agora o modelo marca "Garante o máximo de encaixes", que é a escolha do seu guia de farm de abismo. Se preferir outra, é uma linha em `atlas-presets.ts`.
- **Ícone de cinco passivas.** Perguntas Fragmentadas, Mistérios do Silêncio, Crescimento Viçoso, Origens Distantes e Presentes Maiores trocam o raio azul pelo emblema verde do poe2db.
- **Textos das 15 passivas.** Seguem o poe2db de hoje. Em quatro delas só mudou a ordem das linhas.
- **Planos salvos.** Ninguém perde pontos. Quem já tinha Armamentos do Mal fica com a primeira opção, que é o efeito de antes.
- **`npm run atlas:trees` sem `--art`** agora também salva a folha de ícones. Antes só salvava com `--art`.

### Testes

`test:atlas` (com uma conferência nova da Gênese), `check:ipc`, `check:i18n` e `npm run build` passaram. Abri o app no Linux e vi as árvores, os modelos e o resumo. Não testei no Windows com o jogo aberto.

Fonte dos dados: `https://poe2db.tw/data/`, arquivos de 30/12/2026.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LdB6htLdHqcaXbqZF6gt9L
