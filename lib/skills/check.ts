// Checks Orcanva's own agent skills (.agents/skills/orcanva-*, plan 10).
// The repo is public, so a skill must not leak anything about the machines,
// people or sessions that wrote it, and every rule must point at the real
// failure behind it. scripts/check-skills.ts runs these over the files.
//
// Plain Node runs it through that script, so it imports only node: modules.
import { createHash } from "node:crypto";
import path from "node:path";

export interface Problem {
  file: string;
  line: number;
  message: string;
}

export const SKILL_NAME = /^orcanva-[a-z0-9]+(?:-[a-z0-9]+)*$/u;
export const MAX_SKILL_LINES = 150;
const MAX_DESCRIPTION = 500;

// Private words, stored as the first 16 hex characters of the SHA-256 of
// each lowercase word: the names of the machines and tools the agents ran
// on, and local worktree ids. This only keeps the words out of a grep of
// the repo. The hash is unsalted, so anyone can recover a short word or an
// 8-hex id by trying every candidate offline. It holds non-secret labels
// only, never a person's name, a credential or anything else secret.
// Add one with:
//   node -e 'console.log(require("node:crypto").createHash("sha256").update("word").digest("hex").slice(0, 16))'
export const PRIVATE_WORD_HASHES: ReadonlySet<string> = new Set([
  "a755ec5d8b131555",
  "fa1a90ac3557f6e8",
  "6cb784e0f985cba2",
  "d21764ce4ae4e41b",
  "496a1c722ed45ea3",
  "69bfe814bb3e4a85",
  "d6195c8bd4f1a8f8",
  "41f44d9f5a20755f",
  "8083caf7c04ee7ba",
  "352a1905e0a01b41",
]);

export const wordHash = (word: string): string =>
  createHash("sha256").update(word.toLowerCase()).digest("hex").slice(0, 16);

const WORD = /[a-z0-9]+/giu;

interface LeakPattern {
  what: string;
  pattern: RegExp;
}

const EXAMPLE_EMAIL = /@example\.(?:com|org|net)$/iu;

// An IPv4 address on a private network: 10/8, 172.16/12, 192.168/16, the
// 100.64/10 carrier-grade range that mesh VPNs hand out, and 169.254/16
// link-local. Those are where the agents' machines sit. Any other dotted
// quad in prose is nearly always a spec clause (7.3.8.1) or a version, so
// it isn't flagged; one with a port is (below).
const OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
const PRIVATE_IPV4 = new RegExp(
  String.raw`(?<![\d.])(?:10\.${OCTET}|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])|169\.254)\.${OCTET}\.${OCTET}(?![\d.]*\d)`,
  "u"
);

