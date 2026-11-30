import { describe, expect, it } from "vitest";
import {
  filterItems,
  formatDetails,
  itemPath,
  libraryFileProblem,
  newDetails,
  parseTags,
  readItem,
  slugify,
  validateFields,
  withFields,
  type LibraryItem,
} from "./item";
import { findSecrets } from "./secrets";

describe("items", () => {
  const fields = { name: "Claude & React", description: " For web apps. ", tags: "web, React,web" };
  const details = newDetails("rules", fields, "CLAUDE.md");
  const raw = { type: "rules", slug: "claude-react", version: "1", files: [] };

  it("creates details that can be read again", () => {
    expect(details).toEqual({
      id: "rules/claude-react",
      type: "rules",
      name: "Claude & React",
      description: "For web apps.",
      tags: ["React", "web"],
      targets: ["CLAUDE.md"],
      placeholders: [],
    });
    const item = readItem({ ...raw, json: formatDetails(details) });
    expect(item).toMatchObject({ id: "rules/claude-react", name: "Claude & React", details });
    expect(item && itemPath(item, "a/b.md")).toBe("items/rules/claude-react/a/b.md");
  });

  it("keeps fields that it doesn't know", () => {
    const json = JSON.stringify({ ...details, future: { a: 1 } });
    const item = readItem({ ...raw, json });
    const changed = item?.details && withFields(item.details, { ...fields, name: "New" });
    expect(changed).toMatchObject({ future: { a: 1 }, name: "New", id: "rules/claude-react" });
  });

  it("still lists items whose details aren't valid", () => {
    const bad = [
      null,
      "",
      "not json",
      "[]",
      "{}",
      JSON.stringify({ ...details, id: "rules/other" }),
      JSON.stringify({ ...details, type: "prompt" }),
      JSON.stringify({ ...details, name: " " }),
      JSON.stringify({ ...details, name: "x".repeat(81) }),
      JSON.stringify({ ...details, tags: "web" }),
      JSON.stringify({
        ...details,
        tags: Array.from({ length: 21 }, (_, index) => `t${String(index)}`),
      }),
    ];
    for (const json of bad) {
      const item = readItem({ ...raw, json });
      expect(item, String(json)).toMatchObject({ name: "claude-react", details: null });
    }
    expect(readItem({ ...raw, type: "kits", json: null })).toBeNull();
  });

  it("makes folder names that work everywhere", () => {
    for (const [name, slug] of [
      ["Claude & React", "claude-react"],
      ["  Über-Regeln (v2)!  ", "uber-regeln-v2"],
      ["../../etc", "etc"],
      ["CON", "con-item"],
      ["com1", "com1-item"],
      ["日本語", ""],
      ["x".repeat(59) + " y", "x".repeat(59)],
    ] as const) {
      expect(slugify(name), name).toBe(slug);
    }
    expect(slugify("a b ".repeat(50))).toMatch(/^[a-z0-9][a-z0-9-]{0,58}[a-z0-9]$/);
  });

  it("checks the fields", () => {
    const problem = (change: object) => validateFields({ ...fields, ...change });
    expect(problem({})).toBeNull();
    expect(problem({ name: " " })).toContain("Enter a name");
    expect(problem({ name: "x".repeat(81) })).toContain("80");
    expect(problem({ name: "日本語" })).toContain("a to z");
    expect(problem({ description: "x".repeat(501) })).toContain("500");
    expect(problem({ tags: "x".repeat(31) })).toContain("30");
    expect(
      problem({ tags: Array.from({ length: 21 }, (_, index) => `t${String(index)}`).join() }),
    ).toContain("20 tags");
    expect(parseTags(" , b,a ,A,")).toEqual(["a", "b"]);
  });

  it("only takes text and settings files", () => {
    for (const name of ["a/CLAUDE.md", "x.MDC", ".cursorrules", ".mcp.json", "a.yml", "b.toml"]) {
      expect(libraryFileProblem(name), name).toBeNull();
    }
    for (const name of ["run.sh", "a.js", "noextension", ".env", ".env.md", "md", "a.md.exe"]) {
      expect(libraryFileProblem(name), name).not.toBeNull();
    }
  });

  it("searches the details, and filters by type", () => {
    const item = readItem({ ...raw, json: formatDetails(details) });
    const broken = readItem({ ...raw, type: "prompt", slug: "broken-one", json: null });
    const items = [item, broken].filter((found): found is LibraryItem => found !== null);
    const search = (query: string, type: LibraryItem["type"] | null = null) =>
      filterItems(items, { query, type }).map(({ slug }) => slug);
    expect(search("")).toHaveLength(2);
    expect(search("REACT apps web")).toEqual(["claude-react"]);
    expect(search("broken")).toEqual(["broken-one"]);
    expect(search("", "rules")).toEqual(["claude-react"]);
    expect(search("react", "prompt")).toEqual([]);
  });
});

/**
 * Fake secrets, put together here: no complete one may be in the repository, because it's
 * public, and they are checked for real ones.
 */
