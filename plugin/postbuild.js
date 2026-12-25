// @ts-check
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const uglify = require('uglify-js');

/** @param {string} name @param {string} dir */
async function loadPage(name, dir) {
  const input = `${dir}/index.html`;
  const dom = new JSDOM(await fs.readFile(input, 'utf8'));
  const { document } = dom.window;
  document.querySelectorAll('nav .navbar__item.dropdown.dropdown--hoverable.dropdown--right')
    .forEach(menu => menu.remove());

  const styles = [...document.head.querySelectorAll('link[rel~="stylesheet"]')];
  if ((name === 'fancyindex' && !styles.length) || styles.some(link => !link.getAttribute('href')?.trim())) {
    throw new Error(`${name}: missing stylesheet or href`);
  }

  /** @type {Record<string, string>} */
  const files = {};
  /** @param {string} source @param {'js'|'css'} ext */
  async function asset(source, ext) {
    let code = await fs.readFile(source, 'utf8');
    if (ext === 'js') {
      const result = uglify.minify(code);
      if (result.error) throw new Error(`${name}: ${source} minification failed: ${result.error.message}`);
      code = result.code;
    }
    if (!code?.trim()) throw new Error(`${name}: empty ${ext} output from ${source}`);
    const hash = crypto.createHash('md5').update(code).digest('hex').slice(0, 8);
    const filename = `${name}.${hash}.${ext}`;
    files[filename] = code;
    return `/${name}/${filename}`;
  }

  /** @param {Record<string, string>} fragments */
  async function publish(fragments) {
    for (const [filename, content] of Object.entries(fragments)) {
      // cgit's header is exactly the optional navigation fragment.
      if (name === 'cgit' && filename === 'header.html' && !document.querySelector('nav')) continue;
      if (!content.trim()) throw new Error(`${name}: empty ${filename}`);
    }
    // Validate all inputs before writing assets, then publish their consumers.
    for (const [filename, content] of Object.entries({ ...files, ...fragments })) {
      await fs.writeFile(`${dir}/${filename}`, content);
    }
    await fs.rm(input);
  }
  return { dom, document, styles, asset, publish };
}
module.exports = { loadPage };