const LEAKS: readonly LeakPattern[] = [
  {
    pattern:
      /(?:\/home\/|\/Users\/|\/root\/|\/mnt\/|\/private\/var\/|[A-Za-z]:\\Users\\|~\/)/u,
    what: "a local path",
  },
  {
    // The last label must be letters, so pinned versions (pnpm@11.28.9)
    // aren't emails
    pattern: /[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}\b/giu,
    what: "an email address",
  },
  {
    pattern: /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/iu,
    what: "a UUID (session or record id)",
  },
  {
    pattern: /\b[A-Z][\dA-Za-z]{2}:[\dA-Za-z]{5}:[\dA-Za-z]{5}\b/u,
    what: "an agent session address",
  },
  {
    pattern: PRIVATE_IPV4,
    what: "a private IP address",
  },
  {
    // Any address with a port, except the app's own localhost:3000
    pattern:
      /(?:\blocalhost|(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}|\[[\da-f:]*:[\da-f:]*\]):(?!3000\b)\d+/iu,
    what: "a local service port",
  },
  {
    // `uname -r`, such as 6.8.0-45-generic: names the machine's distro
    pattern: /\b\d+\.\d+\.\d+-\d+-[a-z][\w-]*/iu,
    what: "a kernel release string",
  },
  {
    pattern:
      /(?<![\w.-])[\w-]+(?:\.[\w-]+)*\.(?:local|lan|internal|home\.arpa|ts\.net)\b/iu,
    what: "a machine hostname",
  },
  {
    pattern: /\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/u,
    what: "a phone number",
  },
  {
    pattern:
      /\b(?:sk|pk|rk)_(?:live|test)_\w{10,}|\bsk-[\w-]{20,}|\bgh[opsur]_\w{30,}|\bgithub_pat_\w{30,}|\bAKIA[\dA-Z]{16}\b|\bxox[abprs]-[\w-]{10,}|\borc_[\w-]{43,}/u,
    what: "an API key or token",
  },
  {
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
    what: "a private key",
  },
  {
    pattern: /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/u,
    what: "a JSON web token",
  },
  {
    pattern: /\b[a-z][\d+.a-z-]*:\/\/[^\s/:@]+:[^\s/@]+@/iu,
    what: "a URL with a password",
  },
  {
    pattern:
      /\b(?:api[_-]?key|secret|token|password|passwd)\b["']?\s*[:=]\s*["']?[\w+./-]{12,}/iu,
    what: "a secret assignment",
  },
];

const isAllowed = (what: string, match: string): boolean =>
  what === "an email address" && EXAMPLE_EMAIL.test(match);

// Everything in one file that could identify a machine, a person or a
// session, or give access to something
export const findLeaks = (
  file: string,
  text: string,
  privateHashes: ReadonlySet<string> = PRIVATE_WORD_HASHES
): Problem[] => {
  const problems: Problem[] = [];
  for (const [index, line] of text.split("\n").entries()) {
    for (const { pattern, what } of LEAKS) {
      const global = new RegExp(
        pattern.source,
        `${pattern.flags.replace("g", "")}g`
      );
      for (const match of line.matchAll(global)) {
        if (!isAllowed(what, match[0])) {
          problems.push({ file, line: index + 1, message: `Contains ${what}` });
        }
      }
    }
    for (const match of line.matchAll(WORD)) {
      if (privateHashes.has(wordHash(match[0]))) {
        problems.push({
          file,
          line: index + 1,
          message: "Contains a private machine, tool or worktree name",
        });
      }
    }
  }
  return problems;
};

interface Frontmatter {
  fields: Map<string, string>;
  // Line number (1-based) of the first line after the closing ---
  bodyLine: number;
}

export const parseFrontmatter = (text: string): Frontmatter | null => {
  const lines = text.split("\n");
  if (lines[0]?.trim() !== "---") {
    return null;
  }
  const fields = new Map<string, string>();
  for (const [index, line] of lines.slice(1).entries()) {
    if (line.trim() === "---") {
      return { bodyLine: index + 3, fields };
    }
    const colon = line.indexOf(":");
    if (colon > 0) {
      fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
  }
  return null;
};

export const checkSkillFile = (
  file: string,
  text: string,
  folder: string
): Problem[] => {
  const problems: Problem[] = [];
  const problem = (message: string, line = 1) => {
    problems.push({ file, line, message });
  };
  const frontmatter = parseFrontmatter(text);
  if (!frontmatter) {
    problem(
      "SKILL.md must start with --- frontmatter --- holding name and description"
    );
    return problems;
  }
  const name = frontmatter.fields.get("name") ?? "";
  const description = frontmatter.fields.get("description") ?? "";
  if (!SKILL_NAME.test(name)) {
    problem(`name "${name}" must look like orcanva-<words>`);
  }
  if (name !== folder) {
    problem(`name "${name}" must match its folder "${folder}"`);
  }
  if (description === "") {
    problem("description must say when to load the skill");
  } else if (description.length > MAX_DESCRIPTION) {
    problem(
      `description is ${description.length} characters; keep it under ${MAX_DESCRIPTION}`
    );
  }
  const lines = text.split("\n").length;
  if (lines > MAX_SKILL_LINES) {
    problem(
      `SKILL.md is ${lines} lines; move detail into references/ (limit ${MAX_SKILL_LINES})`
    );
  }
  return problems;
};

interface Link {
  target: string;
  line: number;
}

const MARKDOWN_LINK = /\[[^\]]*\]\((?<target>[^)\s]+)(?:\s+"[^"]*")?\)/gu;
const EXTERNAL = /^(?:[a-z][\d+.a-z-]*:|#)/iu;
const FENCE = /^\s*(?:```|~~~)/u;

// A symlink's target with "/" separators: on Windows, readlink gives back
// ..\..\.agents\skills\<name> for the same link
export const posixLinkTarget = (target: string): string =>
  target.replaceAll("\\", "/");

// Each line outside code blocks, with its 0-based index
const proseLines = (text: string): [number, string][] => {
  const lines: [number, string][] = [];
  let inFence = false;
  for (const [index, line] of text.split("\n").entries()) {
    if (FENCE.test(line)) {
      inFence = !inFence;
    } else if (!inFence) {
      lines.push([index, line]);
    }
  }
  return lines;
};

// Relative links outside code blocks, without their #fragment
export const relativeLinks = (text: string): Link[] => {
  const links: Link[] = [];
  for (const [index, line] of proseLines(text)) {
    for (const match of line.matchAll(MARKDOWN_LINK)) {
      const target = match.groups?.target ?? "";
      if (!EXTERNAL.test(target)) {
        links.push({ line: index + 1, target: target.split("#")[0] ?? "" });
      }
    }
  }
  return links;
};

// `file` and the results are repo-relative with "/" separators; `exists`
// answers for a repo-relative path
export const checkLinks = (
  file: string,
  text: string,
  exists: (repoPath: string) => boolean
): { checked: number; problems: Problem[] } => {
  const problems: Problem[] = [];
  const links = relativeLinks(text);
  for (const { line, target } of links) {
    const resolved = path.posix.normalize(
      path.posix.join(path.posix.dirname(file), decodeURIComponent(target))
    );
    if (resolved.startsWith("..")) {
      problems.push({ file, line, message: `Link ${target} leaves the repo` });
    } else if (!exists(resolved)) {
      problems.push({
        file,
        line,
        message: `Link ${target} doesn't resolve (${resolved})`,
      });
    }
  }
  return { checked: links.length, problems };
};

