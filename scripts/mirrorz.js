#!/usr/bin/env node
//@ts-check

const githubPrefix = 'https://raw.githubusercontent.com/mirrorz-org/mirrorz-help/master/contents/'

/** @typedef {{title: string, items: [string, Record<string, string>][]}[]} Menus */

const SAFE_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const FORBIDDEN_IDENTIFIERS = new Set([
  '__proto__', 'constructor', 'prototype', 'eval', 'arguments',
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for',
  'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'return',
  'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var',
  'void', 'while', 'with', 'yield', 'await'
])

/**
 * @param {string} name
 * @param {string} source
 * @param {string} field
 */
function assertSafeIdentifier(name, source, field) {
  if (!SAFE_IDENTIFIER_RE.test(name) || FORBIDDEN_IDENTIFIERS.has(name)) {
    throw new Error(`Invalid identifier ${JSON.stringify(name)} in ${source} at ${field}`)
  }
}

/**
 * @param {string} text
 * @returns {string}
 */
function escapeTemplateLiteralSegment(text) {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')
}

/**
 * @param {any} node
 * @param {string} source
 * @param {string} field
 * @returns {string}
 */
function extractStringLiteral(node, source, field) {
  if (node && node.type === 'Literal' && typeof node.value === 'string') {
    return node.value
  }
  if (node && node.type === 'TemplateLiteral' && Array.isArray(node.expressions) && node.expressions.length === 0 && node.quasis.length === 1) {
    return node.quasis[0].value.cooked ?? node.quasis[0].value.raw
  }
  throw new Error(`Invalid CodeBlock menus in ${source} at ${field}: expected a string literal, got ${node?.type ?? 'unknown'}`)
}

/**
 * @param {any} prop
 * @param {string} source
 * @param {string} field
 * @returns {string}
 */
function extractPropertyKey(prop, source, field) {
  if (!prop || prop.type !== 'Property' || prop.computed || prop.method || prop.shorthand) {
    throw new Error(`Invalid CodeBlock menus in ${source} at ${field}: only static key-value properties are allowed`)
  }
  if (prop.key.type === 'Identifier') return prop.key.name
  if (prop.key.type === 'Literal' && typeof prop.key.value === 'string') return prop.key.value
  throw new Error(`Invalid CodeBlock menus in ${source} at ${field}: property key must be an identifier or string literal`)
}

/**
 * Safely parse and validate a CodeBlock menus AST expression without eval().
 * Expected shape: Array<{ title: string, items: Array<[string, Record<string, string>]> }>
 * @param {any} expr
 * @param {string} source
 * @returns {Menus}
 */
