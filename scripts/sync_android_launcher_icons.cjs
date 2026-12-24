const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

async function buildBlackTileIcon(trimmedEmblemBuffer, size, scale = 0.80) {
  const innerSize = Math.max(16, Math.round(size * scale));
  const innerBuffer = await sharp(trimmedEmblemBuffer)
    .resize(innerSize, innerSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const padLeft = Math.floor((size - innerSize) / 2);
  const padTop = Math.floor((size - innerSize) / 2);

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 1 }
    }
  })
    .composite([{ input: innerBuffer, top: padTop, left: padLeft }])
    .png()
    .toBuffer();
}

async function syncAndroidMipmaps() {
  const masterTile = path.join(process.cwd(), 'src', 'assets', 'images', 'logo_logosbridge.png');
  const resDir = path.join(process.cwd(), 'android', 'app', 'src', 'main', 'res');

  // Pre-trim the raw Bible emblem so there is zero wasted margin
  const trimmedEmblemBuffer = await sharp(masterTile)
    .trim()
    .toBuffer();

  const sizes = {
    'mipmap-ldpi': 36,
    'mipmap-mdpi': 48,
    'mipmap-hdpi': 72,
    'mipmap-xhdpi': 96,
    'mipmap-xxhdpi': 144,
    'mipmap-xxxhdpi': 192
  };

  for (const [folder, size] of Object.entries(sizes)) {
    const targetDir = path.join(resDir, folder);
    if (!fs.existsSync(targetDir)) continue;

    const icSquare = path.join(targetDir, 'ic_launcher.png');
    const icRound = path.join(targetDir, 'ic_launcher_round.png');
    const icBg = path.join(targetDir, 'ic_launcher_background.png');
    const icFg = path.join(targetDir, 'ic_launcher_foreground.png');

    // 1. ic_launcher_background.png (Full-bleed Pure Black #000000)
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 }
      }
    }).png().toFile(icBg);

    // 2. ic_launcher_foreground.png (Trimmed Bible emblem sized inside Android adaptive circular safe zone ~46% so corners/bookmark never clip)
    const innerSize = Math.max(16, Math.round(size * 0.46));
    const innerBuffer = await sharp(trimmedEmblemBuffer)
      .resize(innerSize, innerSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();

    const pad = Math.floor((size - innerSize) / 2);
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      }
    })
      .composite([{ input: innerBuffer, top: pad, left: pad }])
      .png()
      .toFile(icFg);

    // 3. ic_launcher.png (Full tile with pure black background and centered Bible emblem)
    const squareBuffer = await buildBlackTileIcon(trimmedEmblemBuffer, size, 0.80);
    await fs.promises.writeFile(icSquare, squareBuffer);

    // 4. ic_launcher_round.png (Circular mask of black tile)
    const circleMask = Buffer.from(
      `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`
    );
    await sharp(squareBuffer)
      .composite([{ input: circleMask, blend: 'dest-in' }])
      .png()
      .toFile(icRound);

    console.log(`Generated all icons in ${folder} (${size}x${size})`);
  }

  // Synchronize Capacitor root assets/ folder
  const assetsDir = path.join(process.cwd(), 'assets');
  if (fs.existsSync(assetsDir)) {
    const assetsIconBuf = await buildBlackTileIcon(trimmedEmblemBuffer, 1024, 0.80);
    await fs.promises.writeFile(path.join(assetsDir, 'icon.png'), assetsIconBuf);

    await sharp({
      create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } }
    }).png().toFile(path.join(assetsDir, 'icon-background.png'));

    const fgInner = await sharp(trimmedEmblemBuffer)
      .resize(470, 470, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    await sharp({
      create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
    })
      .composite([{ input: fgInner, top: 277, left: 277 }])
      .png()
      .toFile(path.join(assetsDir, 'icon-foreground.png'));
    console.log('Synchronized Capacitor root assets/ icon files');
  }

  // Synchronize Web / iOS PWA icons on pure black tile
  const publicDir = path.join(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    await fs.promises.writeFile(
      path.join(publicDir, 'icon-192.png'),
      await buildBlackTileIcon(trimmedEmblemBuffer, 192, 0.80)
    );
    await fs.promises.writeFile(
      path.join(publicDir, 'icon-512.png'),
      await buildBlackTileIcon(trimmedEmblemBuffer, 512, 0.80)
    );
    console.log('Synchronized public/icon-192.png and public/icon-512.png');
  }

  // Synchronize Google Play Store icon (512x512 pure black tile)
  const storeAssetsDir = path.join(process.cwd(), 'store_assets');
  if (fs.existsSync(storeAssetsDir)) {
    await fs.promises.writeFile(
      path.join(storeAssetsDir, 'google_play_icon_512x512.png'),
      await buildBlackTileIcon(trimmedEmblemBuffer, 512, 0.80)
    );
    console.log('Synchronized store_assets/google_play_icon_512x512.png');
  }

  console.log('All Android, Web/iOS PWA, and Store icons synchronized with pure-black Bible tile!');
}

syncAndroidMipmaps().catch((err) => {
  console.error(err);
  process.exit(1);
});