const HEADING = /^(?<hashes>#{1,6})\s+(?<title>.*)$/u;
const RULE_BULLET = /^[-*]\s+/u;
const INDENTED = /^\s+\S/u;
// A PR (#12), a commit (`abc1234`) or a link into the repo. A web link or
// an #anchor isn't a citation: it can't show the failure in this repo's
// history, and checkLinks can't tell whether it resolves.
const CITATION =
  /\bPRs? #\d+|`[\da-f]{7,40}`|\]\((?![a-z][\d+.a-z-]*:|#)[^)]+\)/iu;
const SHA = /`(?<sha>[\da-f]{7,40})`/gu;

interface Rules {
  count: number;
  shas: string[];
  problems: Problem[];
}

// Top-level bullets under a "## Rules" heading are rules. Each must cite
// what taught it: a PR (#12), a commit (`abc1234`) or a link to a file,
// such as the test that guards it. Open questions go under their own
// heading, since nothing has decided them yet.
export const checkRules = (file: string, text: string): Rules => {
  const problems: Problem[] = [];
  let count = 0;
  let inRules = false;
  let inFence = false;
  let rule: { line: number; text: string } | null = null;
  const close = () => {
    if (rule && !CITATION.test(rule.text)) {
      problems.push({
        file,
        line: rule.line,
        message:
          "Rule cites no failure: add a PR, a commit or a link to its test",
      });
    }
    rule = null;
  };
  // Hashes in a code block are examples, not citations
  const shas = proseLines(text).flatMap(([, line]) =>
    [...line.matchAll(SHA)].map((match) => match.groups?.sha ?? "")
  );
  for (const [index, line] of text.split("\n").entries()) {
    if (FENCE.test(line)) {
      inFence = !inFence;
    }
    const heading = inFence ? null : HEADING.exec(line);
    if (heading) {
      close();
      inRules =
        (heading.groups?.hashes ?? "").length === 2 &&
        /^rules\b/iu.test(heading.groups?.title ?? "");
    } else if (inRules && !inFence && RULE_BULLET.test(line)) {
      close();
      count += 1;
      rule = { line: index + 1, text: line };
    } else if (rule && INDENTED.test(line)) {
      rule.text += ` ${line}`;
    } else if (line.trim() !== "") {
      // Text at the margin ends the list: it belongs to no rule
      close();
    }
  }
  close();
  return { count, problems, shas };
};
