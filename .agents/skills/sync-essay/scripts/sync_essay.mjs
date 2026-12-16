import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const SOURCE_REL = 'drafts/essay_오탈자수정_261215.md';
const TARGET_MD1_REL = 'drafts/essay_마크다운 변환_261215.md';
const TARGET_MD2_REL = 'drafts/essay_마크다운_줄바꿈추가_261215.md';
const TARGET_HTML_REL = 'index.html';

function parseArgs(argv) {
  return { dryRun: argv.includes('--dry-run') };
}

function readUtf8(relPath) {
  const full = path.join(ROOT, relPath);
  const raw = fs.readFileSync(full, 'utf8');
  const newline = raw.includes('\r\n') ? '\r\n' : '\n';
  const hasTrailingNewline = raw.endsWith('\n');
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (hasTrailingNewline && lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return { full, raw, newline, hasTrailingNewline, lines };
}

function writeLines(fullPath, lines, newline, hasTrailingNewline) {
  const text = lines.join(newline) + (hasTrailingNewline ? newline : '');
  fs.writeFileSync(fullPath, text, 'utf8');
}

function diffArrays(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const rawOps = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      rawOps.push({ type: 'equal', oldIdx: i, newIdx: j });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rawOps.push({ type: 'delete', oldIdx: i });
      i++;
    } else {
      rawOps.push({ type: 'insert', newIdx: j });
      j++;
    }
  }
  while (i < m) {
    rawOps.push({ type: 'delete', oldIdx: i++ });
  }
  while (j < n) {
    rawOps.push({ type: 'insert', newIdx: j++ });
  }

  const ops = [];
  let k = 0;
  while (k < rawOps.length) {
    if (rawOps[k].type === 'equal') {
      ops.push(rawOps[k]);
      k++;
      continue;
    }
    const dels = [];
    const ins = [];
    while (k < rawOps.length && rawOps[k].type !== 'equal') {
      if (rawOps[k].type === 'delete') dels.push(rawOps[k]);
      else ins.push(rawOps[k]);
      k++;
    }
    const pairCount = Math.min(dels.length, ins.length);
    for (let p = 0; p < pairCount; p++) {
      ops.push({ type: 'replace', oldIdx: dels[p].oldIdx, newIdx: ins[p].newIdx });
    }
    for (let p = pairCount; p < dels.length; p++) ops.push(dels[p]);
    for (let p = pairCount; p < ins.length; p++) ops.push(ins[p]);
  }
  return ops;
}

function parseTargetLine(line, isMd2) {
  let prefix = '';
  let body = line;
  const m = body.match(/^(#{1,6}\s+|>\s+)/);
  if (m) {
    prefix = m[1];
    body = body.slice(prefix.length);
  }
  if (isMd2 && !prefix && body.endsWith('\\')) {
    body = body.slice(0, -1);
  }
  const trimmedBody = body.trimEnd();
  const bracketMatch = isMd2 ? trimmedBody.match(/^\[(.+)\]$/) : null;
  const comparable = bracketMatch
    ? `<${bracketMatch[1].trim()}>`
    : trimmedBody.replace(/^<\s*(.+?)\s*>$/, '<$1>');
  return { prefix, body, isBracket: Boolean(bracketMatch), comparable };
}

function sourceComparable(line) {
  return line.trimEnd().replace(/^<\s*(.+?)\s*>$/, '<$1>');
}

function formatNewLine(plainLine, isMd2) {
  const trimmed = plainLine.trim();
  if (!trimmed) return '';
  if (/^[1-9]\d*\.\s+/.test(trimmed)) {
    return (isMd2 ? '## ' : '# ') + trimmed;
  }
  if (/^["'].+\s-\s+.+["']$/.test(trimmed)) {
    return '> ' + trimmed;
  }
  if (isMd2) {
    const imgMatch = trimmed.match(/^<\s*(.+?)\s*>$/);
    if (imgMatch) return `[${imgMatch[1]}]`;
  }
  return plainLine;
}

function isSpecialLine(line) {
  const t = line.trim();
  return (
    t === '' ||
    /^#{1,6}\s+/.test(t) ||
    /^>\s+/.test(t) ||
    /^\[.*\]$/.test(t) ||
    /^\[[^\]]+\]\(https?:\/\/[^)]+\)$/.test(t) ||
    /^!\[[^\]]*\]\([^)]+\)$/.test(t) ||
    /^<\s*.+?\s*>$/.test(t)
  );
}

