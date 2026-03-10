import { readFileSync } from 'fs';

export interface VueComponentTemplate {
  template: string;
  script: string;
  styles?: string;
}

/**
 * Parse a Vue SFC file to extract template, script, and styles
 */
export function parseVueFile(vueFilePath: string): VueComponentTemplate {
  const content = readFileSync(vueFilePath, 'utf-8');

  // Extract template
  const templateMatch = content.match(/<template>([\s\S]*?)<\/template>/);
  const template = templateMatch ? templateMatch[1].trim() : '';

  // Extract script
  const scriptMatch = content.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  const script = scriptMatch ? scriptMatch[1].trim() : '';

  // Extract styles (optional)
  const styleMatch = content.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  const styles = styleMatch ? styleMatch[1].trim() : undefined;

  return { template, script, styles };
}

export interface SlotInfoForExample {
  name: string;
  props?: Record<string, string>;
}

/**
 * Generate a basic usage example for a component
 */
export function generateUsageExample(
  componentName: string,
  props: Array<{ name: string; type: string; default?: string; validValues?: string[] }>,
  slots: SlotInfoForExample[] = []
): string {
  const propsStr = props
    .filter(p => !p.default || p.validValues)
    .slice(0, 3)
    .map(p => {
      if (p.type === 'boolean') return p.name;
      if (p.validValues?.length) return `${p.name}="${p.validValues[0]}"`;
      if (p.type === 'string') return `${p.name}="example"`;
      return null;
    })
    .filter(Boolean)
    .join(' ');
  const propsSection = propsStr ? ` ${propsStr}` : '';

  const defaultSlot = slots.find(s => s.name === 'default');
  const namedSlots = slots.filter(s => s.name !== 'default');
  let inner = '    <!-- Content -->';
  if (defaultSlot) {
    inner = '    <!-- default slot content -->';
  }
  if (namedSlots.length > 0) {
    inner += '\n' + namedSlots.map(s => `    <template #${s.name}>\n      <!-- ${s.name} -->\n    </template>`).join('\n');
  }

  return `<template>
  <Toge${componentName}${propsSection}>
${inner}
  </Toge${componentName}>
</template>

<script setup>
import { Toge${componentName} } from '@toge-design-system/toge';
</script>`;
}
