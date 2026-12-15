pico-8 cartridge // http://www.pico-8.com
version 18
__lua__
-- color drop - a falling-column match puzzle scaffold
-- genre example for romdev/pico8. THE GAME: a vertical column of 3 jewels
-- falls into an 8-wide well. move left/right, soft-drop (down), hard-drop
-- (x), and CYCLE the 3 colors (o). match 3+ of one color horizontally,
-- vertically, or DIAGONALLY to clear; gravity pulls survivors down, which
-- can CASCADE into more clears. fork it and reshape one thing at a time.

cols=8 rows=13 cell=9 ox=26 oy=3
ncol=5  -- jewel colors 1..5
-- well fits the 128px screen: oy + rows*cell = 3 + 117 = 120 (bottom row fully visible).

-- Cache the lettering in an unused strip of the sheet (y=32).
function logo(y,c)
 local w=39
 local x=64-w
 rectfill(x-6,y-5,133-x,y+16,1)
 line(x-5,y-4,132-x,y-4,c)
 line(x-5,y+15,132-x,y+15,c)
 for i=2,0,-1 do
  pal(7,i==0 and 7 or i==1 and c or 2)
  sspr(0,32,w,5,x,y+i,w*2,10)
 end
 pal()
end

function _init()
 cls(0)
 print("color drop",0,0,7)
 memcpy(0x800,0x6000,320)
 hi=0
 state="title"
 boot=0
 reset_game()

 music(0,0,7)
end

function reset_game()
 grid={}
 for y=1,rows do grid[y]={} for x=1,cols do grid[y][x]=0 end end
 score=0 chain=0 level=1 cleared=0
 hold_l=0 hold_r=0 fall=0 t=0
 flashing=nil  -- {cells=..,ttl=..} during a clear
 nextp=randcol3()
 spawn_piece()
end

function randcol3()
 return {flr(rnd(ncol))+1,flr(rnd(ncol))+1,flr(rnd(ncol))+1}
end

-- the falling column: 3 colors top->bottom at (px, py=top cell)
function spawn_piece()
 pcol=nextp
 nextp=randcol3()
 px=flr(cols/2) py=1
 -- game over if the top cells are blocked
 if grid[1][px]~=0 or grid[2][px]~=0 or grid[3][px]~=0 then
  hi=max(hi,score) state="over"
 end
end

function can_be(x,y)
 -- can the 3-tall column sit with its TOP cell at (x,y)?
 for i=0,2 do
  local cy=y+i
  if cy>rows then return false end
  if cy>=1 and grid[cy][x]~=0 then return false end
 end
 return true
end

-- Measure edges at the cart's 30 hz tick. A 60 hz frontend can
-- otherwise consume btnp on the frame between two updates.
local down,tap={},{}
function _update()
 for i=0,5 do
  local now=btn(i)
  tap[i]=now and not down[i]
  down[i]=now
 end
 t+=1

 -- resolve an in-progress clear (flash then remove + cascade)
 if flashing then
  flashing.ttl-=1
  if flashing.ttl<=0 then
   for c in all(flashing.cells) do grid[c.y][c.x]=0 end
   collapse()
   local m=find_matches()
   if #m>0 then chain+=1 start_clear(m)
   else chain=0 flashing=nil spawn_piece() end
  end
  return
 end

 if state=="title" then
  boot+=1
  if boot>10 and (tap[4] or tap[5]) then state="play" reset_game() music(0,0,7) end
  return
 end
 if state=="over" then
  if tap[4] or tap[5] then state="title" music(0,0,7) end
  return
 end

 -- move - snappy custom repeat (move on press, then again every 4 frames while held)
 -- so a hold slides smoothly instead of pico-8's slow 15-frame btnp repeat.
 hold_l = btn(0) and (hold_l or 0)+1 or 0
 hold_r = btn(1) and (hold_r or 0)+1 or 0
 if (hold_l==1 or (hold_l>4 and hold_l%3==0)) and px>1 and can_be(px-1,py) then px-=1 sfx(2,3) end
 if (hold_r==1 or (hold_r>4 and hold_r%3==0)) and px<cols and can_be(px+1,py) then px+=1 sfx(2,3) end
 -- cycle colors (o = btn4): rotate the 3-jewel column
 if tap[4] then
  pcol={pcol[3],pcol[1],pcol[2]} sfx(3,3)
 end
 -- hard drop (x = btn5)
 if tap[5] then
  while can_be(px,py+1) do py+=1 end
  lock_piece() return
 end

 -- gravity (soft-drop on down)
 local speed=btn(3) and 2 or max(6,26-level*2)
 fall+=1
 if fall>=speed then
  fall=0
  if can_be(px,py+1) then py+=1
  else lock_piece() end
 end
