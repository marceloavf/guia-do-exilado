import type { Content, ContentKind, ExiladoContentApi, GuideContent, PublicBuild, PublicGuide, QueuedSubmission, Submission, SubmissionsHome } from '../background/bridge';

// Sample data for the browser test (#/guias?demo=1&tab=queue); never used in the app.
const HOUR = 3600 * 1000;
const COVER = 'a'.repeat(64);
const PICTURE = 'b'.repeat(64);
const FILES: Record<string, string> = { [COVER]: 'builds/titan.webp', [PICTURE]: 'builds/stormweaver.webp' };

const guide = (over: Partial<GuideContent> = {}): GuideContent => ({
  kind: 'guide',
  lang: 'pt-BR',
  title: 'Farm de Breach com pouco investimento',
  category: 'farm',
  level: 'iniciante',
  desc: 'Como farmar Breach desde os primeiros mapas, sem gastar muito.',
  cover: COVER,
  about: [{ t: 'p', text: 'Funciona com qualquer build que limpe a tela rápido.' }],
  chapters: [
    {
      title: 'Preparando os mapas',
      intro: '',
      blocks: [
        { t: 'p', text: 'Use mapas **azuis com dois modificadores** e coloque as tábuas de Breach em torres que alcancem mais mapas.' },
        { t: 'callout', kind: 'good', text: 'Guarde os mapas com mais quantidade de monstros para o final.' },
        { t: 'image', src: PICTURE, caption: 'Tela cheia de monstros logo na abertura' },
        { t: 'table', head: ['Tábua', 'Para quê'], rows: [['Breach', 'Mais fendas por mapa'], ['Quantidade', 'Mais itens no chão']] },
      ],
    },
    {
      title: 'Dentro do mapa',
      intro: '',
      blocks: [
        { t: 'h', text: 'Ordem' },
        { t: 'p', text: 'Limpe o caminho até a fenda, abra e corra na borda dela.' },
        { t: 'code', label: 'Busca das tábuas no baú', pattern: '"breach"' },
        { t: 'video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'O farm na prática' },
        { t: 'links', items: [{ label: 'Lista de tábuas', url: 'https://poe2db.tw/us/Tablet' }] },
      ],
    },
  ],
  ...over,
});

const buildBody: Content = {
  kind: 'build',
  lang: 'pt-BR',
  name: 'Titan de Terremoto',
  class: 'Warrior',
  ascendancy: 'Titan',
  skill: 'Earthquake',
  summary: 'Bate forte no chão, aguenta bastante e começa a liga sem precisar de item caro.',
  purposes: ['league-start', 'endgame'],
  links: [{ url: 'https://maxroll.gg/poe2/build-guides/titan' }, { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }],
};

const row = (id: number, kind: ContentKind, title: string, over: Partial<Submission>): Submission => ({
  id,
  kind,
  title,
  state: 'pending',
  hash: String(id).repeat(64).slice(0, 64),
  note: '',
  live: false,
  liveAt: null,
  updatedAt: Date.now() - id * 5 * HOUR,
  ...over,
});

const publicGuide = (id: string, body: GuideContent, creator: string): PublicGuide => ({
  id,
  creator,
  lang: body.lang,
  at: Date.now() - 30 * HOUR,
  title: body.title,
  category: body.category,
  level: body.level,
  desc: body.desc,
  cover: body.cover,
  readMin: 6,
  chapters: body.chapters.map((c) => c.title),
  hash: id === 'c-demoportugues' ? 'c'.repeat(64) : 'd'.repeat(64),
});

const english = guide({ lang: 'en', title: 'Breach farming on a budget', desc: 'How to farm Breach from your first maps without spending much.' });

async function base64Of(file: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(file)).arrayBuffer());
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

// Only the obvious gaps: the real rules are in the main process.
function demoCheck(b: Content): string {
  if (b.kind === 'build') return b.name.trim().length < 2 ? 'name' : !b.class ? 'class' : b.skill.trim().length < 2 ? 'skill' : b.summary.trim().length < 10 ? 'summary' : b.links.length ? '' : 'links';
  if (b.title.trim().length < 4) return 'title';
  if (b.desc.trim().length < 10) return 'desc';
  for (const [i, c] of b.chapters.entries()) {
    if (c.title.trim().length < 2 || !c.blocks.length) return `chapter:${i + 1}`;
    const j = c.blocks.findIndex((x) => ('text' in x && !x.text.trim()) || (x.t === 'image' && !x.src));
    if (j >= 0) return `block:${i + 1}:${j + 1}`;
  }
  return '';
}

