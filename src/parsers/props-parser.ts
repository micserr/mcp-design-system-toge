import { basename } from 'path';
import {
  Project,
  SyntaxKind,
} from 'ts-morph';

export interface PropDefinition {
  name: string;
  type: string;
  default?: string;
  description?: string;
  validValues?: string[];
  required?: boolean;
  validator?: string;
}

export interface EmitDefinition {
  name: string;
  payloadType?: string;
}

export interface ComponentProps {
  props: PropDefinition[];
  emits: EmitDefinition[];
}

// Shared project instance, lazily initialized
let sharedProject: Project | null = null;

export function getSharedProject(): Project {
  if (!sharedProject) {
    sharedProject = new Project({
      compilerOptions: {
        allowJs: true,
        skipLibCheck: true,
      },
      skipAddingFilesFromTsConfig: true,
      skipFileDependencyResolution: true,
    });
  }
  return sharedProject;
}

/**
 * Parse a toge-style *.types.ts file.
 *
 * Expected format:
 *   export type ButtonTone = 'neutral' | 'success' | 'danger'
 *   export interface ButtonProps { tone?: ButtonTone; disabled?: boolean }
 *   export interface ButtonEmits { (e: 'click', evt: MouseEvent): void }
 */
export function parseComponentProps(tsFilePath: string): ComponentProps {
  const project = getSharedProject();
  let sourceFile = project.getSourceFile(tsFilePath);
  if (!sourceFile) {
    sourceFile = project.addSourceFileAtPath(tsFilePath);
  }

  const props: PropDefinition[] = [];
  const emits: EmitDefinition[] = [];

  // Build a map of exported string-union type aliases → their valid values
  // e.g. ButtonTone → ['neutral', 'success', 'danger']
  const typeAliasMap: Record<string, string[]> = {};
  sourceFile.getTypeAliases().forEach(alias => {
    if (!alias.isExported()) return;
    const typeNode = alias.getTypeNode();
    if (!typeNode) return;

    const unionNode = typeNode.asKind(SyntaxKind.UnionType);
    if (unionNode) {
      const values: string[] = [];
      unionNode.getTypeNodes().forEach(tn => {
        const litNode = tn.asKind(SyntaxKind.LiteralType);
        if (litNode) {
          const text = litNode.getLiteral().getText().replace(/['"]/g, '');
          if (text) values.push(text);
        }
      });
      if (values.length > 0) {
        typeAliasMap[alias.getName()] = values;
      }
    }
  });

  // Find exported interfaces named *Props and *Emits
  sourceFile.getInterfaces().forEach(iface => {
    if (!iface.isExported()) return;
    const ifaceName = iface.getName();

    if (ifaceName.endsWith('Props')) {
      iface.getProperties().forEach(prop => {
        const propName = prop.getName();
        const typeText = prop.getTypeNode()?.getText() ?? 'unknown';
        const isOptional = prop.hasQuestionToken();

        const propDef: PropDefinition = {
          name: propName,
          type: typeText,
          required: !isOptional,
        };

        // Resolve validValues if the type directly references a known union alias
        if (typeAliasMap[typeText]) {
          propDef.validValues = typeAliasMap[typeText];
        }

        props.push(propDef);
      });
    }

    if (ifaceName.endsWith('Emits')) {
      // Call signatures: (e: 'click', evt: MouseEvent): void
      iface.getCallSignatures().forEach(sig => {
        const params = sig.getParameters();
        if (params.length === 0) return;

        // First param holds the event name as a string literal type: e: 'click'
        const firstParamType = params[0].getTypeNode()?.getText() ?? '';
        const emitName = firstParamType.replace(/['"]/g, '');
        if (!emitName) return;

        // Remaining params describe the payload
        const payloadParams = params.slice(1);
        const payloadType = payloadParams.length > 0
          ? payloadParams
              .map(p => `${p.getName()}: ${p.getTypeNode()?.getText() ?? 'unknown'}`)
              .join(', ')
          : undefined;

        emits.push({ name: emitName, payloadType });
      });
    }
  });

  return { props, emits };
}

/**
 * Get the component name (PascalCase) from its directory path.
 * e.g. "…/primitives/date-picker" → "DatePicker"
 */
export function getComponentNameFromPath(dirPath: string): string {
  const dirName = basename(dirPath);
  return dirName
    .split('-')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}
