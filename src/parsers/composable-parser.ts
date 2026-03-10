import { readFileSync, existsSync } from 'fs';
import { basename } from 'path';
import { SyntaxKind, Node, type ObjectLiteralExpression, type Block } from 'ts-morph';
import { getSharedProject } from './props-parser.js';

export interface ComposableInfo {
  name: string;
  fileName: string;
  signature: string;
  returnedMembers: string[];
}

export type ComposableParseResult =
  | { composable: ComposableInfo }
  | { error: string; filesFound: string[]; rawSource: string };

const SKIP_MEMBERS = new Set(['return', 'const', 'let', 'var', 'if', 'else', 'value']);

function getMembersFromObjectLiteral(expr: ObjectLiteralExpression): string[] {
  const members: string[] = [];
  for (const prop of expr.getProperties()) {
    if (Node.isPropertyAssignment(prop) || Node.isShorthandPropertyAssignment(prop)) {
      const name = prop.getName();
      if (name && !SKIP_MEMBERS.has(name)) members.push(name);
    }
  }
  return members;
}

function getReturnedMembersFromBlock(body: Block): string[] {
  const returnStatements = body.getDescendantsOfKind(SyntaxKind.ReturnStatement);
  const lastReturn = returnStatements[returnStatements.length - 1];
  if (!lastReturn) return [];
  const expr = lastReturn.getExpression();
  if (!expr || !Node.isObjectLiteralExpression(expr)) return [];
  return getMembersFromObjectLiteral(expr);
}

export function parseComposable(filePath: string, content?: string): ComposableInfo {
  const raw = content ?? readFileSync(filePath, 'utf-8');
  const fileName = basename(filePath);
  const project = getSharedProject();
  let sourceFile = project.getSourceFile(filePath);
  if (!sourceFile) {
    sourceFile = project.addSourceFileAtPath(filePath);
  }

  const exportedFunctions = sourceFile.getFunctions().filter(f => f.isExported());
  const useFunction = exportedFunctions.find(f => /^use\w+/.test(f.getName() ?? ''));
  if (useFunction) {
    const name = useFunction.getName() ?? '';
    const params = useFunction.getParameters();
    const signature = `(${params.map(p => `${p.getName()}${p.getType().getText() ? ': ' + p.getType().getText() : ''}`).join(', ')})`;
    const body = useFunction.getBody();
    const returnedMembers = body && Node.isBlock(body) ? getReturnedMembersFromBlock(body) : [];
    return { name, fileName, signature, returnedMembers };
  }

  const variableStatements = sourceFile.getVariableStatements().filter(s => s.isExported());
  for (const stmt of variableStatements) {
    const decl = stmt.getDeclarationList().getDeclarations()[0];
    if (!decl) continue;
    const init = decl.getInitializer();
    if (!init || init.getKind() !== SyntaxKind.ArrowFunction) continue;
    const nameFromDecl = decl.getName();
    if (typeof nameFromDecl !== 'string' || !/^use\w+/.test(nameFromDecl)) continue;
    const arrow = init as import('ts-morph').ArrowFunction;
    const params = arrow.getParameters();
    const signature = `(${params.map(p => `${p.getName()}${p.getType().getText() ? ': ' + p.getType().getText() : ''}`).join(', ')})`;
    const body = arrow.getBody();
    let returnedMembers: string[] = [];
    if (body) {
      if (Node.isObjectLiteralExpression(body)) {
        returnedMembers = getMembersFromObjectLiteral(body);
      } else if (Node.isBlock(body)) {
        returnedMembers = getReturnedMembersFromBlock(body);
      }
    }
    return { name: nameFromDecl, fileName, signature, returnedMembers };
  }

  throw new Error('No exported use* function or const found');
}

export function parseComposableWithFallback(filePath: string): ComposableParseResult {
  const fileName = basename(filePath);
  if (!existsSync(filePath)) {
    return { error: 'File not found', filesFound: [fileName], rawSource: '' };
  }
  const rawSource = readFileSync(filePath, 'utf-8');
  try {
    const composable = parseComposable(filePath, rawSource);
    return { composable };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { error: message, filesFound: [fileName], rawSource };
  }
}
