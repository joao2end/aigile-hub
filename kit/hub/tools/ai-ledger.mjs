#!/usr/bin/env node
// Builds the AI ledger (Registro de IA) from git commit trailers. The hub reads the commits from
// GitHub (lib/tools-repo.mjs); this script does the same on a local clone, for example in CI:
//   node ai-ledger.mjs [--since "7 days ago"] [--out ai-ledger.md] [--check]
// Trailers read from each commit message:
//   AI-Assisted: <tool>          marks a change made with AI
//   Accountable: <person>        the human who answers for it
//   Approved-by: <person>        the human who approved it (Reviewed-by is also accepted)
// --check exits with 1 when an AI change has no accountable person, no approver, or the same
// person in both roles, so it can run in CI as part of the Definition of Done.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const FIELD = '\x1f';
const RECORD = '\x1e';
export const GIT_FORMAT = ['%h', '%ad', '%an', '%s', '%(trailers:only,unfold)'].join(FIELD) + RECORD;

/** "Ana Lima <ana@x.com>" and "ana lima" are the same person. */
const person = (s) => s.replace(/<.*>/, '').trim().toLowerCase();

function trailersOf(text) {
  const trailers = {};
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z-]+):\s*(.+)$/.exec(line.trim());
    if (m) (trailers[m[1].toLowerCase()] ??= []).push(m[2].trim());
  }
  return trailers;
}

/** Parses `git log --format=GIT_FORMAT` output into commits with their trailers. */
export function parseLog(text) {
  return text.split(RECORD).map((r) => r.trim()).filter(Boolean).map((record) => {
    const [hash, date, author, subject, trailerText = ''] = record.split(FIELD);
    return { hash, date, author, subject, trailers: trailersOf(trailerText) };
  });
}

/** A commit read from an API: the trailers are the last paragraph of the full message. */
export function commitFromMessage({ hash, date, author, message }) {
  const paragraphs = message.trim().split(/\r?\n\s*\r?\n/);
  return { hash, date, author, subject: paragraphs[0].split('\n')[0], trailers: paragraphs.length > 1 ? trailersOf(paragraphs.at(-1)) : {} };
}

/** Keeps the AI-made commits and lists what breaks the accountability rule in each. */
export function buildLedger(commits) {
  return commits.filter((c) => c.trailers['ai-assisted']).map((c) => {
    const accountable = c.trailers.accountable ?? [];
    const approvers = [...(c.trailers['approved-by'] ?? []), ...(c.trailers['reviewed-by'] ?? [])];
    const problems = [];
    if (accountable.length === 0) problems.push('sem responsável');
    if (approvers.length === 0) problems.push('sem aprovação humana');
    else if (accountable.length && approvers.every((a) => accountable.some((o) => person(o) === person(a)))) {
      problems.push('responsável aprovou o próprio trabalho');
    }
    return { ...c, tool: c.trailers['ai-assisted'].join(', '), accountable, approvers, problems };
  });
}

export function renderLedger(entries, total, since) {
  const cell = (s) => String(s).replaceAll('|', '\\|');
  const bad = entries.filter((e) => e.problems.length);
  const lines = [
    '# Registro de IA',
    '',
    `Período: desde ${since}. Mudanças no período: ${total}. Feitas com IA: ${entries.length}. Com pendência: ${bad.length}.`,
    '',
    '| Data | Commit | O que foi feito | Ferramenta | Responsável | Aprovador | Pendência |',
    '|---|---|---|---|---|---|---|',
    ...entries.map((e) => `| ${e.date} | ${e.hash} | ${cell(e.subject)} | ${cell(e.tool)} | ${cell(e.accountable.join(', ') || '-')} | ${cell(e.approvers.join(', ') || '-')} | ${e.problems.join('; ') || '-'} |`),
    '',
  ];
  if (bad.length) lines.push('Pendências para a Revisão do harness:', '', ...bad.map((e) => `- ${e.hash} (${cell(e.subject)}): ${e.problems.join('; ')}`), '');
  return lines.join('\n');
}

// Compared as URLs: a bundler may give this module a URL that is not a file path.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: { since: { type: 'string', default: '7 days ago' }, out: { type: 'string' }, check: { type: 'boolean', default: false } },
  });
  const log = execFileSync('git', ['log', '--no-merges', `--since=${values.since}`, '--date=short', `--format=${GIT_FORMAT}`], { encoding: 'utf8' });
  const commits = parseLog(log);
  const entries = buildLedger(commits);
  const text = renderLedger(entries, commits.length, values.since);
  if (values.out) writeFileSync(values.out, text);
  else console.log(text);
  if (values.check && entries.some((e) => e.problems.length)) process.exit(1);
}
