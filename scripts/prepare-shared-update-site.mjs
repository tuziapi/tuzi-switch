// One deployment owns the preview root and the official /stable/ download page.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareUpdateSite } from './prepare-update-site.mjs';
import { isPreviewRelease } from '../packages/download-page/src/previewRelease.js';

export async function prepareSharedUpdateSite(root, output, stable, preview) {
  const metadata = JSON.parse(await fs.readFile(path.join(preview, 'preview-release.json'), 'utf8'));
  if (!isPreviewRelease(metadata)) throw Error('Invalid preview metadata');
  await fs.mkdir(output, { recursive: false });
  const copy = async (relative) => {
    // Preview build may include copied stable public files; they cannot own these routes.
    if (['stable', 'update-release.json', 'latest.json', 'release.json', 'CNAME'].includes(relative)) return;
    const source = path.join(preview, relative);
    const target = path.join(output, relative);
    const stat = await fs.lstat(source);
    if (stat.isSymbolicLink()) throw Error('Site symlinks are not allowed');
    if (stat.isDirectory()) {
      await fs.mkdir(target);
      for (const name of await fs.readdir(source)) await copy(path.join(relative, name));
    } else if (stat.isFile()) await fs.copyFile(source, target);
    else throw Error('Unexpected site file');
  };
  for (const name of await fs.readdir(preview)) await copy(name);
  await fs.copyFile(path.join(output, 'tuzi-switch.html'), path.join(output, 'index.html'));
  const html = await fs.readFile(path.join(output, 'index.html'), 'utf8');
  const bundles = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"?]+)"/g)].map(m => m[1]);
  if (bundles.length < 2 || bundles.some(name => name.includes('..'))) throw Error('Invalid preview bundles');
  for (const name of bundles) await fs.access(path.join(output, name));
  await prepareUpdateSite(root, path.join(output, 'stable'), stable);
  // Formal metadata at root is exclusively copied from the verified stable build.
  await fs.copyFile(path.join(output, 'stable/update-release.json'), path.join(output, 'update-release.json'));
  await fs.writeFile(path.join(output, '.nojekyll'), '');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 5) throw Error('Usage: prepare-shared-update-site <output> <stable-build> <preview-build>');
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  await prepareSharedUpdateSite(root, ...process.argv.slice(2).map(p => path.resolve(p)));
}
