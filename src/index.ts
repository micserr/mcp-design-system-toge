#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readdirSync, readFileSync, existsSync, statSync } from 'fs';
import { join, dirname, extname } from 'path';
import { createRequire } from 'module';

import { parseComponentProps, getComponentNameFromPath, type PropDefinition } from './parsers/props-parser.js';
import { parseVueFile, generateUsageExample } from './parsers/vue-parser.js';
import { parseSlots, type SlotInfo } from './parsers/slot-parser.js';
import {
  getAllTokensWithFallback,
  parseColorsWithFallback,
  parseSpacingWithFallback,
  parseBorderRadiusWithFallback,
  parseMaxWidthWithFallback,
  parseUtilitiesWithFallback,
} from './parsers/token-parser.js';
import { parseComposableWithFallback, type ComposableInfo } from './parsers/composable-parser.js';
import { parseTypes, type TypeDefinition } from './parsers/type-parser.js';
import { getPackageInfo } from './utils/package-info.js';
import { runHealthCheck } from './utils/health-check.js';
import { createCacheManager } from './utils/cache-manager.js';
import { createWatcher } from './utils/file-watcher.js';

// ─── Resolve design system path ──────────────────────────────────────────────
//
// Priority:
//   1. DESIGN_SYSTEM_SRC_PATH env var  → use directly (local clone of toge-design-system)
//   2. npm-installed @toge-design-system/toge → resolve from node_modules
//
const require = createRequire(import.meta.url);
let designSystemPath: string;

const srcPathOverride = process.env.DESIGN_SYSTEM_SRC_PATH || null;

if (srcPathOverride) {
  designSystemPath = srcPathOverride;
  console.error(`Using local design system source: ${designSystemPath}`);
} else {
  try {
    const togeMain = require.resolve('@toge-design-system/toge');
    // Main entry is at dist/toge.es.js → go up 2 levels to package root
    designSystemPath = join(dirname(togeMain), '..');
  } catch {
    console.error(
      'Could not find @toge-design-system/toge. ' +
      'Set DESIGN_SYSTEM_SRC_PATH to your local toge-design-system clone, ' +
      'or install @toge-design-system/toge (with src/ included in the package).'
    );
    process.exit(1);
  }
}

// ─── Path constants ───────────────────────────────────────────────────────────
const primitivesPath = join(designSystemPath, 'src', 'toge', 'primitives');
const moleculesPath  = join(designSystemPath, 'src', 'toge', 'molecules');
const patternsPath   = join(designSystemPath, 'src', 'toge', 'patterns');
const assetsPath     = join(designSystemPath, 'src', 'tokens');
const storesPath     = join(designSystemPath, 'src', 'toge', 'stores');
const docsBasePath   = process.env.DESIGN_SYSTEM_DOCS_PATH || null;

// ─── Cache & file watcher ─────────────────────────────────────────────────────
const componentCache = createCacheManager<Record<string, unknown>>();
const watcher =
  process.env.DISABLE_MCP_WATCH === 'true' ? null : createWatcher(designSystemPath, componentCache);
if (watcher) {
  console.error('MCP toge design-system file watcher started');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function readDirectoryRecursive(dir: string, extensions: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  if (!existsSync(dir)) return result;

  const entries = readdirSync(dir);
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      const nested = readDirectoryRecursive(fullPath, extensions);
      for (const [nestedPath, content] of Object.entries(nested)) {
        result[join(entry, nestedPath)] = content;
      }
    } else if (extensions.includes(extname(entry))) {
      result[entry] = readFileSync(fullPath, 'utf-8');
    }
  }
  return result;
}

interface ComponentEntry {
  name: string;
  /** Absolute path to the component's directory */
  dir: string;
  category: 'primitive' | 'molecule' | 'pattern';
}

interface SubComponent {
  name: string;
  pascalName: string;
  hasProps: boolean;
}

