// Made by build-engines.js from client/public/play/ring-queenz/rules.js and run.js. Do not change it here.
'use strict';
// The rules of Ring Queenz and its computer fighter, the package's own (v3.1). Also played on the server: after a
// change here run node server/games/build-engines.js.
// The board is 42 places, 7 in a row, from the bottom left. A move is a column (0 to 6), or column + 7 for an Uppercut.
const COLUMNS=[3,2,4,1,5,0,6]
const NAMES=['Rookie','Prospect','Pro','Contender','Champ','All-Star','Elite','Master','Legend','Queen']
const RANKS=10
const blank=()=>({board:Array(42).fill(0),hits:[0,0,0],used:0,count:0,result:0,finish:''})
function landing(board,col){
  if(!Number.isInteger(col)||col<0||col>=7)return -1
  for(let i=col;i<42;i+=7)if(!board[i])return i
  return -1
}
function legal(bout,move,side){
  if(bout.result||!Number.isInteger(move)||move<0||move>=14||(side!==1&&side!==2))return false
  return move<7?bout.board[move+35]===0:!(bout.used&side)&&bout.board[move-7]===side
}
const moves=(bout,side)=>[...COLUMNS,...COLUMNS.map(col=>col+7)].filter(move=>legal(bout,move,side))
const windows=[],axes=[]
for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]])for(let y=0;y<6;y++)for(let x=0;x<7;x++){
  if(x-dx>=0&&x-dx<7&&y-dy>=0)continue
  const axis=[]
  for(let j=x,k=y;j>=0&&j<7&&k<6;j+=dx,k+=dy)axis.push(k*7+j)
  if(axis.length<4)continue
  axes.push(axis)
  for(let k=3;k<axis.length;k++)windows.push(axis.slice(k-3,k+1))
}
// Every line of four or more, and whose it is.
function lines(board){
  const found=[]
  for(const axis of axes){
    let length=0,owner=0
    for(let i=0;i<=axis.length;i++){
      const piece=i===axis.length?0:board[axis[i]]
      if(owner!==piece){
        if(owner&&length>=4)found.push({p:owner,ids:axis.slice(i-length,i)})
        length=0;owner=piece
      }
      length++
    }
  }
  return found
}
// Takes pieces out and lets the ones above fall. Answers how far each fell.
function settle(board,out){
  const drop=Array(42).fill(0)
  for(const i of out)board[i]=0
  for(let col=0;col<7;col++){
    let to=col
    for(let i=col;i<42;i+=7)if(board[i]){
      if(to!==i){board[to]=board[i];board[i]=0;drop[to]=(i-to)/7}
      to+=7
    }
  }
  return drop
}
// One move. `frames` collects what there is to see.
function advance(bout,move,side,frames=null){
  if(!legal(bout,move,side))throw Error('move')
  const board=bout.board.slice(),hits=bout.hits.slice(),next={...bout,board,hits,count:bout.count+1}
  const col=move%7,cut=move>=7,idx=cut?col:landing(board,col)
  next.last={col,p:side,cut,idx:cut?-1:idx}
  let drop
  if(cut){next.used|=side;drop=settle(board,[col])}
  else{
    board[idx]=side
    if(frames){drop=Array(42).fill(0);drop[idx]=6-Math.floor(idx/7)}
  }
  const show=(kind,more)=>{if(frames)frames.push({kind,p:side,m:move,col,idx,board:board.slice(),hits:hits.slice(),used:next.used,...more})}
  show(cut?'cut':'drop',{drop})
  for(let cascade=0;;cascade++){
    const runs=lines(board)
    if(!runs.length)break
    const before=hits.slice()
    for(const {ids,p} of runs)hits[p]+=ids.length>=5?2:1
    if(hits[1]>=2||hits[2]>=2){
      next.result=hits[1]>=2&&hits[2]>=2?3:hits[1]>hits[2]?1:2
      next.finish=next.result===3?'Double knockdown':runs.some(run=>run.p===next.result&&run.ids.length>=5)?'Five-piece KO':
        hits[next.result]-before[next.result]>1?'Double hit KO':cascade?'Combo KO':next.result===side?'Knockout':'Counter KO'
    }
    hits[1]=Math.min(2,hits[1]);hits[2]=Math.min(2,hits[2])
    const both=runs.some(run=>run.p!==runs[0].p)
    show('hit',{runs,cascade,finish:next.finish,result:next.result,scorer:next.result===3?0:next.result||(both?0:runs[0].p)})
    if(next.result)break
    next.last.idx=-1
    show('fall',{drop:settle(board,runs.flatMap(run=>run.ids))})
  }
  if(!next.result&&!board.includes(0)){
    next.result=hits[1]===hits[2]?3:hits[1]>hits[2]?1:2
    next.finish=next.result===3?'Draw':'Points decision'
  }
  return next
}
// How good a board is for a side.
function worth(bout,side,depth){
  const rival=3-side
  if(bout.result)return bout.result===3?0:(bout.result===side?1:-1)*(50000+depth*50)
  const {board}=bout
  let value=(bout.hits[side]-bout.hits[rival])*1250+((bout.used&rival?1:0)-(bout.used&side?1:0))*21
  for(let i=0;i<42;i++)if(board[i])value+=(3-Math.abs(i%7-3))*(board[i]===side?3:-3)
  for(const four of windows){
    let mine=0,theirs=0,open=-1
    for(let k=0;k<4;k++){
      const piece=board[four[k]]
      if(!piece)open=four[k]
      else if(piece===side)mine++
      else theirs++
    }
    if(mine&&theirs)continue
    const now=open<7||board[open-7]
    if(mine===3)value+=now?76:24
    if(theirs===3)value-=now?93:23
    if(mine===2)value+=9
    if(theirs===2)value-=9
  }
  return value
}
// How far each rank looks ahead, how often it looks further, and how much it errs.
const MINDS=[
  {short:1,long:2,deep:.28,spread:130,slip:.28,open:6},
  {short:1,long:2,deep:.65,spread:95,slip:.12,open:5},
  {short:2,long:2,deep:0,spread:60,slip:0,open:3},
  {short:2,long:4,deep:.25,spread:53,slip:0,open:3},
  {short:2,long:4,deep:.5,spread:42,slip:0,open:2},
  {short:2,long:4,deep:.75,spread:34,slip:0,open:2},
  {short:4,long:4,deep:0,spread:26,slip:0,open:0},
  {short:4,long:4,deep:0,spread:6,slip:0,open:0},
  {short:4,long:6,deep:.5,spread:4,slip:0,open:0},
  {short:6,long:6,deep:0,spread:2,slip:0,open:0}
]
function look(bout,side,turn,depth,low,high,budget){
  if(--budget.left<0)return 0
  if(!depth||bout.result)return worth(bout,side,depth)
  let best=turn===side?-Infinity:Infinity
  for(const move of moves(bout,turn)){
    const value=look(advance(bout,move,turn),side,3-turn,depth-1,low,high,budget)
    if(budget.left<0)return 0
    if(turn===side){best=Math.max(best,value);low=Math.max(low,best)}
    else{best=Math.min(best,value);high=Math.min(high,best)}
    if(high<=low)break
  }
  return best
}
// The computer's move for a side at a rank. `random` gives all its chance.
function think(bout,rank,side,random){
  const all=moves(bout,side)
  if(all.length<2)return all.length?all[0]:null
  const mind=MINDS[rank-1]
  if(bout.count<2&&mind.open){
    const first=all.filter(move=>move<7).slice(0,mind.open)
    if(first.length)return first[Math.floor(random()*first.length)]
  }
  const depth=mind.deep&&random()<mind.deep?mind.long:mind.short
  const options=all.map(m=>({m,next:advance(bout,m,side),jitter:mind.spread*random()}))
  const wins=options.filter(option=>option.next.result===side)
  if(wins.length)return wins.reduce((a,b)=>a.jitter>b.jitter?a:b).m
  const budget={left:Infinity}
  function search(deep){
    let pick=null,best=-Infinity
    for(const option of options){
      const low=mind.slip||(depth>4&&deep===4)?-Infinity:best-option.jitter
      const value=look(option.next,side,3-side,deep-1,low,Infinity,budget)
      if(budget.left<0)return null
      option.value=value+option.jitter
      if(option.value>best){best=option.value;pick=option}
    }
    return pick
  }
  let choice=search(Math.min(4,depth))
  if(depth>4){options.sort((a,b)=>b.value-a.value);budget.left=9000;choice=search(depth)||choice}
  if(mind.slip&&choice.next.hits[side]===bout.hits[side]&&random()<mind.slip){
    const loose=options.filter(option=>option.m<7&&option.value>-3000)
    if(loose.length)return loose[Math.floor(random()*loose.length)].m
  }
  return choice.m
}
// A fight for Play4Perks points. The rival's moves, and who begins, follow from the number the server gave (`seed`).
// The page keeps the player's own moves: 0 to 13, and HINT when the hint was asked. The server fights the same fight
// again (server/games/ringEngine.js is made from this file and rules.js) and gives the points when it is really won.
const HINT=14
function dice(seed){
  let a=seed>>>0
  return ()=>{
    a=a+0x6D2B79F5>>>0
    let t=Math.imul(a^a>>>15,1|a)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
}
// A fight of one seed and rank. Each step answers the bout, and `cpu`, the rival's move after it.
function fight(seed,rank){
  const random=dice(seed)
  let bout=blank(),hinted=false
  const answer=()=>{
    const cpu=think(bout,rank,2,random)
    bout=advance(bout,cpu,2)
    return cpu
  }
  const opening=random()<.5?answer():null
  return {
    opening,
    bout:()=>bout,
    hinted:()=>hinted,
    // null when it breaks a rule.
    step(move){
      if(bout.result)return null
      if(move===HINT){
        if(hinted)return null
        hinted=true
        return {bout,hint:think(bout,8,1,random),cpu:null}
      }
      if(!legal(bout,move,1))return null
      bout=advance(bout,move,1)
      return {cpu:bout.result?null:answer(),bout}
    }
  }
}
function won(seed,rank,moves){
  if(!Number.isInteger(rank)||rank<1||rank>RANKS)return false
  const game=fight(seed,rank)
  for(const move of moves)if(!game.step(move))return false
  return game.bout().result===1
}
module.exports = { NAMES, RANKS, blank, landing, legal, moves, lines, advance, think, HINT, dice, fight, won };