export function demoContent(demo: () => boolean, appOnly: () => string): ExiladoContentApi {
  const slow = (): Promise<void> => new Promise((r) => setTimeout(r, 400));
  const ok = <T>(data: T) => ({ ok: true as const, data });
  const fail = async () => ({ ok: false as const, code: 'offline' as const, error: appOnly() });
  let mine: Submission[] = [
    row(1, 'guide', guide().title, {}),
    row(2, 'guide', 'Como ganhar ouro na campanha', { state: 'returned', note: 'O capítulo 2 ficou sem a imagem da rota. Pode colocar?' }),
    row(3, 'guide', 'Primeiros mapas sem morrer', { state: 'clear', live: true, liveAt: Date.now() - 80 * HOUR }),
    row(4, 'build', 'Titan de Terremoto', { state: 'clear', live: true, liveAt: Date.now() - 50 * HOUR }),
  ];
  const by = { name: 'BrasaViva', discord: 'brasaviva', partner: true, since: Date.UTC(2019, 4, 2), published: 3 };
  let queue: QueuedSubmission[] = [
    { ...row(1, 'guide', guide().title, { live: true, liveAt: Date.now() - 90 * HOUR }), message: 'Troquei a parte das tábuas.', askedUntil: 0, by },
    { ...row(5, 'build', 'Titan de Terremoto', {}), message: '', askedUntil: 0, by: { name: 'Ferreiro', discord: 'ferreiro_novo', partner: false, since: Date.UTC(2023, 1, 9), published: 0 } },
    { ...row(6, 'guide', 'Ritual: o que vale adiar', {}), message: '', askedUntil: 0, by },
  ];
  const done = async (id: number) => {
    await slow();
    if (!demo()) return fail();
    queue = queue.filter((q) => q.id !== id);
    mine = mine.filter((m) => m.id !== id);
    return ok(true as const);
  };
  return {
    list: async () =>
      ok({
        enabled: demo(),
        offline: false,
        readAt: Date.now(),
        creators: demo() ? [{ id: 'c-demobrasa', name: 'BrasaViva', twitch: 'https://www.twitch.tv/brasaviva', youtube: '', mobalytics: '', maxroll: '', partner: true }] : [],
        gone: [],
        guides: demo() ? [publicGuide('c-demoportugues', guide(), 'c-demobrasa'), publicGuide('c-demoingles', english, 'c-demobrasa')] : [],
        builds: demo() ? [{ ...(buildBody as Omit<PublicBuild, 'id' | 'creator' | 'at'>), links: [{ type: 'maxroll', url: 'https://maxroll.gg/poe2/build-guides/titan' }], id: 'c-demobuild', creator: 'c-demobrasa', at: Date.now() }] : [],
      }),
    guide: async (hash) => (await slow(), ok(hash.startsWith('c') ? guide() : english)),
    image: async (hash) => ok(FILES[hash] ?? null),
    home: async () => {
      await slow();
      const home: SubmissionsHome = { role: 'owner', name: 'BrasaViva', items: mine, waiting: queue.length };
      return demo() ? ok(home) : fail();
    },
    queue: async () => {
      await slow();
      return demo() ? ok({ items: queue, live: mine.filter((m) => m.live).map((m) => ({ id: m.id, kind: m.kind, title: m.title, liveAt: m.liveAt ?? 0, by: 'BrasaViva' })) }) : fail();
    },
    open: async (id) => {
      await slow();
      const item = [...queue, ...mine].find((x) => x.id === id);
      if (!demo() || !item) return fail();
      const before = guide();
      before.chapters[0].blocks = before.chapters[0].blocks.slice(1);
      const images = item.kind === 'guide' ? await Promise.all(Object.entries(FILES).map(async ([hash, file]) => ({ hash, data: await base64Of(file) }))) : [];
      return ok({ item: { message: '', ...item }, body: item.kind === 'guide' ? guide({ title: item.title }) : buildBody, live: item.kind === 'guide' && item.live ? before : null, images });
    },
    check: async (body) => demoCheck(body),
    send: async (d) => {
      await slow();
      if (!demo()) return fail();
      const id = d.id ?? 90;
      mine = [row(id, d.body.kind, d.body.kind === 'guide' ? d.body.title : d.body.name, { updatedAt: Date.now() }), ...mine.filter((m) => m.id !== id)];
      return ok({ id });
    },
    readLink: async (url) => (await slow(), demo() ? ok({ url, name: 'Titan de Terremoto', className: 'Warrior', ascendancy: 'Titan' }) : fail()),
    withdraw: done,
    takeDown: async (id) => ((await done(id)).ok ? ok({ late: false }) : fail()),
    giveBack: done,
    approve: async () => (await slow(), demo() ? ok({ until: Date.now() + HOUR / 2 }) : fail()),
  };
}
