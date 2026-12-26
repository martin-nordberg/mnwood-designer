/**
 * Stamp a release: the version is the local time as YY.MM.DD.HH.mm (26.12.26.13.18). Writes it
 * to src/app/version.ts and package.json, commits "Release <version>" and makes the annotated
 * tag v<version>. Pushing and deploying stay separate steps.
 *
 *   mise run release [message]   # the message goes in the tag; --dry only prints the version
 *
 * RELEASE_TRAILER, if set, is appended to the commit message (a Co-Authored-By line).
 */

import { $ } from "bun";

export function releaseVersion(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return [d.getFullYear() % 100, d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]
    .map(two)
    .join(".");
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const version = releaseVersion(new Date());
  if (args.includes("--dry")) {
    console.log(version);
    process.exit(0);
  }
  if ((await $`git status --porcelain`.text()).trim()) {
    console.error("Commit or stash your changes first: a release is cut from a clean tree.");
    process.exit(1);
  }
  const root = new URL("..", import.meta.url);
  const versionFile = new URL("src/app/version.ts", root);
  const src = await Bun.file(versionFile).text();
  await Bun.write(versionFile, src.replace(/APP_VERSION = "[^"]*"/, `APP_VERSION = "${version}"`));
  const pkgFile = new URL("package.json", root);
  const pkg = await Bun.file(pkgFile).text();
  await Bun.write(pkgFile, pkg.replace(/"version": "[^"]*"/, `"version": "${version}"`));

  const message = args.join(" ") || `Release ${version}`;
  await $`git add src/app/version.ts package.json`;
  const trailer = process.env.RELEASE_TRAILER;
  await $`git commit -m ${`Release ${version}${trailer ? `\n\n${trailer}` : ""}`}`;
  await $`git tag -a ${`v${version}`} -m ${message}`;
  console.log(`Tagged v${version}. Push with: git push origin main v${version}`);
}
