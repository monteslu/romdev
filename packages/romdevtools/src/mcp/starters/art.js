// One indexed master. Emit editable native tile data with each fork.
const icons = [
  "",
  "00000000 00000000 33333333 12222222 01211211 01221221 00122122 00011111",
  "00000000 00000000 33333333 22222221 11211210 12212210 22122100 11111000",
  "00013110 00012000 00232000 00232000 02332210 12322221 12222211 01111110",
  "00111000 01322110 13222210 12211221 12211221 01222211 01121110 00011000",
  "00000000 02200220 23222222 22222222 12222221 01222210 00122100 00011000",
];
const digits = ["75557","26227","71747","71717","55711","74717","74757","71111","75757","75717"];
for (const d of digits) icons.push(["0",...[...d].map(n=>"00"+(+n).toString(2).padStart(3,"0").replaceAll("1","3")+"000")].map(s=>s.padEnd(8,"0")).join(" "));
icons.push("00200000 00220000 00232000 00233200 00233200 00232000 00220000 00200000",
  "00000000 03000030 02300320 00233200 00233200 02300320 03000030 00000000",
  "00000000 00000000 00000000 00122100 00000000 00000000 00000000 00000000",
  "00000000 00000000 00010000 00121000 00010000 00000000 00000000 00000000");

// Irregular glints and a 24-pixel crescent. Use the same indices across
// platforms so the hardware code can choose where to put them.
for (const [x,y,c] of [[1,5,1],[5,3,2],[4,6,1],[2,2,3]]) {
  const pixels=Array(64).fill(0);
  pixels[y*8+x]=c;
  if (c===2) pixels[y*8+x+1]=1;
  icons.push(pixels.join(""));
}
for (let ty=0;ty<3;ty++) for (let tx=0;tx<3;tx++) {
  const tile=[];
  for (let y=0;y<8;y++) for (let x=0;x<8;x++) {
    const u=8*tx+x-11.5, v=8*ty+y-11.5;
    const radius=Math.hypot(u,v);
    tile.push(radius>11.5 || Math.hypot(u-5,v+4)<10 ? 0 : radius>10 ? 1 : v>6 ? 2 : 3);
  }
  icons.push(tile.join(""));
}

export function catchTiles(platform) {
  const rows = icons.map(icon=>{
    const pixels = icon.replaceAll(" ","").padEnd(64,"0");
    const a=[], b=[];
    for(let y=0;y<8;y++) {
      const line=pixels.slice(y*8,y*8+8);
      const plane=bit=>[...line].reduce((v,c)=>v*2+((c>>bit)&1),0);
      if(platform==="genesis") a.push("0x"+line+"UL");
      else if(platform==="dos") a.push(...line);
      else {
        a.push(plane(0));
        (platform==="nes"?b:a).push(plane(1));
      }
    }
    if(platform==="snes") b.push(...Array(16).fill(0));
    return "  "+a.concat(b).join(",");
  });
  const type = platform==="genesis"?"u32":platform==="dos"?"char":"unsigned char";
  return (platform==="dos"?"":"static const ")+type+" orchard_tiles[]={\n"+rows.join(",\n")+"\n};\n";
}
