# MCP Design System - Implementation Plan

## Overview

This plan prioritizes improvements based on **impact** (how much it improves AI accuracy) and **effort** (how long it takes to build). Focus on quick wins first, then high-impact features.

---

## 🎯 Phase 1: Quick Wins (1-2 weeks)

### 1.1 Package Version Information ⚡
**Impact:** HIGH | **Effort:** LOW | **Time:** 2 hours

**Why it matters:** Prevents AI from suggesting features that don't exist in the user's installed version.

**Implementation:**
```typescript
// Add new tool: get_package_info
{
  tool: "get_package_info",
  returns: {
    version: "2.4.1",
    installedDate: "2024-01-15",
    lastModified: "2024-01-20",
    location: "/project/node_modules/design-system-next"
  }
}
```

**Code changes:**
- Read `package.json` from resolved design-system-next path
- Get file system stats for install date
- Add tool to MCP server tools list

**Files to modify:**
- `src/index.ts` - Add new tool handler
- Create `src/utils/package-info.ts`

---

### 1.2 Graceful Degradation for Regex Parsers ⚡
**Impact:** HIGH | **Effort:** LOW | **Time:** 4 hours

**Why it matters:** System never completely breaks, even when parsing fails.

**Implementation:**

**For composables:**
```typescript
// Before (brittle)
const composables = parseComposables(file)
// If regex fails → returns empty array

// After (graceful)
const composables = parseComposablesWithFallback(file)
// If regex fails → returns { 
//   error: "Could not parse signature", 
//   filesFound: ["use-table.ts"],
//   rawSource: [file contents]
// }
```

**For design tokens:**
```typescript
// Similar approach
const tokens = parseTokensWithFallback(file)
// If regex fails → still returns the raw token file contents
```

**Code changes:**
- Wrap regex parsing in try-catch
- Return partial data structure with error flag
- Include raw source as fallback

**Files to modify:**
- `src/parsers/composable-parser.ts`
- `src/parsers/token-parser.ts`

---

### 1.3 Validation Tests for Regex Patterns ⚡
**Impact:** MEDIUM | **Effort:** LOW | **Time:** 4 hours

**Why it matters:** Catches breaking changes before they reach production.

**Implementation:**

Create test suite with real examples from design-system-next:

```typescript
// tests/parsers/composable-parser.test.ts
describe('Composable Parser', () => {
  it('parses single-line function signature', () => {
    const source = `export function useTable(props, emit) { ... }`
    expect(parseComposable(source)).toMatchObject({
      name: 'useTable',
      params: ['props', 'emit']
    })
  })
  
  it('parses multi-line function signature', () => {
    const source = `export function useTable(
      props,
      emit,
      slots
    ) { ... }`
    // Should still work
  })
  
  it('parses complex return statement', () => {
    const source = `
      const result = { data, headers }
      return result
    `
    // Should extract ['data', 'headers']
  })
})
```

**Files to create:**
- `tests/parsers/composable-parser.test.ts`
- `tests/parsers/token-parser.test.ts`
- `tests/fixtures/` - Sample files from real design system

---

### 1.4 Component Health Check Tool ⚡
**Impact:** MEDIUM | **Effort:** LOW | **Time:** 3 hours

**Why it matters:** Gives visibility into what's working and what's broken.

**Implementation:**
```typescript
{
  tool: "check_design_system",
  returns: {
    packageInfo: {
      version: "2.4.1",
      path: "/node_modules/design-system-next"
    },
    stats: {
      totalComponents: 45,
      componentsWithProps: 42,
      componentsWithTypes: 38,
      subComponentsFound: 89
    },
    errors: [
      {
        component: "date-picker",
        issue: "Could not parse composable: use-date-picker.ts",
        severity: "warning"
      }
    ],
    lastSync: "2024-01-20T10:30:00Z"
  }
}
```

**Code changes:**
- Run parsing for all components
- Collect success/failure stats
- Surface errors in structured format

**Files to create:**
- `src/tools/health-check.ts`

---

## 🚀 Phase 2: High-Impact Features (2-4 weeks)

