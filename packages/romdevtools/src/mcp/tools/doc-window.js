// Character offsets are UTF-16 string offsets. Never cut a surrogate pair in half.
export function docWindow(doc, { slim, offset, limit }) {
  if (!slim && offset == null && limit == null) return doc;
  const {contents,...meta} = doc;
  let fence = "", pos = 0;
  const headings = [];
  if (slim) for (const line of contents.split("\n")) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !line.slice(marker[0].length).trim()) fence="";
    }
    if (!fence && /^#{1,3}\s/.test(line)) headings.push({offset:pos,title:line.replace(/^#+\s+/,"").trim().slice(0,100)});
    pos += line.length+1;
  }
  const start = offset ?? 0;
  if (start>contents.length || /[\uDC00-\uDFFF]/.test(contents[start]??"")) throw new Error("Invalid doc offset. Use nextOffset or a heading offset.");
  let end = Math.min(contents.length,start+(limit ?? 2400));
  if (/[\uDC00-\uDFFF]/.test(contents[end]??"")) end--;
  return {...meta,totalChars:contents.length,offset:start,contents:contents.slice(start,end),
    ...(end<contents.length ? {nextOffset:end}:{}),
    ...(slim ? {headings:headings.filter(h=>h.offset>=start).slice(0,24)}:{})};
}
