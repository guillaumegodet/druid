// Mermaid blocks of docs/ (rendered natively by GitHub) are drawn in the browser on the site: the ```mermaid code block
// becomes a <pre class="mermaid"> that components/Footer.astro renders with the mermaid package, in the light or dark
// theme of the page. Done before Expressive Code, which would otherwise show the diagram source as code. Rendering at
// build time would need a headless Chromium, too heavy for the machines that build the site.
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const visit = (node, fn) => {
  if (node.children) node.children.forEach((child, i) => { fn(child, i, node); visit(child, fn); });
};

export function remarkMermaid() {
  return (tree) => {
    visit(tree, (node, index, parent) => {
      if (node.type !== 'code' || node.lang !== 'mermaid') return;
      const source = escape(node.value);
      parent.children[index] = {
        type: 'html',
        value: `<pre class="mermaid not-content" data-diagram="${source}">${source}</pre>`,
      };
    });
  };
}
