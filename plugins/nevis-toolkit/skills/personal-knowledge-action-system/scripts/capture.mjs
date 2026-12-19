#!/usr/bin/env node
// 捕获脚本：把一条消息写成一条条目文件。
// 只写入和关联，不做任何判断，不转写，不归类，不回执。
// 命令行可独立运行；平台接线（事件触发、智能体调用、手动导入）只是把消息送进来的方式。
//
// 用法：
//   node capture.mjs --root <数据根> --text '内容' [--created ISO] [--source <通道>] [--form text|card|image|voice]
//                    [--asset 路径]... [--ref 出处] [--print]
//   node capture.mjs --root <数据根> --stdin [--only-session <id>] [--print]
//   node capture.mjs --help
//
// 数据根必须显式给出（--root 或环境变量 CAPTURE_ROOT）；数据根不存在时报错退出，不自动创建。
//
// 入站协议（--stdin 的 JSON 字段）：
//   text     消息原文
//   created  原始发送时间，ISO 8601，缺省为当前时间
//   source   来源通道，缺省取环境变量 CAPTURE_SOURCE，再缺省 unknown
//   form     text | card | image | voice，缺省 text
//   assets   附件原文件路径数组
//   ref      外部来源
//   session  会话标识，可选；配合 --only-session 只捕获指定会话
//   兼容别名：prompt 当 text 用，session_id 当 session 用，attachments 里带 file_path 的条目当 assets 用。
//             它们是平台字段，不是协议的一部分。命令行显式参数优先于入站 JSON。
//
// 捕获强度：L1 平台事件触发（模型不可用也入库）、L2 智能体调用（模型不可用会丢消息）、
// L3 手动或导入（永远可用）。三种触发方式写入的条目完全相同。
//
// 默认不向 stdout 输出任何内容；需要回显时加 --print。

import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

const ADJACENT_SECONDS = 60;
const PREFIXES = [
  { word: '随记', kind: 'note' },
  { word: '行动', kind: 'action' },
  { word: '知识', kind: 'knowledge' }
];
const USAGE = [
  'capture.mjs — 把一条消息写成一条条目文件',
  '',
  '  --text <内容>        消息原文',
  '  --created <ISO>      原始发送时间，缺省为当前时间',
  '  --source <通道>      缺省取 CAPTURE_SOURCE，再缺省 unknown',
  '  --form <形态>        text | card | image | voice，缺省 text',
  '  --asset <路径>       附件原文件，可重复',
  '  --ref <出处>         外部来源',
  '  --root <目录>        数据根目录，必填（或用环境变量 CAPTURE_ROOT）',
  '  --stdin              从 stdin 读入站 JSON（text/created/source/form/assets/ref/session）',
  '  --only-session <id>  只捕获该 session 的消息（配合入站 JSON 的 session 字段）',
  '  --print              把结果打印到 stdout',
  '  --help               显示本说明'
].join('\n');

function parseArgs(argv) {
  const out = { assets: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--text') out.text = argv[++i];
    else if (a === '--created') out.created = argv[++i];
    else if (a === '--source') out.source = argv[++i];
    else if (a === '--form') out.form = argv[++i];
    else if (a === '--ref') out.ref = argv[++i];
    else if (a === '--asset') out.assets.push(argv[++i]);
    else if (a === '--root') out.root = argv[++i];
    else if (a === '--only-session') out.onlySession = argv[++i];
    else if (a === '--stdin') out.stdin = true;
    else if (a === '--print') out.print = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error('未知参数: ' + a);
  }
  return out;
}

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

function offsetString(date) {
  const mins = -date.getTimezoneOffset();
  const sign = mins >= 0 ? '+' : '-';
  const abs = Math.abs(mins);
  return sign + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60);
}

function toIso(date) {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' +
    pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()) + offsetString(date);
}

function parseTime(value) {
  if (!value) return new Date();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error('无法解析时间: ' + value);
  return d;
}

function datePart(date) {
  return String(date.getFullYear()) + pad(date.getMonth() + 1) + pad(date.getDate());
}

function timePart(date) {
  return pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds());
}

function monthPart(date) {
  return String(date.getFullYear()) + '-' + pad(date.getMonth() + 1);
}

function makeId(date) {
  return 'e' + datePart(date) + '-' + timePart(date) + '-' + randomBytes(2).toString('hex');
}

