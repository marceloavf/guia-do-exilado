`npm run atlas:trees` parava com erro 404, porque o poe2db trocou o arquivo `data_pt.json` por `data_br.json`. Com o script andando de novo, as árvores do atlas voltam a ter os dados da versão atual do jogo.

- **Árvores:** mudam 15 passivas. As que mudam de verdade:
  - Armamentos do Mal agora tem três opções: modificador profanado, 10% de chance de dois, ou o máximo de encaixes.
  - No Vento ganhou uma terceira opção.
  - Perito do Deserto trocou dois bônus, e Segredos dos Antigos ganhou uma linha.
  - Origens Distantes estava em inglês e agora está em português.
- **Ícones:** a folha de ícones é salva junto com os dados, porque as posições só servem para a folha do mesmo dia. Cinco passivas mostram o desenho novo do poe2db.
- **Gênese:** essa árvore tem uma folha própria. O script não pega mais posições da folha do atlas para ela.

### Muda ou remove algo que já existe

- **Modelo de Abismo.** Antes, Armamentos do Mal não tinha opção. Agora o modelo marca "Garante o máximo de encaixes", que é a escolha do seu guia de farm de abismo. Se preferir outra, é uma linha em `atlas-presets.ts`.
- **Textos das 15 passivas.** Seguem o poe2db de hoje. Em quatro delas só mudou a ordem das linhas.
- **Planos salvos.** Ninguém perde pontos. Quem já tinha Armamentos do Mal fica com a primeira opção, que é o efeito de antes.
- **`npm run atlas:trees` sem `--art`** agora também salva a folha de ícones. Antes só salvava com `--art`.

### Testes

`test:atlas` (com uma conferência nova da Gênese), `check:ipc`, `check:i18n` e `npm run build` passaram. Abri o app no Linux e vi as árvores, os modelos e o resumo. Não testei no Windows com o jogo aberto.

Fonte dos dados: `https://poe2db.tw/data/`, arquivos de 30/12/2026.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LdB6hsjEYh4t3Mmzwac1PP
