// Inspect generated tags without treating sample markup in a controller,
// comment, or inert template as a real slide. This is a structural check,
// not an HTML sanitizer. Browser isolation is enforced by the preview.
export function* deckElements(html: string) {
  const tags = /<!--[\s\S]*?-->|<(script|style|textarea|template)\b[^>]*>[\s\S]*?<\/\1\s*>|<([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (const match of html.matchAll(tags)) {
    if (!match[2]) continue;
    const tag = match[0];
    const attr = tag.match(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const classes = attr ? (attr[1] ?? attr[2] ?? attr[3]).split(/\s+/) : [];
    yield { tag, offset: match.index, name: match[2].toLowerCase(), classes };
  }
}
