import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function releaseNotes(changelog, tag) {
  const sections = changelog.split(/^## /m).slice(1);
  const own = sections.find((section) => section.split(/\s/, 1)[0] === tag.replace(/^v/, ''));
  if (!own) throw new Error(`CHANGELOG.md has no section for ${tag}`);
  return own.slice(own.indexOf('\n') + 1).trim() + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(releaseNotes(fs.readFileSync('CHANGELOG.md', 'utf8'), process.argv[2]));
