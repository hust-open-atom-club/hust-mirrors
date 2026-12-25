// @ts-check
const fs = require('node:fs/promises');
const { loadPage } = require('./postbuild');

/** @type {import('@docusaurus/types').Plugin} */
const cgitPlugin = {
  name: 'cgit-processor',
  async postBuild({ outDir, siteDir }) {
    const { document, styles, asset, publish } = await loadPage('cgit', `${outDir}/cgit`);
    const src = `${siteDir}/src/pages/cgit`;
    const head = await fs.readFile(`${src}/_head.html`, 'utf8');
    if (!head.trim()) throw new Error('cgit: empty _head.html');
    const nav = document.body.querySelector('nav.navbar') ?? document.body.querySelector('nav');
    const footers = document.body.querySelectorAll('footer');
    if (footers.length !== 1) throw new Error(`cgit: expected one footer, found ${footers.length}`);
    const init = document.body.querySelector('script:not([src]):not([type]), script[type="text/javascript"]:not([src])');
    const css = await asset(`${src}/_cgit.css`, 'css');
    const js = await asset(`${src}/_client.js`, 'js');
    await publish({
      'head.html': head + styles.map(link => link.outerHTML).join('') + `<link rel="stylesheet" href="${css}">`,
      'header.html': nav?.outerHTML ?? '',
      'footer.html': footers[0].outerHTML + (init?.outerHTML ?? '') + `<script defer src="${js}"></script>`,
    });
  },
};
module.exports = () => cgitPlugin;
