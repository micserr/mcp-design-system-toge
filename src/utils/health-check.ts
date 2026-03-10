import { readdirSync, existsSync, statSync } from 'fs';
import { join, extname } from 'path';
import { parseComponentProps } from '../parsers/props-parser.js';
import { parseComposableWithFallback } from '../parsers/composable-parser.js';
import { parseTypes } from '../parsers/type-parser.js';
import type { PackageInfo } from './package-info.js';

export interface HealthCheckError {
  component: string;
  issue: string;
  severity: 'warning' | 'error';
}

export interface HealthCheckResult {
  packageInfo: { version: string; path: string };
  stats: {
    totalComponents: number;
    componentsWithProps: number;
    componentsWithTypes: number;
    subComponentsFound: number;
  };
  errors: HealthCheckError[];
  lastSync: string;
}

function getComponentDirs(componentsPath: string): string[] {
  if (!existsSync(componentsPath)) return [];
  return readdirSync(componentsPath).filter(name => {
    const fullPath = join(componentsPath, name);
    return statSync(fullPath).isDirectory() && name !== 'index.ts';
  });
}

function countSubComponents(componentDir: string, componentName: string): number {
  if (!existsSync(componentDir)) return 0;
  let count = 0;
  const entries = readdirSync(componentDir);
  for (const entry of entries) {
    const fullPath = join(componentDir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      const subTypes = join(fullPath, `${entry}.types.ts`);
      const subVue = join(fullPath, `${entry}.vue`);
      const innerEntries = readdirSync(fullPath);
      const innerVues = innerEntries.filter(e => extname(e) === '.vue');
      if (existsSync(subTypes) || existsSync(subVue)) count += 1;
      else if (innerVues.length > 0) count += innerVues.length;
    } else if (extname(entry) === '.vue') {
      const fileName = entry.replace('.vue', '');
      if (fileName !== componentName) count += 1;
    }
  }
  return count;
}

/**
 * Run a health check across all toge component directories.
 * Accepts an array of component base paths (primitives, molecules, patterns).
 */
export function runHealthCheck(
  componentsPaths: string[],
  packageInfo: PackageInfo
): HealthCheckResult {
  const errors: HealthCheckError[] = [];
  let totalComponents = 0;
  let componentsWithProps = 0;
  let componentsWithTypes = 0;
  let subComponentsFound = 0;

  for (const componentsPath of componentsPaths) {
    const componentDirs = getComponentDirs(componentsPath);
    totalComponents += componentDirs.length;

    for (const name of componentDirs) {
      const componentDir = join(componentsPath, name);
      const typesFile = join(componentDir, `${name}.types.ts`);

      if (existsSync(typesFile)) {
        try {
          const parsed = parseComponentProps(typesFile);
          if (parsed.props.length > 0) componentsWithProps += 1;
        } catch (e) {
          errors.push({
            component: name,
            issue: `Could not parse props: ${e instanceof Error ? e.message : String(e)}`,
            severity: 'error',
          });
        }
        try {
          const types = parseTypes(typesFile);
          if (types.length > 0) componentsWithTypes += 1;
        } catch (e) {
          errors.push({
            component: name,
            issue: `Could not parse types: ${e instanceof Error ? e.message : String(e)}`,
            severity: 'warning',
          });
        }
      }

      const dirEntries = readdirSync(componentDir);
      for (const entry of dirEntries) {
        if (entry.startsWith('use-') && entry.endsWith('.ts')) {
          const parsed = parseComposableWithFallback(join(componentDir, entry));
          if ('error' in parsed) {
            errors.push({
              component: name,
              issue: `Could not parse composable: ${entry} - ${parsed.error}`,
              severity: 'warning',
            });
          }
        }
      }

      subComponentsFound += countSubComponents(componentDir, name);
    }
  }

  return {
    packageInfo: {
      version: packageInfo.version,
      path: packageInfo.location,
    },
    stats: {
      totalComponents,
      componentsWithProps,
      componentsWithTypes,
      subComponentsFound,
    },
    errors,
    lastSync: new Date().toISOString(),
  };
}
