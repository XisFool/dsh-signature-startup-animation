/** Bundle src/boot.js into the single classic script the Host half injects, plus an offline preview page. */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('src/boot.js', root))],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2024',
  loader: { '.json': 'json', '.svg': 'text' },
  legalComments: 'inline',
  // The player's own asset fetch (import.meta.url) is unreachable here: the
  // entry always hands it the inlined assets.
  logOverride: { 'empty-import-meta': 'silent' },
  write: false,
});
// The served `dsh web` form writes this text into a <script> element.
const script = outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

await mkdir(new URL('lib/', root), { recursive: true });
await writeFile(new URL('lib/boot.js', root), script);
await writeFile(new URL('lib/preview.html', root), `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>潮汐 · DeepSeek Harness 启动动画预览</title>
  <style>
    body { min-height: 100dvh; margin: 0; display: grid; place-items: center; color: #eaf7ff;
      background: radial-gradient(ellipse at 50% 110%, #103778, #050d24 49%, #01030c 82%);
      font: 14px "Segoe UI", "Microsoft YaHei UI", sans-serif; text-align: center }
    h1 { margin: 0 0 14px; font: 400 42px/1.15 "STSong", "SimSun", serif; letter-spacing: .35em; padding-left: .35em }
    p { margin: 0 0 40px; font-size: 11px; letter-spacing: .34em; padding-left: .34em; color: #9dbfff }
    #replay { display: inline-flex; align-items: center; gap: 10px; font: inherit; color: inherit;
      cursor: pointer; background: #82acff12; border: 1px solid #8cbaff66; border-radius: 32px; padding: 11px 24px }
    #replay:hover, #replay:focus-visible { background: #619bff30; border-color: #a3dcff }
  </style>
</head>
<body>
  <main>
    <h1>潮汐</h1>
    <p>DEEPSEEK HARNESS</p>
    <button id="replay" type="button">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 4v6h6 M3 10a9 9 0 1 1 1.2 7"/>
      </svg>重播动画
    </button>
  </main>
  <script>globalThis.__DSH_SPLASH_MODE__ = 'every';</script>
  <script>
${script}
  </script>
  <script>
    document.getElementById('replay').addEventListener('click', () => {
      sessionStorage.removeItem('dsh-signature-startup-animation.played');
      location.reload();
    });
  </script>
</body>
</html>
`);
console.log(`lib/boot.js: ${String(Buffer.byteLength(script))} bytes`);
