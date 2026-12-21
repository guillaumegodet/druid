// Phonemes of the answers read aloud by the Piper voice (lib/voice/piperSpeech.ts, POST /api/voice/phonemes of
// server.cjs). Piper voices are trained on the phonemes of espeak-ng (IPA), which the browser cannot compute without
// a large WebAssembly build: the server asks the espeak-ng of the image (Dockerfile) and the browser turns the
// phonemes into the ids of its model, then into sound. The text is an answer the server already relayed; nothing is
// kept or logged.
'use strict';

const { spawn } = require('node:child_process');

/** Bounds of a request: past them, the request is refused rather than cut. */
const LIMITS = { text: 1000, clauses: 40 };

/** Punctuation that ends a clause, kept in the phonemes as Piper's training data has it. */
const CLAUSE_END = /([.,;:!?…]+)/;
const SENTENCE_END = /[.!?…]/;

/** espeak-ng voice names: a language, maybe a region (fr, fr-be, en-us). */
const VOICE_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;

/**
 * The text cut into clauses, each with the punctuation that ends it (« , », « . »…, or nothing at the very end).
 * Quotes, brackets and dashes between words are dropped: espeak-ng would read some of them aloud.
 */
function splitClauses(text) {
  const clean = String(text)
    .replace(/[«»“”"()[\]{}]/g, ' ')
    .replace(/\s[–—-]\s/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = clean.split(CLAUSE_END);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const words = parts[i].trim();
    const punct = (parts[i + 1] ?? '').replace(/…/g, '.').replace(/\.{2,}/g, '.').slice(0, 1);
    if (words) out.push({ text: words, punct });
    else if (punct && out.length) out[out.length - 1].punct ||= punct;
  }
  return out;
}

/**
 * Output of `espeak-ng -q --ipa` made fit for Piper: one line, no language switch marks (« (en) »), single spaces.
 */
function cleanIpa(output) {
  return String(output)
    .replace(/\([a-z]{2,3}(-[a-z0-9]+)?\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Clauses grouped into sentences: Piper reads one sentence at a time. */
function toSentences(clauses) {
  const sentences = [];
  let current = '';
  for (const { phonemes, punct } of clauses) {
    if (!phonemes) continue;
    current = current ? `${current} ${phonemes}${punct}` : `${phonemes}${punct}`;
    if (SENTENCE_END.test(punct)) {
      sentences.push(current);
      current = '';
    }
  }
  if (current) sentences.push(current);
  return sentences;
}

/** Phonemes of one clause by espeak-ng; rejects after 5 s or on a missing espeak-ng. */
function espeak(text, voice, { command = 'espeak-ng' } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['-q', '--ipa', '-v', voice], { stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(cleanIpa(out));
      else reject(new Error(`espeak-ng exited with ${code}`));
    });
    child.stdin.end(text);
  });
}

/**
 * Checks a request body `{ text, voice }`. Returns `{ value }` or `{ error }` (the route answers 400 without
 * detail).
 */
function parsePhonemesRequest(body) {
  const text = body?.text;
  const voice = body?.voice;
  if (typeof text !== 'string' || !text.trim() || text.length > LIMITS.text) return { error: 'text' };
  if (typeof voice !== 'string' || !VOICE_RE.test(voice)) return { error: 'voice' };
  const clauses = splitClauses(text);
  if (!clauses.length || clauses.length > LIMITS.clauses) return { error: 'text' };
  return { value: { clauses, voice } };
}

/** Sentences of phonemes of a checked request. */
async function phonemize({ clauses, voice }, options) {
  const phonemes = await Promise.all(clauses.map((c) => espeak(c.text, voice, options)));
  return toSentences(clauses.map((c, i) => ({ phonemes: phonemes[i], punct: c.punct })));
}

module.exports = { LIMITS, splitClauses, cleanIpa, toSentences, parsePhonemesRequest, phonemize };
