import chokidar from 'chokidar';
import { join } from 'path';
import type { CacheManager } from './cache-manager.js';

const DEBOUNCE_MS = 400;

/**
 * Map design-system path to component name. e.g. src/components/table/table.vue -> table
 */
function pathToComponentName(designSystemPath: string, fullPath: string): string | null {
  const componentsSegment = join(designSystemPath, 'src', 'components');
  if (!fullPath.startsWith(componentsSegment)) return null;
  const after = fullPath.slice(componentsSegment.length).replace(/^[/\\]/, '');
  const firstSegment = after.split(/[/\\]/)[0];
  return firstSegment ?? null;
}

export function createWatcher(
  designSystemPath: string,
  cache: CacheManager
): ReturnType<typeof chokidar.watch> | null {
  const watchPath = join(designSystemPath, 'src', '**', '*.{ts,vue}');
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const pending = new Set<string>();

  try {
    const watcher = chokidar.watch(watchPath, {
      ignoreInitial: true,
      persistent: true,
    });

    const flush = () => {
      debounceTimer = null;
      for (const name of pending) {
        cache.invalidate(name);
      }
      pending.clear();
    };

    const scheduleInvalidate = (componentName: string) => {
      if (componentName) pending.add(componentName);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(flush, DEBOUNCE_MS);
    };

    watcher.on('change', (path) => {
      const name = pathToComponentName(designSystemPath, path);
      if (name) scheduleInvalidate(name);
    });
    watcher.on('add', (path) => {
      const name = pathToComponentName(designSystemPath, path);
      if (name) scheduleInvalidate(name);
    });
    watcher.on('unlink', (path) => {
      const name = pathToComponentName(designSystemPath, path);
      if (name) scheduleInvalidate(name);
    });

    return watcher;
  } catch {
    return null;
  }
}
