export interface SlotInfo {
  name: string;
  props: Record<string, string>;
  required?: boolean;
  description?: string;
}

/**
 * Parse Vue template string for <slot> usage. Extracts slot names and scoped props.
 */
export function parseSlots(template: string): SlotInfo[] {
  if (!template.trim()) return [];

  const slots: SlotInfo[] = [];
  const seen = new Set<string>();
  // Match <slot>, <slot />, or <slot attr="..." ...>
  const slotRegex = /<slot(\s[^>]*?)?(?:\/>|>)/g;
  let m: RegExpExecArray | null;

  while ((m = slotRegex.exec(template)) !== null) {
    const attrs = (m[1] ?? '').trim();
    const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/);
    const name = nameMatch ? nameMatch[1] : 'default';
    if (seen.has(name)) continue;
    seen.add(name);

    const props: Record<string, string> = {};
    const bindRegex = /:(\w+)(?:\s*=\s*["'][^"']*["'])?/g;
    let bindMatch;
    while ((bindMatch = bindRegex.exec(attrs)) !== null) {
      if (bindMatch[1]) props[bindMatch[1]] = 'string';
    }

    slots.push({ name, props, required: false });
  }

  return slots;
}
