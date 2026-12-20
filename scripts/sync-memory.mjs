import fs from 'node:fs';
import path from 'node:path';

const begin = '<!-- MEMORY-SNAPSHOT-BEGIN -->';
const end = '<!-- MEMORY-SNAPSHOT-END -->';
const root = process.cwd();
const agentsPath = path.join(root, 'AGENTS.md');
const memoryPath = path.join(root, 'MEMORY.md');

function readMarkedBlock(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const beginIndex = content.search(/^<!-- MEMORY-SNAPSHOT-BEGIN -->$/m);
  const endIndex = content.search(/^<!-- MEMORY-SNAPSHOT-END -->$/m);

  if (beginIndex === -1 || endIndex === -1) {
    throw new Error(`Missing memory markers in ${filePath}`);
  }

  if (endIndex < beginIndex) {
    throw new Error(`Memory markers are out of order in ${filePath}`);
  }

  return content.slice(beginIndex, endIndex + end.length);
}

function replaceMarkedBlock(content, block) {
  const beginIndex = content.search(/^<!-- MEMORY-SNAPSHOT-BEGIN -->$/m);
  const endIndex = content.search(/^<!-- MEMORY-SNAPSHOT-END -->$/m);

  if (beginIndex === -1 || endIndex === -1) {
    throw new Error(`Missing memory markers in ${memoryPath}`);
  }

  return content.slice(0, beginIndex) + block + content.slice(endIndex + end.length);
}

if (!fs.existsSync(agentsPath)) {
  throw new Error('AGENTS.md is missing');
}

if (!fs.existsSync(memoryPath)) {
  fs.writeFileSync(
    memoryPath,
    `# MEMORY.md\n\n${begin}\n<!-- Generated project snapshot -->\n${end}\n\n## Operational handoffs\n`,
  );
}

const snapshot = readMarkedBlock(agentsPath);
let memory = fs.readFileSync(memoryPath, 'utf8');

if (
  memory.search(/^<!-- MEMORY-SNAPSHOT-BEGIN -->$/m) === -1 ||
  memory.search(/^<!-- MEMORY-SNAPSHOT-END -->$/m) === -1
) {
  memory = `# MEMORY.md\n\n${snapshot}\n\n## Operational handoffs\n\n- Restore completed handoffs here only as a short dated note.\n`;
}

const nextMemory = replaceMarkedBlock(memory, snapshot).replace(/\r\n/g, '\n');

if (nextMemory !== memory.replace(/\r\n/g, '\n')) {
  fs.writeFileSync(memoryPath, nextMemory, 'utf8');
  console.log('Updated MEMORY.md from AGENTS.md.');
} else {
  console.log('MEMORY.md is already synchronized with AGENTS.md.');
}
