<!-- claude-projects-attribution: {"github_login":"marceloavf"} -->
_Requested by **Marcelo Augusto** · [project thread](https://claude.ai/code/project/chan_01Ki99iALYecmRYYWAcAXbiG?thread=cmsg_01Ki99iALYecmRYYWAcAXbiGAjfpGDjM4MJonQk3fhozZN)_

Três scripts do `dataParser` podiam salvar um arquivo vazio, ou quase, quando a fonte vinha sem os dados esperados, e terminavam como se tivesse dado certo. Agora param com um erro e deixam o arquivo como estava, igual ao que `import-map-mods.mjs` e `import-poe2db-craft.mjs` já fazem.

- `import-exileui-data.mjs`: para se algum ato ficar sem nenhuma área.
- `import-ee2-fixed-stats.mjs`: para se uma das três listas ficar vazia.
- `import-ee2-pt-wordings.mjs`: para se não ler nenhum texto.

### Muda ou remove algo que já existe

Nada no app, e nenhum arquivo de dados muda. Com uma fonte boa, os três fazem o mesmo de antes. Com uma fonte incompleta nos pontos acima, antes salvavam o que tinham lido, e agora não salvam nada.

### Testes

Rodei os três com o Exile-UI e o Exiled-Exchange-2 atuais e depois com arquivos vazios: com os vazios, nenhum arquivo mudou. `test:dataparser-safety` ganhou duas conferências, para os dois primeiros scripts. O terceiro precisa das listas do trade salvas pelo app, então esse eu só testei à mão. Não abri o app, porque nada dele mudou.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LdB6htLdHqcaXbqZF6gt9L
