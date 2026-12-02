<script setup lang="ts">
// Markdown as the hub writes it (harness, intents, the assistant's answers): headings, lists,
// tables, code blocks, quotes, rules, **bold**, *italic*, `code` and links. Rendered as elements,
// never as raw HTML, so a text in the hub cannot inject markup.
const props = defineProps<{ text?: string; size?: 'sm' | 'xs' }>();

type Inline = { t?: string; b?: string; i?: string; c?: string; href?: string; label?: string };
type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'item'; text: string; marker?: string; depth: number }
  | { kind: 'text' | 'quote'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'rule' }
  | { kind: 'table'; head: string[]; rows: string[][]; align: ('left' | 'center' | 'right')[] };

const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isTableSep = (l?: string) => !!l && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');

const blocks = computed<Block[]>(() => {
  const out: Block[] = [];
  const lines = String(props.text ?? '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*```/.test(l)) {
      const body: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) body.push(lines[i]!);
      out.push({ kind: 'code', text: body.join('\n') });
    } else if (l.includes('|') && isTableSep(lines[i + 1])) {
      const head = cells(l);
      const align = cells(lines[i + 1]!).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left') as 'left');
      const rows: string[][] = [];
      i += 1;
      while (i + 1 < lines.length && lines[i + 1]!.includes('|') && lines[i + 1]!.trim()) rows.push(cells(lines[++i]!));
      out.push({ kind: 'table', head, rows, align });
    } else if (/^#{1,6}\s/.test(l)) out.push({ kind: 'heading', level: /^#+/.exec(l)![0].length, text: l.replace(/^#{1,6}\s+/, '') });
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) out.push({ kind: 'rule' });
    else if (/^\s*>/.test(l)) out.push({ kind: 'quote', text: l.replace(/^\s*>\s?/, '') });
    else if (/^\s*(\d+[.)]|[-*•+])\s+/.test(l)) {
      out.push({ kind: 'item', text: l.replace(/^\s*(\d+[.)]|[-*•+])\s+/, '').replace(/^\[( |x)\]\s+/i, (m) => (/x/i.test(m) ? '☑ ' : '☐ ')), marker: /^\s*(\d+)[.)]/.exec(l)?.[1], depth: Math.min(3, Math.floor((/^\s*/.exec(l)![0].length) / 2)) });
    } else if (l.trim()) out.push({ kind: 'text', text: l });
  }
  return out;
});

const safeHref = (u: string) => (/^(https?:\/\/|\/|#|mailto:)/i.test(u.trim()) ? u.trim() : undefined);
function inline(s: string): Inline[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|(?<![*\w])\*[^*\s][^*]*\*(?![*\w])|(?<!\w)_[^_\s][^_]*_(?!\w))/).filter(Boolean).map((t) => {
    if (t.startsWith('**') && t.endsWith('**')) return { b: t.slice(2, -2) };
    if (t.startsWith('`') && t.endsWith('`')) return { c: t.slice(1, -1) };
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t);
    if (link) return safeHref(link[2]!) ? { label: link[1], href: safeHref(link[2]!) } : { t: link[1] };
    if (/^[*_].+[*_]$/.test(t) && t.length > 2) return { i: t.slice(1, -1) };
    return { t };
  });
}
const headingClass = (level: number) => (level <= 1 ? 'pt-2 text-base font-semibold text-highlighted' : level === 2 ? 'pt-2 font-semibold text-highlighted' : 'pt-1 font-medium text-highlighted');
</script>

<template>
  <div :class="['space-y-2 leading-relaxed text-default', size === 'xs' ? 'text-xs' : 'text-sm']">
    <template v-for="(b, n) in blocks" :key="n">
      <pre v-if="b.kind === 'code'" class="overflow-x-auto rounded-md bg-elevated p-3 font-mono text-xs">{{ b.text }}</pre>
      <hr v-else-if="b.kind === 'rule'" class="border-default">
      <div v-else-if="b.kind === 'table'" class="overflow-x-auto rounded-md border border-default">
        <table class="w-full border-collapse text-left text-xs">
          <thead class="bg-elevated/60">
            <tr><th v-for="(h, k) in b.head" :key="k" class="px-2.5 py-1.5 font-medium text-highlighted" :style="{ textAlign: b.align[k] ?? 'left' }"><MarkdownInline :parts="inline(h)" /></th></tr>
          </thead>
          <tbody>
            <tr v-for="(r, k) in b.rows" :key="k" class="border-t border-default align-top">
              <td v-for="(c, j) in b.head.map((_, j) => r[j] ?? '')" :key="j" class="px-2.5 py-1.5" :style="{ textAlign: b.align[j] ?? 'left' }"><MarkdownInline :parts="inline(c)" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else-if="b.kind === 'heading'" :class="headingClass(b.level)"><MarkdownInline :parts="inline(b.text)" /></p>
      <div v-else-if="b.kind === 'item'" class="flex gap-2" :style="{ paddingLeft: `${b.depth * 1.25}rem` }">
        <span class="num w-5 shrink-0 text-right text-dimmed">{{ b.marker ? `${b.marker}.` : '•' }}</span>
        <span class="min-w-0 break-words"><MarkdownInline :parts="inline(b.text)" /></span>
      </div>
      <blockquote v-else-if="b.kind === 'quote'" class="border-l-2 border-default pl-3 text-muted"><MarkdownInline :parts="inline(b.text)" /></blockquote>
      <p v-else class="break-words"><MarkdownInline :parts="inline(b.text)" /></p>
    </template>
  </div>
</template>
