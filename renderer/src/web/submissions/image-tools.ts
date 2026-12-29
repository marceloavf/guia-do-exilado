// Below the server's limit, so that 8 of them fit in one send.
const MAX_BYTES = 150 * 1024;
const QUALITIES = [0.86, 0.76, 0.66, 0.55, 0.45];

const MAX_HEIGHT = 3000;
// What is picked is made smaller anyway; a bigger file only freezes the app of who picks it.
const MAX_FILE = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export const COVER_WIDTH = 1200;
export const IMAGE_WIDTH = 1500;

export type ImageProblem = 'type' | 'big' | 'failed';

export interface PreparedImage {
  hash: string;
  data: string;
}

const base64Of = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export async function preparedOf(blob: Blob): Promise<PreparedImage> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return { hash: [...digest].map((b) => b.toString(16).padStart(2, '0')).join(''), data: base64Of(bytes) };
}

// The picture → WebP that fits the limit. Only what is drawn goes on: whatever else the file had inside (camera, place, any code) stays behind.
export async function prepareImage(file: Blob, maxWidth: number): Promise<PreparedImage | ImageProblem> {
  if (!IMAGE_TYPES.includes(file.type)) return 'type';
  if (file.size > MAX_FILE) return 'big';
  const pic = await createImageBitmap(file).catch(() => null);
  if (!pic) return 'failed';
  try {
    const full = Math.max(1, Math.min(maxWidth, pic.width, Math.floor((pic.width * MAX_HEIGHT) / pic.height)));
    for (let width = full; width >= Math.min(200, full); width = Math.floor(width * 0.75)) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.max(1, Math.round((pic.height * width) / pic.width));
      canvas.getContext('2d')?.drawImage(pic, 0, 0, canvas.width, canvas.height);
      for (const q of QUALITIES) {
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', q));
        if (blob && blob.type === 'image/webp' && blob.size <= MAX_BYTES) return await preparedOf(blob);
      }
    }
    return 'failed';
  } finally {
    pic.close();
  }
}
