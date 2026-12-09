// Makes the links of docs/ work on the site as they do on GitHub:
// - a relative link to another page of docs/ (`architecture.md`, `../docs/glossaire.md#statut`) becomes the URL of
//   that page on the site;
// - a relative link to any other file of the repository (`../CONTRIBUTING.md`) becomes its GitHub URL at the commit
//   of the build;
// - a repository path written as inline code (`lib/db/core.ts`, `server.cjs:42`, `lib/directory/`) becomes a link to
//   it on GitHub, when git tracks it — so a page never links to a file that does not exist.
// A relative link to something git does not track fails the build: it would be broken on GitHub too. A path in inline
// code that git does not track only gets a warning (generated files such as `server-api.cjs` are quoted on purpose).
import path from 'node:path';
import { DOCS_DIR, REPO_ROOT, githubUrl, pageUrl, slugOf, trackedPaths } from '../lib/repo.mjs';

const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;
const CODE_PATH = /^([A-Za-z0-9_.\-[\]/]+?)(?::(\d+))?$/;

const visit = (node, fn, parent = null) => {
  fn(node, parent);
  if (node.children) for (const child of [...node.children]) visit(child, fn, node);
};

export function remarkRepoLinks() {
  return (tree, file) => {
    const source = file.path || file.history?.[0];
    const dir = source ? path.dirname(source) : DOCS_DIR;
    const where = source ? path.relative(REPO_ROOT, source) : 'docs/';
    const broken = [];
    const untracked = [];

    visit(tree, (node, parent) => {
      if (node.type === 'link' && !EXTERNAL.test(node.url) && !node.url.startsWith('#') && !node.url.startsWith('/')) {
        const [target, hash = ''] = node.url.split('#');
        const abs = path.resolve(dir, decodeURI(target));
        const inDocs = path.relative(DOCS_DIR, abs);
        if (!inDocs.startsWith('..') && /\.md$/i.test(inDocs)) {
          node.url = pageUrl(slugOf(inDocs), hash);
          return;
        }
        const url = githubUrl(path.relative(REPO_ROOT, abs).split(path.sep).join('/'));
        if (url) node.url = url + (hash ? `#${hash}` : '');
        else if (trackedPaths().files.size) broken.push(node.url);
        return;
      }
      if (node.type === 'inlineCode' && parent?.type !== 'link') {
        const m = CODE_PATH.exec(node.value);
        if (!m || (!m[1].includes('/') && !m[1].includes('.'))) return;
        const url = githubUrl(m[1], m[2]);
        if (!url) {
          if (m[1].includes('/') && /\.[a-z]+$|\/$/i.test(m[1]) && trackedPaths().files.size) untracked.push(node.value);
          return;
        }
        const index = parent.children.indexOf(node);
        parent.children[index] = { type: 'link', url, children: [node] };
      }
    });

    if (untracked.length) console.warn(`[docs] ${where}: path(s) in code not tracked by git, left without a link: ${untracked.join(', ')}`);
    if (broken.length) {
      throw new Error(`${where}: relative link(s) to a file git does not track: ${broken.join(', ')}`);
    }
  };
}
