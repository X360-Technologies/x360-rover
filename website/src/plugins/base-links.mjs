import { withBase } from "../site.mjs";

function rewrite(node) {
  if (!node || typeof node !== "object") return;
  if (node.type === "element" && node.properties) {
    for (const attr of ["href", "src"]) {
      const value = node.properties[attr];
      if (typeof value === "string") node.properties[attr] = withBase(value);
    }
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) rewrite(child);
  }
}

export default function baseLinks() {
  return (tree) => rewrite(tree);
}
