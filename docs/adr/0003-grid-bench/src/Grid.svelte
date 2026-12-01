<script>
  import { COLS, makeRows } from './data.js';
  let rows = $state(makeRows(0));
  export function edit(i, c, v) { rows[i][c] = v; }
  export function paste(seed) { rows = makeRows(seed); }
</script>
<table>
  <thead><tr>{#each COLS as c (c)}<th>{c}</th>{/each}</tr></thead>
  <tbody>
    {#each rows as row, i (i)}
      <tr>{#each COLS as c (c)}<td><input bind:value={row[c]} /></td>{/each}</tr>
    {/each}
  </tbody>
</table>