function toPascalCase(kebab: string): string {
  return kebab
    .split('-')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function readComponentDir(basePath: string, category: ComponentEntry['category']): ComponentEntry[] {
  if (!existsSync(basePath)) return [];
  return readdirSync(basePath)
    .filter(name => {
      if (name === 'index.ts') return false;
      const fullPath = join(basePath, name);
      return statSync(fullPath).isDirectory();
    })
    .map(name => ({ name, dir: join(basePath, name), category }));
}

function getAllComponents(): ComponentEntry[] {
  return [
    ...readComponentDir(primitivesPath, 'primitive'),
    ...readComponentDir(moleculesPath,  'molecule'),
    ...readComponentDir(patternsPath,   'pattern'),
  ];
}

function getSubComponents(componentDir: string, componentName: string): SubComponent[] {
  const subs: SubComponent[] = [];
  if (!existsSync(componentDir)) return subs;

  const entries = readdirSync(componentDir);
  for (const entry of entries) {
    const fullPath = join(componentDir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      // Nested sub-component directory (e.g., table/head/, table/body/)
      const subTypesFile = join(fullPath, `${entry}.types.ts`);
      const subVueFile   = join(fullPath, `${entry}.vue`);
      const hasTypes     = existsSync(subTypesFile);
      const hasVue       = existsSync(subVueFile);

      const innerEntries = readdirSync(fullPath);
      const innerVues    = innerEntries.filter(e => extname(e) === '.vue');

      if (hasTypes || hasVue) {
        subs.push({ name: entry, pascalName: toPascalCase(entry), hasProps: hasTypes });
      } else if (innerVues.length > 0) {
        for (const vue of innerVues) {
          const vueName = vue.replace('.vue', '');
          subs.push({ name: vueName, pascalName: vueName, hasProps: false });
        }
      }
    } else if (extname(entry) === '.vue') {
      const fileName = entry.replace('.vue', '');
      if (fileName !== componentName) {
        subs.push({
          name: fileName,
          pascalName: toPascalCase(fileName),
          hasProps: existsSync(join(componentDir, `${fileName}.types.ts`)),
        });
      }
    }
  }

  return subs;
}

// ─── MCP server ───────────────────────────────────────────────────────────────
const server = new Server(
  {
    name: 'mcp-design-system-next',
    version: '2.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// ─── Tool definitions ─────────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'get_package_info',
        description: 'Get toge design system package version, location, and install/modified dates',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'check_design_system',
        description: 'Health check: package info, component stats, and parsing errors',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'list_components',
        description: 'List all available components in the Toge Design System',
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              description: 'Optional category to filter by: "primitive", "molecule", or "pattern"',
            },
          },
        },
      },
      {
        name: 'get_component',
        description: 'Get detailed information about a specific component including props, emits, slots, and usage example',
        inputSchema: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'The component name (e.g., "button", "input", "modal")',
            },
          },
          required: ['name'],
        },
      },
      {
        name: 'search_components',
        description: 'Search for components by keyword',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query to match against component names',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'search_by_prop',
        description: 'Search for components that have a specific prop name or prop type',
        inputSchema: {
          type: 'object',
          properties: {
            propName: {
              type: 'string',
              description: 'Prop name to search for (e.g., "disabled", "modelValue")',
            },
            propType: {
              type: 'string',
              description: 'Prop type to search for (e.g., "boolean", "string")',
            },
          },
        },
      },
      {
        name: 'get_component_source',
        description: 'Get the raw source files (.types.ts, .vue, .styles.ts, .state.ts) for a component. Returns file paths as keys and contents as values.',
        inputSchema: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'The component name (e.g., "table", "input", "modal")',
            },
          },
          required: ['name'],
        },
      },
      {
        name: 'get_documentation',
        description: 'Get documentation (markdown) for a component from local VitePress docs. Set DESIGN_SYSTEM_DOCS_PATH to the docs folder.',
        inputSchema: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'The component name (e.g., "accordion", "button")',
            },
          },
          required: ['name'],
        },
      },
      {
        name: 'get_tokens',
        description: 'Get design tokens (colors, spacing, border-radius, etc.)',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['colors', 'spacing', 'radius', 'maxWidth', 'utilities', 'all'],
              description: 'Type of tokens to retrieve',
            },
          },
          required: ['type'],
        },
      },
      {
        name: 'list_assets',
        description: 'List available image assets and empty state illustrations in the design system',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'get_store',
        description: 'Get Pinia store source code from the design system. Omit name to list all stores.',
        inputSchema: {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              description: 'Optional store name (e.g., "useSnackbarStore"). Omit to list all stores.',
            },
          },
        },
      },
    ],
  };
});