### 2.1 Slots Extraction (Critical for Vue) 🔥
**Impact:** CRITICAL | **Effort:** MEDIUM | **Time:** 1 week

**Why it matters:** Slots are fundamental to Vue component composition. Without this, AI can't properly use complex components.

**What to extract:**
- Slot names (default, named slots)
- Slot props (scoped slots)
- Whether slot is required or optional
- JSDoc descriptions

**Implementation:**

Parse Vue template section for:
```vue
<template>
  <div>
    <slot name="header" :title="headerTitle" />
    <slot /> <!-- default slot -->
    <slot name="footer" />
  </div>
</template>
```

Extract to:
```typescript
{
  slots: [
    {
      name: "header",
      props: { title: "string" },
      required: false,
      description: "Header content with title prop"
    },
    {
      name: "default",
      props: {},
      required: true,
      description: "Main content"
    },
    {
      name: "footer",
      props: {},
      required: false
    }
  ]
}
```

**Parsing approach:**
1. Use ts-morph to get template string
2. Parse template with simple XML parser or regex for `<slot>` tags
3. Extract attributes and props using AST if possible

**Code changes:**
- Create `src/parsers/slot-parser.ts`
- Integrate into `get_component` response
- Add slot examples to auto-generated usage

**Files to create:**
- `src/parsers/slot-parser.ts`
- `tests/parsers/slot-parser.test.ts`

**Files to modify:**
- `src/index.ts` - Include slots in component response

---

### 2.2 File Watching & Auto-Refresh 🔥
**Impact:** CRITICAL | **Effort:** MEDIUM | **Time:** 1 week

**Why it matters:** Solves the stale data problem. Developers get accurate info without manual restarts.

**Implementation:**

Use `chokidar` to watch design-system-next source directory:

```typescript
import chokidar from 'chokidar'

const watcher = chokidar.watch(
  'node_modules/design-system-next/src/**/*.{ts,vue}',
  {
    ignoreInitial: true,
    persistent: true
  }
)

watcher.on('change', (path) => {
  // Invalidate cache for affected component
  const componentName = extractComponentName(path)
  cache.invalidate(componentName)
  console.log(`Refreshed: ${componentName}`)
})
```

**Smart invalidation:**
- Only invalidate affected component, not entire cache
- Debounce rapid changes (developer is actively editing)
- Emit notification that component was refreshed

**Code changes:**
- Add chokidar dependency
- Create cache invalidation system
- Initialize watcher on server start
- Add option to disable watching (for production)

**Files to create:**
- `src/utils/file-watcher.ts`
- `src/utils/cache-manager.ts`

**Files to modify:**
- `package.json` - Add chokidar
- `src/index.ts` - Initialize watcher

---

### 2.3 Migrate Composable Parser to ts-morph 🔥
**Impact:** HIGH | **Effort:** MEDIUM | **Time:** 1 week

**Why it matters:** Makes composable parsing robust against code formatting changes.

**What to extract with ts-morph:**
```typescript
{
  name: "useTable",
  signature: "(props: TablePropTypes, emit: EmitFn, slots: Slots)",
  parameters: [
    { name: "props", type: "TablePropTypes" },
    { name: "emit", type: "EmitFn" },
    { name: "slots", type: "Slots" }
  ],
  returns: {
    members: ["data", "headers", "loading", "sort", "filter"],
    type: "{ data: Ref<any[]>, headers: Ref<Header[]>, ... }"
  },
  description: "Main composable for table functionality"
}
```

**Implementation approach:**

```typescript
// Using ts-morph
const sourceFile = project.addSourceFileAtPath(composablePath)
const exportedFunctions = sourceFile.getFunctions()

exportedFunctions.forEach(fn => {
  const name = fn.getName()
  const params = fn.getParameters().map(p => ({
    name: p.getName(),
    type: p.getType().getText()
  }))
  
  // Find return statement
  const returnStatements = fn.getDescendantsOfKind(SyntaxKind.ReturnStatement)
  const returnExpression = returnStatements[0]?.getExpression()
  
  // Extract returned object properties
  if (returnExpression?.isKind(SyntaxKind.ObjectLiteralExpression)) {
    const members = returnExpression.getProperties().map(p => p.getName())
  }
})
```

