// 画面の QR を実際にデコードして確かめるためのヘルパー。
import jsQR from 'jsqr';

/**
 * #qr-canvas を拡大して読み取り、jsQR でデコードする。
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ text: string, bytes: number[] }>}
 */
export async function decodeQR(page) {
  const image = await page.evaluate(() => {
    const source = document.querySelector('#qr-canvas');
    if (!source || !source.width) return null;
    const scale = Math.max(2, Math.ceil(300 / source.width));
    const canvas = document.createElement('canvas');
    canvas.width = source.width * scale;
    canvas.height = source.height * scale;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: Array.from(data) };
  });
  if (!image) throw new Error('#qr-canvas に QR が描画されていません');
  const result = jsQR(Uint8ClampedArray.from(image.data), image.width, image.height);
  if (!result) throw new Error('QR をデコードできませんでした');
  return { text: result.data, bytes: result.binaryData };
}

/**
 * 入力欄にテキストを入れ、Enter かボタンで送信する。
 * @param {import('@playwright/test').Page} page
 * @param {string} text
 * @param {'enter' | 'click'} how
 */
export async function generateVia(page, text, how) {
  const input = page.locator('#qr-text');
  await input.fill(text);
  if (how === 'enter') {
    await input.press('Enter');
  } else {
    await page.getByRole('button', { name: '生成' }).click();
  }
}

/**
 * 画面に表示されている #qr-canvas をスクリーンショットし、その画像を jsQR でデコードする
 * （canvas の内部の画素ではなく、実際に表示されている見た目で読み取れるかを確かめる）。
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string | null>} デコードできなければ null
 */
export async function decodeDisplayedQR(page) {
  const png = await page.locator('#qr-canvas').screenshot();
  // CSP のない空のページで PNG を画素に戻す。
  const helper = await page.context().newPage();
  try {
    const image = await helper.evaluate(async (base64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${base64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const context = canvas.getContext('2d');
      context.drawImage(img, 0, 0);
      return { width: img.width, height: img.height, data: Array.from(context.getImageData(0, 0, img.width, img.height).data) };
    }, png.toString('base64'));
    const result = jsQR(Uint8ClampedArray.from(image.data), image.width, image.height);
    return result ? result.data : null;
  } finally {
    await helper.close();
  }
}
