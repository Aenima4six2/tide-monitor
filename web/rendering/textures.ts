import type { Texture } from './orbit.ts';

const earthMap = new URL('../assets/globe.jpg', import.meta.url).href;
const moonMap = new URL('../assets/moon.jpg', import.meta.url).href;
const oceanMask = new URL('../assets/ocean-mask.png', import.meta.url).href;
async function texture(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { width, height, data };
}
let textures: Promise<Texture[]> | undefined;
export function loadTextures() {
  textures ??= Promise.all([texture(earthMap), texture(moonMap), texture(oceanMask)]).catch(
    error => {
      textures = undefined;
      throw error;
    },
  );
  return textures;
}
