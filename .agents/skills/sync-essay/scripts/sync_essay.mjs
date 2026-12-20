import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const SOURCE_REL = 'drafts/essay_오탈자수정_261215.md';
const TARGET_MD1_REL = 'drafts/essay_마크다운 변환_261215.md';
const TARGET_MD2_REL = 'drafts/essay_마크다운_줄바꿈추가_261215.md';
const TARGET_HTML_REL = 'index.html';
const BOARD_SRC_REL = '게시판/표제글.md';
const BOARD_HTML_REL = '게시판/표제글.html';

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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildBoardIntroHtml(mdLines, existingHtmlRaw) {
  const styleMatch = existingHtmlRaw.match(/<style>[\s\S]*?<\/style>/i);
  const styleBlock = styleMatch ? styleMatch[0] : '';

  const blocks = [];
  let current = [];
  for (const line of mdLines) {
    if (!line.trim()) {
      if (current.length) {
        blocks.push(current);
        current = [];
      }
    } else {
      current.push(line.trim());
    }
  }
  if (current.length) blocks.push(current);

  const items = [];
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i];
    if (lines.length === 1 && /^##\s+/.test(lines[0])) {
      items.push({ type: 'title', text: lines[0].replace(/^##\s+/, '').trim() });
    } else if (lines.every((l) => /^(P\.S\.|PS\.)\s*/.test(l))) {
      items.push({
        type: 'ps',
        entries: lines.map((l) => {
          const m = l.match(/^(P\.S\.|PS\.)(?:\s*(#\d+))?\s*([\s\S]*)$/);
          return { tag: m[2] ? `${m[1]} ${m[2]}` : m[1], text: m[3].trim() };
        }),
      });
    } else if (lines.length === 1 && /^\[[^\]]+\]\([^)]+\)$/.test(lines[0])) {
      const m = lines[0].match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const rawUrl = m[2].trim();
      const href = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      items.push({ type: 'cta', label: m[1].trim(), href });
    } else if (lines.length > 1) {
      items.push({ type: 'qbox', lines });
    } else {
      items.push({ type: 'p', text: lines[0] });
    }
  }

  let lastPIdx = -1;
  items.forEach((it, idx) => {
    if (it.type === 'p') lastPIdx = idx;
  });

  const bodyFont = "'SCoreDream', 'Pretendard', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
  const serifFont = "'Gowun Batang', 'Noto Serif KR', 'AppleMyungjo', 'Batang', Georgia, serif";
  const parts = [];

  items.forEach((it, idx) => {
    if (it.type === 'title') {
      parts.push(
        `  <h2 class="ai-essay-title" style="box-sizing:border-box; margin:0 0 28px; padding:0 0 22px; border:none; border-bottom:1px solid #D8D4CB; background:transparent; color:#141413; font-family:${serifFont}; font-size:31px; font-weight:700; line-height:1.3; letter-spacing:-0.03em; word-break:keep-all; overflow-wrap:break-word;">${escapeHtml(it.text)}</h2>`
      );
    } else if (it.type === 'p') {
      const marginBottom = idx === lastPIdx ? '0' : '20px';
      parts.push(
        `  <p class="ai-essay-p" style="box-sizing:border-box; margin:0 0 ${marginBottom}; padding:0; color:#242422; font-family:${bodyFont}; font-size:15.5px; font-weight:400; line-height:1.88; letter-spacing:-0.01em; text-indent:0.5em;">${escapeHtml(it.text)}</p>`
      );
    } else if (it.type === 'qbox') {
      const qHtml = it.lines.map((line, qIdx) => {
        const isLast = qIdx === it.lines.length - 1;
        const borderBottom = isLast ? 'border-bottom:none;' : 'border-bottom:1px solid #E1DDD3;';
        return [
          `    <div class="ai-essay-qitem" style="box-sizing:border-box; display:flex; align-items:baseline; gap:14px; margin:0; padding:12px 0; ${borderBottom} color:#1A1A18; font-family:${serifFont}; font-size:15.5px; font-weight:600; line-height:1.5; letter-spacing:-0.015em;">`,
          `      <span class="ai-essay-qnum" style="box-sizing:border-box; flex:0 0 10px; color:#1F3B33; font-family:'SCoreDream', sans-serif; font-style:normal; font-size:16px; font-weight:700; text-align:center;">·</span>`,
          `      <span style="box-sizing:border-box; color:#1A1A18;">${escapeHtml(line)}</span>`,
          `    </div>`,
        ].join('\n');
      });
      parts.push(
        [
          '  <div class="ai-essay-qbox" style="box-sizing:border-box; margin:28px 0 28px; padding:6px 20px; background-color:#F2EFE8; border:none; border-top:2px solid #1F3B33; border-bottom:1px solid #D8D4CB; border-radius:0;">',
          ...qHtml,
          '  </div>',
        ].join('\n')
      );
    } else if (it.type === 'ps') {
      const psLines = it.entries.map((entry, pIdx) => {
        const mb = pIdx === it.entries.length - 1 ? '0' : '10px';
        return `    <p style="box-sizing:border-box; margin:0 0 ${mb}; padding:0; color:#55534D; font-family:${bodyFont}; font-size:13.8px; line-height:1.78;"><span class="ai-essay-ps-tag" style="box-sizing:border-box; display:inline-block; margin-right:6px; color:#1F3B33; font-family:Georgia, 'Times New Roman', serif; font-style:italic; font-size:14.5px; font-weight:700;">${escapeHtml(entry.tag)}</span>${escapeHtml(entry.text)}</p>`;
      });
      parts.push(
        [
          `  <div class="ai-essay-ps" style="box-sizing:border-box; margin:30px 0 0; padding:18px 0 0; background:transparent; border:none; border-top:1px solid #1D1D1B; color:#55534D; font-family:${bodyFont}; font-size:13.8px; line-height:1.78;">`,
          ...psLines,
          '  </div>',
        ].join('\n')
      );
    } else if (it.type === 'cta') {
      parts.push(
        [
          '  <div class="ai-essay-cta-wrap" style="box-sizing:border-box; margin:28px 0 0; padding:0; text-align:center;">',
          `    <a class="ai-essay-cta" href="${escapeHtml(it.href)}" target="_blank" rel="noopener noreferrer" style="box-sizing:border-box; display:inline-block; padding:13px 30px; background-color:#1F3B33; border:1px solid #1F3B33; border-radius:0; color:#FAF9F6; font-family:${serifFont}; font-size:15px; font-weight:700; line-height:1.2; letter-spacing:0.04em; text-decoration:none;">${escapeHtml(it.label)} &nbsp;&rarr;</a>`,
          '  </div>',
        ].join('\n')
      );
    }
  });

  const containerStyle =
    `box-sizing:border-box; width:100%; max-width:680px; margin:28px auto; padding:40px 36px 34px; background-color:#FAF9F6; border:none; border-top:3px solid #1F3B33; border-bottom:1px solid #D8D4CB; border-radius:0; box-shadow:none; color:#1D1D1B; font-family:${bodyFont}; font-size:15.5px; line-height:1.88; letter-spacing:-0.01em; text-align:left; word-break:keep-all; overflow-wrap:break-word;`;
  const body = `<div class="ai-essay-intro" style="${containerStyle}">\n\n${parts.join('\n\n')}\n\n</div>`;
  const newline = existingHtmlRaw.includes('\r\n') ? '\r\n' : '\n';
  const result = (styleBlock ? `${styleBlock}\n\n${body}\n` : `${body}\n`).replace(/\r?\n/g, newline);
  return { result, changed: result !== existingHtmlRaw };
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

  let boardChanged = false;
  let boardFullPath = null;
  let newBoardHtml = null;
  const boardSrcFull = path.join(ROOT, BOARD_SRC_REL);
  const boardHtmlFull = path.join(ROOT, BOARD_HTML_REL);
  if (fs.existsSync(boardSrcFull) && fs.existsSync(boardHtmlFull)) {
    const boardSrc = readUtf8(BOARD_SRC_REL);
    const boardHtml = readUtf8(BOARD_HTML_REL);
    const built = buildBoardIntroHtml(boardSrc.lines, boardHtml.raw);
    boardChanged = built.changed;
    boardFullPath = boardHtml.full;
    newBoardHtml = built.result;
  }

  if (!md1Changed && !md2Changed && !htmlChanged && !boardChanged) {
    console.log('ALREADY_IN_SYNC: 모든 대상 파일이 이미 최신 상태입니다.');
    return;
  }

  console.log(
    `SYNC_PLAN: md1=${md1Changed ? res1.changed + ' ops' : 'unchanged'}, md2=${
      md2Changed ? res2.changed + ' ops' : 'unchanged'
    }, index.html=${htmlChanged ? 'updated' : 'unchanged'}, board=${boardChanged ? 'updated' : 'unchanged'}`
  );

  if (dryRun) {
    console.log('DRY_RUN: no files written.');
    return;
  }

  if (md1Changed) writeLines(md1.full, res1.finalLines, md1.newline, md1.hasTrailingNewline);
  if (md2Changed) writeLines(md2.full, res2.finalLines, md2.newline, md2.hasTrailingNewline);
  if (htmlChanged) fs.writeFileSync(html.full, newHtml, 'utf8');
  if (boardChanged) fs.writeFileSync(boardFullPath, newBoardHtml, 'utf8');

  console.log(`SYNCED: ${TARGET_MD1_REL}, ${TARGET_MD2_REL}, ${TARGET_HTML_REL}, ${BOARD_HTML_REL}`);
}

main();
