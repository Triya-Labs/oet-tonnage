// The help text format (see ./strings.en.ts): paragraphs separated by a blank line; a paragraph whose lines all
// start with "- " is a bullet list.
export type HelpBlock = { kind: 'text'; text: string } | { kind: 'list'; items: string[] };

export function parseHelpText(source: string): HelpBlock[] {
  return source
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p !== '')
    .map((p): HelpBlock => {
      const lines = p.split('\n');
      return lines.every((l) => l.startsWith('- '))
        ? { kind: 'list', items: lines.map((l) => l.slice(2)) }
        : { kind: 'text', text: lines.join(' ') };
    });
}
