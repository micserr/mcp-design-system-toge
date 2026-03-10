import { readFileSync, statSync, existsSync } from 'fs';
import { join } from 'path';

export interface PackageInfo {
  version: string;
  name?: string;
  installedDate?: string;
  lastModified: string;
  location: string;
}

export function getPackageInfo(designSystemPath: string): PackageInfo {
  const pkgPath = join(designSystemPath, 'package.json');
  if (!existsSync(pkgPath)) {
    const stat = existsSync(designSystemPath) ? statSync(designSystemPath) : null;
    return {
      version: '0.0.0',
      lastModified: stat ? stat.mtime.toISOString() : new Date().toISOString(),
      location: designSystemPath,
    };
  }

  const raw = readFileSync(pkgPath, 'utf-8');
  const pkg = JSON.parse(raw) as { version?: string; name?: string };
  const pkgStat = statSync(pkgPath);
  const rootStat = statSync(designSystemPath);

  return {
    version: pkg.version ?? '0.0.0',
    name: pkg.name,
    installedDate: rootStat.mtime.toISOString(),
    lastModified: pkgStat.mtime.toISOString(),
    location: designSystemPath,
  };
}
