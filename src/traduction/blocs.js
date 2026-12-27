// Découpe le HTML d'un article en petits morceaux à traduire (un paragraphe, un
// titre, une puce…) : la traduction s'affiche au fur et à mesure, et les images,
// tableaux et listes restent à leur place. Fonction pure, testée par `npm test`.
const BLOCKS = 'p,div,section,article,header,footer,aside,main,h1,h2,h3,h4,h5,h6,ul,ol,li,dl,dt,dd,'
  + 'blockquote,figure,figcaption,table,caption,thead,tbody,tfoot,tr,td,th,details,summary,address,hr';
// Jamais traduits
const OPAQUE = 'img,picture,video,audio,svg,math,pre,code,canvas';
const hasLetters = (s) => /\p{L}{2}/u.test(s);

// Renvoie la liste des éléments dont le contenu est à traduire. Un bout de texte
// posé à côté d'un bloc est d'abord emballé dans un <span>.
export function translatableBlocks(root) {
  const out = [];
  const doc = root.ownerDocument;
  const visit = (el) => {
    if (el.matches(OPAQUE) || !hasLetters(el.textContent)) return;
    // « code » au milieu d'une phrase ne la coupe pas
    if (!el.querySelector(`${BLOCKS},${OPAQUE.replace(',code', '')}`)) { out.push(el); return; }
    let group = [];
    const flush = () => {
      if (hasLetters(group.map((n) => n.textContent).join(''))) {
        const span = doc.createElement('span');
        group[0].before(span);
        span.append(...group);
        out.push(span);
      }
      group = [];
    };
    for (const node of [...el.childNodes]) {
      const splits = node.nodeType === 1
        && (node.matches(`${BLOCKS},${OPAQUE}`) || node.querySelector(`${BLOCKS},${OPAQUE}`));
      if (splits) { flush(); visit(node); } else group.push(node);
    }
    flush();
  };
  visit(root);
  return out;
}