function bodyHash(body) {
  return createHash('sha256').update(String(body).trim(), 'utf8').digest('hex').slice(0, 16);
}

function readEntry(file) {
  const raw = readFileSync(file, 'utf8');
  const lines = raw.split(/\r?\n/);
  if (lines[0].trim() !== '---') return null;
  const fm = {};
  let i = 1;
  for (; i < lines.length; i++) {
    if (lines[i].trim() === '---') break;
    const idx = lines[i].indexOf(':');
    if (idx > 0) fm[lines[i].slice(0, idx).trim()] = lines[i].slice(idx + 1).trim();
  }
  const body = lines.slice(i + 1).join('\n').trim();
  return { fm, body };
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else if (entry.name.endsWith('.md')) out.push(p);
  }
  return out;
}

// 去重与相邻关联都只扫描文件名日期前缀匹配的条目，避免全量读取。
function scanDirs(root, kind) {
  if (kind === 'inbox') return [join(root, 'inbox', 'pending'), join(root, 'inbox', 'processed'), join(root, 'inbox', 'discarded')];
  if (kind === 'note') return [join(root, 'notes')];
  if (kind === 'action') return [join(root, 'actions', 'open'), join(root, 'actions', 'done')];
  if (kind === 'knowledge') return [join(root, 'knowledge')];
  return [];
}

function candidateFiles(root, kind, date) {
  const prefix = 'e' + datePart(date) + '-';
  const files = [];
  for (const dir of scanDirs(root, kind)) {
    for (const f of walk(dir)) {
      if (basename(f).startsWith(prefix)) files.push(f);
    }
  }
  return files;
}

function findDuplicate(root, kind, date, createdIso, body) {
  const hash = bodyHash(body);
  for (const f of candidateFiles(root, kind, date)) {
    const entry = readEntry(f);
    if (!entry) continue;
    if (entry.fm.created === createdIso && bodyHash(entry.body) === hash) return f;
  }
  return null;
}

function findNeighbors(root, date) {
  const dayBefore = new Date(date.getTime() - 86400000);
  const dayAfter = new Date(date.getTime() + 86400000);
  const prefixes = ['e' + datePart(dayBefore) + '-', 'e' + datePart(date) + '-', 'e' + datePart(dayAfter) + '-'];
  let prev = null;
  let next = null;
  for (const f of walk(join(root, 'inbox', 'pending'))) {
    if (!prefixes.some((p) => basename(f).startsWith(p))) continue;
    const entry = readEntry(f);
    if (!entry || !entry.fm.created || !entry.fm.id) continue;
    const t = new Date(entry.fm.created);
    if (Number.isNaN(t.getTime())) continue;
    const delta = (t.getTime() - date.getTime()) / 1000;
    if (Math.abs(delta) > ADJACENT_SECONDS) continue;
    if (delta <= 0) {
      if (!prev || delta > prev.delta) prev = { id: entry.fm.id, delta };
    } else if (!next || delta < next.delta) {
      next = { id: entry.fm.id, delta };
    }
  }
  const ids = [];
  if (prev) ids.push(prev.id);
  if (next) ids.push(next.id);
  return ids;
}

function detectPrefix(text) {
  for (const p of PREFIXES) {
    for (const colon of ['：', ':']) {
      const head = p.word + colon;
      if (text.startsWith(head)) {
        const rest = text.slice(head.length).trim();
        if (rest) return { kind: p.kind, rest };
      }
    }
  }
  return null;
}

function targetDir(root, kind, date) {
  if (kind === 'inbox') return join(root, 'inbox', 'pending');
  if (kind === 'note') return join(root, 'notes', monthPart(date));
  if (kind === 'action') return join(root, 'actions', 'open', 'undated');
  if (kind === 'knowledge') return join(root, 'knowledge', monthPart(date));
  throw new Error('未知类别: ' + kind);
}

function copyAssets(root, id, date, assets) {
  const out = [];
  if (!assets.length) return out;
  const dir = join(root, 'assets', monthPart(date));
  mkdirSync(dir, { recursive: true });
  let n = 0;
  for (const a of assets) {
    const src = resolve(a);
    if (!existsSync(src)) throw new Error('附件不存在: ' + a);
    n += 1;
    const name = id + '-' + n + extname(src);
    copyFileSync(src, join(dir, name));
    out.push('assets/' + monthPart(date) + '/' + name);
  }
  return out;
}

