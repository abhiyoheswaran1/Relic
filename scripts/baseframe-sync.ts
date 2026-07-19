/**
 * baseframe-sync — keep the Baseframe Labs developer tools current and honest.
 *
 * It reads baseframe.config.json, queries the npm registry for the latest
 * stable version of each tool, compares that against the pinned range in
 * package.json, and reports what would change. Patch and minor updates are
 * safe and applied with --apply; a major update is refused unless you pass
 * --allow-major as well, because a major bump can change a tool's behaviour.
 *
 * It writes a machine-readable report and never touches files other than
 * package.json (and only when --apply is given).
 *
 * Usage:
 *   tsx scripts/baseframe-sync.ts            # report only (default)
 *   tsx scripts/baseframe-sync.ts --apply    # apply safe (patch/minor) updates
 *   tsx scripts/baseframe-sync.ts --apply --allow-major
 *   tsx scripts/baseframe-sync.ts --json     # print the report as JSON
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

interface ConfiguredPackage {
  name: string;
  tool: string;
  repo: string;
  releases: string;
}

interface Semver {
  major: number;
  minor: number;
  patch: number;
}

type UpdateKind = 'none' | 'patch' | 'minor' | 'major' | 'unknown';

interface PackageReport {
  tool: string;
  name: string;
  installedRange: string | null;
  installedVersion: string | null;
  latestStable: string | null;
  updateKind: UpdateKind;
  action: 'up-to-date' | 'would-update' | 'updated' | 'blocked-major' | 'not-a-dependency' | 'lookup-failed';
  releases: string;
}

function parseSemver(version: string): Semver | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function classify(fromV: string | null, toV: string | null): UpdateKind {
  if (!fromV || !toV) return 'unknown';
  const a = parseSemver(fromV);
  const b = parseSemver(toV);
  if (!a || !b) return 'unknown';
  if (b.major > a.major) return 'major';
  if (b.major === a.major && b.minor > a.minor) return 'minor';
  if (b.major === a.major && b.minor === a.minor && b.patch > a.patch) return 'patch';
  return 'none';
}

async function fetchLatest(name: string): Promise<string | null> {
  try {
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`);
    if (!response.ok) return null;
    const body = (await response.json()) as { version?: string };
    return body.version ?? null;
  } catch {
    return null;
  }
}

function installedVersion(name: string): string | null {
  const path = join(repoRoot, 'node_modules', name, 'package.json');
  if (!existsSync(path)) return null;
  try {
    return (JSON.parse(readFileSync(path, 'utf-8')) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const allowMajor = args.has('--allow-major');
  const asJson = args.has('--json');

  const config = JSON.parse(readFileSync(join(repoRoot, 'baseframe.config.json'), 'utf-8')) as {
    packages: ConfiguredPackage[];
  };
  const pkgPath = join(repoRoot, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
    devDependencies?: Record<string, string>;
  };
  const devDeps = pkg.devDependencies ?? {};

  const reports: PackageReport[] = [];
  let mutated = false;

  for (const entry of config.packages) {
    const range = devDeps[entry.name] ?? null;
    const installed = installedVersion(entry.name);
    const latest = await fetchLatest(entry.name);

    const base: PackageReport = {
      tool: entry.tool,
      name: entry.name,
      installedRange: range,
      installedVersion: installed,
      latestStable: latest,
      updateKind: classify(installed, latest),
      action: 'up-to-date',
      releases: entry.releases,
    };

    if (!range) {
      base.action = 'not-a-dependency';
    } else if (!latest) {
      base.action = 'lookup-failed';
    } else if (base.updateKind === 'none' || base.updateKind === 'unknown') {
      base.action = 'up-to-date';
    } else if (base.updateKind === 'major' && !allowMajor) {
      base.action = 'blocked-major';
    } else if (apply) {
      devDeps[entry.name] = `^${latest}`;
      base.action = 'updated';
      mutated = true;
    } else {
      base.action = 'would-update';
    }

    reports.push(base);
  }

  if (apply && mutated) {
    pkg.devDependencies = devDeps;
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  const report = {
    generatedBy: 'baseframe-sync',
    apply,
    allowMajor,
    packages: reports,
    note: mutated
      ? 'package.json updated. Run "pnpm install" and the verification suite before committing.'
      : 'No files changed.',
  };

  const reportPath = join(repoRoot, 'baseframe-sync-report.json');
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  if (asJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  process.stdout.write('Baseframe tool sync\n');
  for (const r of reports) {
    const status =
      r.action === 'up-to-date'
        ? `up to date (${r.installedVersion})`
        : r.action === 'would-update'
          ? `update available: ${r.installedVersion} -> ${r.latestStable} (${r.updateKind}, run with --apply)`
          : r.action === 'updated'
            ? `updated to ^${r.latestStable} (${r.updateKind})`
            : r.action === 'blocked-major'
              ? `major update ${r.installedVersion} -> ${r.latestStable} refused (pass --allow-major)`
              : r.action === 'lookup-failed'
                ? 'registry lookup failed'
                : 'not a dependency';
    process.stdout.write(`  ${r.tool.padEnd(14)} ${status}\n`);
    if (r.action === 'would-update' || r.action === 'blocked-major') {
      process.stdout.write(`  ${' '.repeat(14)} release notes: ${r.releases}\n`);
    }
  }
  process.stdout.write(`\nReport written to ${reportPath}\n`);
  if (mutated) process.stdout.write('package.json changed — run "pnpm install" and verify before committing.\n');
}

main().catch((error) => {
  process.stderr.write(`baseframe-sync failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
