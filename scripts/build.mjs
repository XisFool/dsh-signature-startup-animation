/** Bundle src/boot.js into the single classic script the Host half injects, plus an offline preview page. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const whaleSvg = (await readFile(new URL('assets/whale.svg', root), 'utf8'))
  .replace(/width="[^"]*"\s*/i, '')
  .replace(/height="[^"]*"\s*/i, '')
  .replace('<svg ', '<svg class="emblem" aria-hidden="true" ')
  .replace(/fill="#4D6BFE"/i, 'fill="currentColor"');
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
    *, *::before, *::after { box-sizing: border-box }
    body {
      min-height: 100dvh; margin: 0; overflow: hidden;
      display: grid; place-items: center; position: relative;
      color: #eaf6ff;
      background:
        radial-gradient(ellipse 68% 32% at 50% 86%, #1274ee48 0%, #0e4db822 44%, #071e5608 74%, transparent 100%),
        radial-gradient(ellipse 72% 54% at 50% 66%, #0b2461b0 0%, #0b246148 52%, transparent 100%),
        radial-gradient(ellipse 38% 52% at 88% 48%, #3e2ea836 0%, #1e165c12 54%, transparent 100%),
        radial-gradient(ellipse 40% 44% at 10% 64%, #0a6ca236 0%, #06345c12 54%, transparent 100%),
        radial-gradient(ellipse 84% 72% at 50% 38%, #071430 0%, #03091a 52%, #01030c 96%);
      font: 14px/1.5 "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
      text-align: center;
      -webkit-font-smoothing: antialiased;
    }
    .stars {
      position: fixed; inset: 0; pointer-events: none;
      background-image:
        radial-gradient(1.5px 1.5px at 14% 22%, #e4f5ff99, transparent),
        radial-gradient(1px 1px at 26% 38%, #a6c4ff88, transparent),
        radial-gradient(2px 2px at 78% 18%, #cceeffaa, transparent),
        radial-gradient(1px 1px at 86% 32%, #8bb4ff77, transparent),
        radial-gradient(1.5px 1.5px at 66% 28%, #dff4ff66, transparent),
        radial-gradient(1px 1px at 34% 14%, #c4e2ff77, transparent),
        radial-gradient(1px 1px at 9% 56%, #9bc2ff55, transparent),
        radial-gradient(1.5px 1.5px at 92% 58%, #cdeaff66, transparent),
        radial-gradient(1px 1px at 46% 10%, #ffffff55, transparent),
        radial-gradient(1px 1px at 58% 46%, #9fdfff44, transparent),
        radial-gradient(1px 1px at 20% 64%, #a8caff44, transparent),
        radial-gradient(1.5px 1.5px at 73% 52%, #9ad6ff55, transparent);
    }
    .horizon {
      position: fixed; left: 0; right: 0; bottom: 0; width: 100%; height: 28vh; min-height: 150px;
      pointer-events: none; opacity: .82;
    }
    main {
      position: relative; z-index: 1; padding: 32px 24px 56px;
      display: flex; flex-direction: column; align-items: center;
    }
    .emblem {
      width: 56px; height: auto; margin-bottom: 22px; color: #4D6BFE;
      filter: drop-shadow(0 0 18px #4d6bfe72);
      opacity: .96;
    }
    h1 {
      margin: 0 0 12px; padding-left: .42em;
      font: 400 clamp(34px, 5vw, 48px)/1.18 "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "Microsoft YaHei UI", serif;
      letter-spacing: .42em;
      background: linear-gradient(180deg, #f7fcff 10%, #c8e5ff 95%);
      -webkit-background-clip: text; background-clip: text; color: transparent;
      text-shadow: 0 0 36px #65b6ff2e;
    }
    .subtitle {
      margin: 0 0 28px; padding-left: .42em;
      font-size: 11px; font-weight: 500; letter-spacing: .42em;
      color: #a9ceffbf;
    }
    .rule {
      width: 104px; height: 1px; margin-bottom: 34px;
      background: linear-gradient(90deg, transparent, #80dfff9e, transparent);
    }
    #replay {
      display: inline-flex; align-items: center; justify-content: center; gap: 10px;
      padding: 12px 28px; border-radius: 999px;
      font-family: inherit; font-size: 14px; font-weight: 500; line-height: 1;
      letter-spacing: .06em; color: #ecf7ff;
      cursor: pointer; position: relative;
      background: linear-gradient(180deg, #7fb3ff22 0%, #4d7bff14 100%);
      border: 1px solid #96c5ff55;
      box-shadow: inset 0 1px 0 #d9f2ff2e, 0 8px 28px #04123666;
      backdrop-filter: blur(12px);
      transition: transform .2s cubic-bezier(.22, 1, .36, 1), background .2s ease, border-color .2s ease, box-shadow .2s ease;
    }
    #replay:hover, #replay:focus-visible {
      transform: translateY(-1px);
      background: linear-gradient(180deg, #7fb3ff38 0%, #4d7bff28 100%);
      border-color: #a9e4ff99;
      box-shadow: inset 0 1px 0 #eefaff4d, 0 10px 32px #0f3f9e55, 0 0 20px #5bb8ff2e;
      outline: none;
    }
    #replay:active { transform: translateY(0) scale(.985) }
    #replay:focus-visible { box-shadow: inset 0 1px 0 #eefaff4d, 0 0 0 3px #80dfff44, 0 10px 32px #0f3f9e55 }
    #replay svg { flex-shrink: 0; opacity: .9; transition: transform .35s cubic-bezier(.22, 1, .36, 1) }
    #replay:hover svg { transform: rotate(-28deg) }
    .meta {
      margin: 22px 0 0; font-size: 12px; letter-spacing: .04em; color: #90b3df99;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 12px;
    }
    .kbd {
      display: inline-block; padding: 1px 6px; border-radius: 5px;
      font: 500 11px/1.4 ui-monospace, "Cascadia Code", Consolas, monospace;
      color: #c2defa; background: #8bb9ff18; border: 1px solid #96c5ff30;
    }
    .dot { opacity: .45 }
    @media (prefers-reduced-motion: reduce) {
      #replay, #replay svg { transition: none }
    }
  </style>
</head>
<body>
  <div class="stars" aria-hidden="true"></div>
  <svg class="horizon" viewBox="0 0 1920 260" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="wg" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stop-color="#3253e6" stop-opacity=".18"/>
        <stop offset=".25" stop-color="#08bfff" stop-opacity=".28"/>
        <stop offset=".5" stop-color="#96f8ff" stop-opacity=".42"/>
        <stop offset=".75" stop-color="#6382ff" stop-opacity=".24"/>
        <stop offset="1" stop-color="#6e52eb" stop-opacity=".12"/>
      </linearGradient>
    </defs>
    <path d="M-20 138 C 320 42, 680 184, 960 124 C 1260 60, 1580 192, 1940 108" fill="none" stroke="url(#wg)" stroke-width="1.3"/>
    <path d="M-20 164 C 340 86, 660 206, 980 148 C 1290 92, 1610 208, 1940 132" fill="none" stroke="url(#wg)" stroke-width=".95" opacity=".7"/>
    <path d="M-20 192 C 360 128, 700 226, 990 176 C 1300 122, 1640 224, 1940 162" fill="none" stroke="url(#wg)" stroke-width=".8" opacity=".45"/>
  </svg>
  <main>
    ${whaleSvg}
    <h1>潮汐</h1>
    <p class="subtitle">DEEPSEEK HARNESS</p>
    <div class="rule" aria-hidden="true"></div>
    <button id="replay" type="button">
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 4v6h6 M3 10a9 9 0 1 1 1.2 7"/>
      </svg><span>重播动画</span>
    </button>
    <p class="meta">
      <span>约 7.2 秒</span>
      <span class="dot" aria-hidden="true">·</span>
      <span>按 <span class="kbd">Esc</span> 或单击跳过</span>
      <span class="dot" aria-hidden="true">·</span>
      <span>按 <span class="kbd">R</span> 重播</span>
    </p>
  </main>
  <script>globalThis.__DSH_SPLASH_MODE__ = 'every';</script>
  <script>
${script}
  </script>
  <script>
    const replay = () => {
      sessionStorage.removeItem('dsh-signature-startup-animation.played');
      location.reload();
    };
    document.getElementById('replay').addEventListener('click', replay);
    window.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'r' || event.key === 'R') replay();
    });
  </script>
</body>
</html>
`);
console.log(`lib/boot.js: ${String(Buffer.byteLength(script))} bytes`);
