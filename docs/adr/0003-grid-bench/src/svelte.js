import { mount, flushSync } from 'svelte';
import Grid from './Grid.svelte';
import { settle } from './data.js';
let g;
window.bench = {
  mount() { const t = performance.now(); g = mount(Grid, { target: document.getElementById('app') }); flushSync(); settle(); return performance.now() - t; },
  edit(n) { const t = performance.now(); g.edit(n % 300, 'proj', `v${n}`); flushSync(); settle(); return performance.now() - t; },
  paste(n) { const t = performance.now(); g.paste(n + 1); flushSync(); settle(); return performance.now() - t; },
};