**Code changes:**
- Rewrite `src/parsers/composable-parser.ts` using ts-morph
- Maintain backward compatibility with same response format
- Add comprehensive tests

**Files to modify:**
- `src/parsers/composable-parser.ts` (complete rewrite)
- `tests/parsers/composable-parser.test.ts` (expand)

---

### 2.4 CSS Classes & Styling Information 🔥
**Impact:** HIGH | **Effort:** MEDIUM | **Time:** 1 week

**Why it matters:** Developers need to know what classes components apply and how to customize them.

**What to extract:**
- Default Tailwind classes applied
- Conditional classes based on props
- CSS custom properties used
- How `class` prop merges with defaults

**Implementation:**

Parse Vue template for class bindings:
```vue
<template>
  <button 
    :class="[
      'px-4 py-2 rounded',
      size === 'sm' ? 'text-sm' : 'text-base',
      disabled ? 'opacity-50 cursor-not-allowed' : 'hover:bg-blue-600'
    ]"
  >
```

Extract to:
```typescript
{
  styling: {
    baseClasses: ["px-4", "py-2", "rounded"],
    conditionalClasses: {
      size: {
        sm: ["text-sm"],
        md: ["text-base"],
        lg: ["text-lg"]
      },
      disabled: {
        true: ["opacity-50", "cursor-not-allowed"],
        false: ["hover:bg-blue-600"]
      }
    },
    customProperties: ["--button-color", "--button-radius"],
    classMergeStrategy: "merge" // or "replace"
  }
}
```

**Parsing approach:**
1. Extract template section
2. Find `:class` or `class` attributes
3. Parse array/object expressions
4. Map to prop values where possible

**Code changes:**
- Create `src/parsers/style-parser.ts`
- Integrate into `get_component` response
- Document in usage examples

**Files to create:**
- `src/parsers/style-parser.ts`
- `tests/parsers/style-parser.test.ts`

---

## 💡 Phase 3: Nice-to-Have Enhancements (4-6 weeks)

### 3.1 Prop Validation Runtime
**Impact:** MEDIUM | **Effort:** HIGH | **Time:** 2 weeks

**Implementation:**
```typescript
{
  tool: "validate_props",
  params: {
    component: "Button",
    props: {
      size: "huge", // invalid
      disabled: true
    }
  },
  returns: {
    valid: false,
    errors: [
      {
        prop: "size",
        value: "huge",
        error: "Must be one of: 'sm', 'md', 'lg'",
        validValues: ["sm", "md", "lg"]
      }
    ]
  }
}
```

---

### 3.2 Component Dependency Graph
**Impact:** MEDIUM | **Effort:** MEDIUM | **Time:** 1 week

**Implementation:**
```typescript
{
  tool: "get_component_dependencies",
  params: { name: "DatePicker" },
  returns: {
    uses: ["Calendar", "CalendarCell", "Input", "Popper"],
    usedBy: ["DateRangePicker"],
    composables: ["useCalendar", "useDateSelection"],
    stores: ["datePickerStore"]
  }
}
```

---

### 3.3 Accessibility Metadata
**Impact:** MEDIUM | **Effort:** MEDIUM | **Time:** 1 week

**Extract:**
- ARIA props from component
- Keyboard shortcuts from JSDoc
- Focus management behavior
- Screen reader announcements

---

### 3.4 Migration/Comparison Tool
**Impact:** MEDIUM | **Effort:** HIGH | **Time:** 2 weeks

**Implementation:**
```typescript
{
  tool: "map_from_library",
  params: {
    library: "Material-UI",
    component: "DataGrid"
  },
  returns: {
    recommendation: "Table",
    mapping: {
      "rows": "data",
      "columns": "headers",
      "onRowClick": "@row-click"
    },
    notes: "MUI DataGrid has built-in virtualization; you may need to add this separately"
  }
}
```

---

### 3.5 Interactive Playground
**Impact:** LOW | **Effort:** VERY HIGH | **Time:** 3 weeks