function normalizeMd2LineBreaks(lines) {
  const out = lines.map((l) => {
    if (isSpecialLine(l)) return l.trimEnd();
    return l.replace(/\\\s*$/, '').trimEnd();
  });
  for (let i = 0; i < out.length - 1; i++) {
    if (!isSpecialLine(out[i]) && !isSpecialLine(out[i + 1])) {
      out[i] = out[i] + '\\';
    }
  }
  return out;
}

function syncTarget(sourceLines, targetLines, isMd2) {
  const srcComp = sourceLines.map(sourceComparable);
  const tgtParsed = targetLines.map((l) => parseTargetLine(l, isMd2));
  const tgtComp = tgtParsed.map((p) => p.comparable);

  const ops = diffArrays(tgtComp, srcComp);
  const out = [];
  let changed = 0;

  for (const op of ops) {
    if (op.type === 'equal') {
      out.push(targetLines[op.oldIdx]);
    } else if (op.type === 'replace') {
      const meta = tgtParsed[op.oldIdx];
      const newSrc = sourceLines[op.newIdx];
      const imgMatch = newSrc.trim().match(/^<\s*(.+?)\s*>$/);
      if (meta.isBracket && imgMatch) {
        out.push(`[${imgMatch[1]}]`);
      } else {
        // Keep target's quote spacing convention if source uses '.-' vs '. -'
        let nextBody = newSrc;
        if (meta.prefix === '> ' && meta.body.includes('. - ') && nextBody.includes('.- ')) {
          nextBody = nextBody.replace('.- ', '. - ');
        }
        if (meta.prefix === '> ' && nextBody === meta.body.trimEnd()) {
          out.push(targetLines[op.oldIdx]);
          continue;
        }
        out.push(meta.prefix + nextBody);
      }
      changed++;
    } else if (op.type === 'delete') {
      changed++;
    } else if (op.type === 'insert') {
      out.push(formatNewLine(sourceLines[op.newIdx], isMd2));
      changed++;
    }
  }

  const finalLines = isMd2 ? normalizeMd2LineBreaks(out) : out;
  return { finalLines, changed };
}

function updateIndexHtml(htmlText, md2TextNormalized) {
  const match = htmlText.match(/(const\s+EMBEDDED_MARKDOWN\s*=\s*)("[\s\S]*?")(\s*;)/);
  if (!match) {
    throw new Error('Could not locate EMBEDDED_MARKDOWN in index.html');
  }
  const jsonStr = JSON.stringify(md2TextNormalized).replace(/<\//g, '\\u003c/');
  if (JSON.parse(jsonStr) !== md2TextNormalized) {
    throw new Error('JSON round-trip verification failed for EMBEDDED_MARKDOWN');
  }
  if (match[2] === jsonStr) {
    return { updated: htmlText, htmlChanged: false };
  }
  const idx = htmlText.indexOf(match[0]);
  return {
    updated:
      htmlText.slice(0, idx) + match[1] + jsonStr + match[3] + htmlText.slice(idx + match[0].length),
    htmlChanged: true,
  };
}

function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));
  const src = readUtf8(SOURCE_REL);
  const md1 = readUtf8(TARGET_MD1_REL);
  const md2 = readUtf8(TARGET_MD2_REL);
  const html = readUtf8(TARGET_HTML_REL);

  const res1 = syncTarget(src.lines, md1.lines, false);
  const res2 = syncTarget(src.lines, md2.lines, true);
  const md2Normalized = res2.finalLines.join('\n');
  const { updated: newHtml, htmlChanged } = updateIndexHtml(html.raw, md2Normalized);

  const md1Changed = res1.finalLines.join('\n') !== md1.lines.join('\n');
  const md2Changed = res2.finalLines.join('\n') !== md2.lines.join('\n');

  if (!md1Changed && !md2Changed && !htmlChanged) {
    console.log('ALREADY_IN_SYNC: 모든 대상 파일이 이미 최신 상태입니다.');
    return;
  }

  console.log(
    `SYNC_PLAN: md1=${md1Changed ? res1.changed + ' ops' : 'unchanged'}, md2=${
      md2Changed ? res2.changed + ' ops' : 'unchanged'
    }, index.html=${htmlChanged ? 'updated' : 'unchanged'}`
  );

  if (dryRun) {
    console.log('DRY_RUN: no files written.');
    return;
  }

  if (md1Changed) writeLines(md1.full, res1.finalLines, md1.newline, md1.hasTrailingNewline);
  if (md2Changed) writeLines(md2.full, res2.finalLines, md2.newline, md2.hasTrailingNewline);
  if (htmlChanged) fs.writeFileSync(html.full, newHtml, 'utf8');

  console.log(`SYNCED: ${TARGET_MD1_REL}, ${TARGET_MD2_REL}, ${TARGET_HTML_REL}`);
}

main();
