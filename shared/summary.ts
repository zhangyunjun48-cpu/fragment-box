// Extractive only: every displayed phrase comes from the current notice body.
export function localSummary(content: string): string {
  const sentences = content
    .split(/[\n。；]/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 8);
  const facts = sentences.filter((line) =>
    /截止|提交|报名|材料|地点|举行|举办|召开|时间|请于|须|需/.test(line),
  );
  return (
    [...new Set(facts.length ? facts : sentences)].slice(0, 3).join('；').slice(0, 450) ||
    content.trim().slice(0, 450)
  );
}