end

function lock_piece()
 for i=0,2 do
  local cy=py+i
  if cy>=1 and cy<=rows then grid[cy][px]=pcol[i+1] end
 end
 sfx(0,3)
 local m=find_matches()
 if #m>0 then chain=1 start_clear(m)
 else spawn_piece() end
end

function start_clear(cells)
 flashing={cells=cells,ttl=12}
 score+=min(32767-score,#cells*10*chain)
 cleared+=#cells
 level=1+flr(cleared/20)
 sfx(1,3)
end

-- scan H, V, and both diagonals for runs of 3+ same color.
-- returns a list of {x,y} cells to clear (deduped).
local dirs={{1,0},{0,1},{1,1},{1,-1}}
function find_matches()
 local hit={}  -- key "x,y" -> {x,y}
 for y=1,rows do for x=1,cols do
  local c=grid[y][x]
  if c~=0 then
   for d in all(dirs) do
    -- only start a run at its beginning (no same-color cell behind us)
    local bx,by=x-d[1],y-d[2]
    local prev = (bx>=1 and bx<=cols and by>=1 and by<=rows) and grid[by][bx] or -1
    if prev~=c then
     local run={}
     local cx,cy=x,y
     while cx>=1 and cx<=cols and cy>=1 and cy<=rows and grid[cy][cx]==c do
      add(run,{x=cx,y=cy}) cx+=d[1] cy+=d[2]
     end
     if #run>=3 then for r in all(run) do hit[r.x..","..r.y]={x=r.x,y=r.y} end end
    end
   end
  end
 end end
 local out={} for _,v in pairs(hit) do add(out,v) end
 return out
end

-- gravity: drop every column's survivors to the bottom
function collapse()
 for x=1,cols do
  local w=rows
  for y=rows,1,-1 do
   if grid[y][x]~=0 then
    grid[w][x]=grid[y][x] if w~=y then grid[y][x]=0 end w-=1
   end
  end
 end
end

-- ── draw ──
gemcol={8,9,10,11,12}
function drawgem(gx,gy,c)
 local base=gemcol[c] or 8
 rectfill(gx+1,gy,gx+6,gy+7,base)
 rectfill(gx,gy+1,gx+7,gy+6,base)
 if c==1 then circ(gx+4,gy+4,2,2)
 elseif c==2 then line(gx+2,gy+5,gx+5,gy+2,4)
 elseif c==3 then rect(gx+2,gy+2,gx+5,gy+5,9)
 elseif c==4 then print("+",gx+3,gy+2,3)
 else line(gx+1,gy+4,gx+6,gy+4,1) end
 rectfill(gx+2,gy+1,gx+3,gy+2,7)   -- sparkle
 line(gx+1,gy+6,gx+6,gy+6,1)       -- shadow
end

function _draw()
 cls(0)
 rectfill(0,0,ox-2,127,1)
 rectfill(ox+cols*cell+1,0,127,127,1)

 if state=="title" then
  logo(32,10)
  -- show a sample 3-jewel column
  for i=1,5 do drawgem(22+13*i,62+sin(t/50+i/5)*5,i) end
  print("arrows move",34,86,7)
  print("o cycle  x drop",26,96,6)
  print("z/x  start",40,108,7)
  return
 end

 rect(ox-1,oy-1,ox+cols*cell,oy+rows*cell,5)
 -- placed gems
 for y=1,rows do for x=1,cols do
  if grid[y][x]~=0 then drawgem(ox+(x-1)*cell,oy+(y-1)*cell,grid[y][x]) end
 end end
 -- flashing clears
 if flashing then
  for c in all(flashing.cells) do
   if t%4<2 then rectfill(ox+(c.x-1)*cell,oy+(c.y-1)*cell,ox+(c.x-1)*cell+8,oy+(c.y-1)*cell+8,7) end
  end
 elseif state=="play" then
  local landing=py
  while can_be(px,landing+1) do landing+=1 end
  for i=0,2 do
   local x,y=ox+(px-1)*cell,oy+(landing+i-1)*cell
   rect(x+1,y+1,x+6,y+6,gemcol[pcol[i+1]])
  end
  -- the falling 3-jewel column
  for i=0,2 do
   local cy=py+i
   if cy>=1 then drawgem(ox+(px-1)*cell,oy+(cy-1)*cell,pcol[i+1]) end
  end
 end

 print("best",4,8,6) print(max(hi,score),4,16,10)
 print("gems",4,36,6) print(cleared,4,44,11)
 for i=0,19 do pset(4+i,52,i<cleared%20 and 11 or 5) end
 -- panel
 print("score",102,8,7) print(score,102,16,10)
 print("next",102,36,7)
 for i=1,3 do drawgem(106,37+i*9,nextp[i]) end
 print("lv "..level,102,81,7)
 if chain>1 then print("x"..chain,102,94,8) end

 if state=="over" then
  rectfill(18,52,110,76,0) rect(18,52,110,76,8)
  print("game over",44,56,8)
  print("hi "..hi,52,66,10)
 end
end

__gfx__
00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
__sfx__
00030000140450e645000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000400001e045250452a0453104500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000300001f04500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
00030000250352b035000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
000b000024035000001f035000001b0351b0151f03500000220350000000000000001d0351d0151a035000001b035000001f0350000022035220152603500000270350000000000000001f0351f0151d03500000
000b00000c045000001804500000130450000018045000000c045000001804500000130450000018045000000c045000001804500000130450000018045000000c04500000180450000013045000001804500000
000b00001105300000306150000016625000003061500000110530000030615000001662500000306150000011053000003061500000166250000030615000001105300000306150000016625000003061500000
000b00002503500000220350000020035200151d035000001e035000000000000000250352501529035000002a03500000250350000022035220152003500000270350000000000000001e0351e0152203500000
000b00000f045000001b0450000016045000001b045000000f045000001b0450000016045000001b045000000f045000001b0450000016045000001b045000000f045000001b0450000016045000001b04500000
000b00001105300000306150000016625000003061500000110530000030615000001662500000306150000011053000003061500000166250000030615000001105300000306150000016625000003061500000
000b000029035000002403500000200352001524035000002703500000000000000022035220151f035000002003500000240350000027035270152b035000002c03500000000000000024035240152203500000
000b000011045000001d0450000018045000001d0450000011045000001d0450000018045000001d0450000011045000001d0450000018045000001d0450000011045000001d0450000018045000001d04500000
000b00001105300000306150000016625000003061500000110530000030615000001662500000306150000011053000003061500000166250000030615000001105300000306150000016625000003061500000
000b000020035000001d035000001b0351b01518035000001903500000000000000020035200152403500000250350000020035000001d0351d0151b035000002203500000000000000019035190151d03500000
000b00000a045000001604500000110450000016045000000a045000001604500000110450000016045000000a045000001604500000110450000016045000000a04500000160450000011045000001604500000
000b00001105300000306150000016625000003061500000110530000030615000001662500000306150000011053000003061500000166250000030615000001105300000306150000016625000003061500000
__music__
01 08090a43
00 0b0c0d43
00 0e0f1043
02 11121343