function serialize(fields, body) {
  const lines = ['---'];
  for (const [k, v] of fields) {
    if (Array.isArray(v)) lines.push(k + ': [' + v.join(', ') + ']');
    else lines.push(k + ': ' + (v === undefined || v === null ? '' : v));
  }
  lines.push('---', '', body, '');
  return lines.join('\n');
}

function resolveBody(text, form) {
  const t = String(text || '').trim();
  if (t) return t;
  if (form === 'voice') return '（语音，未转写）';
  if (form === 'image') return '（图片，未识别）';
  return '';
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }

  let text = opts.text;
  let created = opts.created;
  let source = opts.source;
  let form = opts.form;
  let ref = opts.ref;
  let assets = opts.assets;

  if (opts.stdin) {
    // 管道可能带 UTF-8 BOM，JSON.parse 不接受，先去掉。
    const raw = readFileSync(0, 'utf8').replace(/^\uFEFF/, '');
    let data = {};
    try {
      data = JSON.parse(raw || '{}');
    } catch {
      data = { text: raw };
    }
    if (!text) text = data.text || data.prompt || '';
    if (!created) created = data.created;
    if (!source) source = data.source;
    if (!form) form = data.form;
    if (!ref) ref = data.ref;
    if (!assets.length && Array.isArray(data.assets)) assets = data.assets;
    if (!assets.length && Array.isArray(data.attachments)) {
      assets = data.attachments.map((a) => (a && a.file_path) || '').filter((p) => typeof p === 'string' && p);
    }
    if (!form && !text && Array.isArray(data.attachments) && data.attachments.some((a) => a && a.type === 'image')) form = 'image';

    // 只捕获指定会话：入站 JSON 带 session（平台字段 session_id 是它的兼容别名）。
    // 入口会话固定时用它过滤掉其他会话的消息。这是确定性规则，不是判断。
    const only = opts.onlySession || process.env.CAPTURE_ONLY_SESSION;
    const session = data.session !== undefined ? data.session : data.session_id;
    if (only && session !== only) return 0;
  }

  if (!form) form = 'text';
  if (!source) source = process.env.CAPTURE_SOURCE || 'unknown';

  const rootArg = opts.root || process.env.CAPTURE_ROOT;
  if (!rootArg) throw new Error('缺少数据根目录：用 --root <目录> 或环境变量 CAPTURE_ROOT 指定');
  const root = resolve(rootArg);
  if (!existsSync(root)) throw new Error('数据根不存在: ' + root);
  const rawText = String(text || '').trim();
  const prefix = detectPrefix(rawText);
  const kind = prefix ? prefix.kind : 'inbox';
  const body = prefix ? prefix.rest : resolveBody(rawText, form);
  if (!body) throw new Error('缺少内容：--text 为空');

  const date = parseTime(created);
  const createdIso = toIso(date);
  const ingestedIso = toIso(new Date());

  const dup = findDuplicate(root, kind, date, createdIso, body);
  if (dup) {
    if (opts.print) process.stdout.write('跳过重复: ' + basename(dup) + '\n');
    return 0;
  }

  const dir = targetDir(root, kind, date);
  mkdirSync(dir, { recursive: true });
  let id = makeId(date);
  while (existsSync(join(dir, id + '.md'))) id = makeId(date);

  const assetPaths = copyAssets(root, id, date, assets);
  const links = kind === 'inbox' ? findNeighbors(root, date) : [];

  const fields = [['id', id], ['kind', kind]];
  if (kind === 'inbox') fields.push(['status', 'pending']);
  if (kind === 'action') fields.push(['status', 'todo']);
  fields.push(['created', createdIso], ['ingested', ingestedIso], ['source', source]);
  if (ref) fields.push(['ref', ref]);
  if (kind === 'inbox') fields.push(['form', form]);
  if (assetPaths.length) fields.push(['asset', assetPaths]);
  fields.push(['area', ''], ['tags', []], ['links', links], ['from', []]);
  if (kind === 'action') fields.push(['due', ''], ['remind', ''], ['note', '']);

  const file = join(dir, id + '.md');
  writeFileSync(file, serialize(fields, body), 'utf8');
  if (opts.print) process.stdout.write(id + ' -> ' + file + '\n');
  return 0;
}

try {
  process.exitCode = main();
} catch (err) {
  process.stderr.write('capture 失败: ' + (err && err.message ? err.message : String(err)) + '\n');
  process.exitCode = 1;
}