Generate live preview links or temporary .vue files for testing.

---

## 📋 Implementation Checklist

### Week 1-2: Foundation
- [ ] Add `get_package_info` tool
- [ ] Add graceful degradation to composable parser
- [ ] Add graceful degradation to token parser
- [ ] Create validation tests for regex patterns
- [ ] Add `check_design_system` health check tool

### Week 3-4: Critical Features
- [ ] Implement slots extraction
- [ ] Set up file watching with chokidar
- [ ] Implement cache invalidation system
- [ ] Add tests for file watching

### Week 5-6: Parser Improvements
- [ ] Migrate composable parser to ts-morph
- [ ] Extract CSS classes and styling info
- [ ] Add comprehensive tests
- [ ] Update documentation

### Week 7-8: Polish
- [ ] Add accessibility metadata extraction
- [ ] Create component dependency graph
- [ ] Performance optimization
- [ ] End-to-end testing

### Week 9+: Enhancements
- [ ] Prop validation runtime
- [ ] Migration/comparison tool
- [ ] Additional tooling based on user feedback

---

## 🎯 Success Metrics

### Before Improvements
- ❌ Components show stale data after npm updates
- ❌ AI hallucinates slot usage (no slot info available)
- ❌ Regex parsers fail silently on formatting changes
- ❌ No visibility into what's broken
- ❌ No version information

### After Phase 1 (Quick Wins)
- ✅ Version info prevents mismatched suggestions
- ✅ Parsing failures return useful fallbacks
- ✅ Tests catch breaking changes early
- ✅ Health check shows system status

### After Phase 2 (High Impact)
- ✅ Components auto-refresh on file changes
- ✅ Slots properly documented and used by AI
- ✅ Composable parsing never breaks on formatting
- ✅ Styling information guides proper customization
- ✅ 95%+ parsing success rate

### After Phase 3 (Polish)
- ✅ Prop validation catches errors before runtime
- ✅ Dependency graph shows component relationships
- ✅ Accessibility properly documented
- ✅ Migration from other libraries simplified

---

## 🚨 Risk Mitigation

### Risk: Breaking existing functionality
**Mitigation:**
- Write comprehensive tests before refactoring
- Use feature flags for new parsers
- Maintain backward compatibility in responses

### Risk: Performance degradation with file watching
**Mitigation:**
- Debounce file change events (300ms)
- Only invalidate affected components
- Add option to disable watching
- Use efficient file system traversal

### Risk: ts-morph adds complexity
**Mitigation:**
- Reuse existing ts-morph Project instance
- Add detailed error logging
- Provide fallbacks when AST parsing fails
- Document parsing logic thoroughly

---

## 📊 Effort vs Impact Matrix

```
High Impact │ 
           │  [Slots]      [File Watch]
           │  [ts-morph    [Version Info]
           │   composable]
           │  
           │  [CSS Info]   [Health Check]
           │              [Graceful Fail]
           │  
           │  [A11y]       [Tests]
           │  [Validation] 
           │  
Low Impact │  [Playground] [Migration]
           │  
           └─────────────────────────────
             Low Effort    High Effort
```

---

## 🎉 Quick Start

To begin immediately:

```bash
# 1. Start with version info (2 hours, big impact)
git checkout -b feature/package-info
# Implement get_package_info tool

# 2. Add graceful degradation (4 hours, prevents breakage)
git checkout -b feature/graceful-degradation
# Update parsers with try-catch and fallbacks

# 3. Add health check (3 hours, great visibility)
git checkout -b feature/health-check
# Implement check_design_system tool
```

These three features take **1 day** total and provide **immediate value**.

---

## 📞 Questions?

- **Which phase should we prioritize?** Phase 1 (all quick wins in 1-2 weeks)
- **What's the minimum viable improvement?** Version info + graceful degradation (1 day)
- **What gives biggest AI accuracy boost?** Slots extraction (Week 3-4)
- **What prevents system breakage?** File watching + graceful degradation

**Recommendation:** Execute Phase 1 immediately, then tackle Phase 2 features in priority order: Slots → File Watching → ts-morph composables → CSS info.
