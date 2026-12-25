// Draws one component of the card with its real template on a tree of plain objects (Node has no DOM). Test-only.
import fs from 'node:fs';
import path from 'node:path';

const NODE = { ELEMENT: 1, TEXT: 3, COMMENT: 8 };
class Node {
  constructor(nodeType, tag = '', text = '') { Object.assign(this, { nodeType, tag, text, attrs: {}, props: {}, classes: new Set(), kids: [], parentNode: null }); }
  get nextSibling() { return this.parentNode?.kids[this.parentNode.kids.indexOf(this) + 1] ?? null; }
}
const detach = (n) => n.parentNode && (n.parentNode.kids.splice(n.parentNode.kids.indexOf(n), 1), (n.parentNode = null));
const put = (parent, n, before) => { detach(n); parent.kids.splice(before ? parent.kids.indexOf(before) : parent.kids.length, 0, n); n.parentNode = parent; };
const renderer = {
  data: {},
  destroy() {},
  createElement: (tag) => new Node(NODE.ELEMENT, tag),
  createText: (t) => new Node(NODE.TEXT, '', t),
  createComment: () => new Node(NODE.COMMENT),
  appendChild: (p, n) => put(p, n),
  insertBefore: (p, n, before) => put(p, n, before),
  removeChild: (_p, n) => detach(n),
  parentNode: (n) => n.parentNode,
  nextSibling: (n) => n.nextSibling,
  selectRootElement: (n) => n,
  setAttribute: (n, k, v) => (k === 'class' ? v.split(' ').filter(Boolean).forEach((c) => n.classes.add(c)) : (n.attrs[k] = v)),
  removeAttribute: (n, k) => delete n.attrs[k],
  addClass: (n, c) => n.classes.add(c),
  removeClass: (n, c) => n.classes.delete(c),
  setStyle() {}, removeStyle() {},
  setProperty: (n, k, v) => (k === 'className' ? (n.classes = new Set(v.split(' ').filter(Boolean))) : (n.props[k] = v)),
  setValue: (n, v) => (n.text = v),
  listen: () => () => undefined,
};
export const textOf = (n) => (n.nodeType === NODE.TEXT ? n.text : n.kids.map(textOf).join(''));
export const find = (n, className) => [...(n.classes.has(className) ? [n] : []), ...n.kids.flatMap((k) => find(k, className))];

const files = new Map();
export async function readTemplates(ng, webDir) {
  for (const f of fs.readdirSync(webDir, { recursive: true })) if (/\.(html|scss)$/.test(f)) files.set(path.basename(f), path.join(webDir, f));
  await ng.ɵresolveComponentResources(async (url) => ({ text: async () => (url.endsWith('.scss') ? '' : fs.readFileSync(files.get(path.basename(url)), 'utf8')), status: 200, ok: true }));
}
export function draw(ng, component, injector) {
  const hostElement = new Node(NODE.ELEMENT, 'host');
  const environmentInjector = ng.createEnvironmentInjector([{ provide: ng.RendererFactory2, useValue: { createRenderer: () => renderer } }], injector);
  const ref = ng.createComponent(component, { environmentInjector, hostElement });
  ref.changeDetectorRef.detectChanges();
  return { root: hostElement, destroy: () => ref.destroy() };
}
