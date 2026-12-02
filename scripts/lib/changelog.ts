/**
 * Returns the body of the `## <version>` section of a Changesets CHANGELOG, or `undefined`.
 * Headings inside fenced code blocks are ignored.
 */
export const extractChangelogEntry = (markdown: string, version: string): string | undefined => {
  const lines = markdown.split('\n');
  const body: string[] = [];
  let fence: string | undefined;
  let depth: number | undefined;
  for (const line of lines) {
    const fenceMatch = /^(`{3,}|~{3,})/.exec(line);
    if (fenceMatch?.[1] !== undefined) {
      fence = fence === undefined ? fenceMatch[1] : line.startsWith(fence) ? undefined : fence;
    }
    const heading = fence === undefined ? /^(#{1,6})\s+(.*?)\s*$/.exec(line) : null;
    if (heading?.[1] !== undefined && depth !== undefined && heading[1].length <= depth) {
      break;
    }
    if (depth !== undefined) {
      body.push(line);
      continue;
    }
    if (heading?.[1] !== undefined && heading[2] === version) {
      depth = heading[1].length;
    }
  }
  const text = body.join('\n').trim();
  return depth === undefined || text === '' ? undefined : text;
};
