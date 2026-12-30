import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { transformContent, transformJSX } = require('./mirrorz.js') as typeof import('./mirrorz.js');

describe('MirrorZ transformations', () => {
  it('extracts only the fenced code and expands mirror variables', () => {
    expect(transformContent('before\n```sh\n{{sudo}}curl {{http_protocol}}{{mirror}}/file\n```\nafter', 'ubuntu'))
      .toEqual({ content: '${sudo}curl ${_http}://${_domain}/ubuntu/file\n', lang: 'sh', hasSudo: true });
    expect(transformContent('no fenced code', 'ubuntu').content).toBe('');
  });

  it('generates menus and a filename from a CodeBlock', () => {
    const output = transformJSX('<CodeBlock filepath="sources.list" menus={[{title:"Version",items:[["Noble",{version:"noble"}]]}]}>' +
      '\n```sh\n{{version}} {{mirror}}\n```\n</CodeBlock>', 'ubuntu');
    expect(output).toContain('```sh varcode title="sources.list"');
    expect(output).toContain('[ ] (a) { 0:Noble } Version');
    expect(output).toContain('version = "noble"');
    expect(output).toContain('${version} ${_domain}/ubuntu');
  });

  it.each(['menus="invalid"', 'filepath={false}'])('rejects invalid attributes: %s', (attribute) => {
    expect(() => transformJSX(`<CodeBlock ${attribute}>\ncode\n</CodeBlock>`, 'ubuntu')).toThrow(/CodeBlock/);
  });

  it('rejects code execution and non-data expressions in menus without executing them', () => {
    let executed = false;
    (globalThis as Record<string, unknown>).__mirrorzEvalSentinel = () => {
      executed = true;
      return 'pwned';
    };
    try {
      expect(() => transformJSX(
        '<CodeBlock menus={[{title: globalThis.__mirrorzEvalSentinel(), items: []}]}>\n```sh\necho ok\n```\n</CodeBlock>',
        'ubuntu'
      )).toThrow(/ubuntu.*menus/i);
      expect(executed).toBe(false);

      expect(() => transformJSX(
        '<CodeBlock menus={[{title: "V", items: [["A", {v: process.cwd()}]]}]}>\n```sh\necho ok\n```\n</CodeBlock>',
        'debian'
      )).toThrow(/debian.*menus/i);

      expect(() => transformJSX(
        '<CodeBlock menus={[{title: "V", items: [["A", {v: obj.prop}]]}]}>\n```sh\necho ok\n```\n</CodeBlock>',
        'arch'
      )).toThrow(/arch.*menus/i);
    } finally {
      delete (globalThis as Record<string, unknown>).__mirrorzEvalSentinel;
    }
  });

  it('rejects malformed menu structures, disallowed fields, and unsafe keys', () => {
    expect(() => transformJSX(
      '<CodeBlock menus={[{title: "V", extra: "bad", items: []}]}>\n```sh\necho ok\n```\n</CodeBlock>',
      'ubuntu'
    )).toThrow(/ubuntu.*menus/i);

    expect(() => transformJSX(
      '<CodeBlock menus={[{title: "V", items: [["A", {"__proto__": "x"}]]}]}>\n```sh\necho ok\n```\n</CodeBlock>',
      'ubuntu'
    )).toThrow(/ubuntu.*menus/i);

    expect(() => transformJSX(
      '<CodeBlock menus={[{title: "V", items: [["A", {v: {nested: "x"}}]]}]}>\n```sh\necho ok\n```\n</CodeBlock>',
      'ubuntu'
    )).toThrow(/ubuntu.*menus/i);
  });

  it('escapes backticks, template interpolations, quotes, and backslashes in content and menus', () => {
    const res = transformContent(
      '```sh\necho `whoami` ${HOME} "hi" \\path {{version}}\n```',
      'ubuntu'
    );
    expect(res.content).toBe('echo \\`whoami\\` \\${HOME} "hi" \\\\path ${version}\n');

    const jsxOut = transformJSX(
      '<CodeBlock menus={[{title: "V", items: [["A", {v: \'a"b\\\\c\'}]]}]}>\n```sh\necho `cmd` ${INJECT} {{v}}\n```\n</CodeBlock>',
      'ubuntu'
    );
    expect(jsxOut).toContain('v = "a\\"b\\\\c";');
    expect(jsxOut).toContain('echo \\`cmd\\` \\${INJECT} ${v}');
  });

  it('rejects invalid template placeholders in content', () => {
    expect(() => transformContent('```sh\n{{process.exit(1)}}\n```', 'ubuntu'))
      .toThrow(/ubuntu/i);
  });
});
