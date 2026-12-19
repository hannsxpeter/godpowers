// JSON.parse validates syntax but keeps only the last value of repeated keys.
function hasDuplicateKeys(json) {
  const objects = [];
  const colon = /\s*:/y;
  for (const token of json.matchAll(/"(?:[^"\\]|\\[\s\S])*"|[{}\[\]]/g)) {
    const word = token[0];
    if (word === '{' || word === '[') objects.push(word === '{' ? new Set() : null);
    else if (word === '}' || word === ']') objects.pop();
    else {
      const keys = objects[objects.length - 1];
      colon.lastIndex = token.index + word.length;
      if (!keys || !colon.test(json)) continue;
      const key = JSON.parse(word);
      if (keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}

module.exports = { hasDuplicateKeys };
