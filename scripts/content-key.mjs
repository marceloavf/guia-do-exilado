// The key that signs the guides and builds of creators. Usage: node scripts/content-key.mjs new
// The private half goes to the folder of scripts/.update-key-path.txt (outside the project) and from there to the CONTENT_SIGN_KEY secret of
// the services Worker; the public half goes to main/src/content/content-key.cjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const publicFile = path.resolve(import.meta.dirname, '../main/src/content/content-key.cjs');
const pathFile = path.join(import.meta.dirname, '.update-key-path.txt');

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (process.argv[2] !== 'new') fail('Uso: node scripts/content-key.mjs new');
if (!fs.existsSync(pathFile)) fail('Escreva em scripts/.update-key-path.txt a pasta onde a chave vai ficar.');
const privateFile = path.join(fs.readFileSync(pathFile, 'utf8').trim(), 'content-key.txt');
if (fs.existsSync(privateFile)) fail('A chave já existe: nada foi mudado.');
const src = fs.readFileSync(publicFile, 'utf8');
// Another key would make the apps already installed refuse the content.
if (!/PUBLIC_KEY = ``;/.test(src)) fail('content-key.cjs já tem uma chave: use a cópia da chave particular em vez de criar outra.');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(path.dirname(privateFile), { recursive: true });
fs.writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), { mode: 0o600, flag: 'wx' });
fs.writeFileSync(publicFile, src.replace('PUBLIC_KEY = ``', () => 'PUBLIC_KEY = `' + publicKey.export({ type: 'spki', format: 'pem' }) + '`'));
console.log(`Chave criada em ${privateFile}. Cole o conteúdo do arquivo no segredo CONTENT_SIGN_KEY da Cloudflare e guarde uma cópia em outro lugar.`);