describe("findSecrets", () => {
  const join = (...parts: string[]) => parts.join("");
  const random = (length: number, from = "aB3dE5fG7hJ9kL2mN4pQ6rS8tV") =>
    Array.from({ length }, (_, index) => from.charAt((index * 7) % from.length)).join("");
  const upper = (length: number) => random(length, "A2B3C4D5E6F7G8H9");

  const secrets: [kind: string, text: string][] = [
    ["Private key", join("-----BEGIN ", "RSA PRIVATE", " KEY-----")],
    ["Private key", join("-----BEGIN ", "PRIVATE", " KEY-----")],
    ["Private key", join("-----BEGIN PGP ", "PRIVATE", " KEY BLOCK-----")],
    ["GitHub token", `use ${join("gh", "p_")}${random(36)} please`],
    ["GitHub token", join("github", "_pat_") + random(70)],
    ["GitLab token", join("gl", "pat-") + random(20)],
    ["AWS access key", join("AK", "IA") + upper(16)],
    ["Anthropic key", join("sk", "-ant-") + random(40)],
    ["API key (sk-…)", join("sk", "-proj-") + random(40)],
    ["Google API key", join("AI", "za") + random(35)],
    ["Slack token", join("xo", "xb-") + random(30)],
    ["Slack webhook", join("https://hooks.", "slack.com/services/", `T${upper(8)}/`, random(24))],
    ["Stripe key", join("sk", "_live_") + random(24)],
    ["npm token", join("np", "m_") + random(36)],
    ["Hugging Face token", join("h", "f_") + random(34)],
    ["SendGrid key", `${join("S", "G.")}${random(22)}.${random(43)}`],
    [
      "JSON web token",
      `${join("ey", "J")}${random(20)}.${join("ey", "J")}${random(30)}.${random(30)}`,
    ],
    ["Password in a URL", `postgres://admin:${random(12)}@db.internal/app`],
    ["Sign-in header", `Authorization: Bearer ${random(40)}`],
    ["Password or key", `API_KEY=${random(20)}`],
    ["Password or key", `export WEATHER_API_KEY_PROD='${random(20)}'`],
    ["Password or key", `"DB_PASSWORD": "${join("hunter", "2!pass")}"`],
    ["Password or key", `PASSWORD=${join("correct-horse", "-battery-7")}`],
    ["Password or key", `  "env": { "CONTEXT7_API_KEY": "${random(32)}" }`],
    ["Password or key", `aws_secret_access_key = ${random(40)}`],
    ["Password or key", `"githubToken":"${random(30, "0123456789abcdef")}"`],
  ];

  it("finds common kinds of secrets, with their line", () => {
    for (const [kind, text] of secrets) {
      const found = findSecrets(`first line\r\n${text}\n`);
      expect(
        found.map((finding) => [finding.line, finding.kind]),
        kind,
      ).toEqual([[2, kind]]);
    }
  });

  it("never shows more than four characters of a secret", () => {
    for (const [kind, text] of secrets) {
      const [finding] = findSecrets(text);
      const hint = finding?.hint ?? "";
      const shown = /^(.*)… \(\d+ characters\)$/.exec(hint)?.[1];
      if (kind === "Private key") expect(hint).toBe("The start of a private key");
      else expect(shown?.length, hint).toBeLessThanOrEqual(4);
    }
    // A fifth of a short one.
    expect(findSecrets(`password=${join("abc", "1!xyz")}`)[0]?.hint).toBe("a… (8 characters)");
  });

  it("ignores what usually isn't a secret", () => {
    for (const text of [
      "Never commit secrets, tokens or passwords.",
      "API_KEY=${API_KEY}",
      "API_KEY=<your-api-key>",
      "API_KEY=your_api_key_here",
      "API_KEY=xxxxxxxxxxxxxxxx",
      "apiKey: process.env.OPENAI_API_KEY",
      "const token = await getToken();",
      "token: string",
      "max_tokens: 100000",
      "secret: {{vault.secret}}",
      "Authorization: Bearer <token>",
      "postgres://user:password@localhost/db is an example",
      "git@github.com:me/app.git",
      "Use design tokens: spacing-4 and text-small.",
      "token-name: text-body-2",
      "--color-token: #1a2b3c4d",
      "sk-loading-indicator-large-primary",
      '"tokenizer": "o200k_base"',
      "passwordHash: argon2id",
      "credentialsProvider: DefaultAWSCredentials2",
      "secrets: ./config/secrets.v2.json",
      "commit a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
      "token expires: 2026-11-30",
      "bearer authentication-with-refresh",
    ]) {
      expect(findSecrets(text), text).toEqual([]);
    }
  });

  it("says if a line is too long to check, and stops after 100", () => {
    const long = findSecrets(`${"a".repeat(20_001)}\n`);
    expect(long).toEqual([{ line: 1, kind: "Very long line", hint: "Not checked to its end" }]);
    expect(findSecrets(`API_KEY=${random(20)}\n`.repeat(500))).toHaveLength(100);
  });

  it("stays fast with texts that are made to be slow", { timeout: 30_000 }, () => {
    const size = 256 * 1024;
    for (const part of [
      "a",
      "api_key",
      "token=\n",
      "secret.",
      "x://a:",
      "eyJaaaaaaaaaaa.",
      "-----BEGIN A ",
    ]) {
      const text = part.repeat(size / part.length);
      const lines = part.endsWith("\n") ? text : text.replace(/.{19000}/g, "$&\n");
      const start = performance.now();
      findSecrets(lines);
      expect(performance.now() - start, part).toBeLessThan(5_000);
    }
  });
});