function parseMenusExpression(expr, source) {
  if (!expr || expr.type !== 'ArrayExpression') {
    throw new Error(`Invalid CodeBlock menus in ${source} at menus: expected an array expression, got ${expr?.type ?? 'unknown'}`)
  }
  if (expr.elements.length > 26) {
    throw new Error(`Invalid CodeBlock menus in ${source} at menus: at most 26 menus are supported`)
  }

  /** @type {Menus} */
  const menus = []
  for (let i = 0; i < expr.elements.length; i++) {
    const menuField = `menus[${i}]`
    const menuNode = expr.elements[i]
    if (!menuNode || menuNode.type !== 'ObjectExpression') {
      throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}: expected an object literal, got ${menuNode?.type ?? 'empty'}`)
    }

    /** @type {string | undefined} */
    let title
    /** @type {[string, Record<string, string>][] | undefined} */
    let items

    for (const prop of menuNode.properties) {
      const key = extractPropertyKey(prop, source, menuField)
      if (key === 'title') {
        if (title !== undefined) throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.title: duplicate property`)
        title = extractStringLiteral(prop.value, source, `${menuField}.title`)
        if (/[\r\n]/.test(title)) {
          throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.title: newlines are not allowed`)
        }
      } else if (key === 'items') {
        if (items !== undefined) throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.items: duplicate property`)
        const itemsNode = prop.value
        if (!itemsNode || itemsNode.type !== 'ArrayExpression') {
          throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.items: expected an array literal, got ${itemsNode?.type ?? 'unknown'}`)
        }
        items = []
        for (let j = 0; j < itemsNode.elements.length; j++) {
          const itemField = `${menuField}.items[${j}]`
          const tupleNode = itemsNode.elements[j]
          if (!tupleNode || tupleNode.type !== 'ArrayExpression' || tupleNode.elements.length !== 2) {
            throw new Error(`Invalid CodeBlock menus in ${source} at ${itemField}: expected a [label, variables] 2-element array`)
          }
          const label = extractStringLiteral(tupleNode.elements[0], source, `${itemField}[0]`)
          if (/[\r\n]/.test(label)) {
            throw new Error(`Invalid CodeBlock menus in ${source} at ${itemField}[0]: newlines are not allowed`)
          }
          const varsNode = tupleNode.elements[1]
          if (!varsNode || varsNode.type !== 'ObjectExpression') {
            throw new Error(`Invalid CodeBlock menus in ${source} at ${itemField}[1]: expected an object literal, got ${varsNode?.type ?? 'empty'}`)
          }
          /** @type {Record<string, string>} */
          const vars = Object.create(null)
          for (const varProp of varsNode.properties) {
            const varKey = extractPropertyKey(varProp, source, `${itemField}[1]`)
            assertSafeIdentifier(varKey, source, `${itemField}[1].${varKey}`)
            vars[varKey] = extractStringLiteral(varProp.value, source, `${itemField}[1].${varKey}`)
          }
          items.push([label, vars])
        }
      } else {
        throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.${key}: unexpected property`)
      }
    }

    if (title === undefined) {
      throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.title: missing required property`)
    }
    if (items === undefined) {
      throw new Error(`Invalid CodeBlock menus in ${source} at ${menuField}.items: missing required property`)
    }
    menus.push({ title, items })
  }
  return menus
}


/**
 * @param {string} doc
 * @returns {Promise<string>}
 */
async function getContent(doc) {
  const url = githubPrefix + doc + '.mdx'
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error("Failed to fetch, status: " + response.statusText)
  }
  const content = await response.text()
  return content
}


/**
 * 
 * @param {Menus | undefined} menus
 */
function generateMenu(menus, hasSudo = false) {

  let identifier = 'a'
  // TODO: only 26 menus
  function nextIdentifier() {
    identifier = String.fromCharCode(identifier.charCodeAt(0) + 1)
    return identifier
  }

  /** @param {number} num */
  function numToIdentifier(num) {
    return String.fromCharCode(97 + num)
  }

  let bmenu = ""
  if (hasSudo) bmenu += '[ ] (root) 是否为 root 用户\n';

  if (menus) {
    for (const menu of menus) {
      bmenu += `[ ] (${identifier}) { `
      for (let i = 0; i < menu.items.length; i++) {
        const item = menu.items[i]
        bmenu += `${i}:${item[0]}`
        if (i !== menu.items.length - 1) bmenu += ', '
      }
      bmenu += ' } '
      bmenu += menu.title + '\n'
      nextIdentifier()
    }
  }

  let defination = ""
  let code = ""
  let collection = new Set()

  if (hasSudo) code += "const sudo = !root ? 'sudo ' : '';\n"

  if (menus) {
    for (let i = 0; i < menus.length; i++) {
      const menu = menus[i]
      const id = numToIdentifier(i)

      for (let j = 0; j < menu.items.length; j++) {
        const item = menu.items[j]
        const obj = item[1]

        code += `if(${id} === "${j}") { `

        for (let key in obj) {
          collection.add(key)
          code += `${key} = ${JSON.stringify(obj[key])}; `
        }
        code += `}\n`

      }
    }
  }

  //for each collection
  for (let id of Array.from(collection)) {
    defination += `let ${id} = ""\n`
  }

  let result = ""
  result += bmenu
  result += '---\n'
  result += defination
  result += code
  result += '---\n'

  return result
}

/**
 * 
 * @param {String} raw 
 * @param {String} mirrorName
 * @returns {{content: String, lang: String, hasSudo: Boolean}}
 */
function transformContent(raw, mirrorName) {
  let lang = 'plain'
  let sudo = false

  const result = raw.split('\n').map((line) => {
    if (line.startsWith('```')) {
      const match = /```(\w+)/.exec(line)
      if (match) {
        lang = match[1]
      }
      return undefined
    }
    let out = ''
    let lastIndex = 0
    const placeholderRe = /\{\{(.+?)\}\}/g
    let m
    while ((m = placeholderRe.exec(line)) !== null) {
      out += escapeTemplateLiteralSegment(line.slice(lastIndex, m.index))
      const match = m[1]
      if (match === 'sudo') {
        sudo = true
        out += '${sudo}'
      } else if (match === 'http_protocol') {
        out += '${_http}://'
      } else if (match === 'mirror') {
        out += '${_domain}/' + escapeTemplateLiteralSegment(mirrorName)
      } else {
        assertSafeIdentifier(match, mirrorName, 'content placeholder')
        out += `\${${match}}`
      }
      lastIndex = placeholderRe.lastIndex
    }
    out += escapeTemplateLiteralSegment(line.slice(lastIndex))
    return out
  })
  let isStart = false, isEnd = false;
  let content = result.reduce((/** @type {string} */ acc, line) => {
    if (line === undefined && !isStart) {
      isStart = true;
      return "";
    } else if (line === undefined && isStart && !isEnd) {
      isEnd = true;
      return acc;
    } else if (isStart && !isEnd) {
      return acc + line + '\n';
    } else {
      return acc;
    }
  }, "");

  // Literal segments are already escaped for template literals in-place.
  return {
    content: content,
    lang,
    hasSudo: sudo
  }
}

/**
 * transform mirrorz tsx to hustmirror version
 * @param {String} jsxContent 
 * @param {String} mirrorName 
 * @returns {String}
 */
function transformJSX(jsxContent, mirrorName) {

  const acron = require('acorn')
  const jsx = require('acorn-jsx')
  const parser = acron.Parser.extend(jsx())
  const result = parser.parse(jsxContent, {
    ecmaVersion: 'latest',
  })
  // @ts-ignore
  const openningTag = (result.body[0]?.expression?.openingElement);
  // @ts-ignore
  const closingTag = (result.body[0]?.expression?.closingElement);

  const startIndex = openningTag.end + 1;
  const endIndex = closingTag.start;
  const rawContent = jsxContent.substring(startIndex, endIndex)
  const { content, lang, hasSudo } = transformContent(rawContent, mirrorName);

  const name = openningTag.name.name;
  /** @type {Menus | undefined} */
  let menus = undefined;
  let filepath = undefined;

  if (name === 'CodeBlock') {
    openningTag.attributes.forEach((/** @type {import('estree-jsx').JSXAttribute} */ attr) => {
      if (attr.name.name === 'menus') {
        if (attr.value?.type !== 'JSXExpressionContainer' || attr.value.expression.type === 'JSXEmptyExpression') {
          throw new Error('CodeBlock menus must be a JSX expression');
        }
        const expression = /** @type {import('acorn').Node} */ (attr.value.expression);
        menus = parseMenusExpression(expression, mirrorName)
      }
      if (attr.name.name === 'filepath') {
        if (attr.value?.type !== 'Literal' || typeof attr.value.value !== 'string') {
          throw new Error(`CodeBlock filepath must be a string in ${mirrorName}`);
        }
        if (/[\r\n]/.test(attr.value.value)) {
          throw new Error(`CodeBlock filepath cannot contain newlines in ${mirrorName}`);
        }
        filepath = attr.value.value
      }
    });
  }


  let ret = "";

  ret += "```" + lang + " varcode" + (filepath ? ` title=${JSON.stringify(filepath)}` : '') + "\n"
  ret += generateMenu(menus, hasSudo)
  ret += content
  ret += "```"

  return ret
}

/**
 * @param {string} content
 * @param {string} filename
 */
async function save(content, filename) {
  const dirname = __dirname + '/../docs/'
  const fs = require('fs/promises')
  const absPath = require('path').resolve(dirname)
  await fs.mkdir(absPath, { recursive: true })

  filename = absPath + '/' + filename + '.md'
  await fs.writeFile(filename, content)
  console.log("File saved to " + filename)
}

/**
 * 
 * @param {String} content 
 * @param {String} mirrorName 
 * @param {String} orignHash 
 * @param {String} upstream 
 */
function transformFrontmatter(content, mirrorName, orignHash, upstream) {
  const yaml = require('yaml')
  const meta = {
    title: mirrorName,
    sidebar_label: mirrorName,
    cname: mirrorName,
    slug: '/' + mirrorName,
    upstream: upstream,
    upstream_sha256: orignHash,
    mirrorz: true
  }
  if (content.startsWith('---')) {
    const start = 3
    const end = content.indexOf('---', 3)

    const nmeta = yaml.parse(content.substring(start, end))
    meta.cname = nmeta.cname || meta.cname
    meta.title = nmeta.title || meta.title

    content = content.substring(end + 3)
  }


  const matter = "---\n" +
    yaml.stringify(meta) +
    "---\n"

  const dateStr = `${new Date().getFullYear()}年${new Date().getMonth() + 1}月${new Date().getDate()}日`

  const info = ":::tip 该文档来自MirrorZ Help\n" +
    "本文档于*" + dateStr +
    `*自动生成，[点击查看原文](https://help.mirrors.cernet.edu.cn/${upstream})。  \n` +
    "其中可能存在失效链接或其他问题，如遇到问题请及时[反馈](https://github.com/hust-open-atom-club/hust-mirrors/issues)。\n" +
    ":::\n"

  return matter + info + content;
}

/** @param {string} markdown */
async function transformLink(markdown) {
  const re = /\[(.*?)\]\(\/(.*?)\)/g
  return markdown.replace(re, "[$1](/docs/$2)")
}

/**
 * Cli entry
 * @param {string} upstreamName 
 * @param {string} localName 
 * @returns Promise<void>
 */
async function mainGenerate(upstreamName, localName) {

  console.log("Processing mirrorz/" + upstreamName + " => " + localName)
  const content = await getContent(upstreamName);

  // compute the hash
  const crypto = require('crypto')
  const hash = crypto.createHash('sha256')
  hash.update(content)
  const orignHash = hash.digest('hex')

  /**
   * @type {RegExpExecArray | null}
   */
  let matchResult;
  let lastIndex = 0;
  let result = ""

  const re = /<CodeBlock[\s\S]*?>[\s\S]+?<\/CodeBlock>/mg
  while (matchResult = re.exec(content)) {
    result += content.substring(lastIndex, matchResult.index)
    lastIndex = matchResult.index + matchResult[0].length
    result += transformJSX(matchResult[0], localName)
  }
  result += content.substring(lastIndex)
  result = transformFrontmatter(result, localName, orignHash, upstreamName)
  result = await transformLink(result)
  await save(result, localName)
}


/**
 * check updates
 * if forceUpdate is true, then update all
 * @param {boolean} forceUpdate 
 * @returns {Promise<{upsteam: string, local: string}[]>}
 */
async function checkUpdates(forceUpdate = false) {
  const path = require('path')
  const dir = path.resolve(__dirname + '/../docs')
  const fs = require('fs/promises')
  const yaml = require('yaml')
  const files = await fs.readdir(dir)
  const update = []
  const list = files.filter(f => f.endsWith('.md'))
  for (const file of list) {
    const lcontent = await fs.readFile(path.join(dir, file), 'utf-8')
    if (!lcontent.startsWith("---")) continue;
    const idx = lcontent.indexOf("---", 3)
    const meta = yaml.parse(lcontent.slice(3, idx))
    if (meta.mirrorz !== true) continue;
    const localName = file.replace('.md', '')
    const upstream = meta.upstream || localName

    if (forceUpdate) {
      update.push({
        upsteam: upstream,
        local: localName
      })
      continue
    }

    const content = await getContent(upstream)
    // compute sha256
    const crypto = require('crypto')
    const hash = crypto.createHash('sha256')
    hash.update(content)
    const sha256 = hash.digest('hex')

    if (meta.upstream_sha256 === sha256) {
      console.log(file + " is up to date.")
    } else {
      console.log(file + " is outdated.")
      update.push({
        upsteam: upstream,
        local: localName
      })
    }
  }
  return update
}

async function mainUpdate(forceUpdate = false, ignorePrompt = false) {
  const result = await checkUpdates(forceUpdate)
  if (result.length === 0) {
    console.error("No document need update.")
    return
  }
  console.log("Following need update:\n" + result.map(u => `mirrorz/${u.upsteam} => ${u.local}`).join('\n'))
  let answer = 'y'
  if (!ignorePrompt) {
    const readline = require('node:readline/promises').createInterface({
      input: process.stdin,
      output: process.stdout
    })
    answer = await readline.question('Do you want to update the mirrorz? (y/n) ');
    readline.close()
  }

  if (answer === 'y') {
    for (const { upsteam, local } of result) {
      await mainGenerate(upsteam, local)
    }
  }
}

function main() {
  const arg = require('arg')
  const gArgs = process.argv.slice(2)
  if (gArgs[0] == 'generate') {
    const args = arg({
      '--local': String
    }, { argv: gArgs.slice(1) })
    const upstream = args._.shift()

    if (!upstream) {
      console.error("Usage: yarn gen-mirrorz <upstream> [--local <local>]")
      return
    }
    mainGenerate(upstream, args['--local'] || upstream)
  }
  else if (gArgs[0] == 'update') {
    const args = arg({
      '-f': Boolean,
      '-a': Boolean,
    }, { argv: gArgs.slice(1) })

    mainUpdate(args['-a'], args['-f'])
  }
  else {
    console.error("Usage: node ./scripts/mirrorz.js <generate|update>")
    console.error("  generate <upstream> [--local <local>]")
    console.error("  update [-f] [-a]")
  }
}

module.exports = { transformContent, transformJSX };
if (require.main === module) main()
