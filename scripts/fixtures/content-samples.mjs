// Test-only guide, build and images, in the shape a creator sends.
import crypto from 'node:crypto';

export const guide = (over = {}) => ({
  kind: 'guide',
  lang: 'pt-BR',
  title: 'Breach: por onde começar',
  category: 'farm',
  level: 'intermediario',
  desc: 'Exemplo de guia enviado por um parceiro.',
  cover: '',
  about: [{ t: 'p', text: 'Antes de começar, complete a árvore do **Atlas**.' }],
  chapters: [
    {
      title: 'Tablets',
      intro: 'Quais usar.',
      blocks: [
        { t: 'h', text: 'Setup' },
        { t: 'p', text: 'Use três **Breach Tablets**.' },
        { t: 'callout', kind: 'good', text: 'Dica curta.' },
        { t: 'table', head: ['O que', 'Para quê'], rows: [['Tablet', 'Mais raros']] },
        { t: 'code', label: 'Tablets boas', pattern: '"(eac)" "eness$"' },
        { t: 'links', items: [{ label: 'Canal', url: 'https://www.youtube.com/@exemplo' }] },
        { t: 'video', url: 'https://youtu.be/abc123', title: 'O guia em vídeo' },
      ],
    },
  ],
  ...over,
});

export const build = (over = {}) => ({
  kind: 'build',
  lang: 'pt-BR',
  name: 'Ice Shot',
  class: 'Ranger',
  ascendancy: 'Deadeye',
  skill: 'Ice Shot',
  summary: 'Ice Shot no arco, do Ato 1 ao endgame.',
  purposes: ['endgame', 'league-start'],
  links: [{ url: 'https://mobalytics.gg/poe-2/builds/exemplo' }, { url: 'https://www.youtube.com/watch?v=abc' }],
  ...over,
});

export const webpFile = (parts) => {
  const body = Buffer.concat(
    parts.flatMap(([type, data]) => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(data.length);
      return [Buffer.from(type), size, data, Buffer.alloc(data.length % 2)];
    }),
  );
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length + 4);
  return Buffer.concat([Buffer.from('RIFF'), size, Buffer.from('WEBP'), body]);
};

// Only the headers are real: enough for what checks the file.
export function webp(seed) {
  const bytes = webpFile([['VP8 ', Buffer.from([0x10, 0, 0, 0x9d, 1, 0x2a, 100, 0, 50, 0, ...Buffer.alloc(14, seed)])]]);
  return { bytes, data: bytes.toString('base64'), hash: crypto.createHash('sha256').update(bytes).digest('hex') };
}