// ─── Tool handlers ────────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    case 'get_package_info': {
      const info = getPackageInfo(designSystemPath);
      return {
        content: [{ type: 'text', text: JSON.stringify(info, null, 2) }],
      };
    }

    case 'check_design_system': {
      const packageInfo = getPackageInfo(designSystemPath);
      const result = runHealthCheck([primitivesPath, moleculesPath, patternsPath], packageInfo);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }

    case 'list_components': {
      const category = (args as { category?: string })?.category?.toLowerCase();
      let components = getAllComponents();

      if (category) {
        components = components.filter(c => c.category === category);
      }

      const result = components.map(c => {
        const subs = getSubComponents(c.dir, c.name);
        return {
          name: c.name,
          pascalName: getComponentNameFromPath(c.dir),
          category: c.category,
          subComponentCount: subs.length,
          subComponents: subs.map(s => s.name),
        };
      });

      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }

    case 'get_component': {
      const componentName = (args as { name: string }).name.toLowerCase();
      const allComponents = getAllComponents();
      const entry = allComponents.find(c => c.name === componentName);

      if (!entry) {
        return {
          content: [{
            type: 'text',
            text: `Component "${componentName}" not found. Use list_components to see available components.`,
          }],
          isError: true,
        };
      }

      const cached = componentCache.get(componentName);
      if (cached) {
        return {
          content: [{ type: 'text', text: JSON.stringify(cached, null, 2) }],
        };
      }

      const componentDir = entry.dir;
      const typesFile = join(componentDir, `${componentName}.types.ts`);
      const vueFile   = join(componentDir, `${componentName}.vue`);

      let props: PropDefinition[] = [];
      let emits: { name: string; payloadType?: string }[] = [];
      let types: TypeDefinition[] = [];

      if (existsSync(typesFile)) {
        const parsed = parseComponentProps(typesFile);
        props = parsed.props;
        emits = parsed.emits;
        types = parseTypes(typesFile);
      }

      let template = '';
      let slots: SlotInfo[] = [];
      if (existsSync(vueFile)) {
        const vue = parseVueFile(vueFile);
        template = vue.template;
        slots = parseSlots(vue.template);
      }

      const pascalName = getComponentNameFromPath(componentDir);
      const example = generateUsageExample(pascalName, props, slots);

      // Sub-components
      const subs = getSubComponents(componentDir, componentName);
      const subComponentDetails = subs.map(sub => {
        let subProps: PropDefinition[] = [];
        let subEmits: { name: string; payloadType?: string }[] = [];
        if (sub.hasProps) {
          const subTypesPath = existsSync(join(componentDir, sub.name, `${sub.name}.types.ts`))
            ? join(componentDir, sub.name, `${sub.name}.types.ts`)
            : join(componentDir, `${sub.name}.types.ts`);
          if (existsSync(subTypesPath)) {
            const parsed = parseComponentProps(subTypesPath);
            subProps = parsed.props;
            subEmits = parsed.emits;
          }
        }
        return {
          name: sub.name,
          pascalName: sub.pascalName,
          props: subProps,
          emits: subEmits,
        };
      });

      // Composables
      const composables: ComposableInfo[] = [];
      const composableErrors: Array<{ fileName: string; error: string; rawSource?: string }> = [];
      if (existsSync(componentDir)) {
        const dirEntries = readdirSync(componentDir);
        for (const dirEntry of dirEntries) {
          if (dirEntry.startsWith('use-') && dirEntry.endsWith('.ts')) {
            const parsed = parseComposableWithFallback(join(componentDir, dirEntry));
            if ('composable' in parsed) {
              composables.push(parsed.composable);
            } else {
              composableErrors.push({
                fileName: dirEntry,
                error: parsed.error,
                rawSource: parsed.rawSource || undefined,
              });
            }
          }
        }
      }

      const result = {
        name: componentName,
        pascalName,
        category: entry.category,
        props,
        emits,
        template,
        slots,
        usageExample: example,
        types,
        subComponents: subComponentDetails,
        composables,
        ...(composableErrors.length > 0 && { composableErrors }),
      };

      componentCache.set(componentName, result);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }

    case 'search_components': {
      const query = (args as { query: string }).query.toLowerCase();
      const components = getAllComponents();

      const matches = components.filter(c => {
        const pascalName = getComponentNameFromPath(c.dir);
        const subs = getSubComponents(c.dir, c.name);
        const subNames = subs.map(s => s.name).join(' ');

        let searchBlob = `${c.name} ${pascalName} ${c.category} ${subNames}`.toLowerCase();

        const typesFile = join(c.dir, `${c.name}.types.ts`);
        if (existsSync(typesFile)) {
          try {
            const parsed = parseComponentProps(typesFile);
            searchBlob += ` ${parsed.props.map(p => p.name).join(' ')}`;
          } catch {
            // Skip if parsing fails
          }
        }

        return searchBlob.includes(query);
      });

      const result = matches.map(c => ({
        name: c.name,
        pascalName: getComponentNameFromPath(c.dir),
        category: c.category,
      }));

      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }

    case 'search_by_prop': {
      const { propName, propType } = args as { propName?: string; propType?: string };
      if (!propName && !propType) {
        return {
          content: [{ type: 'text', text: 'At least one of propName or propType is required.' }],
          isError: true,
        };
      }

      const components = getAllComponents();
      const matches: Array<{ component: string; pascalName: string; matchedProps: PropDefinition[] }> = [];

      for (const c of components) {
        const typesFile = join(c.dir, `${c.name}.types.ts`);
        if (!existsSync(typesFile)) continue;

        try {
          const parsed = parseComponentProps(typesFile);
          const matched = parsed.props.filter(p => {
            const nameMatch = propName ? p.name.toLowerCase().includes(propName.toLowerCase()) : true;
            const typeMatch = propType ? p.type.toLowerCase().includes(propType.toLowerCase()) : true;
            return nameMatch && typeMatch;
          });

          if (matched.length > 0) {
            matches.push({
              component: c.name,
              pascalName: getComponentNameFromPath(c.dir),
              matchedProps: matched,
            });
          }

          // Also check sub-components
          const subs = getSubComponents(c.dir, c.name);
          for (const sub of subs) {
            if (!sub.hasProps) continue;
            const subTypesPath = existsSync(join(c.dir, sub.name, `${sub.name}.types.ts`))
              ? join(c.dir, sub.name, `${sub.name}.types.ts`)
              : join(c.dir, `${sub.name}.types.ts`);
            if (!existsSync(subTypesPath)) continue;

            try {
              const subParsed = parseComponentProps(subTypesPath);
              const subMatched = subParsed.props.filter(p => {
                const nameMatch = propName ? p.name.toLowerCase().includes(propName.toLowerCase()) : true;
                const typeMatch = propType ? p.type.toLowerCase().includes(propType.toLowerCase()) : true;
                return nameMatch && typeMatch;
              });
              if (subMatched.length > 0) {
                matches.push({
                  component: `${c.name}/${sub.name}`,
                  pascalName: sub.pascalName,
                  matchedProps: subMatched,
                });
              }
            } catch {
              // Skip
            }
          }
        } catch {
          // Skip components that fail to parse
        }
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(matches, null, 2) }],
      };
    }

    case 'get_component_source': {
      const componentName = (args as { name: string }).name.toLowerCase();
      const allComponents = getAllComponents();
      const entry = allComponents.find(c => c.name === componentName);

      if (!entry) {
        return {
          content: [{ type: 'text', text: `Component "${componentName}" not found. Use list_components to see available components.` }],
          isError: true,
        };
      }

      const files = readDirectoryRecursive(entry.dir, ['.ts', '.vue']);
      return {
        content: [{ type: 'text', text: JSON.stringify(files, null, 2) }],
      };
    }

    case 'get_documentation': {
      const docName = (args as { name: string }).name.toLowerCase();
      if (!docsBasePath) {
        return {
          content: [{ type: 'text', text: 'DESIGN_SYSTEM_DOCS_PATH is not set. Set it to the path to your docs/ folder.' }],
          isError: true,
        };
      }
      const filePath = join(docsBasePath, 'locales', 'en', 'documentation', 'components', docName, `${docName}.md`);
      if (!existsSync(filePath)) {
        return {
          content: [{
            type: 'text',
            text: `Documentation for "${docName}" not found. Check DESIGN_SYSTEM_DOCS_PATH and that locales/en/documentation/components/${docName}/${docName}.md exists.`,
          }],
          isError: true,
        };
      }
      const content = readFileSync(filePath, 'utf-8');
      return {
        content: [{ type: 'text', text: JSON.stringify({ name: docName, content }, null, 2) }],
      };
    }

    case 'get_tokens': {
      const tokenType = (args as { type: string }).type;

      let result: unknown;

      switch (tokenType) {
        case 'colors':
          result = parseColorsWithFallback(assetsPath);
          break;
        case 'spacing':
          result = parseSpacingWithFallback(assetsPath);
          break;
        case 'radius':
          result = parseBorderRadiusWithFallback(assetsPath);
          break;
        case 'maxWidth':
          result = parseMaxWidthWithFallback(assetsPath);
          break;
        case 'utilities':
          result = parseUtilitiesWithFallback(assetsPath);
          break;
        case 'all':
          result = getAllTokensWithFallback(assetsPath);
          break;
        default:
          return {
            content: [{
              type: 'text',
              text: `Invalid token type "${tokenType}". Use one of: colors, spacing, radius, maxWidth, utilities, all`,
            }],
            isError: true,
          };
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }

    case 'list_assets': {
      const imagesDir = join(assetsPath, 'images');
      const images: { name: string; path: string; type: string }[] = [];
      const emptyStates: { name: string; path: string; type: string }[] = [];

      if (existsSync(imagesDir)) {
        const entries = readdirSync(imagesDir);
        for (const entry of entries) {
          const fullPath = join(imagesDir, entry);
          const stat = statSync(fullPath);
          if (stat.isDirectory() && entry === 'empty-states') {
            const esEntries = readdirSync(fullPath);
            for (const esEntry of esEntries) {
              const ext = extname(esEntry).slice(1);
              emptyStates.push({ name: esEntry.replace(extname(esEntry), ''), path: `images/empty-states/${esEntry}`, type: ext });
            }
          } else if (stat.isFile()) {
            const ext = extname(entry).slice(1);
            images.push({ name: entry.replace(extname(entry), ''), path: `images/${entry}`, type: ext });
          }
        }
      }

      return {
        content: [{ type: 'text', text: JSON.stringify({ images, emptyStates }, null, 2) }],
      };
    }

    case 'get_store': {
      const storeName = (args as { name?: string })?.name;

      if (!existsSync(storesPath)) {
        return {
          content: [{ type: 'text', text: 'No stores directory found.' }],
          isError: true,
        };
      }

      const storeFiles = readdirSync(storesPath).filter(f => extname(f) === '.ts');

      if (storeName) {
        const storeFile = storeFiles.find(f =>
          f.replace('.ts', '') === storeName || f === storeName || f === `${storeName}.ts`
        );
        if (!storeFile) {
          return {
            content: [{ type: 'text', text: `Store "${storeName}" not found. Available stores: ${storeFiles.map(f => f.replace('.ts', '')).join(', ')}` }],
            isError: true,
          };
        }
        const content = readFileSync(join(storesPath, storeFile), 'utf-8');
        return {
          content: [{ type: 'text', text: JSON.stringify({ name: storeFile.replace('.ts', ''), fileName: storeFile, source: content }, null, 2) }],
        };
      }

      const stores = storeFiles.map(f => ({
        name: f.replace('.ts', ''),
        fileName: f,
        source: readFileSync(join(storesPath, f), 'utf-8'),
      }));

      return {
        content: [{ type: 'text', text: JSON.stringify(stores, null, 2) }],
      };
    }

    default:
      return {
        content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        isError: true,
      };
  }
});

// ─── Start server ─────────────────────────────────────────────────────────────
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Toge Design System MCP server started');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
