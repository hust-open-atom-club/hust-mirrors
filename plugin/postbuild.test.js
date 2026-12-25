import { expect, test, onTestFinished } from 'vitest';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import fancyindex from './fancyindex';
import cgit from './cgit';

async function fixture(name) {
  const siteDir = await mkdtemp(join(tmpdir(), 'mirrors-test-'));
  onTestFinished(() => rm(siteDir, { recursive: true, force: true }));
  const dir = join(siteDir, name);
  const src = join(siteDir, 'src/pages', name);
  await mkdir(dir);
  await mkdir(src, { recursive: true });
  const source = (file, text) => writeFile(join(src, file), text);
  await source('_client.js', 'window.ready = true;');
  await source('_head.html', '<meta name="viewport" content="width=device-width">');
  await source('_cgit.css', 'body { color: blue }');
  const html = await readFile(`plugin/fixtures/${name}.html`, 'utf8');
  const read = file => readFile(join(dir, file), 'utf8');
  async function run(input = html) {
    await writeFile(join(dir, 'index.html'), input);
    await ({ fancyindex, cgit })[name]().postBuild({ siteDir, outDir: siteDir });
    const head = name === 'cgit' ? `<head>${await read('head.html')}</head>` : '';
    const header = await read('header.html');
    const footer = await read('footer.html');
    const listing = '<h1>Index</h1><table id="list"></table>';
    return new JSDOM(head + header + listing + footer).window.document;
  }
  return { html, source, read, run, dir };
}

for (const name of ['fancyindex', 'cgit']) {
  test(`${name} preserves resources across nested markup and reordered attributes`, async () => {
    const { run, read, dir } = await fixture(name);
    const doc = await run();
    expect(await readdir(dir)).not.toContain('index.html');
    expect(doc.querySelector('nav a').textContent).toBe('Home');
    expect(doc.querySelector('.dropdown, link[rel=preload]')).toBeNull();
    expect(doc.head.querySelector('link[rel=stylesheet]').getAttribute('href')).toBe('/site.css');
    expect(doc.querySelectorAll('script[src]')).toHaveLength(1);
    const url = doc.querySelector('script[defer]').getAttribute('src');
    expect(url).toMatch(new RegExp(`^/${name}/${name}\\.[a-f0-9]{8}\\.js$`));
    expect(await read(url.split('/').pop())).toContain('window.ready');
    if (name === 'cgit') {
      expect(doc.querySelector('footer a').textContent).toBe('About');
      expect(doc.querySelector('script:not([src])').textContent).toContain('window.theme');
      const css = doc.head.querySelector('link[href^="/cgit/"]').getAttribute('href');
      expect(await read(css.split('/').pop())).toContain('color: blue');
    } else {
      expect(doc.querySelector('.mirror__table #list')).toBeTruthy();
      expect(doc.querySelector('script:not([src])').textContent).toContain('MIRROR_METAS');
    }
  });

  test(`${name} tolerates missing navigation and optional scripts`, async () => {
    const { html, run } = await fixture(name);
    const dom = new JSDOM(html);
    dom.window.document.querySelectorAll('nav, script:not([src="__REPLACE_SCRIPT__"])').forEach(el => el.remove());
    const doc = await run(dom.serialize());
    expect(doc.querySelector('script[defer]')).toBeTruthy();
    if (name === 'cgit') expect(doc.querySelector('nav')).toBeNull();
  });
}

test.each([
  ['fancyindex', '<!--  fancyindex  -->', '', /expected one <!-- fancyindex/],
  ['fancyindex', '<main>', '<main><!-- fancyindex -->', /found 2/],
  ['fancyindex', '__REPLACE_SCRIPT__', 'bundle.js', /__REPLACE_SCRIPT__/],
  ['fancyindex', '<main>', '<main><script src="__REPLACE_SCRIPT__"></script>', /__REPLACE_SCRIPT__/],
  ['cgit', '<footer>', '<section>', /expected one footer/],
  ['cgit', '/site.css', ' ', /stylesheet/],
])('%s rejects invalid template %s → %s before writing', async (name, from, to, error) => {
  const { html, run, dir } = await fixture(name);
  await expect(run(html.replace(from, to))).rejects.toThrow(error);
  expect(await readdir(dir)).toEqual(['index.html']);
});

test.each([
  ['fancyindex', '_client.js', 'function (', /minification failed/],
  ['cgit', '_client.js', '// empty', /empty js/],
  ['cgit', '_cgit.css', ' ', /empty css/],
])('%s rejects invalid %s before writing', async (name, file, content, error) => {
  const { source, run, dir } = await fixture(name);
  await source(file, content);
  await expect(run()).rejects.toThrow(error);
  expect(await readdir(dir)).toEqual(['index.html']);
});
