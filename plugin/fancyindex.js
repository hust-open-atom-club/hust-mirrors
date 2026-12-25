// @ts-check
const { loadPage } = require('./postbuild');

/** @type {import('@docusaurus/types').Plugin} */
const fancyindexPlugin = {
  name: 'fancyindex-processor',
  async postBuild({ outDir, siteDir }) {
    const { dom, document, asset, publish } = await loadPage('fancyindex', `${outDir}/fancyindex`);
    const walker = document.createTreeWalker(document, dom.window.NodeFilter.SHOW_COMMENT);
    const markers = [];
    while (walker.nextNode()) {
      if (walker.currentNode.nodeValue?.trim() === 'fancyindex') markers.push(walker.currentNode);
    }
    if (markers.length !== 1 || !document.body.contains(markers[0])) {
      throw new Error(`fancyindex: expected one <!-- fancyindex --> in body, found ${markers.length}`);
    }
    const scripts = document.querySelectorAll('script[src="__REPLACE_SCRIPT__"]');
    if (scripts.length !== 1 || !document.body.contains(scripts[0])) {
      throw new Error('fancyindex: expected one __REPLACE_SCRIPT__ script in body');
    }
    const client = scripts[0];
    document.querySelectorAll('link[rel~="preload"], script[src]').forEach(node => {
      if (node !== client) node.remove();
    });
    const src = await asset(`${siteDir}/src/pages/fancyindex/_client.js`, 'js');
    client.setAttribute('src', src);
    markers[0].nodeValue = ' fancyindex ';
    const html = dom.serialize();
    const parts = html.split('<!-- fancyindex -->');
    if (parts.length !== 2 || !parts[1].includes(`src="${src}"`) || html.includes('__REPLACE_SCRIPT__')) {
      throw new Error('fancyindex: invalid split or missing client script after marker');
    }
    await publish({ 'header.html': parts[0], 'footer.html': parts[1] });
  },
};
module.exports = () => fancyindexPlugin;
