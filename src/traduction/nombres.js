// Le traducteur écrit parfois « 1,204 adults » (mille deux cent quatre) sous la
// forme « 1.204 adultes », ce qui se lit mal en français. On remet « 1 204 ».
export function fixThousands(source, translated) {
  let out = translated;
  for (const n of new Set(String(source).match(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g) || [])) {
    const groups = n.split(',');
    const wrong = new RegExp(`(?<![\\d.,])${groups.join('[.,]')}(?!\\d)`, 'g');
    out = out.replace(wrong, groups.join('\u00a0'));
  }
  return out;
}
