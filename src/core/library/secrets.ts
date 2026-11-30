/**
 * Looks for secrets before a text goes into the library (SPEC-phase-3.md §1.5). It finds
 * common formats, and can't find every secret. A finding never contains the whole secret.
 */

export interface SecretFinding {
  /** From 1. */
  line: number;
  /** What it looks like, such as "GitHub token". */
  kind: string;
  /** Its first characters and its length, never more. */
  hint: string;
}

/** Each expression has the secret in its first group, or is the secret. */
const FORMATS: readonly { kind: string; pattern: RegExp }[] = [
  { kind: "Private key", pattern: /-----BEGIN (?:[A-Z0-9]+ ){0,3}PRIVATE KEY(?: BLOCK)?-----/g },
  { kind: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_\w{50,255})/g },
  { kind: "GitLab token", pattern: /\bglpat-[\w-]{20,255}/g },
  { kind: "AWS access key", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { kind: "Anthropic key", pattern: /\bsk-ant-[\w-]{20,255}/g },
  { kind: "API key (sk-…)", pattern: /\bsk-(?!ant-)(?=[A-Za-z_-]{0,80}\d)[\w-]{20,255}/g },
  { kind: "Google API key", pattern: /\bAIza[\w-]{35}/g },
  { kind: "Slack token", pattern: /\bxox[abeoprs]-[A-Za-z0-9-]{10,255}/g },
  { kind: "Slack webhook", pattern: /hooks\.slack\.com\/services\/([A-Za-z0-9/]{20,255})/g },
  { kind: "Stripe key", pattern: /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,255}/g },
  { kind: "npm token", pattern: /\bnpm_[A-Za-z0-9]{36}/g },
  { kind: "Hugging Face token", pattern: /\bhf_[A-Za-z0-9]{30,255}/g },
  { kind: "SendGrid key", pattern: /\bSG\.[\w-]{16,64}\.[\w-]{16,128}/g },
  { kind: "JSON web token", pattern: /\beyJ[\w-]{10,2048}\.eyJ[\w-]{10,4096}\.[\w-]{10,2048}/g },
  {
    kind: "Password in a URL",
    pattern: /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"'`]{0,100}:([^\s/@"'`]{3,200})@/gi,
  },
  {
    kind: "Sign-in header",
    pattern: /\b(?:bearer|basic)\s+((?=[A-Za-z+/_.~-]{0,80}\d)[\w+/.~-]{20,2048}={0,2})/gi,
  },
];

/**
 * `API_KEY=…`, `"password": "…"`, `client-secret: …`. The name has to end with one of these
 * words (so `tokenizer` doesn't count), or go on after a separator, as in `API_KEY_PROD`.
 * What is in front of it doesn't matter. The name is the first group, then the value.
 */
const ASSIGNMENT =
  /(api[_-]?key|secret|token|passw(?:or)?d|passphrase|credential|private[_-]?key|access[_-]?key)s?(?:[_.-][a-z0-9]{1,20}){0,3}["'`]?\s{0,10}(?::=|=>|[:=])\s{0,10}(?:"([^"]{1,500})"|'([^']{1,500})'|`([^`]{1,500})`|([^\s"'`,;)}\]]{1,500}))/gi;

/** Values that stand for a secret: `${TOKEN}`, `<your-key>`, `process.env.KEY`, `***`… */
const PLACEHOLDER =
  /^(?:\$|%|<|\{\{|\[|@)|\$\{|\{\{|^(?:process\.env|import\.meta|os\.environ|env[.:([]|System\.getenv|config\.|settings\.|secrets?\.)|^(.)\1*$|example|sample|placeholder|dummy|changeme|change[_-]me|your[_-]|[_-]here\b|redacted|xxxx|\.\.\.|…|^(?:null|none|undefined|true|false|string|required|optional|todo|tbd|passwo?r?d|pass|pwd|secret|token)$/i;

/** `text-body-2`, `spacing-4`, `v2`: each part is either letters or digits. */
const READABLE = /^(?:[a-z]+|\d+)(?:[-_.](?:[a-z]+|\d+))*$/i;
/** Values after "token" that are never secrets. */
const HARMLESS = /^#[0-9a-f]{3,8}$|^\d[\d.:-]*[a-z]{0,2}$|^(?:cl|o|p|r)\d{2,3}k_base$/i;

/** Longer lines are cut, so that no text can make this slow. */
const MAX_LINE = 20_000;
const MAX_FINDINGS = 100;

export function findSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  for (const [index, full] of text.split(/\r\n?|\n/).entries()) {
    const line = full.slice(0, MAX_LINE);
    /** Parts that were already found, so that each secret is reported once. */
    const taken: [number, number][] = [];
    const add = (kind: string, secret: string, start: number) => {
      const end = start + secret.length;
      if (taken.some(([from, to]) => start < to && end > from)) return;
      taken.push([start, end]);
      findings.push({ line: index + 1, kind, hint: hintOf(kind, secret) });
    };

    for (const { kind, pattern } of FORMATS) {
      for (const match of line.matchAll(pattern)) {
        const secret = match[1] ?? match[0];
        const start = match.index + match[0].lastIndexOf(secret);
        if (!PLACEHOLDER.test(secret) || kind === "Private key") add(kind, secret, start);
      }
    }
    for (const match of line.matchAll(ASSIGNMENT)) {
      const value = match[2] ?? match[3] ?? match[4] ?? match[5] ?? "";
      if (looksSecret(value, /^pass/i.test(match[1] ?? ""))) {
        add("Password or key", value, match.index + match[0].lastIndexOf(value));
      }
    }
    if (full.length > MAX_LINE) {
      findings.push({ line: index + 1, kind: "Very long line", hint: "Not checked to its end" });
    }
    if (findings.length >= MAX_FINDINGS) return findings.slice(0, MAX_FINDINGS);
  }
  return findings;
}

/** Not a placeholder, a sentence, a path, code or a readable name. */
function looksSecret(value: string, isPassword: boolean): boolean {
  if (value.length < 8 || /\s/.test(value) || PLACEHOLDER.test(value)) return false;
  // `string[]`, `getToken()`, `./secrets/file.json`. Passwords can have brackets.
  if (!isPassword && /[()[\]{}<>|]/.test(value)) return false;
  if (/\(.*\)$/.test(value) || /^[./~]|^https?:/.test(value)) return false;
  if (HARMLESS.test(value)) return false;
  // Passwords can be made of words, but other secrets are random.
  if (!isPassword && READABLE.test(value)) return false;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(value));
  return kinds.length >= 2 && /\d/.test(value);
}

function hintOf(kind: string, secret: string): string {
  if (kind === "Private key") return "The start of a private key";
  // At most a fifth of it, so that a short password isn't given away.
  const shown = secret.slice(0, Math.min(4, Math.floor(secret.length / 5)));
  return `${shown}… (${String(secret.length)} characters)`;
}
