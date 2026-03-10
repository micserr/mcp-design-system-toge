#!/usr/bin/env node
/**
 * Smoke test: run MCP server with fixture docs, list tools, call get_documentation.
 * Usage: DESIGN_SYSTEM_DOCS_PATH=tests/fixtures/docs node tests/run-mcp-test.mjs
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const docsPath = process.env.DESIGN_SYSTEM_DOCS_PATH || join(root, 'tests', 'fixtures', 'docs');

async function main() {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [join(root, 'dist', 'index.js')],
    env: { ...process.env, DESIGN_SYSTEM_DOCS_PATH: docsPath },
  });

  const client = new Client({ name: 'mcp-test', version: '1.0.0' });
  await client.connect(transport);

  console.log('1. List tools (check get_documentation is present):');
  const listResult = await client.listTools();
  const names = listResult.tools.map((t) => t.name);
  console.log('   Tools:', names.join(', '));
  const hasGetDoc = names.includes('get_documentation');
  console.log('   get_documentation present:', hasGetDoc);

  console.log('\n2. Call get_documentation for "accordion":');
  const callResult = await client.callTool({ name: 'get_documentation', arguments: { name: 'accordion' } });
  const content = callResult.content?.[0];
  if (content?.type === 'text') {
    const parsed = JSON.parse(content.text);
    console.log('   name:', parsed.name);
    console.log('   content (first 200 chars):', parsed.content?.slice(0, 200) + '...');
  } else {
    console.log('   Raw:', JSON.stringify(callResult, null, 2));
  }

  console.log('\n3. Call get_documentation for missing "nonexistent" (expect error):');
  const errResult = await client.callTool({ name: 'get_documentation', arguments: { name: 'nonexistent' } });
  const errContent = errResult.content?.[0];
  if (errContent?.type === 'text') {
    const raw = errContent.text;
    const isJson = raw.trimStart().startsWith('{');
    console.log('   isError:', !!errResult.isError);
    console.log('   message:', isJson ? JSON.parse(raw) : raw);
  } else {
    console.log('   ', errResult.isError ? 'isError' : '', errResult.content);
  }

  console.log('\nDone.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
