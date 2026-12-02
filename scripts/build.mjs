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
  <title>DeepSeek Harness 启动动画预览</title>
  <style>
    html, body { height: 100%; margin: 0; background: #0a0a0f }
    #replay { position: fixed; left: 16px; bottom: 16px; z-index: 1; cursor: pointer; font: 15px/1.6 "Segoe UI", "Microsoft YaHei UI", sans-serif; color: #f3f4ff; background: #263470; border: 1px solid #536dde; border-radius: 10px; padding: 9px 18px }
    #replay:hover { background: #31448e }
  </style>
</head>
<body>
  <button id="replay" type="button">重播动画</button>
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
