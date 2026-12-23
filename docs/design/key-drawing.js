// Draws the key pair and the lock cutaway as SVG strings.
// cuts: [{thing, before, after, verdict}], where before and after are 'allow', 'deny', 'untested' or 'pending'.
// Needs an esc() that escapes HTML. Colours come from CSS classes: see the canvas frames.
function keyPair(cuts,{small=false,names=['Original','Amplify'],settled=false,tag='',step=small?10:35}={}){
  const S=small,H=S?38:46,LANE=S?42:60,D=S?18:25,R=S?34:45,GAP=S?8:12,i0=S?.4:1,i1=S?3:12,dist=H+LANE,mid=dist/2+H/2,y2=dist
  const bx=S?38:198,hx=S?20:bx-21,x0=bx+R-3,lone=(n)=>cuts.filter((k)=>k.thing===n).length===1
  let x=x0+(S?12:100),prev=cuts[0].thing;const at=[]
  for(const c of cuts){if(c.thing!==prev)x+=GAP+(lone(c.thing)&&lone(prev)&&!S?44:0);prev=c.thing;at.push(x);x+=step}
  const end=Math.max(x+(S?4:10),S?340:1160),W=end+(S?14:32)
  const blade=(s)=>{const dir=s?1:-1,y=s?y2:H,back=s?y2+H:0;let d=`M${x0} ${y}`
    cuts.forEach((c,i)=>{if(c[s?'after':'before']==='allow')d+=`H${at[i]+i0}L${at[i]+i1} ${y+dir*D}H${at[i]+step-i1}L${at[i]+step-i0} ${y}`})
    return d+`H${end}L${W} ${back-dir*-1*0+(s?-1:1)*H*.3}L${W-(S?5:10)} ${back}H${x0}Z`}
  const head=(s)=>{const cy=(s?y2:0)+H/2,h=S?7:12,back=s?y2+H:0,gy=back+(s?-1:1)*(S?6:9),cw=S?5:9,ch=H+(S?8:14)
    return `<path class="key-metal" fill-rule="evenodd" d="M${bx-R} ${cy}a${R} ${R} 0 1 0 ${2*R} 0a${R} ${R} 0 1 0 ${-2*R} 0ZM${hx-h} ${cy}a${h} ${h} 0 1 0 ${2*h} 0a${h} ${h} 0 1 0 ${-2*h} 0Z"/><path class="key-line" d="M${bx+R*.1} ${cy-R+(S?6:9)}A${R-(S?6:9)} ${R-(S?6:9)} 0 0 1 ${bx+R*.1} ${cy+R-(S?6:9)}"/><rect class="key-metal" x="${x0}" y="${cy-ch/2}" width="${cw}" height="${ch}" rx="2"/><path class="key-line" d="M${x0+cw+1.5} ${back+(s?-1:1)*2}V${(s?y2:H)+(s?1:-1)*2}"/><path class="key-line" d="M${x0+(S?74:100)} ${gy}H${end-4}"/><text class="key-name ${S?'s':''}" x="${x0+(S?12:20)}" y="${S?(s?y2+H-6:15):cy+6}">${names[s]}</text>`}
  const marks=['',''],starts=[];let lane=''
  cuts.forEach((c,i)=>{const looser=c.verdict==='looser'||(c.before==='deny'&&c.after==='allow'),cx=at[i]+step/2
    ;[c.before,c.after].forEach((r,s)=>{const y=s?y2:H-D
      if(r==='untested')marks[s]+=`<rect class="key-untested" x="${at[i]+i0}" y="${y}" width="${step-2*i0}" height="${D}"/>`
      if(r==='pending')marks[s]+=`<circle class="key-pending" cx="${cx}" cy="${s?y2-6:H+6}" r="${S?1.6:2.2}"/>`})
    const done=![c.before,c.after].some((r)=>r==='untested'||r==='pending')
    if(done&&looser)marks[1]+=`<path class="key-looser" d="M${at[i]+i0} ${y2}L${at[i]+i1} ${y2+D}H${at[i]+step-i1}L${at[i]+step-i0} ${y2}Z"/>`
    else if(done&&c.before!==c.after)marks[1]+=`<path class="key-stricter" d="M${at[i]+i0+1} ${y2+2}L${at[i]+i1+1} ${y2+D}H${at[i]+step-i1-1}L${at[i]+step-i0-1} ${y2+2}Z"/>`
    if((i===0||cuts[i-1].thing!==c.thing)&&S)starts.push([c.thing,at[i]+1])
    else if(i===0||cuts[i-1].thing!==c.thing){const n=cuts.filter((k)=>k.thing===c.thing).length,room=Math.floor((n*step+(n===1?48:0))/8.2)
      lane+=`<text class="key-label" x="${n===1?cx:at[i]+3}" y="${H+LANE/2+5}" ${n===1?'text-anchor="middle"':''}>${esc(n>1&&c.thing.length>room?c.thing.slice(0,room-1)+'…':c.thing)}</text>`}})
  /* phone names sit on two rows; each one stops before the next on its row */
  const next=[end+6,end+6];for(let g=starts.length-1;g>=0;g--){const [n,at0]=starts[g],row=g%2,most=Math.max(4,Math.floor((next[row]-6-at0)/6.7)),x=n.length<=most?at0:g>=starts.length-2?Math.max(at0-60,end-6.7*n.length):at0,fit=Math.floor((next[row]-6-x)/6.7+.01),t=n.length>fit?n.slice(0,Math.max(3,fit-1))+'…':n;next[row]=x;lane+=`<text class="key-label s" x="${x.toFixed(1)}" y="${H+(row?33:17)}">${esc(t)}</text>`}
  /* the ring passes through both holes; the tag says whose keys these are */
  const rr=dist/2,rx=S?14:52,ring=`<path class="key-ring ${S?'s':''}" d="M${hx} ${mid-rr}C${hx-rx*1.35} ${mid-rr} ${hx-rx*1.35} ${mid+rr} ${hx} ${mid+rr}"/>`
  const tx=hx-rx-1,label=S||!tag?'':`<path class="key-tag" fill-rule="evenodd" d="M4 ${mid-21}H${tx}L${tx+14} ${mid-9}V${mid+9}L${tx} ${mid+21}H4Q0 ${mid+21} 0 ${mid+17}V${mid-17}Q0 ${mid-21} 4 ${mid-21}ZM${tx-5} ${mid}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z"/><text class="key-owner" x="${(tx-6)/2+1}" y="${mid+5}" text-anchor="middle">${esc(tag)}</text>`
  const top=H/2-R-2
  return `<svg class="key-pair ${settled?'settled':''}" viewBox="${S?0:0} ${top} ${W} ${dist+2*R+4}" aria-hidden="true"><g class="key-top"><path class="key-metal" d="${blade(0)}"/>${head(0)}${marks[0]}</g><g class="key-bottom"><path class="key-metal" d="${blade(1)}"/>${head(1)}${marks[1]}</g>${label}${ring}${lane}</svg>`}
