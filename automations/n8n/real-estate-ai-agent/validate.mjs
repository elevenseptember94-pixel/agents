#!/usr/bin/env node
// Structural checks for the n8n workflow export.
//
// n8n happily imports a workflow that is quietly broken: JSON.parse silently
// keeps only the last of a duplicated key, connections may name nodes that do
// not exist, and a node with no inbound edge simply never runs. This script
// catches those before the workflow is imported.
//
//   node validate.mjs [path/to/workflow.json]

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const target = process.argv[2] ?? path.join(here, "workflow.json");

const errors = [];
const warnings = [];

/**
 * Report every duplicated key in an object literal. JSON.parse cannot do this:
 * by the time it returns, the earlier value is already gone.
 */
function findDuplicateKeys(text) {
  const duplicates = [];
  const stack = [];
  let inString = false;
  let escaped = false;
  let stringStart = -1;

  const lineAt = (index) => text.slice(0, index).split("\n").length;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') {
        inString = false;
        const value = text.slice(stringStart + 1, i);
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j++;
        const container = stack[stack.length - 1];
        if (text[j] === ":" && container?.type === "object") {
          if (container.keys.has(value)) {
            duplicates.push({ key: value, line: lineAt(i) });
          }
          container.keys.add(value);
        }
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      stringStart = i;
    } else if (char === "{") {
      stack.push({ type: "object", keys: new Set() });
    } else if (char === "[") {
      stack.push({ type: "array" });
    } else if (char === "}" || char === "]") {
      stack.pop();
    }
  }

  return duplicates;
}

const raw = await readFile(target, "utf8");

for (const dup of findDuplicateKeys(raw)) {
  errors.push(
    `duplicate key "${dup.key}" at line ${dup.line} - JSON.parse keeps only the last one`
  );
}

let workflow;
try {
  workflow = JSON.parse(raw);
} catch (error) {
  console.error(`FAIL ${target}\n  invalid JSON: ${error.message}`);
  process.exit(1);
}

const nodes = workflow.nodes ?? [];
const byName = new Map();
const seenIds = new Set();

for (const node of nodes) {
  if (byName.has(node.name)) {
    errors.push(`duplicate node name "${node.name}" - connections key off names`);
  }
  byName.set(node.name, node);

  if (seenIds.has(node.id)) errors.push(`duplicate node id "${node.id}"`);
  seenIds.add(node.id);

  if (!node.type) errors.push(`node "${node.name}" has no type`);
  if (!Array.isArray(node.position) || node.position.length !== 2) {
    warnings.push(`node "${node.name}" has no usable canvas position`);
  }
}

// Every connection endpoint must resolve to a real node.
const inbound = new Set();
for (const [from, outputs] of Object.entries(workflow.connections ?? {})) {
  if (!byName.has(from)) {
    errors.push(`connection source "${from}" is not a node in this workflow`);
  }
  for (const branches of Object.values(outputs)) {
    for (const branch of branches ?? []) {
      for (const link of branch ?? []) {
        if (!byName.has(link.node)) {
          errors.push(
            `connection "${from}" -> "${link.node}" targets a node that does not exist`
          );
        } else {
          inbound.add(link.node);
        }
      }
    }
  }
}

// Models, memory and tools attach to an agent through their OWN outbound
// ai_* edges, so they are reachable without any inbound main edge.
const isSubNode = (node) =>
  node.type.startsWith("@n8n/n8n-nodes-langchain.lm") ||
  node.type.startsWith("@n8n/n8n-nodes-langchain.memory") ||
  node.type.startsWith("@n8n/n8n-nodes-langchain.tool") ||
  node.type.startsWith("@n8n/n8n-nodes-langchain.embeddings") ||
  node.type.startsWith("@n8n/n8n-nodes-langchain.outputParser");

const TRIGGER_HINTS = ["webhook", "trigger"];
const isTrigger = (node) =>
  TRIGGER_HINTS.some((hint) => node.type.toLowerCase().includes(hint));

for (const node of nodes) {
  if (isTrigger(node) || inbound.has(node.name)) continue;

  if (isSubNode(node)) {
    const aiEdges = Object.entries(workflow.connections?.[node.name] ?? {}).filter(
      ([type, branches]) =>
        type.startsWith("ai_") &&
        (branches ?? []).some((branch) => (branch ?? []).length > 0)
    );
    if (aiEdges.length === 0) {
      errors.push(`sub-node "${node.name}" is not attached to an agent`);
    }
    continue;
  }

  errors.push(
    `node "${node.name}" is orphaned - nothing connects to it, so it never runs`
  );
}

// A Code node with a syntax error only fails once it is on the hot path.
for (const node of nodes) {
  const code = node.parameters?.jsCode;
  if (typeof code !== "string") continue;
  try {
    // Parse only - never execute workflow code here.
    new Function("$input", "$json", "$now", "$getWorkflowStaticData", "query", code);
  } catch (error) {
    errors.push(`Code node "${node.name}" has a syntax error: ${error.message}`);
  }
}

// $('Some Node') in an expression must name a node that exists.
for (const match of raw.matchAll(/\$\('((?:[^'\\]|\\.)*)'\)/g)) {
  const referenced = match[1];
  if (!byName.has(referenced)) {
    errors.push(`expression references $('${referenced}'), which is not a node`);
  }
}

// Placeholders are expected, but the operator needs the full list up front.
const placeholders = [
  ...new Set(raw.match(/YOUR_[A-Z0-9_]+|BROKER_CHAT_ID_\d|your-[a-z-]+-cred-id/g) ?? [])
].sort();

const relative = path.relative(process.cwd(), target) || target;

for (const warning of warnings) console.warn(`WARN  ${warning}`);
for (const error of errors) console.error(`ERROR ${error}`);

console.log(
  errors.length === 0
    ? `PASS  ${relative} - ${nodes.length} nodes, ${inbound.size} wired`
    : `FAIL  ${relative} - ${errors.length} error(s)`
);

if (placeholders.length > 0) {
  console.log(`\nPlaceholders to replace before going live (${placeholders.length}):`);
  for (const placeholder of placeholders) console.log(`  - ${placeholder}`);
}

process.exit(errors.length === 0 ? 0 : 1);