/* a lock cut open: a cut lets its pin drop to the line, an uncut key holds the pin across it */
function lockCut(rs,acts,pick=-1){const X=88,X2=332,n=rs.length,w=(X2-X)/n,px=rs.map((_,i)=>X+w*(i+.5)),L=74,c=Math.min(20,w/2-4)
  let d=`M58 92`;rs.forEach((r,i)=>{if(r==='allow')d+=`H${px[i]-c}L${px[i]-7} 110H${px[i]+7}L${px[i]+c} 92`});d+=`H${X2-9}L${X2-3} 110L${X2-9} 124H58Z`
  const pin=(r,i)=>{const o=pick>=0&&pick!==i?' dim':'',b=r==='allow'?110:92,t=b-36,dt=t-16,z=[];for(let k=0;k<=6;k++)z.push(`${px[i]+(k%2?6:-6)} ${(18+(dt-18)*k/6).toFixed(1)}`)
    return `<g class="pin${o}"><rect class="lk-bore" x="${px[i]-10}" y="14" width="20" height="${b-14}"/><path class="lk-spring" d="M${z.join('L')}"/><rect class="lk-driver" x="${px[i]-8}" y="${dt}" width="16" height="15" rx="1"/><path class="lk-pin ${r==='untested'?'u':''}" d="M${px[i]-8} ${t}H${px[i]+8}V${b-7}L${px[i]+3} ${b}H${px[i]-3}L${px[i]-8} ${b-7}Z"/></g>`}
  return `<svg class="lock-cut ${pick>=0?'one':''}" viewBox="0 0 344 ${pick>=0?172:178}" aria-hidden="true"><rect class="lk-body" x="${X}" y="6" width="${X2-X}" height="136" rx="10"/><rect class="lk-plug" x="${X}" y="${L}" width="${X2-X}" height="58"/><path class="key-metal" d="${d}"/><path class="key-line" d="M92 118H${X2-26}"/><path class="key-metal" fill-rule="evenodd" d="M2 108a33 33 0 1 0 66 0a33 33 0 1 0 -66 0ZM10 108a8 8 0 1 0 16 0a8 8 0 1 0 -16 0Z"/><rect class="key-metal" x="66" y="86" width="8" height="44" rx="2"/>${rs.map(pin).join('')}<path class="lk-line" d="M${X} ${L}H${X2}"/>${acts.map((a,i)=>pick>=0&&pick!==i?'':`<text class="lk-name" x="${px[i]}" y="${pick>=0?166:164}" text-anchor="middle">${a}</text>`).join('')}</svg>`}
